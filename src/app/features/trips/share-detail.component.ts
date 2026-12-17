import { DatePipe, DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, model, output, signal } from '@angular/core';
import { LucideAngularModule, Check } from 'lucide-angular';
import { AuthService } from '../../core/auth.service';
import { DopFeed } from '../../data/dop-feed';
import { ShareActionKind, ShareRequest, ShareStatus } from '../../data/available.models';
import { BadgeComponent, DrawerComponent, Tone, ToastService } from '../../ui';
import { errText } from '../../data/dop-format';

export const SHARE_TEXT: Record<ShareStatus, string> = { requested: 'Requested', approved: 'Approved', booked: 'Booked', rejected: 'Rejected' };
export const SHARE_TONE: Record<ShareStatus, Tone> = { requested: 'warn', approved: 'info', booked: 'good', rejected: 'bad' };

const ACTION: Record<ShareActionKind, { title: string; hint: string; button: string; done: string; required: boolean }> = {
  approve: { title: 'Approve this request', hint: 'The load is held on the vehicle until it is booked or rejected.', button: 'Approve', done: 'Approved', required: false },
  book: { title: 'Mark as booked', hint: 'The customer and the vehicle are confirmed for this leg.', button: 'Mark booked', done: 'Marked booked', required: false },
  reject: { title: 'Reject this request', hint: 'Give the reason. It is kept in the history.', button: 'Reject request', done: 'Rejected', required: true },
  note: { title: 'Add a note', hint: 'Kept in the history of the request.', button: 'Add note', done: 'Note added', required: true },
};

/** Drawer with one share request: progress, details, history and the actions (approve, book, reject, note). */
@Component({
  selector: 'app-share-detail',
  standalone: true,
  imports: [DatePipe, DecimalPipe, LucideAngularModule, BadgeComponent, DrawerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-drawer [(open)]="open" [title]="request() ? request()!.code + ' · ' + request()!.regNo : ''" width="520px">
      @if (request(); as r) {
        <div class="space-y-6">
          <section aria-label="Status">
            <div class="flex items-center gap-2">
              <ui-badge [tone]="tone[r.status]">{{ text[r.status] }}</ui-badge>
              <span class="text-sm text-ink-muted">{{ r.customer }}</span>
            </div>
            @if (r.status !== 'rejected') {
              <ol class="mt-3 flex gap-2" aria-label="Request progress">
                @for (s of flow; track s; let i = $index) {
                  <li class="flex flex-1 items-center gap-2 rounded-lg border px-2.5 py-2 text-sm" [class]="stepClass(r, i)">
                    <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-current text-xs">
                      @if (step(r, i) === 'done') { <lucide-icon [img]="check" class="h-3 w-3"></lucide-icon> } @else { {{ i + 1 }} }
                    </span>
                    <span class="font-medium">{{ s }}</span>
                    <span class="sr-only">{{ step(r, i) === 'done' ? 'done' : step(r, i) === 'now' ? 'current step' : 'not yet' }}</span>
                  </li>
                }
              </ol>
            } @else {
              <p class="mt-3 rounded-lg bg-bad-wash px-3 py-2 text-sm text-bad">This request was rejected.</p>
            }
          </section>

          @if (pending(); as a) {
            <form class="space-y-3 rounded-xl border border-line bg-canvas p-4" (submit)="submit($event, r)">
              <h3 class="text-sm font-semibold text-ink">{{ info[a].title }}</h3>
              <p class="text-sm text-ink-muted">{{ info[a].hint }}</p>
              <div>
                <label class="label" for="sh-note">{{ info[a].required ? 'Note' : 'Note (optional)' }}</label>
                <textarea class="input !h-auto py-2" id="sh-note" rows="3" [value]="note()" (input)="note.set($any($event.target).value)" [attr.aria-required]="info[a].required"></textarea>
              </div>
              <div class="flex justify-end gap-2">
                <button type="button" class="btn btn-secondary" [disabled]="busy()" (click)="pending.set(null)">Cancel</button>
                <button type="submit" class="btn" [class]="a === 'reject' ? 'btn-danger' : 'btn-primary'" [disabled]="busy() || (info[a].required && !note().trim())">
                  {{ busy() ? 'Saving…' : info[a].button }}
                </button>
              </div>
            </form>
          } @else {
            <div class="flex flex-wrap gap-2">
              @if (canWrite() && r.status === 'requested') { <button type="button" class="btn btn-primary" (click)="ask('approve')">Approve</button> }
              @if (canWrite() && r.status === 'approved') { <button type="button" class="btn btn-primary" (click)="ask('book')">Mark booked</button> }
              @if (canWrite() && (r.status === 'requested' || r.status === 'approved')) { <button type="button" class="btn btn-secondary" (click)="ask('reject')">Reject</button> }
              <!-- the server accepts only approve, reject and book, so a note-only action exists in demo mode only -->
              @if (canWrite() && isDemo()) { <button type="button" class="btn btn-secondary" (click)="ask('note')">Add note</button> }
            </div>
          }

          <section aria-label="Request">
            <h3 class="mb-2 text-sm font-semibold text-ink">Request</h3>
            <dl class="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-2 text-sm">
              <dt class="text-ink-muted">Vehicle</dt><dd>{{ r.regNo }}<div class="text-xs text-ink-muted">{{ r.routeName }}: {{ r.from }} → {{ r.to }}</div></dd>
              <dt class="text-ink-muted">Customer</dt><dd>{{ r.customer }}</dd>
              <dt class="text-ink-muted">Contact</dt><dd>{{ r.contactPerson }}<div class="text-xs text-ink-muted">{{ r.phone }}</div></dd>
              <dt class="text-ink-muted">Load</dt><dd>{{ r.loadKg | number }} kg</dd>
              <dt class="text-ink-muted">Pick-up</dt><dd>{{ r.pickup }}</dd>
              <dt class="text-ink-muted">Drop</dt><dd>{{ r.drop }}</dd>
              <dt class="text-ink-muted">Needed by</dt><dd>{{ r.needBy | date: 'd MMM yyyy, HH:mm' }}</dd>
              @if (r.note) { <dt class="text-ink-muted">Note</dt><dd>{{ r.note }}</dd> }
            </dl>
          </section>

          <section aria-label="History">
            <h3 class="mb-2 text-sm font-semibold text-ink">History</h3>
            <ol class="space-y-3 border-l border-line pl-4">
              @for (h of r.history; track $index) {
                <li class="relative text-sm">
                  <span class="absolute -left-[1.3rem] top-1.5 h-2 w-2 rounded-full bg-ink-muted" aria-hidden="true"></span>
                  <div class="flex justify-between gap-2"><strong class="font-medium text-ink">{{ h.by }}</strong><span class="text-xs text-ink-muted">{{ h.at | date: 'd MMM, HH:mm' }}</span></div>
                  <p class="text-ink-2">{{ h.text }}</p>
                </li>
              }
            </ol>
          </section>
        </div>
      }
    </ui-drawer>
  `,
})
export class ShareDetailComponent {
  private readonly auth = inject(AuthService);
  protected readonly canWrite = computed(() => this.auth.hasPermission('Fleet', 'WRITE'));
  protected readonly isDemo = this.auth.isDemoSession;
  private readonly feed = inject(DopFeed);
  private readonly toast = inject(ToastService);

  readonly request = input<ShareRequest | null>(null);
  readonly open = model(false);
  /** Emits the updated request after an action. */
  readonly changed = output<ShareRequest>();

  protected readonly text = SHARE_TEXT;
  protected readonly tone = SHARE_TONE;
  protected readonly info = ACTION;
  protected readonly check = Check;
  protected readonly flow = ['Requested', 'Approved', 'Booked'];
  protected readonly pending = signal<ShareActionKind | null>(null);
  protected readonly note = signal('');
  protected readonly busy = signal(false);

  constructor() {
    // reset for each request and each time the drawer closes (reopening the same request must not keep the inline form)
    effect(() => {
      this.request()?.id;
      if (this.open()) return;
      this.pending.set(null);
      this.note.set('');
    });
  }

  protected step(r: ShareRequest, i: number): 'done' | 'now' | 'todo' {
    const at = r.status === 'requested' ? 0 : r.status === 'approved' ? 1 : 2;
    return r.status === 'booked' || i < at ? 'done' : i === at ? 'now' : 'todo';
  }
  protected stepClass(r: ShareRequest, i: number): string {
    const s = this.step(r, i);
    return s === 'done' ? 'border-good/30 bg-good-wash text-good' : s === 'now' ? 'border-red/40 bg-red-wash text-red' : 'border-line text-ink-muted';
  }

  protected ask(k: ShareActionKind): void {
    this.note.set('');
    this.pending.set(k);
  }

  protected submit(ev: Event, r: ShareRequest): void {
    ev.preventDefault();
    const kind = this.pending();
    if (!kind || this.busy() || (ACTION[kind].required && !this.note().trim())) return;
    this.busy.set(true);
    this.feed.shareRequestAction(r.id, kind, this.note().trim()).subscribe({
      next: updated => {
        this.busy.set(false);
        this.pending.set(null);
        this.toast.success(ACTION[kind].done);
        this.changed.emit(updated);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.toast.error(`The change was not saved. Nothing was changed; try again.${errText(e) ? ' ' + errText(e) : ''}`);
      },
    });
  }
}
