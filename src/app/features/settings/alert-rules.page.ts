import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { catchError, forkJoin, of } from 'rxjs';
import { LucideAngularModule, Plus, Trash2 } from 'lucide-angular';
import { DopFeed } from '../../data/dop-feed';
import { DEFAULT_SETTINGS, DopSettings, SETTING_LIMITS } from '../../data/dop-settings';
import { ALERT_LABEL, AlertType } from '../../data/dop.models';
import { DELIVERY_LEVELS, DeliveryChannels, DeliveryLevel, DeliveryRules, EscalationRule, Recipient } from '../../data/settings.models';
import { CardComponent, EmptyStateComponent, ToastService } from '../../ui';
import { NumFieldComponent } from './num-field.component';
import { UnsavedBarComponent } from './unsaved-bar.component';
import { errText } from '../../data/dop-format';

interface FieldDef { key: keyof DopSettings; label: string; help: string; step?: number }
interface GroupDef { title: string; blurb: string; fields: FieldDef[] }

const GROUPS: GroupDef[] = [
  {
    title: 'Driving behaviour',
    blurb: 'When a moving vehicle raises an alert.',
    fields: [
      { key: 'speedLimitKmph', label: 'Speed limit', help: 'Over this speed raises an over-speed alert.' },
      { key: 'maxContinuousDrivingMin', label: 'Continuous driving limit', help: 'Driving without a break for this long raises an alert.' },
      { key: 'nightStartHour', label: 'Night driving starts', help: 'Hour of the day, 0 to 23 (22 means 10 pm).' },
      { key: 'nightEndHour', label: 'Night driving ends', help: 'Hour of the day, 0 to 23 (6 means 6 am).' },
    ],
  },
  {
    title: 'Stops and route',
    blurb: 'When a halt or a detour raises an alert.',
    fields: [
      { key: 'stoppageMin', label: 'Stoppage', help: 'A halt away from a stop for this long raises an alert.' },
      { key: 'deviationKm', label: 'Route deviation', help: 'Distance from the planned route that raises an alert.', step: 0.5 },
    ],
  },
  {
    title: 'Timetable',
    blurb: 'How a trip is judged against its timetable.',
    fields: [
      { key: 'onTimeGraceMin', label: 'On-time grace', help: 'Within this many minutes of the timetable is on time.' },
      { key: 'lateMin', label: 'Late after', help: 'This many minutes behind the timetable counts as late.' },
    ],
  },
  {
    title: 'Device',
    blurb: 'When a silent device raises an alert.',
    fields: [{ key: 'offlineMin', label: 'Offline after', help: 'A device silent for this long raises an offline alert.' }],
  },
];

const CHANNELS: { key: keyof DeliveryChannels; label: string }[] = [
  { key: 'sms', label: 'SMS' },
  { key: 'whatsapp', label: 'WhatsApp (optional)' },
  { key: 'email', label: 'Email' },
];

const MOBILE = /^\+?[0-9 ]{10,14}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

@Component({
  selector: 'app-alert-rules-page',
  standalone: true,
  imports: [CardComponent, EmptyStateComponent, NumFieldComponent, UnsavedBarComponent, LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      @if (loading()) {
        <p class="text-sm text-ink-muted" role="status">Loading the rules…</p>
      } @else if (failed()) {
        <ui-empty title="The rules could not be loaded" text="Check your connection and reload the page. Nothing was changed." />
      } @else {
        <div class="grid gap-4 lg:grid-cols-2">
          @for (g of groups; track g.title) {
            <ui-card [title]="g.title" [subtitle]="g.blurb">
              <div class="grid gap-4 sm:grid-cols-2">
                @for (f of g.fields; track f.key) {
                  <app-num-field [label]="f.label" [unit]="unit(f.key)" [help]="f.help" [value]="rules()[f.key]"
                    [min]="lim(f.key).min" [max]="lim(f.key).max" [step]="f.step ?? 1" [error]="errors()[f.key] ?? ''"
                    (changed)="setRule(f.key, $event)" />
                }
              </div>
            </ui-card>
          }
        </div>
        @if (rules().nightStartHour === rules().nightEndHour) {
          <p class="text-xs text-ink-muted">Night driving starts and ends at the same hour, so no hours are restricted.</p>
        }

        @if (escalation().length) {
          <ui-card title="Escalation levels" subtitle="An alert nobody acknowledges moves up a level at these times. Users with the role of a level get it as a pop-up and in the bell from then on. Set up for your organisation by Cognecto; read only here.">
            <div class="overflow-x-auto">
              <table class="w-full text-sm">
                <thead>
                  <tr class="text-left text-xs uppercase tracking-wide text-ink-muted">
                    <th scope="col" class="py-2 pr-4 font-medium">Alert</th>
                    <th scope="col" class="py-2 pr-4 font-medium">Level</th>
                    <th scope="col" class="py-2 pr-4 font-medium">Moves up after</th>
                    <th scope="col" class="py-2 font-medium">Who gets it</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of escalation(); track r.id) {
                    <tr class="border-t border-line-soft">
                      <td class="py-2 pr-4 text-ink">{{ typeLabel(r.alertType) }}</td>
                      <td class="py-2 pr-4 text-ink">Level {{ r.level }}</td>
                      <td class="py-2 pr-4 text-ink-2">{{ r.afterMinutes === 0 ? 'At once' : r.afterMinutes + ' min' }}</td>
                      <td class="py-2 text-ink-2">{{ r.roleLabel || '-' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </ui-card>
        }

        <ui-card title="Who is told, and how" subtitle="One set of channels for each escalation level, the same for every alert type. The dashboard bell is always on.">
          @if (!escalation().length) {
            <div class="mb-5 grid gap-4 sm:grid-cols-2">
              <app-num-field label="Move to level 2 after" unit="min" help="Minutes an alert waits before the floor manager is told."
                [value]="delivery().level2AfterMin" [min]="1" [max]="600" [error]="deliveryErrors().l2" (changed)="setTimer('level2AfterMin', $event)" />
              <app-num-field label="Move to level 3 after" unit="min" help="Minutes before the circle or MMS in-charge is told."
                [value]="delivery().level3AfterMin" [min]="2" [max]="1440" [error]="deliveryErrors().l3" (changed)="setTimer('level3AfterMin', $event)" />
            </div>
          } @else {
            <p class="mb-5 text-sm text-ink-muted">When an alert moves up is set by the escalation levels above.</p>
          }
          <div class="grid gap-4 lg:grid-cols-3">
            @for (lv of levels; track lv.id) {
              <section class="rounded-lg border border-line p-4" [attr.aria-label]="'Level ' + lv.id + ' ' + lv.label">
                <h3 class="text-sm font-semibold text-ink">Level {{ lv.id }} · {{ lv.label }}</h3>
                <fieldset class="mt-3 space-y-2">
                  <legend class="sr-only">Channels for level {{ lv.id }}</legend>
                  <label class="flex items-center gap-2 text-sm text-ink-muted"><input type="checkbox" checked disabled class="h-4 w-4" /> Dashboard (always on)</label>
                  @for (c of channels; track c.key) {
                    <label class="flex items-center gap-2 text-sm text-ink">
                      <input type="checkbox" class="h-4 w-4 accent-[#A91D22]" [checked]="delivery().channels[lv.id][c.key]" (change)="setChannel(lv.id, c.key, $event)" />
                      {{ c.label }}
                    </label>
                  }
                </fieldset>
                <h4 class="label mt-4">Recipients</h4>
                @for (r of delivery().recipients[lv.id]; track $index; let i = $index) {
                  <div class="mb-2 space-y-1.5 rounded-lg bg-canvas p-2">
                    <div class="flex items-center gap-1.5">
                      <input class="input" placeholder="Name" [attr.aria-label]="'Recipient ' + (i + 1) + ' name'" [value]="r.name" (input)="setRecipient(lv.id, i, 'name', $event)" />
                      <button type="button" class="btn btn-ghost !h-9 !px-2" [attr.aria-label]="'Remove recipient ' + (i + 1)" (click)="removeRecipient(lv.id, i)">
                        <lucide-icon [img]="icons.trash" class="h-4 w-4"></lucide-icon>
                      </button>
                    </div>
                    <input class="input" placeholder="Mobile, 10 digits" inputmode="tel" [attr.aria-label]="'Recipient ' + (i + 1) + ' mobile'" [value]="r.mobile" (input)="setRecipient(lv.id, i, 'mobile', $event)" />
                    <input class="input" placeholder="Email" type="email" [attr.aria-label]="'Recipient ' + (i + 1) + ' email'" [value]="r.email" (input)="setRecipient(lv.id, i, 'email', $event)" />
                    @if (recipientError(r); as e) { <p class="text-xs text-bad">{{ e }}</p> }
                  </div>
                } @empty {
                  <p class="text-xs text-ink-muted">No one added yet. Names and numbers are added at go-live.</p>
                }
                <button type="button" class="btn btn-secondary mt-2 !h-9" (click)="addRecipient(lv.id)">
                  <lucide-icon [img]="icons.plus" class="h-4 w-4"></lucide-icon> Add recipient
                </button>
              </section>
            }
          </div>
          <p class="mt-4 text-xs text-ink-muted">Messages go out only when the notification service is connected. Until then these settings are saved but nothing is sent.</p>
        </ui-card>

        <div class="flex justify-start">
          <button type="button" class="btn btn-ghost" (click)="resetDefaults()">Reset thresholds to defaults</button>
        </div>
      }
      <app-unsaved-bar [show]="dirty()" [invalid]="!valid()" [saving]="saving()" (save)="save()" (discard)="discard()" />
    </div>
  `,
})
export class AlertRulesPage {
  private readonly feed = inject(DopFeed);
  private readonly toast = inject(ToastService);

  readonly groups = GROUPS;
  readonly channels = CHANNELS;
  readonly levels = DELIVERY_LEVELS;
  readonly icons = { plus: Plus, trash: Trash2 };

  /** The client's escalation rules (Beta escalation_setting). Empty = the level timers below apply. */
  readonly escalation = signal<EscalationRule[]>([]);
  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly saving = signal(false);
  private readonly savedRules = signal<DopSettings>(DEFAULT_SETTINGS);
  private readonly savedDelivery = signal<DeliveryRules | null>(null);
  readonly rules = signal<DopSettings>({ ...DEFAULT_SETTINGS });
  readonly delivery = signal<DeliveryRules>({
    channels: { 1: { sms: true, whatsapp: false, email: false }, 2: { sms: true, whatsapp: false, email: false }, 3: { sms: true, whatsapp: false, email: false } },
    recipients: { 1: [], 2: [], 3: [] },
    level2AfterMin: 20,
    level3AfterMin: 60,
  });

  readonly dirty = computed(
    () => !this.loading() && !this.failed() &&
      (JSON.stringify(this.rules()) !== JSON.stringify(this.savedRules()) || JSON.stringify(this.delivery()) !== JSON.stringify(this.savedDelivery()))
  );

  readonly errors = computed(() => {
    const r = this.rules();
    const out: Partial<Record<keyof DopSettings, string>> = {};
    (Object.keys(SETTING_LIMITS) as (keyof DopSettings)[]).forEach(k => {
      const { min, max } = SETTING_LIMITS[k];
      const v = r[k];
      if (!Number.isFinite(v)) out[k] = 'Enter a number.';
      else if (v < min || v > max) out[k] = `Use ${min} to ${max}.`;
      else if ((k === 'nightStartHour' || k === 'nightEndHour') && !Number.isInteger(v)) out[k] = 'Use a whole hour.';
    });
    if (!out.lateMin && !out.onTimeGraceMin && r.lateMin <= r.onTimeGraceMin) out.lateMin = 'Must be more than the on-time grace.';
    return out;
  });

  readonly deliveryErrors = computed(() => {
    const d = this.delivery();
    return {
      l2: Number.isFinite(d.level2AfterMin) && d.level2AfterMin >= 1 ? '' : 'Enter 1 minute or more.',
      l3: Number.isFinite(d.level3AfterMin) && d.level3AfterMin > d.level2AfterMin ? '' : 'Must be later than level 2.',
    };
  });

  readonly valid = computed(() => {
    const d = this.delivery();
    const recipientsOk = ([1, 2, 3] as DeliveryLevel[]).every(l => d.recipients[l].every(r => !this.recipientError(r)));
    return Object.keys(this.errors()).length === 0 && !this.deliveryErrors().l2 && !this.deliveryErrors().l3 && recipientsOk;
  });

  constructor() {
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    // Escalation rules are only shown: if they cannot be read, the rest of the page still works.
    const escalation$ = this.feed.escalationSettings().pipe(catchError(() => of<EscalationRule[]>([])));
    forkJoin([this.feed.alertRules(), this.feed.deliveryRules(), escalation$]).subscribe({
      next: ([r, d, e]) => {
        this.escalation.set(e ?? []);
        this.apply(r, d);
        this.loading.set(false);
      },
      error: () => {
        this.failed.set(true);
        this.loading.set(false);
      },
    });
  }

  protected typeLabel(alertType: string): string {
    if (alertType === 'DEFAULT') return 'All other alerts';
    return ALERT_LABEL[alertType as AlertType] ?? alertType;
  }

  private apply(r: DopSettings, d: DeliveryRules): void {
    this.savedRules.set(r);
    this.savedDelivery.set(d);
    this.rules.set({ ...r });
    this.delivery.set(structuredClone(d));
  }

  lim(k: keyof DopSettings): { min: number; max: number; unit: string } { return SETTING_LIMITS[k]; }
  unit(k: keyof DopSettings): string { return k === 'nightStartHour' || k === 'nightEndHour' ? 'hour' : SETTING_LIMITS[k].unit; }

  setRule(k: keyof DopSettings, v: number): void { this.rules.update(r => ({ ...r, [k]: v })); }
  setTimer(k: 'level2AfterMin' | 'level3AfterMin', v: number): void { this.delivery.update(d => ({ ...d, [k]: v })); }

  setChannel(l: DeliveryLevel, k: keyof DeliveryChannels, e: Event): void {
    const on = (e.target as HTMLInputElement).checked;
    this.delivery.update(d => ({ ...d, channels: { ...d.channels, [l]: { ...d.channels[l], [k]: on } } }));
  }

  addRecipient(l: DeliveryLevel): void {
    this.delivery.update(d => ({ ...d, recipients: { ...d.recipients, [l]: [...d.recipients[l], { name: '', mobile: '', email: '' }] } }));
  }
  removeRecipient(l: DeliveryLevel, i: number): void {
    this.delivery.update(d => ({ ...d, recipients: { ...d.recipients, [l]: d.recipients[l].filter((_, n) => n !== i) } }));
  }
  setRecipient(l: DeliveryLevel, i: number, f: keyof Recipient, e: Event): void {
    const v = (e.target as HTMLInputElement).value;
    this.delivery.update(d => ({ ...d, recipients: { ...d.recipients, [l]: d.recipients[l].map((r, n) => (n === i ? { ...r, [f]: v } : r)) } }));
  }
  recipientError(r: Recipient): string {
    if (!r.name.trim()) return 'Add a name.';
    if (!r.mobile.trim() && !r.email.trim()) return 'Add a mobile number or an email.';
    if (r.mobile.trim() && !MOBILE.test(r.mobile.trim())) return 'Mobile number needs 10 digits.';
    if (r.email.trim() && !EMAIL.test(r.email.trim())) return 'Email address looks wrong.';
    return '';
  }

  resetDefaults(): void { this.rules.set({ ...DEFAULT_SETTINGS }); }
  discard(): void {
    const d = this.savedDelivery();
    if (d) this.apply(this.savedRules(), d);
  }

  save(): void {
    if (!this.valid() || this.saving()) return;
    this.saving.set(true);
    forkJoin([this.feed.saveAlertRules(this.rules()), this.feed.saveDeliveryRules(this.delivery())]).subscribe({
      next: ([r, d]) => {
        this.apply(r, d);
        this.saving.set(false);
        this.toast.success('Changes saved');
      },
      error: (e: unknown) => {
        this.saving.set(false);
        this.toast.error(`Changes not saved. ${errText(e) ? errText(e) + ' ' : ''}Check the values and try again.`);
      },
    });
  }
}
