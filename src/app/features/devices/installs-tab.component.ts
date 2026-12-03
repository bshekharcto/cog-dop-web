import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Observable } from 'rxjs';
import { Check, LucideAngularModule, Wrench } from 'lucide-angular';
import { BadgeComponent, CardComponent, DrawerComponent, EmptyStateComponent, Opt, SelectComponent, ToastService } from '../../ui';
import { DopFeed } from '../../data/dop-feed';
import { AuthService } from '../../core/auth.service';
import { DopScopeService } from '../../data/dop-scope.service';
import { InstallRequest, InstallStatus } from '../../data/dop.models';
import { INSTALL_STAGES, INSTALL_STATUS } from './device-meta';
import { TextDialogComponent } from './text-dialog.component';
import { loadQuery } from './load-query';
import { errText } from '../../data/dop-format';

type DialogKind = 'new' | 'schedule' | 'installed' | 'verified' | 'note';
interface DialogInfo { title: string; hint: string; action: string; required: boolean; done: string }

const DIALOG: Record<DialogKind, DialogInfo> = {
  new: { title: 'Request an installation', hint: 'The circle asks for a tracking device on a vehicle that is not tracked yet.', action: 'Send request', required: false, done: 'Installation requested' },
  schedule: { title: 'Schedule the visit', hint: 'The day the vendor will fit the device.', action: 'Save visit', required: false, done: 'Visit scheduled' },
  installed: { title: 'Device installed', hint: 'Who fitted it and which device (IMEI)?', action: 'Mark installed', required: true, done: 'Marked installed' },
  verified: { title: 'Verify the data', hint: 'Confirm that packets are arriving from the new device, for example the time of the first packet.', action: 'Mark verified', required: true, done: 'Marked verified' },
  note: { title: 'Add a note', hint: 'Anything the next person should know.', action: 'Add note', required: true, done: 'Note added' },
};

/** Installation requests: request, schedule the visit, installed, verified, and notes. */
@Component({
  selector: 'dop-installs-tab',
  standalone: true,
  imports: [DatePipe, LucideAngularModule, BadgeComponent, CardComponent, DrawerComponent, EmptyStateComponent, SelectComponent, TextDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './installs-tab.component.html',
})
export class InstallsTabComponent {
  private readonly feed = inject(DopFeed);
  private readonly toast = inject(ToastService);
  private readonly scope = inject(DopScopeService);
  protected readonly canWrite = inject(AuthService).canWriteOps;

  protected readonly icons = { done: Check, wrench: Wrench };
  protected readonly stages = INSTALL_STAGES;
  protected readonly meta = INSTALL_STATUS;

  protected readonly stage = signal<InstallStatus | 'all'>('all');
  protected readonly reload = signal(0);
  private readonly circle = toSignal(this.scope.circle$, { initialValue: this.scope.circle });
  protected readonly state = loadQuery(computed(() => this.circle()), this.reload, () => this.feed.installs());
  protected readonly all = computed(() => this.state().data ?? []);
  protected readonly shown = computed(() => (this.stage() === 'all' ? this.all() : this.all().filter(r => r.status === this.stage())));

  private readonly selectedId = signal<string | null>(null);
  protected readonly selected = computed(() => {
    const id = this.selectedId();
    return id ? (this.all().find(r => r.id === id) ?? null) : null;
  });

  // ---- dialog ----
  protected readonly dialog = signal<{ kind: DialogKind; req: InstallRequest | null } | null>(null);
  protected readonly info = computed(() => {
    const d = this.dialog();
    return d ? DIALOG[d.kind] : null;
  });
  protected readonly text = signal('');
  protected readonly busy = signal(false);
  protected readonly regNo = signal('');
  protected readonly circleName = signal('');
  protected readonly contact = signal('');
  protected readonly date = signal('');
  protected readonly circleOptions = computed<Opt[]>(() => this.scope.circles.map(c => ({ value: c, label: c })));
  protected readonly today = computed(() => new Date(this.feed.now()).toLocaleDateString('en-CA'));
  protected readonly pastDate = computed(() => this.date() !== '' && this.date() < this.today());
  protected readonly valid = computed(() => {
    const d = this.dialog();
    if (!d) return false;
    if (d.kind === 'new') return this.regNo().trim() !== '' && this.circleName().trim() !== '';
    // the date picker's min does not stop a typed past day (BUG-15)
    if (d.kind === 'schedule') return /^\d{4}-\d{2}-\d{2}$/.test(this.date()) && !this.pastDate();
    return true;
  });

  protected count(s: InstallStatus): number {
    return this.all().filter(r => r.status === s).length;
  }
  protected step(r: InstallRequest, i: number): 'done' | 'now' | 'todo' {
    const at = INSTALL_STAGES.indexOf(r.status);
    return i < at || r.status === 'verified' ? 'done' : i === at ? 'now' : 'todo';
  }
  protected next(r: InstallRequest): { kind: DialogKind; label: string } | null {
    switch (r.status) {
      case 'requested': return { kind: 'schedule', label: 'Schedule visit' };
      case 'scheduled': return { kind: 'installed', label: 'Mark installed' };
      case 'installed': return { kind: 'verified', label: 'Verify data' };
      default: return null;
    }
  }

  protected open(r: InstallRequest): void {
    this.selectedId.set(r.id);
  }
  protected setDrawer(open: boolean): void {
    if (!open) this.selectedId.set(null);
  }
  protected retry(): void {
    this.reload.update(n => n + 1);
  }
  protected onInput(sig: { set(v: string): void }, e: Event): void {
    sig.set((e.target as HTMLInputElement).value);
  }

  protected ask(kind: DialogKind, req: InstallRequest | null): void {
    this.text.set('');
    this.regNo.set('');
    this.contact.set('');
    this.date.set('');
    this.circleName.set(this.scope.circle === 'all' ? '' : this.scope.circle);
    this.dialog.set({ kind, req });
  }
  protected cancel(): void {
    if (!this.busy()) this.dialog.set(null);
  }
  protected submit(): void {
    const d = this.dialog();
    const info = this.info();
    if (!d || !info || !this.valid() || this.busy()) return;
    const text = this.text().trim();
    const call: Observable<InstallRequest> =
      d.kind === 'new'
        ? this.feed.requestInstall({ regNo: this.regNo().trim(), circle: this.circleName().trim(), contact: this.contact().trim(), note: text })
        : this.feed.installAction(d.req?.id ?? '', d.kind, text, d.kind === 'schedule' ? this.date() : undefined);
    this.busy.set(true);
    call.subscribe({
      next: r => {
        this.busy.set(false);
        this.dialog.set(null);
        this.selectedId.set(r.id);
        this.toast.success(info.done);
        this.reload.update(n => n + 1);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.toast.error(`Could not save. ${errText(e)} Nothing was changed; try again.`);
      },
    });
  }
}
