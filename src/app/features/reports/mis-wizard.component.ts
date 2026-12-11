import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, map, of, switchMap, take } from 'rxjs';
import { ArrowDown, ArrowUp, CircleAlert, LucideAngularModule } from 'lucide-angular';
import { DopFeed } from '../../data/dop-feed';
import { Loadable, loadable } from '../../data/dop-load';
import { DopScopeService } from '../../data/dop-scope.service';
import {
  MIS_CHART_LABEL,
  MIS_MEASURE_LABEL,
  MIS_SOURCES,
  MisChartType,
  MisFilters,
  MisMeasure,
  MisSource,
  MisTemplate,
  misErrors,
  misSource,
  misTypeOptions,
} from '../../data/mis.models';
import { ReportResult, zoneNames } from '../../data/report-defs';
import { CardComponent, Opt, SelectComponent, ToastService } from '../../ui';
import { ReportBodyComponent } from './report-parts';
import { lastDays } from './report-util';
import { errText } from '../../data/dop-format';

const STEPS = ['Name', 'Data', 'Columns', 'Filters', 'Group and chart', 'Preview and save'];
type Days = 7 | 14 | 30;

/** The six-step MIS template builder. Emits `saved` with the stored template or `cancelled`. */
@Component({
  selector: 'app-mis-wizard',
  standalone: true,
  imports: [LucideAngularModule, CardComponent, SelectComponent, ReportBodyComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav aria-label="Steps of the template">
      <ol class="flex flex-wrap gap-2">
        @for (s of steps; track s; let i = $index) {
          <li>
            <button type="button" class="flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm disabled:opacity-50"
              [class]="step() === i + 1 ? 'border-red bg-red-wash text-red' : 'border-line bg-surface text-ink-2'"
              [disabled]="i + 1 > reached()" [attr.aria-current]="step() === i + 1 ? 'step' : null" (click)="goto(i + 1)">
              <span class="flex h-5 w-5 items-center justify-center rounded-full text-xs font-semibold"
                [class]="i + 1 < step() ? 'bg-good text-white' : 'bg-line-soft text-ink-2'">{{ i + 1 }}</span>
              {{ s }}
            </button>
          </li>
        }
      </ol>
    </nav>

    <ui-card [title]="step() + '. ' + steps[step() - 1]">
      <div class="space-y-4">
        @switch (step()) {
          @case (1) {
            <div class="max-w-xl">
              <label class="label" for="mis-name">Name of the template</label>
              <input id="mis-name" class="input" type="text" maxlength="60" aria-describedby="mis-name-hint" placeholder="For example: Weekly route summary"
                [value]="draft().name" (input)="patch({ name: $any($event.target).value })" [attr.aria-invalid]="shownErrors().length ? 'true' : null" />
              <p id="mis-name-hint" class="mt-1 text-xs text-ink-muted">Up to 60 letters ({{ draft().name.length }}/60).</p>
            </div>
            <div class="max-w-xl">
              <label class="label" for="mis-desc">What the report is for (optional)</label>
              <textarea id="mis-desc" class="input" rows="3" maxlength="300" placeholder="One or two lines, so others know when to use it"
                [value]="draft().description" (input)="patch({ description: $any($event.target).value })"></textarea>
            </div>
          }
          @case (2) {
            <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3" role="radiogroup" aria-label="Data source">
              @for (s of sources; track s.id) {
                <label class="cursor-pointer rounded-xl border p-4" [class]="draft().source === s.id ? 'border-red bg-red-wash' : 'border-line bg-surface hover:border-ink-muted'">
                  <input type="radio" class="sr-only" name="mis-source" [value]="s.id" [checked]="draft().source === s.id" (change)="setSource(s.id)" />
                  <span class="block text-sm font-semibold text-ink">{{ s.label }}</span>
                  <span class="mt-1 block text-sm text-ink-muted">{{ s.about }}</span>
                </label>
              }
            </div>
            <p class="text-sm text-ink-muted">Only data the system has is offered. The device does not send load, fuel or driver behaviour, so those are not here.</p>
          }
          @case (3) {
            <p class="text-sm text-ink-muted">Tick the columns you want and use the arrows to set their order. Columns are used when the rows are not grouped (step 5).</p>
            <div class="grid gap-6 md:grid-cols-2">
              <fieldset>
                <legend class="label">Available columns</legend>
                @for (f of src().fields; track f.key) {
                  <label class="flex items-center gap-2 py-1.5 text-sm text-ink">
                    <input type="checkbox" class="h-4 w-4 accent-red" [checked]="draft().columns.includes(f.key)" (change)="toggleColumn(f.key, $any($event.target).checked)" />
                    {{ f.label }}
                  </label>
                }
              </fieldset>
              <div>
                <span class="label" id="mis-order">Order of the columns</span>
                @if (draft().columns.length) {
                  <ol class="space-y-1.5" aria-labelledby="mis-order">
                    @for (c of draft().columns; track c; let i = $index; let last = $last) {
                      <li class="flex items-center gap-2 rounded-lg border border-line-soft bg-canvas px-3 py-1.5 text-sm">
                        <span class="w-5 text-ink-muted">{{ i + 1 }}</span>
                        <span class="flex-1">{{ labelOf(c) }}</span>
                        <button type="button" class="btn btn-ghost" [disabled]="i === 0" (click)="move(i, -1)" [attr.aria-label]="'Move ' + labelOf(c) + ' up'"><lucide-icon [img]="icons.up" class="h-4 w-4"></lucide-icon></button>
                        <button type="button" class="btn btn-ghost" [disabled]="last" (click)="move(i, 1)" [attr.aria-label]="'Move ' + labelOf(c) + ' down'"><lucide-icon [img]="icons.down" class="h-4 w-4"></lucide-icon></button>
                      </li>
                    }
                  </ol>
                } @else {
                  <p class="text-sm text-ink-muted">No column ticked yet.</p>
                }
              </div>
            </div>
          }
          @case (4) {
            <div>
              <span class="label" id="mis-period">Period (ending today)</span>
              <div class="inline-flex rounded-lg border border-line" role="group" aria-labelledby="mis-period">
                @for (d of periods; track d) {
                  <button type="button" class="px-3 py-1.5 text-sm first:rounded-l-lg last:rounded-r-lg" [class]="draft().filters.periodDays === d ? 'bg-red text-white' : 'bg-surface text-ink-2 hover:bg-line-soft'"
                    [attr.aria-pressed]="draft().filters.periodDays === d" (click)="setFilter('periodDays', d)">Last {{ d }} days</button>
                }
              </div>
            </div>
            <div class="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <div><span class="label">Route</span><ui-select label="Route" placeholder="All routes" [clearable]="true" [options]="routeOptions()" [value]="draft().filters.routeId" (valueChange)="setFilter('routeId', $event)" /></div>
              <div><span class="label">Vehicle</span><ui-select label="Vehicle" placeholder="All vehicles" [clearable]="true" [options]="vehicleOptions()" [value]="draft().filters.regNo" (valueChange)="setFilter('regNo', $event)" /></div>
              <div><span class="label">Zone or hub</span><ui-select label="Zone or hub" placeholder="All zones" [clearable]="true" [options]="zoneOptions()" [value]="draft().filters.zone" (valueChange)="setFilter('zone', $event)" /></div>
              @if (src().hasType) {
                <div><span class="label">{{ draft().source === 'alerts' ? 'Alert type' : 'Incident type' }}</span><ui-select label="Type" placeholder="All types" [clearable]="true" [options]="typeOptions()" [value]="draft().filters.type" (valueChange)="setFilter('type', $event)" /></div>
              }
              @if (src().hasSeverity) {
                <div><span class="label">Severity</span><ui-select label="Severity" placeholder="Any severity" [clearable]="true" [options]="severityOptions" [value]="draft().filters.severity" (valueChange)="setFilter('severity', $event)" /></div>
              }
            </div>
            @if (draft().source === 'vehicles') {
              <p class="text-sm text-ink-muted">The vehicle list shows the fleet today, so the period does not change it.</p>
            }
          }
          @case (5) {
            <div class="grid gap-4 md:grid-cols-2">
              <div><span class="label">Group the rows by</span><ui-select label="Group by" placeholder="Do not group (show every row)" [clearable]="true" [options]="groupOptions()" [value]="draft().groupBy" (valueChange)="setGroup($event)" /></div>
              <div><span class="label">What to work out for each group</span><ui-select label="Measure" [options]="measureOptions()" [value]="draft().measure" (valueChange)="patch({ measure: toMeasure($event) })" [disabled]="!draft().groupBy && measureOptions().length === 1" /></div>
            </div>
            <div>
              <span class="label" id="mis-chart">Chart</span>
              <div class="inline-flex flex-wrap rounded-lg border border-line" role="group" aria-labelledby="mis-chart">
                @for (c of chartTypes; track c) {
                  <button type="button" class="px-3 py-1.5 text-sm first:rounded-l-lg last:rounded-r-lg" [class]="draft().chart === c ? 'bg-red text-white' : 'bg-surface text-ink-2 hover:bg-line-soft'"
                    [attr.aria-pressed]="draft().chart === c" (click)="patch({ chart: c })">{{ chartLabel[c] }}</button>
                }
              </div>
            </div>
          }
          @case (6) {
            <p class="text-sm text-ink-muted">
              <strong class="text-ink">{{ draft().name || 'Not named yet' }}</strong> · {{ src().label }}
              @if (draft().groupBy) { · grouped by {{ labelOf(draft().groupBy) }}, {{ measureLabel[draft().measure] }} }
              · last {{ draft().filters.periodDays }} days.
            </p>
            @if (preview().data; as res) {
              <app-report-body [result]="res" [busy]="preview().status === 'loading'" />
            } @else if (preview().status === 'error') {
              <p class="rounded-lg border border-bad/30 bg-bad-wash px-3 py-2 text-sm text-bad" role="alert">
                The preview could not be prepared. {{ preview().error }}
                <button type="button" class="font-medium underline" (click)="loadPreview()">Try again</button>
              </p>
            } @else {
              <div class="h-48 animate-pulse rounded-xl bg-line-soft" aria-busy="true" aria-label="Preparing the preview"></div>
            }
          }
        }

        @if (shownErrors().length) {
          <div role="alert" class="space-y-1">
            @for (m of shownErrors(); track m) {
              <p class="flex items-center gap-2 text-sm text-bad"><lucide-icon [img]="icons.error" class="h-4 w-4"></lucide-icon> {{ m }}</p>
            }
          </div>
        }

        <footer class="flex flex-wrap items-center gap-3 border-t border-line-soft pt-4">
          <button type="button" class="btn btn-ghost" (click)="cancelled.emit()">Cancel</button>
          <span class="flex-1"></span>
          <button type="button" class="btn btn-secondary" [disabled]="step() === 1" (click)="enter(step() - 1)">Back</button>
          @if (step() < 6) {
            <button type="button" class="btn btn-primary" (click)="next()">Next</button>
          } @else {
            <button type="button" class="btn btn-primary" [disabled]="saving()" (click)="save()">{{ saving() ? 'Saving' : draft().id ? 'Save changes' : 'Save template' }}</button>
          }
        </footer>
      </div>
    </ui-card>
  `,
})
export class MisWizardComponent implements OnInit {
  private readonly feed = inject(DopFeed);
  private readonly scope = inject(DopScopeService);
  private readonly toast = inject(ToastService);

  readonly template = input.required<MisTemplate>();
  readonly saved = output<MisTemplate>();
  readonly cancelled = output<void>();

  protected readonly icons = { up: ArrowUp, down: ArrowDown, error: CircleAlert };
  protected readonly steps = STEPS;
  protected readonly sources = MIS_SOURCES;
  protected readonly periods: Days[] = [7, 14, 30];
  protected readonly chartTypes = Object.keys(MIS_CHART_LABEL) as MisChartType[];
  protected readonly chartLabel = MIS_CHART_LABEL;
  protected readonly measureLabel = MIS_MEASURE_LABEL;
  protected readonly severityOptions: Opt[] = [
    { value: 'critical', label: 'Critical' },
    { value: 'warning', label: 'Warning' },
  ];

  protected readonly draft = signal<MisTemplate>(null as unknown as MisTemplate);
  protected readonly step = signal(1);
  protected readonly reached = signal(1);
  private readonly tried = signal<Record<number, boolean>>({});
  protected readonly saving = signal(false);
  protected readonly preview = signal<Loadable<ReportResult>>({ status: 'loading', data: null, error: '' });
  private previewId = 0;

  protected readonly src = computed(() => misSource(this.draft().source));
  protected readonly typeOptions = computed(() => misTypeOptions(this.draft().source));
  protected readonly groupOptions = computed<Opt[]>(() => this.src().fields.filter(f => f.group).map(f => ({ value: f.key, label: f.label })));
  protected readonly measureOptions = computed<Opt[]>(() =>
    (Object.keys(this.src().measures) as MisMeasure[]).map(k => ({ value: k, label: MIS_MEASURE_LABEL[k] }))
  );

  private readonly routes = toSignal(this.scope.circle$.pipe(switchMap(() => this.feed.routes().pipe(catchError(() => of([]))))), { initialValue: [] });
  protected readonly routeOptions = computed<Opt[]>(() => this.routes().map(r => ({ value: r.id, label: r.name })));
  protected readonly zoneOptions = computed<Opt[]>(() => zoneNames(this.routes()).map(z => ({ value: z, label: z })));
  protected readonly vehicleOptions = toSignal(
    this.feed.fleetSnapshots$.pipe(
      take(1),
      map(f => f.vehicles.map(v => v.regNo).sort((a, b) => a.localeCompare(b)).map(r => ({ value: r, label: r }) as Opt)),
      catchError(() => of([] as Opt[]))
    ),
    { initialValue: [] as Opt[] }
  );

  ngOnInit(): void {
    const t = this.template();
    this.draft.set({ ...t, columns: [...t.columns], filters: { ...t.filters } });
    this.reached.set(t.id ? 6 : 1);
  }

  private stepErrors(n: number): string[] {
    const e = misErrors(this.draft());
    const list = n === 1 ? [e.name] : n === 3 ? [e.columns] : n === 5 ? [e.group, e.measure, e.chart] : [];
    return list.filter((x): x is string => !!x);
  }

  protected shownErrors(): string[] {
    return this.tried()[this.step()] ? this.stepErrors(this.step()) : [];
  }

  protected patch(p: Partial<MisTemplate>): void {
    this.draft.update(d => ({ ...d, ...p }));
  }

  protected setFilter<K extends keyof MisFilters>(key: K, value: MisFilters[K]): void {
    this.draft.update(d => ({ ...d, filters: { ...d.filters, [key]: value } }));
  }

  protected setSource(id: MisSource): void {
    if (id === this.draft().source) return;
    const s = misSource(id);
    this.draft.update(d => ({
      ...d,
      source: id,
      columns: s.fields.slice(0, 6).map(f => f.key),
      groupBy: '',
      measure: 'count',
      chart: 'table',
      filters: { ...d.filters, type: '', severity: '' },
    }));
  }

  protected setGroup(v: string): void {
    this.patch(v ? { groupBy: v } : { groupBy: '', chart: 'table' });
  }

  protected toMeasure(v: string): MisMeasure {
    return (v in MIS_MEASURE_LABEL ? v : 'count') as MisMeasure;
  }

  protected labelOf(key: string): string {
    return this.src().fields.find(f => f.key === key)?.label ?? key;
  }

  protected toggleColumn(key: string, on: boolean): void {
    this.draft.update(d => ({ ...d, columns: on ? [...d.columns, key] : d.columns.filter(c => c !== key) }));
  }

  protected move(i: number, by: -1 | 1): void {
    const c = [...this.draft().columns];
    const j = i + by;
    if (j < 0 || j >= c.length) return;
    [c[i], c[j]] = [c[j], c[i]];
    this.patch({ columns: c });
  }

  protected goto(n: number): void {
    if (n > this.reached()) return;
    for (let i = this.step(); i < n; i++) if (this.stepErrors(i).length) return this.block(i);
    this.enter(n);
  }

  protected next(): void {
    if (this.stepErrors(this.step()).length) return this.block(this.step());
    this.enter(this.step() + 1);
  }

  private block(n: number): void {
    this.tried.update(t => ({ ...t, [n]: true }));
  }

  protected enter(n: number): void {
    const s = Math.max(1, Math.min(6, n));
    this.step.set(s);
    this.reached.update(r => Math.max(r, s));
    if (s === 6) this.loadPreview();
  }

  protected loadPreview(): void {
    const id = ++this.previewId;
    const d = this.draft();
    const { from, to } = lastDays(d.filters.periodDays);
    this.preview.update(p => ({ ...p, status: 'loading', error: '' }));
    loadable(this.feed.runMisTemplate(d, { from, to, routeId: d.filters.routeId, regNo: d.filters.regNo, zone: d.filters.zone }), this.preview().data).subscribe(l => {
      if (id === this.previewId) this.preview.set(l);
    });
  }

  protected save(): void {
    if (this.saving()) return;
    const bad = [1, 3, 5].find(n => this.stepErrors(n).length);
    if (bad) {
      this.block(bad);
      this.enter(bad);
      return;
    }
    this.saving.set(true);
    this.feed.saveMisTemplate(this.draft()).subscribe({
      next: t => {
        this.saving.set(false);
        this.toast.success('Template saved');
        this.saved.emit(t);
      },
      error: (e: unknown) => {
        this.saving.set(false);
        this.toast.error(errText(e) ? errText(e) : 'The template was not saved. Try again.');
      },
    });
  }
}
