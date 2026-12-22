import { ChangeDetectionStrategy, Component, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { catchError, combineLatest, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ChevronLeft, ChevronRight, LucideAngularModule, Trash2, X } from 'lucide-angular';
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
  imports: [LucideAngularModule],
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
            Photos could not be loaded. {{ s.reason }} <button type="button" class="font-medium underline" (click)="reload.set(reload() + 1)">Try again</button>
          </p>
        } @else {
          @if (s.photos.length) {
            <ul class="grid grid-cols-2 gap-3">
              @for (p of s.photos; track p.documentId; let i = $index) {
                <li class="relative">
                  <button type="button" class="block w-full cursor-pointer overflow-hidden rounded-lg border border-line focus-visible:ring-2"
                    [attr.aria-label]="'View photo ' + (i + 1) + ': ' + p.fileName" (click)="view(i)">
                    <img [src]="p.s3Link" [alt]="p.fileName" loading="lazy" class="aspect-[4/3] w-full object-cover" />
                  </button>
                  @if (editable() && can('DELETE')) {
                    @let asking = confirmId() === p.documentId;
                    <button type="button" class="absolute right-2 top-2 flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-full px-2.5 text-sm font-medium text-white shadow-pop focus-visible:ring-2 disabled:opacity-50"
                      [class]="asking ? 'bg-bad' : 'bg-black/60 hover:bg-black/80'" [attr.aria-label]="(asking ? 'Confirm delete of photo ' : 'Delete photo ') + (i + 1)"
                      [disabled]="!!progress()" (click)="remove(p)" (blur)="confirmId.set(null)">
                      <lucide-icon [img]="icons.trash" class="h-4 w-4" aria-hidden="true"></lucide-icon>
                      @if (asking) { Delete? }
                    </button>
                  }
                </li>
              }
            </ul>
          } @else {
            <p class="text-sm text-ink-muted">No photos yet.</p>
          }
          <!-- Esc is stopped here so it does not also close the drawer or vehicle panel behind. -->
          <dialog #viewer aria-label="Vehicle photo viewer" (close)="viewing.set(null)" (click)="$event.target === viewer && viewer.close()"
            (keydown.escape)="$event.stopPropagation()" (keydown.arrowleft)="step(-1, s.photos.length)" (keydown.arrowright)="step(1, s.photos.length)"
            class="m-auto w-[min(72rem,calc(100vw-2rem))] max-w-none overflow-hidden rounded-xl border border-line bg-surface p-0 text-ink shadow-pop backdrop:bg-black/80">
            @if (viewing() !== null && s.photos[viewing()!]; as current) {
              <div class="flex items-center gap-3 border-b border-line px-4 py-2">
                <p class="min-w-0 flex-1 truncate text-sm font-medium">{{ current.fileName }}</p>
                <span class="text-sm tabular-nums text-ink-muted" aria-live="polite">{{ viewing()! + 1 }} of {{ s.photos.length }}</span>
                <button type="button" class="btn btn-ghost !h-10 !w-10 !px-0" aria-label="Close photo viewer" (click)="viewer.close()">
                  <lucide-icon [img]="icons.close" class="h-5 w-5"></lucide-icon>
                </button>
              </div>
              <div class="relative bg-black">
                <img [src]="current.s3Link" [alt]="current.fileName" class="h-[min(70vh,48rem)] w-full object-contain" />
                @if (s.photos.length > 1) {
                  <button type="button" class="btn btn-secondary absolute left-3 top-1/2 !h-11 !w-11 -translate-y-1/2 !rounded-full !px-0" aria-label="Previous photo" (click)="step(-1, s.photos.length)">
                    <lucide-icon [img]="icons.prev" class="h-6 w-6"></lucide-icon>
                  </button>
                  <button type="button" class="btn btn-secondary absolute right-3 top-1/2 !h-11 !w-11 -translate-y-1/2 !rounded-full !px-0" aria-label="Next photo" (click)="step(1, s.photos.length)">
                    <lucide-icon [img]="icons.next" class="h-6 w-6"></lucide-icon>
                  </button>
                }
              </div>
              @if (s.photos.length > 1) {
                <div class="flex justify-center gap-3 p-3">
                  @for (p of s.photos; track p.documentId; let i = $index) {
                    <button type="button" class="h-16 w-24 overflow-hidden rounded-md border-2" [class]="i === viewing() ? 'border-ink' : 'border-transparent opacity-60'"
                      [attr.aria-label]="'Show photo ' + (i + 1)" [attr.aria-current]="i === viewing()" (click)="viewing.set(i)">
                      <img [src]="p.s3Link" alt="" class="h-full w-full object-cover" />
                    </button>
                  }
                </div>
              }
            }
          </dialog>
          @if (editable() && can('WRITE') && s.photos.length < max) {
            <label class="btn btn-secondary cursor-pointer focus-within:ring-2" [class.opacity-50]="!!progress()">
              {{ progress() || (max - s.photos.length > 1 ? 'Add photos' : 'Add photo') }}
              <input type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" [multiple]="max - s.photos.length > 1"
                [disabled]="!!progress()" (change)="pick($event, max - s.photos.length)" />
            </label>
            <p class="text-xs text-ink-muted">Up to 2 photos, select both together if you like. JPG, PNG or WebP, 10 MB each.</p>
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
  /** Button text while an upload or delete runs; empty when idle. */
  protected readonly progress = signal('');
  protected readonly viewing = signal<number | null>(null);
  private readonly viewer = viewChild<ElementRef<HTMLDialogElement>>('viewer');
  protected readonly icons = { prev: ChevronLeft, next: ChevronRight, close: X, trash: Trash2 };
  protected readonly confirmId = signal<number | null>(null);
  protected readonly reload = signal(0);

  protected readonly state = toSignal(
    combineLatest([toObservable(this.vehicleId), toObservable(this.reload)]).pipe(
      switchMap(([id]) =>
        this.demo() || !this.can('READ')
          ? of({ status: 'ready' as const, photos: [] as VehiclePhoto[], reason: '' })
          : this.http.get<VehiclePhoto[]>(`${this.api}/document/asset-document/${encodeURIComponent(id)}`).pipe(
              map(docs => ({
                status: 'ready' as const,
                reason: '',
                photos: (docs ?? []).filter(d => d.fileCategory?.toLowerCase() === CATEGORY.toLowerCase()),
              })),
              catchError((e: HttpErrorResponse) =>
                of({ status: 'error' as const, photos: [] as VehiclePhoto[], reason: `${errText(e)} (code ${e.status})`.trim() }),
              ),
              startWith({ status: 'loading' as const, photos: [] as VehiclePhoto[], reason: '' }),
            ),
      ),
    ),
    { initialValue: { status: 'loading' as const, photos: [] as VehiclePhoto[], reason: '' } },
  );

  /** The same permission the document APIs check on the server. */
  protected can(level: 'READ' | 'WRITE' | 'DELETE'): boolean {
    return this.auth.hasPermission('Document', level);
  }

  protected view(index: number): void {
    this.viewing.set(index);
    this.viewer()?.nativeElement.showModal();
  }

  protected step(by: number, count: number): void {
    const at = this.viewing();
    if (at !== null && count) this.viewing.set((at + by + count) % count);
  }

  protected pick(event: Event, room: number): void {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (files.length) void this.upload(files, room);
  }

  /** One at a time: the server counts existing photos to enforce the limit of two. */
  async upload(files: File[], room = MAX_PHOTOS): Promise<void> {
    // The server splits the name at the first dot, so a name without one fails there.
    const images = files.filter(f => f.type.startsWith('image/') && f.name.includes('.'));
    const sized = images.filter(f => f.size <= MAX_BYTES);
    if (images.length < files.length) this.toast.error('Choose JPG, PNG or WebP images.');
    if (sized.length < images.length) this.toast.error('A photo larger than 10 MB was skipped.');
    if (sized.length > room) this.toast.error(`Only ${room} more photo${room === 1 ? '' : 's'} can be added. The rest were skipped.`);
    const queue = sized.slice(0, room);
    const assetId = Number(this.vehicleId());
    let done = 0;
    for (const [i, file] of queue.entries()) {
      this.progress.set(queue.length > 1 ? `Uploading ${i + 1} of ${queue.length}` : 'Uploading photo');
      try {
        await this.send(assetId, file);
        done++;
      } catch (e) {
        this.toast.error(`${file.name}: ${errText(e) || 'the photo could not be uploaded.'}`);
      }
    }
    this.progress.set('');
    if (done) {
      this.toast.success(done > 1 ? `${done} photos uploaded.` : 'Photo uploaded.');
      this.reload.set(this.reload() + 1);
    }
  }

  private async send(assetId: number, file: File): Promise<void> {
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
  }

  /** First press asks, second press deletes: the server removes the file itself, there is no undo. */
  async remove(photo: VehiclePhoto): Promise<void> {
    if (this.confirmId() !== photo.documentId) {
      this.confirmId.set(photo.documentId);
      return;
    }
    this.progress.set('Deleting');
    try {
      await firstValueFrom(this.http.delete(`${this.api}/document/${photo.documentId}`));
      this.toast.success('Photo deleted.');
      this.reload.set(this.reload() + 1);
    } catch (e) {
      this.toast.error(errText(e) || 'The photo could not be deleted.');
    } finally {
      this.confirmId.set(null);
      this.progress.set('');
    }
  }
}
