import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { catchError, combineLatest, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth.service';
import { errText } from '../../data/dop-format';
import { ToastService } from '../../ui';

/** cog-core-api allows this many current "Profile Picture" documents per asset. */
export const MAX_PHOTOS = 2;
const MAX_BYTES = 10 * 1024 * 1024;
const CATEGORY = 'Profile Picture';

export interface VehiclePhoto {
  documentId: number;
  fileName: string;
  fileCategory: string;
  s3Link: string;
}

/** Vehicle photos kept as Beta asset documents, so both apps show the same pictures. */
@Component({
  selector: 'app-vehicle-photos',
  host: { class: 'block' },
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!demo() && can('READ')) {
      <section aria-label="Vehicle photos" class="space-y-2">
        <h3 class="text-xs font-semibold uppercase tracking-wide text-ink-muted">Vehicle photos</h3>
        @let s = state();
        @if (s.status === 'loading') {
          <div class="h-24 animate-pulse rounded-lg bg-line-soft" aria-busy="true"></div>
        } @else if (s.status === 'error') {
          <p class="text-sm text-bad" role="alert">
            Photos could not be loaded. <button type="button" class="font-medium underline" (click)="reload.set(reload() + 1)">Try again</button>
          </p>
        } @else {
          @if (s.photos.length) {
            <ul class="grid grid-cols-2 gap-3">
              @for (p of s.photos; track p.documentId) {
                <li class="space-y-1">
                  <a [href]="p.s3Link" target="_blank" rel="noopener" class="block overflow-hidden rounded-lg border border-line">
                    <img [src]="p.s3Link" [alt]="p.fileName" loading="lazy" class="aspect-[4/3] w-full object-cover" />
                  </a>
                  @if (editable() && can('DELETE')) {
                    <button type="button" class="btn btn-ghost" [disabled]="busy()" (click)="remove(p)">
                      {{ confirmId() === p.documentId ? 'Confirm delete' : 'Delete photo' }}
                    </button>
                  }
                </li>
              }
            </ul>
          } @else {
            <p class="text-sm text-ink-muted">No photos yet.</p>
          }
          @if (editable() && can('WRITE') && s.photos.length < max) {
            <label class="btn btn-secondary cursor-pointer focus-within:ring-2" [class.opacity-50]="busy()">
              {{ busy() ? 'Uploading photo' : 'Add photo' }}
              <input type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" [disabled]="busy()" (change)="pick($event)" />
            </label>
            <p class="text-xs text-ink-muted">Up to 2 photos. JPG, PNG or WebP, 10 MB each.</p>
          }
        }
      </section>
    }
  `,
})
export class VehiclePhotosComponent {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(ToastService);
  private readonly api = environment.apiUrl;
  private readonly auth = inject(AuthService);
  protected readonly demo = this.auth.isDemoSession;

  /** Asset id in cog-core-api. */
  readonly vehicleId = input.required<string>();
  readonly editable = input(false);

  protected readonly max = MAX_PHOTOS;
  protected readonly busy = signal(false);
  protected readonly confirmId = signal<number | null>(null);
  protected readonly reload = signal(0);

  protected readonly state = toSignal(
    combineLatest([toObservable(this.vehicleId), toObservable(this.reload)]).pipe(
      switchMap(([id]) =>
        this.demo() || !this.can('READ')
          ? of({ status: 'ready' as const, photos: [] as VehiclePhoto[] })
          : this.http.get<VehiclePhoto[]>(`${this.api}/document/asset-document/${encodeURIComponent(id)}`).pipe(
              map(docs => ({
                status: 'ready' as const,
                photos: (docs ?? []).filter(d => d.fileCategory?.toLowerCase() === CATEGORY.toLowerCase()),
              })),
              catchError(() => of({ status: 'error' as const, photos: [] as VehiclePhoto[] })),
              startWith({ status: 'loading' as const, photos: [] as VehiclePhoto[] }),
            ),
      ),
    ),
    { initialValue: { status: 'loading' as const, photos: [] as VehiclePhoto[] } },
  );

  /** The same permission the document APIs check on the server. */
  protected can(level: 'READ' | 'WRITE' | 'DELETE'): boolean {
    return this.auth.hasPermission('Document', level);
  }

  protected pick(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) void this.upload(file);
  }

  async upload(file: File): Promise<void> {
    // The server splits the name at the first dot, so a name without one fails there.
    if (!file.type.startsWith('image/') || !file.name.includes('.')) {
      this.toast.error('Choose a JPG, PNG or WebP image.');
      return;
    }
    if (file.size > MAX_BYTES) {
      this.toast.error('The photo is larger than 10 MB.');
      return;
    }
    const assetId = Number(this.vehicleId());
    this.busy.set(true);
    try {
      const slot = await firstValueFrom(
        this.http.post<{ fileName: string; s3Key: string; preSignedUrl: string }>(`${this.api}/document/pre-signed-url`, {
          assetId,
          fileName: file.name,
        }),
      );
      await firstValueFrom(this.http.put(slot.preSignedUrl, file, { headers: { 'Content-Type': file.type }, responseType: 'text' }));
      await firstValueFrom(
        this.http.post(`${this.api}/document/upload-document-data`, {
          assetId,
          fileName: slot.fileName,
          fileCategory: CATEGORY,
          s3Link: slot.s3Key,
          expiration: null,
        }),
      );
      this.toast.success('Photo uploaded.');
      this.reload.set(this.reload() + 1);
    } catch (e) {
      this.toast.error(errText(e) || 'The photo could not be uploaded.');
    } finally {
      this.busy.set(false);
    }
  }

  /** First press asks, second press deletes: the server removes the file itself, there is no undo. */
  async remove(photo: VehiclePhoto): Promise<void> {
    if (this.confirmId() !== photo.documentId) {
      this.confirmId.set(photo.documentId);
      return;
    }
    this.busy.set(true);
    try {
      await firstValueFrom(this.http.delete(`${this.api}/document/${photo.documentId}`));
      this.toast.success('Photo deleted.');
      this.reload.set(this.reload() + 1);
    } catch (e) {
      this.toast.error(errText(e) || 'The photo could not be deleted.');
    } finally {
      this.confirmId.set(null);
      this.busy.set(false);
    }
  }
}
