import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../../../core/auth.service';
import { DopFeed } from '../../../../data/dop-feed';
import { incidentTimers, levelName, policyFor, solveWindowText } from '../../../../data/dop-incident-rules';
import { DopIncident, INCIDENT_LABEL, IncidentActionKind } from '../../../../data/dop.models';
import { BadgeComponent, TONE_SOLID, ToastService } from '../../../../ui';
import { ACTION_LABEL, fmtTime, leftText, levelTone, nextLevelText, solveBarTone, sourceText, spanText, statusOf } from './incident-ui';
import { errText } from '../../../../data/dop-format';

type Mode = 'call' | 'note' | 'escalate' | 'vendor' | 'resolve';
type ActKind = Exclude<IncidentActionKind, 'opened'>;

const MODE: Record<Mode, { title: string; hint: string; button: string; toast: string; required: boolean }> = {
  call: { title: 'Log a call with the driver', hint: 'What did the driver say, or why could you not reach him?', button: 'Save call', toast: 'Call saved', required: true },
  note: { title: 'Add a note', hint: 'Anything the next person should know.', button: 'Save note', toast: 'Note saved', required: true },
  escalate: { title: 'Escalate', hint: 'Why is it being escalated? (optional)', button: 'Escalate', toast: 'Escalated', required: false },
  vendor: { title: 'Raise a vendor ticket', hint: 'What should the vendor look at? (optional)', button: 'Raise ticket', toast: 'Vendor ticket raised', required: false },
  resolve: { title: 'Resolve this incident', hint: 'What was done, and how was it solved? This is saved in the register.', button: 'Resolve', toast: 'Resolved', required: true },
};

/** Body of the incident drawer: facts, escalation ladder, timers, action buttons and the timeline. */
@Component({
  selector: 'inc-detail',
  standalone: true,
  imports: [FormsModule, BadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let i = incident();
    @let t = timers();
    @let st = status();
    <div class="space-y-5">
      <div class="flex flex-wrap items-center gap-2">
        <ui-badge [tone]="st.tone">{{ st.text }}</ui-badge>
        <ui-badge [tone]="levelTone(t.level)">Level {{ t.level }}: {{ t.levelLabel }}</ui-badge>
        <ui-badge tone="neutral" [dot]="false">{{ label[i.type] }}</ui-badge>
        <ui-badge [tone]="i.severity === 'critical' ? 'bad' : 'warn'">{{ i.severity === 'critical' ? 'Critical' : 'Warning' }}</ui-badge>
      </div>
      <p class="text-sm text-ink-2">{{ i.detail }}</p>

      @if (t.needsVendor) { <p class="rounded-lg bg-bad-wash px-3 py-2 text-sm text-bad" role="status">No vendor ticket yet. Raise one with the vendor.</p> }
      @if (t.kpiBreach) { <p class="rounded-lg bg-bad-wash px-3 py-2 text-sm text-bad" role="status">Pending for more than 60 minutes: the control-room target is breached.</p> }

      <dl class="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-sm">
        <dt class="text-ink-muted">Vehicle</dt><dd class="font-medium text-ink">{{ i.regNo }}</dd>
        <dt class="text-ink-muted">Route</dt><dd>{{ i.routeName }}</dd>
        <dt class="text-ink-muted">Driver</dt>
        <dd>{{ i.driverName }}@if (i.driverPhone) { <a class="ml-2 text-info underline" [href]="'tel:' + phoneDigits()">{{ i.driverPhone }}</a> }</dd>
        <dt class="text-ink-muted">Opened</dt><dd>{{ fmt(i.openedAt) }} <span class="text-ink-muted">({{ sourceText(i) }})</span></dd>
        <dt class="text-ink-muted">Acknowledged</dt>
        <dd>{{ i.acknowledgedAt ? fmt(i.acknowledgedAt) : 'Not yet' }}</dd>
        @if (i.vendorTicket) { <dt class="text-ink-muted">Vendor ticket</dt><dd>{{ i.vendorTicket }}</dd> }
        @if (i.resolvedAt) { <dt class="text-ink-muted">Resolved</dt><dd>{{ fmt(i.resolvedAt) }} in {{ span(i.openedAt, i.resolvedAt) }}</dd> }
        @if (i.resolution) { <dt class="text-ink-muted">Resolution</dt><dd>{{ i.resolution }}</dd> }
      </dl>

      <section aria-label="Escalation">
        <h3 class="mb-2 text-sm font-semibold text-ink">Escalation</h3>
        <ol class="grid grid-cols-3 gap-2">
          @for (s of ladder(); track s.level) {
            <li class="rounded-lg border px-3 py-2 text-sm" [class]="s.state === 'now' ? 'border-ink bg-surface' : s.state === 'done' ? 'border-line-soft bg-line-soft text-ink-2' : 'border-line text-ink-muted'">
              <p class="text-xs">Level {{ s.level }}<span class="sr-only">, {{ s.state === 'now' ? 'current' : s.state === 'done' ? 'passed' : 'next' }}</span></p>
              <p class="font-medium" [class.text-ink]="s.state === 'now'">{{ s.label }}</p>
              <p class="text-xs">{{ s.when }}</p>
            </li>
          }
        </ol>
        <p class="mt-2 text-sm text-ink-2">First response: {{ firstResponse() }}.</p>
      </section>

      @if (!t.closed) {
        <section aria-label="Timers" class="space-y-2 text-sm">
          <h3 class="text-sm font-semibold text-ink">Timers</h3>
          <p>
            @if (t.ackLeftMs !== null) { Acknowledge: <strong [class.text-bad]="t.ackLeftMs < 0">{{ leftText(t.ackLeftMs) }}</strong> } @else { Acknowledged }
            <span class="text-ink-muted"> · {{ nextLevel() }}</span>
          </p>
          <div>
            <div class="mb-1 flex justify-between text-xs text-ink-muted"><span>Solving time {{ solveWindow() }}</span><span>{{ solveText() }}</span></div>
            <div class="h-2 overflow-hidden rounded-full bg-line-soft" role="progressbar" aria-label="Share of the solving time used" [attr.aria-valuenow]="t.usedPct" aria-valuemin="0" aria-valuemax="100">
              <div class="h-full rounded-full" [class]="bar()" [style.width.%]="t.usedPct"></div>
            </div>
          </div>
        </section>

        @if (canWrite()) {
          <section aria-label="Actions" class="space-y-3">
            <h3 class="text-sm font-semibold text-ink">Actions</h3>
            <div class="flex flex-wrap gap-2">
              @if (i.acknowledgedAt === null) { <button type="button" class="btn btn-primary" [disabled]="busy()" (click)="act('acknowledge', '', 'Acknowledged')">Acknowledge</button> }
              <button type="button" class="btn btn-secondary" [disabled]="busy()" (click)="open('call')">Log call</button>
              <button type="button" class="btn btn-secondary" [disabled]="busy()" (click)="open('note')">Add note</button>
              @if (t.level < 3) { <button type="button" class="btn btn-secondary" [disabled]="busy()" (click)="open('escalate')">Escalate</button> }
              @if (isDevice() && !i.vendorTicket) { <button type="button" class="btn btn-secondary" [disabled]="busy()" (click)="open('vendor')">Raise vendor ticket</button> }
              <button type="button" class="btn btn-secondary" [disabled]="busy()" (click)="open('resolve')">Resolve</button>
            </div>

            @if (mode(); as m) {
              <form class="space-y-3 rounded-lg border border-line bg-canvas p-4" (ngSubmit)="submit()">
                <p class="text-sm font-semibold text-ink">{{ m === 'escalate' ? 'Escalate to ' + nextName() : cfg[m].title }}</p>
                @if (m === 'call') {
                  <fieldset class="flex flex-wrap gap-4 text-sm">
                    <legend class="sr-only">Result of the call</legend>
                    <label class="flex items-center gap-2"><input type="radio" name="reached" [value]="true" [ngModel]="reached()" (ngModelChange)="reached.set($event)" /> Driver reached</label>
                    <label class="flex items-center gap-2"><input type="radio" name="reached" [value]="false" [ngModel]="reached()" (ngModelChange)="reached.set($event)" /> Driver not reached</label>
                  </fieldset>
                }
                <div>
                  <label class="label" for="inc-act-text">{{ m === 'call' ? (reached() ? 'What the driver said' : 'Reason (no answer, phone off, out of coverage)') : cfg[m].hint }}</label>
                  <textarea id="inc-act-text" class="input min-h-[5rem]" rows="3" maxlength="400" name="text" [ngModel]="text()" (ngModelChange)="text.set($event)"></textarea>
                </div>
                @if (error()) { <p class="text-sm text-bad" role="alert">{{ error() }}</p> }
                <div class="flex justify-end gap-2">
                  <button type="button" class="btn btn-ghost" (click)="mode.set(null)">Cancel</button>
                  <button type="submit" class="btn btn-primary" [disabled]="!canSubmit()">{{ cfg[m].button }}</button>
                </div>
              </form>
            }
            @if (!mode() && error()) { <p class="text-sm text-bad" role="alert">{{ error() }}</p> }
          </section>
        }
      }

      <section aria-label="Timeline">
        <h3 class="mb-3 text-sm font-semibold text-ink">Timeline</h3>
        <ol class="relative space-y-4 border-l border-line pl-5">
          @for (a of i.actions; track $index) {
            <li class="relative">
              <span class="absolute -left-[26px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-surface" [class]="a.kind === 'resolve' ? 'bg-good' : a.kind === 'escalate' ? 'bg-warn' : 'bg-ink-muted'" aria-hidden="true"></span>
              <p class="text-sm font-medium text-ink">{{ actionLabel[a.kind] }} <span class="font-normal text-ink-muted">· {{ a.by }} · {{ fmt(a.at) }}</span></p>
              @if (a.text) { <p class="mt-0.5 text-sm text-ink-2">{{ a.text }}</p> }
            </li>
          }
        </ol>
      </section>
    </div>
  `,
})
export class IncidentDetailComponent {
  private readonly feed = inject(DopFeed);
  private readonly toast = inject(ToastService);
  protected readonly canWrite = inject(AuthService).canWriteAlerts;

  readonly incident = input.required<DopIncident>();
  readonly now = input.required<number>();
  /** The updated incident, after any action. */
  readonly changed = output<DopIncident>();

  protected readonly label = INCIDENT_LABEL;
  protected readonly actionLabel = ACTION_LABEL;
  protected readonly cfg = MODE;
  protected readonly fmt = fmtTime;
  protected readonly span = spanText;
  protected readonly leftText = leftText;
  protected readonly levelTone = levelTone;
  protected readonly sourceText = sourceText;

  protected readonly mode = signal<Mode | null>(null);
  protected readonly text = signal('');
  protected readonly reached = signal(true);
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  protected readonly timers = computed(() => incidentTimers(this.incident(), this.now()));
  protected readonly status = computed(() => statusOf(this.incident()));
  protected readonly nextLevel = computed(() => nextLevelText(this.timers()));
  protected readonly solveWindow = computed(() => solveWindowText(this.incident().type, this.incident().resolveMin));
  protected readonly solveText = computed(() => {
    const t = this.timers();
    return t.pastResolveDeadline ? `${leftText(-Math.abs(t.resolveLeftMs)).replace(' late', '')} past the target` : leftText(t.resolveLeftMs);
  });
  protected readonly bar = computed(() => TONE_SOLID[solveBarTone(this.timers())]);
  protected readonly firstResponse = computed(() => policyFor(this.incident().type).firstResponse);
  protected readonly phoneDigits = computed(() => (this.incident().driverPhone ?? '').replace(/\s+/g, ''));
  protected readonly nextName = computed(() => levelName(this.incident().type, Math.min(3, this.timers().level + 1) as 1 | 2 | 3));
  protected readonly ladder = computed(() => {
    const i = this.incident();
    const t = this.timers();
    const p = policyFor(i.type);
    const l2Min = i.l2AfterMin ?? p.l2AfterMin;
    const l3Min = i.l3AfterMin ?? p.l3AfterMin;
    const from = (min: number): string => (min === 0 ? 'at once' : min >= 120 ? `from ${min / 60} h` : `from ${min} min`);
    return [
      { level: 1, label: p.names[0], when: 'first response' },
      { level: 2, label: p.names[1], when: from(l2Min) },
      { level: 3, label: p.names[2], when: from(l3Min) },
    ].map(s => ({ ...s, state: s.level < t.level ? 'done' : s.level === t.level ? 'now' : 'next' }));
  });
  protected readonly canSubmit = computed(() => {
    const m = this.mode();
    if (!m || this.busy()) return false;
    return !MODE[m].required || this.text().trim().length >= 3;
  });

  protected isDevice(): boolean {
    return ['DEVICE_FAULT', 'POWER_CUT', 'TAMPER'].includes(this.incident().type);
  }

  protected open(m: Mode): void {
    this.mode.set(m);
    this.text.set('');
    this.reached.set(true);
    this.error.set('');
  }

  protected submit(): void {
    const m = this.mode();
    if (!m || !this.canSubmit()) return;
    let text = this.text().trim();
    if (m === 'call') text = `${this.reached() ? 'Driver reached' : 'Driver not reached'}: ${text}`;
    this.act(m, text, MODE[m].toast);
  }

  protected act(kind: ActKind, text: string, done: string): void {
    const i = this.incident();
    this.busy.set(true);
    this.error.set('');
    this.feed.incidentAction(i.id, kind, text).subscribe({
      next: updated => {
        this.busy.set(false);
        this.mode.set(null);
        this.toast.success(`${done}: ${i.code}`);
        this.changed.emit(updated);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.error.set(`${i.code} was not updated. ${errText(e) ? errText(e) : 'Nothing was changed; try again.'}`);
      },
    });
  }
}
