import { DatePipe, DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, model, output, signal } from '@angular/core';
import { DopFeed } from '../../data/dop-feed';
import { AvailableVehicle, NewShareRequest, ShareRequest } from '../../data/available.models';
import { DrawerComponent, ToastService } from '../../ui';
import { errText } from '../../data/dop-format';

type Field = 'customer' | 'contactPerson' | 'phone' | 'loadKg' | 'pickup' | 'drop' | 'needBy';
const FIELDS: Field[] = ['customer', 'contactPerson', 'phone', 'loadKg', 'pickup', 'drop', 'needBy'];

/** Drawer with the form that asks for room on one vehicle's leg. */
@Component({
  selector: 'app-request-form',
  standalone: true,
  imports: [DrawerComponent, DatePipe, DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-drawer [(open)]="open" [title]="'Request ' + (vehicle()?.regNo ?? '')" width="480px">
      @if (vehicle(); as v) {
        <form class="space-y-4" novalidate (submit)="submit($event)">
          <p class="rounded-lg bg-canvas px-3 py-2 text-sm text-ink-2">
            {{ v.routeName }}: {{ v.from }} → {{ v.to }}. Free {{ v.freeKg | number }} kg, {{ v.freeFrom | date: 'd MMM, HH:mm' }} to {{ v.freeUntil | date: 'd MMM, HH:mm' }}.
          </p>
          @for (f of text; track f.key) {
            <div>
              <label class="label" [for]="'rq-' + f.key">{{ f.label }}</label>
              <input class="input" [id]="'rq-' + f.key" [type]="f.type" [placeholder]="f.hint" autocomplete="off"
                [value]="val(f.key)" (input)="set(f.key, $any($event.target).value)"
                [attr.aria-invalid]="err(f.key) ? 'true' : null" [attr.aria-describedby]="err(f.key) ? 'rq-' + f.key + '-e' : null" />
              @if (err(f.key); as e) { <p class="mt-1 text-xs font-medium text-bad" [id]="'rq-' + f.key + '-e'">{{ e }}</p> }
            </div>
          }
          <div>
            <label class="label" for="rq-load">Load (kg), at most {{ v.freeKg | number }}</label>
            <input class="input" id="rq-load" type="number" min="1" [max]="v.freeKg" step="1" [value]="loadKg()" (input)="loadKg.set($any($event.target).value)"
              [attr.aria-invalid]="err('loadKg') ? 'true' : null" />
            @if (err('loadKg'); as e) { <p class="mt-1 text-xs font-medium text-bad">{{ e }}</p> }
          </div>
          <div>
            <label class="label" for="rq-need">Required date and time</label>
            <input class="input" id="rq-need" type="datetime-local" [value]="needBy()" (input)="needBy.set($any($event.target).value)"
              [attr.aria-invalid]="err('needBy') ? 'true' : null" />
            @if (err('needBy'); as e) { <p class="mt-1 text-xs font-medium text-bad">{{ e }}</p> }
          </div>
          <div>
            <label class="label" for="rq-note">Note (optional)</label>
            <textarea class="input !h-auto py-2" id="rq-note" rows="2" [value]="note()" (input)="note.set($any($event.target).value)"></textarea>
          </div>
          <div class="flex justify-end gap-2 border-t border-line-soft pt-4">
            <button type="button" class="btn btn-secondary" [disabled]="busy()" (click)="open.set(false)">Cancel</button>
            <button type="submit" class="btn btn-primary" [disabled]="busy()">{{ busy() ? 'Sending…' : 'Send request' }}</button>
          </div>
        </form>
      }
    </ui-drawer>
  `,
})
export class RequestFormComponent {
  private readonly feed = inject(DopFeed);
  private readonly toast = inject(ToastService);

  readonly vehicle = input<AvailableVehicle | null>(null);
  readonly open = model(false);
  readonly created = output<ShareRequest>();

  protected readonly text: { key: 'customer' | 'contactPerson' | 'phone' | 'pickup' | 'drop'; label: string; type: string; hint: string }[] = [
    { key: 'customer', label: 'Customer name', type: 'text', hint: '' },
    { key: 'contactPerson', label: 'Contact person', type: 'text', hint: '' },
    { key: 'phone', label: 'Phone', type: 'tel', hint: '10 digits, with +91 if you like' },
    { key: 'pickup', label: 'Pick-up place', type: 'text', hint: '' },
    { key: 'drop', label: 'Drop place', type: 'text', hint: '' },
  ];

  private readonly fields = signal({ customer: '', contactPerson: '', phone: '', pickup: '', drop: '' });
  protected readonly loadKg = signal('');
  protected readonly needBy = signal('');
  protected readonly note = signal('');
  protected readonly busy = signal(false);
  private readonly submitted = signal(false);

  protected readonly errors = computed<Partial<Record<Field, string>>>(() => {
    const v = this.vehicle();
    if (!this.submitted() || !v) return {};
    const f = this.fields();
    const e: Partial<Record<Field, string>> = {};
    const need = (s: string): boolean => !s.trim();
    if (need(f.customer)) e.customer = 'Enter the customer name.';
    if (need(f.contactPerson)) e.contactPerson = 'Enter the name of the contact person.';
    const digits = f.phone.replace(/\D/g, '');
    if (!(/^[+\d\s()-]+$/.test(f.phone) && digits.length >= 10 && digits.length <= 13)) e.phone = 'Enter a phone number of 10 to 13 digits.';
    const n = Number(this.loadKg());
    if (!Number.isInteger(n) || n < 1) e.loadKg = 'Enter the load in whole kg.';
    else if (n > v.freeKg) e.loadKg = `Not more than the free capacity of ${v.freeKg} kg.`;
    if (need(f.pickup)) e.pickup = 'Enter the pick-up place.';
    if (need(f.drop)) e.drop = 'Enter the drop place.';
    if (!this.needBy()) e.needBy = 'Choose the date and time.';
    else {
      const t = new Date(this.needBy()).getTime();
      if (t < this.feed.now() - 60_000) e.needBy = 'This time has already passed.';
      else if (t > v.freeUntil) e.needBy = 'The vehicle is free only until ' + new Date(v.freeUntil).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '.';
    }
    return e;
  });

  constructor() {
    // a fresh form for each vehicle and each time the drawer closes (reopening the same vehicle must not keep old text)
    effect(() => {
      this.vehicle();
      if (this.open()) return;
      this.fields.set({ customer: '', contactPerson: '', phone: '', pickup: '', drop: '' });
      this.loadKg.set('');
      this.needBy.set('');
      this.note.set('');
      this.submitted.set(false);
    });
  }

  protected val(k: keyof ReturnType<typeof this.fields>): string {
    return this.fields()[k];
  }
  protected set(k: keyof ReturnType<typeof this.fields>, v: string): void {
    this.fields.update(f => ({ ...f, [k]: v }));
  }
  protected err(k: Field): string {
    return this.errors()[k] ?? '';
  }

  protected submit(ev: Event): void {
    ev.preventDefault();
    const v = this.vehicle();
    this.submitted.set(true);
    if (!v || this.busy() || FIELDS.some(k => this.errors()[k])) return;
    const f = this.fields();
    const input: NewShareRequest = { tripId: v.tripId, ...f, loadKg: Number(this.loadKg()), needBy: this.needBy(), note: this.note().trim() };
    this.busy.set(true);
    this.feed.createShareRequest(input).subscribe({
      next: r => {
        this.busy.set(false);
        this.open.set(false);
        this.toast.success('Request sent');
        this.created.emit(r);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.toast.error(`The request was not sent. Nothing was changed; try again.${errText(e) ? ' ' + errText(e) : ''}`);
      },
    });
  }
}
