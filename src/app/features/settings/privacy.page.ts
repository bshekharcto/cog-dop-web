import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { catchError, of, switchMap, tap } from 'rxjs';
import { DopFeed } from '../../data/dop-feed';
import { ConsentList, ConsentQuery, ConsentRecord, ConsentStatus, PrivacySettings } from '../../data/settings.models';
import { BadgeComponent, CardComponent, EmptyStateComponent, PagerComponent, Tone, ToastService } from '../../ui';
import { UnsavedBarComponent } from './unsaved-bar.component';

const PAGE_SIZE = 10;
const STATUS_TONE: Record<ConsentStatus, Tone> = { given: 'good', withdrawn: 'bad', pending: 'warn' };
const STATUS_LABEL: Record<ConsentStatus, string> = { given: 'Given', withdrawn: 'Withdrawn', pending: 'Pending' };

@Component({
  selector: 'app-privacy-page',
  standalone: true,
  imports: [BadgeComponent, CardComponent, EmptyStateComponent, PagerComponent, UnsavedBarComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="grid gap-4 lg:grid-cols-3">
        <div class="space-y-4 lg:col-span-1">
          <ui-card title="What the screens hide" subtitle="Applies to every user of the portal.">
            @if (settings(); as s) {
              <div class="space-y-4">
                @for (sw of switches; track sw.key) {
                  <label class="flex cursor-pointer items-start justify-between gap-4">
                    <span>
                      <span class="block text-sm font-medium text-ink">{{ sw.label }}</span>
                      <span class="block text-xs text-ink-muted">{{ sw.help }}</span>
                    </span>
                    <input type="checkbox" role="switch" class="mt-1 h-5 w-9 shrink-0 accent-[#A91D22]" [checked]="draft()?.[sw.key]" (change)="toggle(sw.key, $event)" />
                  </label>
                }
              </div>
            } @else if (settingsError()) {
              <p class="text-sm text-bad" role="alert">The privacy settings could not be loaded. Reload the page to try again.</p>
            } @else {
              <p class="text-sm text-ink-muted" role="status">Loading…</p>
            }
          </ui-card>
          <ui-card title="How long data is kept">
            <p class="max-w-[60ch] text-sm text-ink-2">
              Tracking data stays online for <strong class="font-semibold text-ink">3 months</strong>. Older data is archived and can be restored on request.
            </p>
          </ui-card>
        </div>

        <div class="lg:col-span-2">
          <ui-card flush title="Driver consent" subtitle="Whether each driver agreed to be tracked.">
            <div actions class="flex flex-wrap gap-1.5" role="group" aria-label="Filter by consent status">
              @for (f of filters(); track f.id) {
                <button type="button" class="rounded-full border px-3 py-1 text-xs font-medium"
                  [class]="status() === f.id ? 'border-red bg-red-wash text-red' : 'border-line bg-surface text-ink-2'"
                  [attr.aria-pressed]="status() === f.id" (click)="setStatus(f.id)">
                  {{ f.label }} <span class="tabular-nums">{{ f.count }}</span>
                </button>
              }
            </div>
            <div class="border-b border-line px-4 py-3">
              <label class="sr-only" for="consent-q">Search drivers</label>
              <input id="consent-q" class="input max-w-sm" type="search" placeholder="Search by driver name or ID" [value]="q()" (input)="setQ($event)" />
            </div>
            @if (error()) {
              <ui-empty title="The consent list could not be loaded" text="Check your connection and change a filter to try again." />
            } @else if (list()) {
@let l = list()!;
              @if (l.total === 0) {
                <ui-empty title="No drivers match" text="Clear the search or choose another status." />
              } @else {
                <div class="overflow-x-auto">
                  <table class="w-full min-w-[640px] text-sm">
                    <thead>
                      <tr class="text-left">
                        <th class="th-muted px-4 py-2">Driver</th><th class="th-muted px-4 py-2">Status</th>
                        <th class="th-muted px-4 py-2">Date</th><th class="th-muted px-4 py-2">How</th><th class="th-muted sticky-end px-4 py-2 text-right">Record</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (r of l.rows; track r.id) {
                        <tr class="border-t border-line-soft">
                          <td class="px-4 py-2.5"><span class="font-medium text-ink">{{ r.driverName }}</span><span class="block text-xs text-ink-muted">{{ r.driverId }}</span></td>
                          <td class="px-4 py-2.5"><ui-badge [tone]="tone(r.status)">{{ label(r.status) }}</ui-badge></td>
                          <td class="px-4 py-2.5 tabular-nums text-ink-2">{{ r.date || '-' }}</td>
                          <td class="px-4 py-2.5 text-ink-2">{{ r.how || '-' }}</td>
                          <td class="sticky-end px-4 py-2.5 text-right">
                            <div class="inline-flex gap-1.5">
                              <button type="button" class="btn btn-secondary !h-8 !px-3" [disabled]="busy() === r.id || r.status === 'given'" (click)="record(r, 'given')">Consent given</button>
                              <button type="button" class="btn btn-ghost !h-8 !px-3" [disabled]="busy() === r.id || r.status === 'withdrawn'" (click)="record(r, 'withdrawn')">Withdrawn</button>
                            </div>
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
                <ui-pager [page]="page() + 1" [pageSize]="size" [total]="l.total" (pageChange)="page.set($event - 1)" />
              }
            } @else {
              <p class="p-6 text-sm text-ink-muted" role="status">Loading the consent list…</p>
            }
          </ui-card>
        </div>
      </div>
      <app-unsaved-bar [show]="dirty()" [saving]="saving()" (save)="save()" (discard)="discard()" />
    </div>
  `,
})
export class PrivacyPage {
  private readonly feed = inject(DopFeed);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  readonly size = PAGE_SIZE;
  readonly switches: { key: 'maskDriverPhone' | 'driverIdInsteadOfName' | 'anonymiseOld'; label: string; help: string }[] = [
    { key: 'maskDriverPhone', label: 'Hide driver phone numbers', help: 'Shows only the last digits on screens and in reports.' },
    { key: 'driverIdInsteadOfName', label: 'Show driver ID instead of name', help: 'Names stay on file but are not shown.' },
    { key: 'anonymiseOld', label: 'Anonymise archived data', help: 'Removes driver details from data that has left the 3-month online window.' },
  ];

  readonly settings = signal<PrivacySettings | null>(null);
  readonly draft = signal<PrivacySettings | null>(null);
  readonly settingsError = signal(false);
  readonly saving = signal(false);
  readonly dirty = computed(() => !!this.draft() && JSON.stringify(this.draft()) !== JSON.stringify(this.settings()));

  readonly status = signal<ConsentStatus | ''>('');
  readonly q = signal('');
  readonly page = signal(0);
  readonly list = signal<ConsentList | null>(null);
  readonly error = signal(false);
  readonly busy = signal('');
  private readonly reload = signal(0);

  private readonly query = computed<ConsentQuery & { n: number }>(() => ({
    page: this.page(), size: PAGE_SIZE, status: this.status(), q: this.q(), n: this.reload(),
  }));

  readonly filters = computed(() => {
    const c = this.list()?.counts;
    const all = c ? c.given + c.withdrawn + c.pending : 0;
    return [
      { id: '' as ConsentStatus | '', label: 'All', count: all },
      { id: 'given' as const, label: 'Given', count: c?.given ?? 0 },
      { id: 'pending' as const, label: 'Pending', count: c?.pending ?? 0 },
      { id: 'withdrawn' as const, label: 'Withdrawn', count: c?.withdrawn ?? 0 },
    ];
  });

  constructor() {
    this.feed.privacySettings().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: s => this.applySettings(s),
      error: () => this.settingsError.set(true),
    });
    toObservable(this.query)
      .pipe(
        tap(() => this.error.set(false)),
        switchMap(({ n: _n, ...q }) =>
          this.feed.consents(q).pipe(
            catchError(() => {
              this.error.set(true);
              return of(null);
            })
          )
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(r => { if (r) this.list.set(r); });
  }

  private applySettings(s: PrivacySettings): void {
    this.settings.set(s);
    this.draft.set({ ...s });
  }

  tone(s: ConsentStatus): Tone { return STATUS_TONE[s]; }
  label(s: ConsentStatus): string { return STATUS_LABEL[s]; }
  setStatus(s: ConsentStatus | ''): void { this.status.set(s); this.page.set(0); }
  setQ(e: Event): void { this.q.set((e.target as HTMLInputElement).value); this.page.set(0); }

  toggle(k: 'maskDriverPhone' | 'driverIdInsteadOfName' | 'anonymiseOld', e: Event): void {
    const on = (e.target as HTMLInputElement).checked;
    this.draft.update(d => (d ? { ...d, [k]: on } : d));
  }
  discard(): void {
    const s = this.settings();
    if (s) this.applySettings(s);
  }
  save(): void {
    const d = this.draft();
    if (!d || this.saving()) return;
    this.saving.set(true);
    this.feed.savePrivacySettings(d).subscribe({
      next: s => { this.applySettings(s); this.saving.set(false); this.toast.success('Changes saved'); },
      error: () => { this.saving.set(false); this.toast.error('Changes not saved. Try again.'); },
    });
  }

  record(r: ConsentRecord, status: 'given' | 'withdrawn'): void {
    this.busy.set(r.id);
    this.feed.recordConsent(r.id, status).subscribe({
      next: () => {
        this.busy.set('');
        this.reload.update(n => n + 1);
        this.toast.success(status === 'given' ? 'Consent recorded as given' : 'Consent recorded as withdrawn');
      },
      error: () => { this.busy.set(''); this.toast.error('Consent not recorded. Try again.'); },
    });
  }
}
