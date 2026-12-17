import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { LucideAngularModule, Plus, RefreshCw, Search, ShieldAlert, SquareCheckBig, TimerOff, TriangleAlert, Activity } from 'lucide-angular';
import { combineLatest, debounceTime, distinctUntilChanged, map, startWith, switchMap, take } from 'rxjs';
import { DopFeed } from '../../../data/dop-feed';
import { AuthService } from '../../../core/auth.service';
import { loadable, Loadable } from '../../../data/dop-load';
import { ACK_WITHIN_MIN, durationText, incidentTimers } from '../../../data/dop-incident-rules';
import { DopIncident, INCIDENT_LABEL, IncidentList, IncidentQuery, IncidentType } from '../../../data/dop.models';
import { BadgeComponent, DrawerComponent, EmptyStateComponent, KpiComponent, Opt, PagerComponent, SelectComponent, TONE_SOLID } from '../../../ui';
import { IncidentDetailComponent } from './shared/incident-detail.component';
import { IncidentFormComponent } from './shared/incident-form.component';
import { fmtTime, injectNow, leftText, levelTone, nextLevelText, solveBarTone, statusOf, timerText } from './shared/incident-ui';
import { LoadStateComponent } from './shared/load-state.component';
import { SegmentedComponent, SegItem } from './shared/segmented.component';

const PAGE_SIZE = 25;

@Component({
  selector: 'app-incident-register',
  standalone: true,
  imports: [
    FormsModule, LucideAngularModule, BadgeComponent, DrawerComponent, EmptyStateComponent, KpiComponent, PagerComponent, SelectComponent,
    IncidentDetailComponent, IncidentFormComponent, LoadStateComponent, SegmentedComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './register.page.html',
})
export class IncidentRegisterPage {
  private readonly feed = inject(DopFeed);
  protected readonly canWrite = inject(AuthService).canWriteAlerts;
  protected readonly now = injectNow();

  protected readonly icons = { plus: Plus, refresh: RefreshCw, search: Search, active: Activity, escalated: ShieldAlert, ackLate: TriangleAlert, past: TimerOff, done: SquareCheckBig };
  protected readonly ackMin = ACK_WITHIN_MIN;
  protected readonly label = INCIDENT_LABEL;
  protected readonly fmt = fmtTime;
  protected readonly leftText = leftText;
  protected readonly levelTone = levelTone;
  protected readonly nextLevelText = nextLevelText;
  protected readonly statusOf = statusOf;
  protected readonly timerText = timerText;
  protected readonly pageSize = PAGE_SIZE;
  protected readonly tone = TONE_SOLID;
  protected readonly barTone = solveBarTone;

  protected readonly statusItems: SegItem[] = [
    { id: 'active', label: 'Active' },
    { id: 'resolved', label: 'Resolved' },
    { id: 'all', label: 'All' },
  ];
  protected readonly typeOptions: Opt[] = [{ value: 'all', label: 'All types' }, ...(Object.keys(INCIDENT_LABEL) as IncidentType[]).map(t => ({ value: t, label: INCIDENT_LABEL[t] }))];

  // filters
  protected readonly tab = signal<string>('active');
  protected readonly type = signal<string>('all');
  protected readonly escalatedOnly = signal(false);
  protected readonly search = signal('');
  protected readonly page = signal(1);
  private readonly reload = signal(0);

  // drawers
  protected readonly detailOpen = signal(false);
  protected readonly formOpen = signal(false);
  protected readonly selected = signal<DopIncident | null>(null);
  protected readonly presetVehicle = signal('');
  private readonly pendingCode = signal('');
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly params = toSignal(this.route.queryParamMap);

  protected readonly vehicles = toSignal(
    this.feed.fleetSnapshots$.pipe(take(1), map(f => f.vehicles.map(v => ({ id: v.id, regNo: v.regNo })).sort((a, b) => a.regNo.localeCompare(b.regNo)))),
    { initialValue: [] as { id: string; regNo: string }[] }
  );

  private last: IncidentList | null = null;
  protected readonly state = toSignal(
    combineLatest([
      toObservable(computed(() => ({ tab: this.tab(), type: this.type(), esc: this.escalatedOnly(), page: this.page() }))),
      toObservable(this.search).pipe(debounceTime(250), distinctUntilChanged(), startWith('')),
      toObservable(this.reload),
    ]).pipe(
      switchMap(([f, q]) => {
        const query: IncidentQuery = { page: f.page - 1, size: PAGE_SIZE, tab: f.tab as IncidentQuery['tab'], type: f.type as IncidentQuery['type'], escalatedOnly: f.esc, q: q.trim() };
        return loadable(this.feed.incidents(query), this.last).pipe(map(l => { if (l.status === 'ready') this.last = l.data; return l; }));
      })
    ),
    { initialValue: { status: 'loading', data: null, error: '' } as Loadable<IncidentList> }
  );

  protected readonly rows = computed(() => {
    const now = this.now();
    return (this.state().data?.rows ?? []).map(incident => ({ incident, t: incidentTimers(incident, now) }));
  });
  protected readonly counts = computed(() => this.state().data?.counts ?? null);
  protected readonly avgText = computed(() => {
    const m = this.counts()?.avgResolveMin;
    return m == null ? '' : `Average ${durationText(0, m * 60_000)}`;
  });

  constructor() {
    // Deep links: ?vehicle=<regNo> opens the Log incident form for that vehicle (write roles only); ?incident=<code> opens that incident.
    effect(() => {
      const p = this.params();
      const reg = p?.get('vehicle');
      const code = p?.get('incident');
      if (!reg && !code) return;
      untracked(() => {
        if (reg) {
          const v = this.vehicles().find(x => x.regNo === reg);
          if (!v && this.vehicles().length === 0) return; // fleet not loaded yet: run again when it is
          if (v && this.canWrite()) this.openForm(v.id);
        }
        if (code) { this.pendingCode.set(code); this.tab.set('all'); this.onSearch(code); }
        void this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
      });
    });
    effect(() => {
      const code = this.pendingCode();
      const row = code ? this.rows().find(r => r.incident.code === code) : undefined;
      if (row) untracked(() => { this.pendingCode.set(''); this.openIncident(row.incident); });
    });
  }

  protected openForm(vehicleId = ''): void {
    this.presetVehicle.set(vehicleId);
    this.formOpen.set(true);
  }
  protected onSearch(v: string): void {
    this.search.set(v);
    this.page.set(1);
  }
  protected refresh(): void {
    this.reload.update(n => n + 1);
  }
  protected openIncident(i: DopIncident): void {
    this.selected.set(i);
    this.detailOpen.set(true);
  }
  protected onChanged(updated: DopIncident): void {
    this.selected.set(updated);
    this.refresh();
  }
  protected onCreated(i: DopIncident): void {
    this.formOpen.set(false);
    this.refresh();
    this.openIncident(i);
  }
  protected lastNote(i: DopIncident): string {
    if (i.resolution) return `Resolution: ${i.resolution}`;
    const last = [...i.actions].reverse().find(a => a.kind !== 'opened' && a.text);
    return last ? `${last.by}: ${last.text}` : '';
  }
  protected resolvedIn(i: DopIncident): string {
    return i.resolvedAt ? durationText(0, i.resolvedAt - i.openedAt) : '';
  }
}
