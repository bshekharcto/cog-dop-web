import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DopFeed } from '../../../../data/dop-feed';
import { DopIncident, INCIDENT_LABEL, IncidentType } from '../../../../data/dop.models';
import { Opt, SelectComponent, ToastService } from '../../../../ui';
import { errText } from '../../../../data/dop-format';

/** The "Log incident" form (inside a drawer). */
@Component({
  selector: 'inc-form',
  standalone: true,
  imports: [FormsModule, SelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="space-y-4" (ngSubmit)="submit()">
      <p class="text-sm text-ink-muted">What happened? Write it so the next shift understands.</p>
      <div>
        <span class="label">Vehicle</span>
        <ui-select [options]="vehicleOptions()" [(value)]="vehicleId" placeholder="Choose a vehicle" label="Vehicle" />
      </div>
      <div>
        <span class="label">Type</span>
        <ui-select [options]="typeOptions" [(value)]="type" label="Incident type" />
      </div>
      <div>
        <label class="label" for="inc-f-note">Note</label>
        <textarea id="inc-f-note" class="input min-h-[6rem]" rows="4" maxlength="400" name="note" [ngModel]="note()" (ngModelChange)="note.set($event)"></textarea>
      </div>
      @if (error()) { <p class="text-sm text-bad" role="alert">{{ error() }}</p> }
      <div class="flex justify-end gap-2">
        <button type="button" class="btn btn-ghost" (click)="cancel.emit()">Cancel</button>
        <button type="submit" class="btn btn-primary" [disabled]="!valid() || busy()">Log incident</button>
      </div>
    </form>
  `,
})
export class IncidentFormComponent {
  private readonly feed = inject(DopFeed);
  private readonly toast = inject(ToastService);

  readonly vehicles = input.required<{ id: string; regNo: string }[]>();
  /** Vehicle to preselect (from an "Open an incident" link). */
  readonly preset = input('');
  readonly created = output<DopIncident>();
  readonly cancel = output<void>();

  protected readonly vehicleId = linkedSignal(() => this.preset());
  protected readonly type = signal<string>('OTHER');
  protected readonly note = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  protected readonly typeOptions: Opt[] = (Object.keys(INCIDENT_LABEL) as IncidentType[]).map(t => ({ value: t, label: INCIDENT_LABEL[t] }));
  protected readonly vehicleOptions = computed<Opt[]>(() => this.vehicles().map(v => ({ value: v.id, label: v.regNo })));
  protected readonly valid = computed(() => this.vehicleId() !== '' && this.note().trim().length >= 3);

  protected submit(): void {
    if (!this.valid() || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.feed.logIncident({ vehicleId: this.vehicleId(), type: this.type() as IncidentType, note: this.note().trim() }).subscribe({
      next: inc => {
        this.busy.set(false);
        this.toast.success(`Logged: ${inc.code} is in the register`);
        this.created.emit(inc);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.error.set(`The incident was not logged. ${errText(e) ? errText(e) : 'Try again.'}`);
      },
    });
  }
}
