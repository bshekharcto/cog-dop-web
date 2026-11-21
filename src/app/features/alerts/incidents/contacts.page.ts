import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Copy, LucideAngularModule, Phone, Search } from 'lucide-angular';
import { combineLatest, debounceTime, distinctUntilChanged, map, startWith, switchMap } from 'rxjs';
import { DopFeed } from '../../../data/dop-feed';
import { loadable, Loadable } from '../../../data/dop-load';
import { ContactList, ContactRole, DopContact } from '../../../data/dop.models';
import { BadgeComponent, EmptyStateComponent, PagerComponent, Tone, ToastService } from '../../../ui';
import { LoadStateComponent } from './shared/load-state.component';
import { SegmentedComponent, SegItem } from './shared/segmented.component';

const PAGE_SIZE = 25;
const ROLE_LABEL: Record<ContactRole, string> = { driver: 'Driver', contractor: 'Contractor', mms: 'MMS in-charge', circle: 'Circle officer', vendor: 'Vendor desk' };
const ROLE_TONE: Record<ContactRole, Tone> = { driver: 'info', contractor: 'neutral', mms: 'brand', circle: 'warn', vendor: 'neutral' };

/** Contacts (tender 9.2.1 C): who to call. Tap to call on a phone, Copy on a desktop. */
@Component({
  selector: 'app-incident-contacts',
  standalone: true,
  imports: [FormsModule, LucideAngularModule, BadgeComponent, EmptyStateComponent, PagerComponent, LoadStateComponent, SegmentedComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="rounded-xl border border-line bg-surface shadow-card" aria-label="Contacts">
      <div class="flex flex-wrap items-center gap-2.5 border-b border-line-soft p-3.5">
        <inc-segmented label="Who" [items]="roleItems()" [value]="role()" (valueChange)="role.set($event); page.set(1)" />
        <div class="relative min-w-[12rem] flex-1">
          <label class="sr-only" for="contact-search">Search contacts</label>
          <lucide-icon [img]="icons.search" class="pointer-events-none absolute left-3 top-3 h-4 w-4 text-ink-muted" aria-hidden="true"></lucide-icon>
          <input id="contact-search" class="input !pl-9" type="search" placeholder="Search name, number, vehicle or circle" [ngModel]="search()" (ngModelChange)="search.set($event); page.set(1)" />
        </div>
      </div>
      <p class="border-b border-line-soft px-4 py-2 text-sm text-ink-muted">
        Drivers and contractors come with the routes. MMS in-charges and Circle officers are India Post master data.
      </p>

      <inc-state [status]="state().status" [hasData]="!!state().data" [error]="state().error" title="The contacts could not be loaded" [rowCount]="8" (retry)="reload.set(reload() + 1)">
        @if ((state().data?.rows ?? []).length === 0) {
          <ui-empty title="No contact matches" text="Clear the search or choose Everyone." />
        } @else {
          <div class="ui-scroll max-h-[min(36rem,62vh)] overflow-auto">
            <table class="w-full min-w-[760px] text-left text-sm">
              <thead class="sticky top-0 z-10 bg-surface">
                <tr class="border-b border-line-soft">
                  <th scope="col" class="th-muted px-4 py-2.5">Name</th>
                  <th scope="col" class="th-muted px-3 py-2.5">Role</th>
                  <th scope="col" class="th-muted px-3 py-2.5">Circle</th>
                  <th scope="col" class="th-muted px-3 py-2.5">Detail</th>
                  <th scope="col" class="th-muted px-3 py-2.5">Phone</th>
                </tr>
              </thead>
              <tbody>
                @for (c of state().data?.rows ?? []; track c.id) {
                  <tr class="border-b border-line-soft align-top">
                    <td class="px-4 py-3 font-medium text-ink">{{ c.name }}</td>
                    <td class="px-3 py-3"><ui-badge [tone]="roleTone[c.role]" [dot]="false">{{ roleLabel[c.role] }}</ui-badge></td>
                    <td class="px-3 py-3 text-ink-2">{{ c.circle }}</td>
                    <td class="px-3 py-3 text-ink-2">{{ c.detail }}</td>
                    <td class="px-3 py-3">
                      @if (c.phone) {
                        <div class="flex flex-wrap items-center gap-2">
                          <a class="btn btn-secondary !h-8 !px-3" [href]="tel(c.phone)" [attr.aria-label]="'Call ' + c.name">
                            <lucide-icon [img]="icons.phone" class="h-4 w-4" aria-hidden="true"></lucide-icon> {{ c.phone }}
                          </a>
                          <button type="button" class="btn btn-ghost !h-8 !px-2" (click)="copy(c.phone)" [attr.aria-label]="'Copy the number of ' + c.name">
                            <lucide-icon [img]="icons.copy" class="h-4 w-4" aria-hidden="true"></lucide-icon> Copy
                          </button>
                        </div>
                      } @else {
                        <p class="text-ink-muted">No number on file</p>
                        @if (mmsFor(c); as m) {
                          <p class="mt-1 text-xs text-ink-2">Call the MMS in-charge of {{ c.circle }} instead:</p>
                          <div class="mt-1 flex flex-wrap items-center gap-2">
                            @if (m.phone) {
                              <a class="btn btn-secondary !h-8 !px-3" [href]="tel(m.phone)" [attr.aria-label]="'Call ' + m.name + ', MMS in-charge'">
                                <lucide-icon [img]="icons.phone" class="h-4 w-4" aria-hidden="true"></lucide-icon> {{ m.name }} · {{ m.phone }}
                              </a>
                              <button type="button" class="btn btn-ghost !h-8 !px-2" (click)="copy(m.phone)" [attr.aria-label]="'Copy the number of ' + m.name">
                                <lucide-icon [img]="icons.copy" class="h-4 w-4" aria-hidden="true"></lucide-icon> Copy
                              </button>
                            } @else { <span class="text-xs text-ink-muted">{{ m.name }} has no number either.</span> }
                          </div>
                        } @else {
                          <p class="mt-1 text-xs text-ink-muted">No MMS in-charge is listed for this circle.</p>
                        }
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <ui-pager [page]="page()" [pageSize]="pageSize" [total]="state().data?.total ?? 0" (pageChange)="page.set($event)" />
        }
      </inc-state>
    </section>
  `,
})
export class IncidentContactsPage {
  private readonly feed = inject(DopFeed);
  private readonly toast = inject(ToastService);

  protected readonly icons = { search: Search, phone: Phone, copy: Copy };
  protected readonly roleLabel = ROLE_LABEL;
  protected readonly roleTone = ROLE_TONE;
  protected readonly pageSize = PAGE_SIZE;
  protected readonly role = signal<string>('all');
  protected readonly search = signal('');
  protected readonly page = signal(1);
  protected readonly reload = signal(0);

  private last: ContactList | null = null;
  protected readonly state = toSignal(
    combineLatest([
      toObservable(computed(() => ({ role: this.role(), page: this.page() }))),
      toObservable(this.search).pipe(debounceTime(250), distinctUntilChanged(), startWith('')),
      toObservable(this.reload),
    ]).pipe(
      switchMap(([f, q]) =>
        loadable(this.feed.contacts({ page: f.page - 1, size: PAGE_SIZE, role: f.role as 'all' | ContactRole, q: q.trim() }), this.last).pipe(
          map(l => {
            if (l.status === 'ready') this.last = l.data;
            return l;
          })
        )
      )
    ),
    { initialValue: { status: 'loading', data: null, error: '' } as Loadable<ContactList> }
  );

  /** MMS in-charges by circle: the fallback when a driver or contractor has no number. */
  private readonly mmsList = toSignal(this.feed.contacts({ page: 0, size: 500, role: 'mms', q: '' }).pipe(map(l => l.rows)), { initialValue: [] as DopContact[] });
  private readonly mmsByCircle = computed(() => new Map(this.mmsList().map(m => [m.circle, m])));

  protected readonly roleItems = computed<SegItem[]>(() => {
    const n = this.state().data?.counts;
    return [{ id: 'all', label: 'Everyone', count: n?.all }, ...(Object.keys(ROLE_LABEL) as ContactRole[]).map(r => ({ id: r, label: ROLE_LABEL[r], count: n?.[r] }))];
  });

  protected mmsFor(c: DopContact): DopContact | null {
    return c.role === 'mms' ? null : (this.mmsByCircle().get(c.circle) ?? null);
  }
  protected tel(phone: string): string {
    return 'tel:' + phone.replace(/\s+/g, '');
  }
  protected copy(phone: string): void {
    const text = phone.replace(/\s+/g, '');
    const done = (): void => this.toast.success(`Copied: ${phone}`);
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, () => this.toast.error('The number was not copied. Select it and copy by hand.'));
    else this.toast.error('This browser cannot copy. Select the number and copy by hand.');
  }
}
