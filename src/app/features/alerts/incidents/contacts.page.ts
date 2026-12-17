import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { catchError, combineLatest, debounceTime, distinctUntilChanged, map, Observable, of, startWith, switchMap, take, tap } from 'rxjs';
import { Copy, LucideAngularModule, Pencil, Phone, Plus, Search, Trash2, Truck } from 'lucide-angular';
import { AuthService } from '../../../core/auth.service';
import { DopFeed } from '../../../data/dop-feed';
import { loadable, Loadable } from '../../../data/dop-load';
import { BreakdownDispatch, BreakdownStatus, ContactList, ContactRole, DopContact } from '../../../data/dop.models';
import { BadgeComponent, DrawerComponent, EmptyStateComponent, Opt, PagerComponent, SelectComponent, Tone, ToastService } from '../../../ui';
import { TextDialogComponent } from '../../devices/text-dialog.component';
import { fmtTime } from './shared/incident-ui';
import { LoadStateComponent } from './shared/load-state.component';
import { SegmentedComponent, SegItem } from './shared/segmented.component';
import { errText } from '../../../data/dop-format';

const PAGE_SIZE = 25;
const ROLE_LABEL: Record<ContactRole, string> = { driver: 'Driver', contractor: 'Contractor', mms: 'MMS in-charge', circle: 'Circle officer', vendor: 'Vendor desk' };
const ROLE_TONE: Record<ContactRole, Tone> = { driver: 'info', contractor: 'neutral', mms: 'brand', circle: 'warn', vendor: 'neutral' };
const BD_LABEL: Record<BreakdownStatus, string> = { reported: 'Reported', 'contractor-contacted': 'Contractor contacted', dispatched: 'Alternate dispatched', completed: 'Completed' };
const BD_TONE: Record<BreakdownStatus, Tone> = { reported: 'bad', 'contractor-contacted': 'warn', dispatched: 'info', completed: 'good' };

/** Contacts & Contractor Breakdown Dispatch (tender 9.2.1 C / 9.3 B). */
@Component({
  selector: 'app-incident-contacts',
  standalone: true,
  imports: [FormsModule, LucideAngularModule, BadgeComponent, DrawerComponent, EmptyStateComponent, PagerComponent, SelectComponent, LoadStateComponent, SegmentedComponent, TextDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <inc-segmented label="Section" [items]="sectionItems()" [value]="section()" (valueChange)="section.set($event)" />
        <div class="flex items-center gap-2">
          @if (section() === 'directory' && canWriteContacts()) {
            <button type="button" class="btn btn-primary" (click)="openNewContact()">
              <lucide-icon [img]="icons.plus" class="h-4 w-4" aria-hidden="true"></lucide-icon> Add contact
            </button>
          }
          @if (section() === 'breakdowns' && canWriteOps()) {
            <button type="button" class="btn btn-primary" (click)="openNewBreakdown()">
              <lucide-icon [img]="icons.truck" class="h-4 w-4" aria-hidden="true"></lucide-icon> Report breakdown
            </button>
          }
        </div>
      </div>

      @if (lookupError()) {
        <div class="flex items-center gap-3 rounded-lg bg-warn-wash px-3 py-2 text-sm text-warn" role="alert" data-testid="lookup-error">
          <span class="flex-1">{{ lookupError() }} MMS fallback numbers or the contractor choice may be missing.</span>
          <button type="button" class="font-medium underline" (click)="lookupReload.set(lookupReload() + 1)">Try again</button>
        </div>
      }

      @if (section() === 'directory') {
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
            Live directory of drivers, vehicle contractors, MMS in-charges, Circle officers and configured telematics vendor desks.
          </p>

          <inc-state [status]="state().status" [hasData]="!!state().data" [error]="state().error" title="The contacts could not be loaded" [rowCount]="8" (retry)="reload.set(reload() + 1)">
            @if ((state().data?.rows ?? []).length === 0) {
              <ui-empty title="No contact matches" text="Clear the search, choose Everyone, or add a contact." />
            } @else {
              <div class="ui-scroll max-h-[min(36rem,62vh)] overflow-auto">
                <table class="w-full min-w-[780px] text-left text-sm">
                  <thead class="sticky top-0 z-10 bg-surface">
                    <tr class="border-b border-line-soft">
                      <th scope="col" class="th-muted px-4 py-2.5">Name</th>
                      <th scope="col" class="th-muted px-3 py-2.5">Role</th>
                      <th scope="col" class="th-muted px-3 py-2.5">Circle</th>
                      <th scope="col" class="th-muted px-3 py-2.5">Detail</th>
                      <th scope="col" class="th-muted px-3 py-2.5">Phone / Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (c of state().data?.rows ?? []; track c.id) {
                      <tr class="border-b border-line-soft align-top">
                        <td class="px-4 py-3 font-medium text-ink">
                          {{ c.name }}
                          @if (c.email) { <p class="text-xs font-normal text-ink-muted">{{ c.email }}</p> }
                        </td>
                        <td class="px-3 py-3"><ui-badge [tone]="roleTone[c.role]" [dot]="false">{{ roleLabel[c.role] }}</ui-badge></td>
                        <td class="px-3 py-3 text-ink-2">{{ c.circle }}</td>
                        <td class="px-3 py-3 text-ink-2">{{ c.detail }}</td>
                        <td class="px-3 py-3">
                          <div class="flex flex-wrap items-center gap-2">
                            @if (c.phone) {
                              <a class="btn btn-secondary !h-8 !px-3" [href]="tel(c.phone)" [attr.aria-label]="'Call ' + c.name">
                                <lucide-icon [img]="icons.phone" class="h-4 w-4" aria-hidden="true"></lucide-icon> {{ c.phone }}
                              </a>
                              <button type="button" class="btn btn-ghost !h-8 !px-2" (click)="copy(c.phone)" [attr.aria-label]="'Copy the number of ' + c.name">
                                <lucide-icon [img]="icons.copy" class="h-4 w-4" aria-hidden="true"></lucide-icon> Copy
                              </button>
                            } @else {
                              <span class="text-xs text-ink-muted">No phone</span>
                              @if (mmsFor(c); as m) {
                                @if (m.phone) {
                                  <a class="btn btn-secondary !h-8 !px-2.5" [href]="tel(m.phone)" [attr.aria-label]="'Call MMS in-charge ' + m.name">
                                    MMS: {{ m.name }} · {{ m.phone }}
                                  </a>
                                }
                              }
                            }
                            @if (c.role === 'contractor' && canWriteOps()) {
                              <button type="button" class="btn btn-secondary !h-8 !px-2.5" (click)="openBreakdownForContractor(c)">
                                <lucide-icon [img]="icons.truck" class="h-3.5 w-3.5" aria-hidden="true"></lucide-icon> Alternate dispatch
                              </button>
                            }
                            @if (c.editable && canWriteContacts()) {
                              <button type="button" class="btn btn-ghost !h-8 !px-2" (click)="openEditContact(c)" [attr.aria-label]="'Edit ' + c.name">
                                <lucide-icon [img]="icons.edit" class="h-4 w-4" aria-hidden="true"></lucide-icon>
                              </button>
                              <button type="button" class="btn btn-ghost !h-8 !px-2 text-bad" (click)="removing.set(c)" [attr.aria-label]="'Delete ' + c.name">
                                <lucide-icon [img]="icons.trash" class="h-4 w-4" aria-hidden="true"></lucide-icon>
                              </button>
                            }
                          </div>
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
      } @else {
        <section class="rounded-xl border border-line bg-surface shadow-card" aria-label="Breakdown and Alternate Dispatch">
          <div class="flex flex-wrap items-center gap-2.5 border-b border-line-soft p-3.5">
            <inc-segmented label="Status" [items]="bdStatusItems" [value]="bdStatus()" (valueChange)="bdStatus.set($event)" />
            <div class="relative min-w-[12rem] flex-1">
              <label class="sr-only" for="bd-search">Search breakdowns</label>
              <lucide-icon [img]="icons.search" class="pointer-events-none absolute left-3 top-3 h-4 w-4 text-ink-muted" aria-hidden="true"></lucide-icon>
              <input id="bd-search" class="input !pl-9" type="search" placeholder="Search vehicle, contractor, alternate vehicle or reason" [ngModel]="bdSearch()" (ngModelChange)="bdSearch.set($event)" />
            </div>
          </div>

          <inc-state [status]="bdLoad().status" [hasData]="!!bdLoad().data" [error]="bdLoad().error" title="The breakdown dispatches could not be loaded" [rowCount]="6" (retry)="bdReload.set(bdReload() + 1)">
          @if (bdState().rows.length === 0) {
            <ui-empty title="No breakdown dispatches" text="Breakdown reports and alternate-contractor vehicle dispatches appear here." />
          } @else {
            <div class="ui-scroll max-h-[min(36rem,62vh)] overflow-auto">
              <table class="w-full min-w-[820px] text-left text-sm">
                <thead class="sticky top-0 z-10 bg-surface">
                  <tr class="border-b border-line-soft">
                    <th scope="col" class="th-muted px-4 py-2.5">Vehicle / Circle</th>
                    <th scope="col" class="th-muted px-3 py-2.5">Breakdown Reason</th>
                    <th scope="col" class="th-muted px-3 py-2.5">Contractor</th>
                    <th scope="col" class="th-muted px-3 py-2.5">Alternate Dispatch</th>
                    <th scope="col" class="th-muted px-3 py-2.5">Status</th>
                    <th scope="col" class="th-muted px-3 py-2.5">Reported</th>
                    <th scope="col" class="th-muted px-3 py-2.5"></th>
                  </tr>
                </thead>
                <tbody>
                  @for (b of bdState().rows; track b.id) {
                    <tr class="border-b border-line-soft align-top">
                      <td class="px-4 py-3 font-medium text-ink">
                        {{ b.regNo }}
                        <p class="text-xs font-normal text-ink-muted">{{ b.circle || '—' }}</p>
                      </td>
                      <td class="px-3 py-3 text-ink-2">
                        {{ b.reason }}
                        @if (b.location) { <p class="text-xs text-ink-muted">{{ b.location }}</p> }
                      </td>
                      <td class="px-3 py-3 text-ink-2">
                        {{ b.contractorName || 'Not assigned' }}
                        @if (b.contractorPhone) { <p class="text-xs text-ink-muted">{{ b.contractorPhone }}</p> }
                      </td>
                      <td class="px-3 py-3 text-ink-2">
                        {{ b.alternateRegNo || 'Pending' }}
                        @if (b.alternateDriverName) { <p class="text-xs text-ink-muted">{{ b.alternateDriverName }} {{ b.alternateDriverPhone ? '· ' + b.alternateDriverPhone : '' }}</p> }
                      </td>
                      <td class="px-3 py-3"><ui-badge [tone]="bdTone[b.status]">{{ bdLabel[b.status] }}</ui-badge></td>
                      <td class="px-3 py-3 text-xs text-ink-muted">{{ fmt(b.reportedAt) }}</td>
                      <td class="px-3 py-3 text-right">
                        @if (canWriteOps() && b.status !== 'completed') {
                          <button type="button" class="btn btn-secondary !h-8 !px-2.5" (click)="openUpdateBreakdown(b)">Update</button>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
          </inc-state>
        </section>
      }
    </div>

    @if (removing(); as c) {
      <dop-text-dialog [title]="'Delete ' + c.name + '?'" [withText]="false" action="Delete contact" busyLabel="Deleting" cancelLabel="Keep contact" [busy]="removeBusy()"
        [hint]="c.name + ' (' + roleLabel[c.role] + ', ' + c.circle + ') will be removed from the contacts directory. This cannot be undone.'"
        (submit)="removeContact(c)" (cancel)="removeBusy() || removing.set(null)" />
    }

    <ui-drawer [(open)]="contactDrawerOpen" [title]="editingContactId() ? 'Edit contact' : 'Add contact'" width="460px">
      <form class="space-y-4" (ngSubmit)="saveContact()">
        <div>
          <span class="label">Role</span>
          <ui-select [options]="roleOptions" [(value)]="cRole" label="Role" />
        </div>
        <div>
          <label class="label" for="c-name">Name</label>
          <input id="c-name" class="input" name="cName" [ngModel]="cName()" (ngModelChange)="cName.set($event)" required maxlength="120" />
        </div>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label class="label" for="c-phone">Phone</label>
            <input id="c-phone" class="input" name="cPhone" [ngModel]="cPhone()" (ngModelChange)="cPhone.set($event)" placeholder="+91 98100 00000" />
          </div>
          <div>
            <label class="label" for="c-email">Email</label>
            <input id="c-email" class="input" type="email" name="cEmail" [ngModel]="cEmail()" (ngModelChange)="cEmail.set($event)" placeholder="desk@example.com" />
          </div>
        </div>
        <div>
          <label class="label" for="c-circle">Circle / Zone</label>
          <input id="c-circle" class="input" name="cCircle" [ngModel]="cCircle()" (ngModelChange)="cCircle.set($event)" placeholder="Delhi or National (for vendor)" required />
        </div>
        <div>
          <label class="label" for="c-detail">Assigned routes / Notes</label>
          <input id="c-detail" class="input" name="cDetail" [ngModel]="cDetail()" (ngModelChange)="cDetail.set($event)" placeholder="Contracted routes or support desk scope" />
        </div>
        @if (formError()) { <p class="text-sm text-bad" role="alert">{{ formError() }}</p> }
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-ghost" (click)="contactDrawerOpen.set(false)">Cancel</button>
          <button type="submit" class="btn btn-primary" [disabled]="saving()">Save contact</button>
        </div>
      </form>
    </ui-drawer>

    <ui-drawer [(open)]="bdDrawerOpen" [title]="editingBdId() ? 'Update alternate dispatch' : 'Report breakdown & alternate dispatch'" width="500px">
      <form class="space-y-4" (ngSubmit)="saveBreakdown()">
        @if (!editingBdId()) {
          <div>
            <span class="label">Vehicle</span>
            <ui-select [options]="vehicleOptions()" [(value)]="bVehicleId" placeholder="Select breakdown vehicle" label="Vehicle" />
          </div>
          <div>
            <label class="label" for="b-reason">Breakdown reason</label>
            <input id="b-reason" class="input" name="bReason" [ngModel]="bReason()" (ngModelChange)="bReason.set($event)" placeholder="Engine failure, tyre burst, battery issue" required />
          </div>
        } @else {
          <div>
            <span class="label">Status</span>
            <ui-select [options]="bdStatusEditOptions" [(value)]="bStatus" label="Status" />
          </div>
        }
        <div>
          <label class="label" for="b-loc">Location</label>
          <input id="b-loc" class="input" name="bLoc" [ngModel]="bLocation()" (ngModelChange)="bLocation.set($event)" placeholder="Highway / nearest hub" />
        </div>
        <div>
          <span class="label">Contractor</span>
          <ui-select [options]="contractorOptions()" [(value)]="bContractorId" placeholder="Select contractor (optional)" label="Contractor" />
        </div>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label class="label" for="b-cname">Contractor name</label>
            <input id="b-cname" class="input" name="bCName" [ngModel]="bContractorName()" (ngModelChange)="bContractorName.set($event)" />
          </div>
          <div>
            <label class="label" for="b-cphone">Contractor phone</label>
            <input id="b-cphone" class="input" name="bCPhone" [ngModel]="bContractorPhone()" (ngModelChange)="bContractorPhone.set($event)" />
          </div>
        </div>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label class="label" for="b-altreg">Alternate vehicle</label>
            <input id="b-altreg" class="input" name="bAltReg" [ngModel]="bAltRegNo()" (ngModelChange)="bAltRegNo.set($event)" placeholder="DL1PC9999" />
          </div>
          <div>
            <label class="label" for="b-altdrv">Alternate driver</label>
            <input id="b-altdrv" class="input" name="bAltDrv" [ngModel]="bAltDriverName()" (ngModelChange)="bAltDriverName.set($event)" />
          </div>
          <div>
            <label class="label" for="b-altph">Driver phone</label>
            <input id="b-altph" class="input" name="bAltPh" [ngModel]="bAltDriverPhone()" (ngModelChange)="bAltDriverPhone.set($event)" />
          </div>
        </div>
        @if (editingBdId()) {
          <div>
            <label class="label" for="b-note">Dispatch note</label>
            <input id="b-note" class="input" name="bNote" [ngModel]="bNote()" (ngModelChange)="bNote.set($event)" placeholder="Replacement dispatched from hub" />
          </div>
        }
        @if (formError()) { <p class="text-sm text-bad" role="alert">{{ formError() }}</p> }
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-ghost" (click)="bdDrawerOpen.set(false)">Cancel</button>
          <button type="submit" class="btn btn-primary" [disabled]="saving()">Save dispatch</button>
        </div>
      </form>
    </ui-drawer>
  `,
})
export class IncidentContactsPage {
  private readonly feed = inject(DopFeed);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);

  protected readonly canWriteOps = this.auth.canWriteAlerts;
  protected readonly canWriteContacts = computed(() => this.auth.hasPermission('User', 'WRITE'));

  protected readonly icons = { search: Search, phone: Phone, copy: Copy, plus: Plus, edit: Pencil, trash: Trash2, truck: Truck };
  protected readonly roleLabel = ROLE_LABEL;
  protected readonly roleTone = ROLE_TONE;
  protected readonly bdLabel = BD_LABEL;
  protected readonly bdTone = BD_TONE;
  protected readonly fmt = fmtTime;
  protected readonly pageSize = PAGE_SIZE;

  protected readonly section = signal<string>('directory');
  protected readonly role = signal<string>('all');
  protected readonly search = signal('');
  protected readonly page = signal(1);
  protected readonly reload = signal(0);
  /** MMS / contractor look-ups load once and again only when a contact of those roles changes (not on every list reload). */
  protected readonly lookupReload = signal(0);

  protected readonly bdStatus = signal<string>('all');
  protected readonly bdSearch = signal('');
  protected readonly bdReload = signal(0);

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

  private lastBd: { rows: BreakdownDispatch[]; total: number } | null = null;
  protected readonly bdLoad = toSignal(
    combineLatest([
      toObservable(this.bdStatus),
      toObservable(this.bdSearch).pipe(debounceTime(250), distinctUntilChanged(), startWith('')),
      toObservable(this.bdReload),
    ]).pipe(
      switchMap(([status, q]) =>
        loadable(this.feed.breakdowns({ status, q }), this.lastBd).pipe(
          map(l => {
            if (l.status === 'ready') this.lastBd = l.data;
            return l;
          })
        )
      )
    ),
    { initialValue: { status: 'loading', data: null, error: '' } as Loadable<{ rows: BreakdownDispatch[]; total: number }> }
  );
  protected readonly bdState = computed(() => this.bdLoad().data ?? { rows: [] as BreakdownDispatch[], total: 0 });

  /** The MMS and contractor look-ups failed: shown as a banner with Retry instead of silently acting as if there were none. */
  protected readonly lookupError = signal('');
  private lookupFailed(what: string): Observable<DopContact[]> {
    this.lookupError.set(`The ${what} list could not be loaded.`);
    return of([] as DopContact[]);
  }
  private readonly mmsList = toSignal(
    toObservable(this.lookupReload).pipe(
      tap(() => this.lookupError.set('')), // clears once per reload; both look-ups below report their own failure afterwards
      switchMap(() => this.feed.contacts({ page: 0, size: 500, role: 'mms', q: '' }).pipe(map(l => l.rows), catchError(() => this.lookupFailed('MMS in-charge'))))
    ),
    { initialValue: [] as DopContact[] }
  );
  private readonly mmsByCircle = computed(() => new Map(this.mmsList().map(m => [m.circle, m])));
  private readonly contractorList = toSignal(
    toObservable(this.lookupReload).pipe(
      switchMap(() => this.feed.contacts({ page: 0, size: 200, role: 'contractor', q: '' }).pipe(map(l => l.rows), catchError(() => this.lookupFailed('contractor')))),
    ),
    { initialValue: [] as DopContact[] }
  );
  private readonly fleet = toSignal(this.feed.fleetSnapshots$.pipe(take(1), catchError(() => of(null))), { initialValue: null });

  protected readonly sectionItems = computed<SegItem[]>(() => [
    { id: 'directory', label: 'Directory', count: this.state().data?.counts?.all },
    { id: 'breakdowns', label: 'Breakdown & Alternate Dispatch', count: this.bdState().total },
  ]);
  protected readonly roleItems = computed<SegItem[]>(() => {
    const n = this.state().data?.counts;
    return [{ id: 'all', label: 'Everyone', count: n?.all }, ...(Object.keys(ROLE_LABEL) as ContactRole[]).map(r => ({ id: r, label: ROLE_LABEL[r], count: n?.[r] }))];
  });
  protected readonly bdStatusItems: SegItem[] = [
    { id: 'all', label: 'All' },
    { id: 'reported', label: 'Reported' },
    { id: 'contractor-contacted', label: 'Contractor contacted' },
    { id: 'dispatched', label: 'Dispatched' },
    { id: 'completed', label: 'Completed' },
  ];
  protected readonly roleOptions: Opt[] = (Object.keys(ROLE_LABEL) as ContactRole[]).map(r => ({ value: r, label: ROLE_LABEL[r] }));
  protected readonly bdStatusEditOptions: Opt[] = (Object.keys(BD_LABEL) as BreakdownStatus[]).map(s => ({ value: s, label: BD_LABEL[s] }));
  protected readonly vehicleOptions = computed<Opt[]>(() =>
    (this.fleet()?.vehicles ?? []).map(v => ({ value: v.id, label: v.regNo, hint: v.circle }))
  );
  protected readonly contractorOptions = computed<Opt[]>(() => [
    { value: '', label: 'Manual / Select contractor' },
    ...this.contractorList().map(c => ({ value: c.id, label: c.name, hint: c.phone ?? c.circle })),
  ]);

  // Contact drawer state
  protected readonly contactDrawerOpen = signal(false);
  protected readonly editingContactId = signal<string | null>(null);
  protected readonly cRole = signal<string>('contractor');
  protected readonly cName = signal('');
  protected readonly cPhone = signal('');
  protected readonly cEmail = signal('');
  protected readonly cCircle = signal('');
  protected readonly cDetail = signal('');

  // Breakdown drawer state
  protected readonly bdDrawerOpen = signal(false);
  protected readonly editingBdId = signal<string | null>(null);
  protected readonly bVehicleId = signal('');
  protected readonly bReason = signal('');
  protected readonly bLocation = signal('');
  protected readonly bContractorId = signal('');
  protected readonly bContractorName = signal('');
  protected readonly bContractorPhone = signal('');
  protected readonly bAltRegNo = signal('');
  protected readonly bAltDriverName = signal('');
  protected readonly bAltDriverPhone = signal('');
  protected readonly bStatus = signal<string>('contractor-contacted');
  protected readonly bNote = signal('');

  protected readonly saving = signal(false);
  protected readonly formError = signal('');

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

  protected openNewContact(): void {
    this.editingContactId.set(null);
    this.cRole.set('contractor');
    this.cName.set('');
    this.cPhone.set('');
    this.cEmail.set('');
    this.cCircle.set('');
    this.cDetail.set('');
    this.formError.set('');
    this.contactDrawerOpen.set(true);
  }

  protected openEditContact(c: DopContact): void {
    this.editingContactId.set(c.id);
    this.cRole.set(c.role);
    this.cName.set(c.name);
    this.cPhone.set(c.phone ?? '');
    this.cEmail.set(c.email ?? '');
    this.cCircle.set(c.circle);
    this.cDetail.set(c.detail);
    this.formError.set('');
    this.contactDrawerOpen.set(true);
  }

  protected saveContact(): void {
    this.formError.set('');
    const payload = {
      role: this.cRole() as ContactRole,
      name: this.cName().trim(),
      phone: this.cPhone().trim() || undefined,
      email: this.cEmail().trim() || undefined,
      circle: this.cCircle().trim(),
      detail: this.cDetail().trim() || undefined,
    };
    if (!payload.name || (!payload.phone && !payload.email) || !payload.circle) {
      this.formError.set('Name, circle and at least a phone number or email are required.');
      return;
    }
    this.saving.set(true);
    const id = this.editingContactId();
    const req$ = id ? this.feed.updateContact(id, payload) : this.feed.createContact(payload);
    req$.subscribe({
      next: () => {
        this.saving.set(false);
        this.contactDrawerOpen.set(false);
        this.toast.success(id ? 'Contact updated' : 'Contact added');
        this.reload.update(n => n + 1);
        if (id || payload.role === 'mms' || payload.role === 'contractor') this.lookupReload.update(n => n + 1);
      },
      error: (e: unknown) => {
        this.saving.set(false);
        this.formError.set(errText(e) || 'Failed to save contact');
      },
    });
  }

  /** The contact waiting for the person to confirm its deletion (BUG-31). */
  protected readonly removing = signal<DopContact | null>(null);
  protected readonly removeBusy = signal(false);

  protected removeContact(c: DopContact): void {
    if (this.removeBusy() || !this.removing()) return; // only the open confirmation may start a delete, and only once
    this.removeBusy.set(true);
    this.feed.deleteContact(c.id).subscribe({
      next: () => {
        this.removeBusy.set(false);
        this.removing.set(null);
        this.toast.success(`Removed: ${c.name}`);
        this.reload.update(n => n + 1);
        if (c.role === 'mms' || c.role === 'contractor') this.lookupReload.update(n => n + 1);
      },
      error: (e: unknown) => {
        this.removeBusy.set(false);
        this.removing.set(null);
        this.toast.error(errText(e) || 'Could not delete contact');
      },
    });
  }

  protected openNewBreakdown(contractor?: DopContact): void {
    this.editingBdId.set(null);
    this.bVehicleId.set('');
    this.bReason.set('');
    this.bLocation.set('');
    this.bContractorId.set(contractor?.id ?? '');
    this.bContractorName.set(contractor?.name ?? '');
    this.bContractorPhone.set(contractor?.phone ?? '');
    this.bAltRegNo.set('');
    this.bAltDriverName.set('');
    this.bAltDriverPhone.set('');
    this.bNote.set('');
    this.formError.set('');
    this.bdDrawerOpen.set(true);
  }

  protected openBreakdownForContractor(c: DopContact): void {
    this.section.set('breakdowns');
    this.openNewBreakdown(c);
  }

  protected openUpdateBreakdown(b: BreakdownDispatch): void {
    this.editingBdId.set(b.id);
    this.bStatus.set(b.status);
    this.bLocation.set(b.location ?? '');
    this.bContractorId.set(b.contractorId ?? '');
    this.bContractorName.set(b.contractorName ?? '');
    this.bContractorPhone.set(b.contractorPhone ?? '');
    this.bAltRegNo.set(b.alternateRegNo ?? '');
    this.bAltDriverName.set(b.alternateDriverName ?? '');
    this.bAltDriverPhone.set(b.alternateDriverPhone ?? '');
    this.bNote.set('');
    this.formError.set('');
    this.bdDrawerOpen.set(true);
  }

  protected saveBreakdown(): void {
    this.formError.set('');
    const pickedContractor = this.contractorList().find(c => c.id === this.bContractorId());
    const contractorName = this.bContractorName().trim() || pickedContractor?.name || undefined;
    const contractorPhone = this.bContractorPhone().trim() || pickedContractor?.phone || undefined;

    const editId = this.editingBdId();
    if (!editId) {
      const veh = (this.fleet()?.vehicles ?? []).find(v => v.id === this.bVehicleId());
      if (!veh || !this.bReason().trim()) {
        this.formError.set('Vehicle and breakdown reason are required.');
        return;
      }
      this.saving.set(true);
      this.feed.createBreakdown({
        vehicleId: veh.id,
        regNo: veh.regNo,
        circle: veh.circle,
        reason: this.bReason().trim(),
        location: this.bLocation().trim() || undefined,
        contractorId: this.bContractorId() || undefined,
        contractorName,
        contractorPhone,
        alternateRegNo: this.bAltRegNo().trim() || undefined,
        alternateDriverName: this.bAltDriverName().trim() || undefined,
        alternateDriverPhone: this.bAltDriverPhone().trim() || undefined,
      }).subscribe({
        next: () => {
          this.saving.set(false);
          this.bdDrawerOpen.set(false);
          this.toast.success('Breakdown dispatch saved');
          this.bdReload.update(n => n + 1);
        },
        error: (e: unknown) => {
          this.saving.set(false);
          this.formError.set(errText(e) || 'Failed to save breakdown dispatch');
        },
      });
      return;
    }

    this.saving.set(true);
    this.feed.updateBreakdown(editId, {
      status: this.bStatus() as BreakdownStatus,
      location: this.bLocation().trim() || undefined,
      contractorId: this.bContractorId() || undefined,
      contractorName,
      contractorPhone,
      alternateRegNo: this.bAltRegNo().trim() || undefined,
      alternateDriverName: this.bAltDriverName().trim() || undefined,
      alternateDriverPhone: this.bAltDriverPhone().trim() || undefined,
      note: this.bNote().trim() || undefined,
    }).subscribe({
      next: () => {
        this.saving.set(false);
        this.bdDrawerOpen.set(false);
        this.toast.success('Dispatch updated');
        this.bdReload.update(n => n + 1);
      },
      error: (e: unknown) => {
        this.saving.set(false);
        this.formError.set(errText(e) || 'Failed to update dispatch');
      },
    });
  }
}
