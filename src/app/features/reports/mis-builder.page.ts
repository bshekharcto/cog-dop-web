import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ArrowLeft, LucideAngularModule, Plus } from 'lucide-angular';
import { AuthService } from '../../core/auth.service';
import { DopFeed } from '../../data/dop-feed';
import { Loadable } from '../../data/dop-load';
import { MisTemplate, misSource, newMisTemplate } from '../../data/mis.models';
import { ReportDef, ReportResult } from '../../data/report-defs';
import { CardComponent, EmptyStateComponent, ToastService } from '../../ui';
import { DownloadKind, DownloadMenuComponent, ReportBodyComponent, ReportTabsComponent } from './report-parts';
import { downloadCsv, downloadExcel, downloadPdf } from './report-file';
import { MisWizardComponent } from './mis-wizard.component';
import { lastDays, periodText } from './report-util';

type Mode = 'list' | 'build' | 'run';
type Days = 7 | 14 | 30;

/**
 * MIS Builder (tender 2.5 D(5), 2.4 B): list of saved templates, the six-step builder and the run
 * screen with the same downloads as the other reports. Sample: templates are kept in this browser.
 */
@Component({
  selector: 'app-mis-builder',
  standalone: true,
  imports: [DatePipe, LucideAngularModule, CardComponent, EmptyStateComponent, DownloadMenuComponent, ReportBodyComponent, ReportTabsComponent, MisWizardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      @if (mode() === 'list') {
        <app-report-tabs />
        <div class="flex flex-wrap items-center gap-3">
          <p class="min-w-0 flex-1 text-sm text-ink-muted">
            @if (canWrite()) { Make your own report templates without code: pick the data, columns and filters, how to group it and which chart to draw. Templates are kept in this browser. } @else { Run the saved report templates. Changing them needs write access. }
          </p>
          @if (canWrite()) { <button type="button" class="btn btn-primary" (click)="create()"><lucide-icon [img]="icons.plus" class="h-4 w-4"></lucide-icon> New template</button> }
        </div>
        <ui-card title="Saved templates" [subtitle]="listSubtitle()" flush>
          @if (templates().data; as list) {
            @if (list.length) {
              <div class="overflow-x-auto">
                <table class="w-full min-w-[48rem] text-sm">
                  <thead>
                    <tr class="bg-canvas text-left">
                      <th scope="col" class="th-muted px-5 py-2.5">Template</th>
                      <th scope="col" class="th-muted px-3 py-2.5">Data</th>
                      <th scope="col" class="th-muted px-3 py-2.5">Made by</th>
                      <th scope="col" class="th-muted px-3 py-2.5">Changed</th>
                      <th scope="col" class="sticky-end-canvas px-5 py-2.5"><span class="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (t of list; track t.id) {
                      <tr class="border-t border-line-soft">
                        <td class="px-5 py-3">
                          <span class="block font-medium text-ink">{{ t.name }}</span>
                          @if (t.description) { <span class="block text-ink-muted">{{ t.description }}</span> }
                        </td>
                        <td class="px-3 py-3">{{ sourceLabel(t) }}</td>
                        <td class="px-3 py-3">{{ t.createdBy || 'Not on file' }}</td>
                        <td class="whitespace-nowrap px-3 py-3">{{ t.updatedAt | date: 'dd MMM, HH:mm' }}</td>
                        <td class="sticky-end whitespace-nowrap px-5 py-3 text-right">
                          @if (confirmId() === t.id) {
                            <span class="mr-2 text-sm text-ink-2">Delete this template for good?</span>
                            <button type="button" class="btn btn-danger" [disabled]="busyId() === t.id" (click)="remove(t)">{{ busyId() === t.id ? 'Deleting' : 'Delete' }}</button>
                            <button type="button" class="btn btn-ghost" (click)="confirmId.set('')">Keep it</button>
                          } @else {
                            <button type="button" class="btn btn-primary" (click)="run(t)" [attr.aria-label]="'Run ' + t.name">Run</button>
                            @if (canWrite()) {
                            <button type="button" class="btn btn-ghost" (click)="edit(t)" [attr.aria-label]="'Edit ' + t.name">Edit</button>
                            <button type="button" class="btn btn-ghost" [disabled]="busyId() === t.id" (click)="duplicate(t)" [attr.aria-label]="'Duplicate ' + t.name">Duplicate</button>
                            <button type="button" class="btn btn-ghost" (click)="confirmId.set(t.id)" [attr.aria-label]="'Delete ' + t.name">Delete</button>
                            }
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <ui-empty title="No templates yet" [text]="canWrite() ? 'Press New template to make your first report.' : 'No report templates have been made yet.'">
                @if (canWrite()) { <button type="button" class="btn btn-primary" (click)="create()">New template</button> }
              </ui-empty>
            }
          } @else if (templates().status === 'error') {
            <ui-empty title="The templates could not be loaded" [text]="templates().error || 'The server did not answer. Try again.'">
              <button type="button" class="btn btn-primary" (click)="load()">Try again</button>
            </ui-empty>
          } @else {
            <div class="m-5 h-32 animate-pulse rounded-xl bg-line-soft" aria-busy="true" aria-label="Loading templates"></div>
          }
        </ui-card>
      }

      @if (mode() === 'build') {
        <app-mis-wizard [template]="editing()!" (saved)="saved()" (cancelled)="mode.set('list')" />
      }

      @if (mode() === 'run' && running(); as t) {
        <div class="space-y-3">
          <div class="flex items-center gap-3">
            <button type="button" class="rounded-lg p-1.5 text-ink-muted hover:bg-line-soft hover:text-ink" aria-label="Back to all templates" (click)="back()">
              <lucide-icon [img]="icons.back" class="h-5 w-5"></lucide-icon>
            </button>
            <h2 class="min-w-0 flex-1 truncate text-lg font-semibold text-ink">{{ t.name }}</h2>
            <app-download-menu [disabled]="!canDownload()" (chosen)="download($event)" />
          </div>
          <div class="flex flex-wrap items-center gap-3">
            <div class="inline-flex rounded-lg border border-line" role="group" aria-label="Period">
              @for (d of periods; track d) {
                <button type="button" class="px-3 py-1.5 text-sm first:rounded-l-lg last:rounded-r-lg" [class]="days() === d ? 'bg-red text-white' : 'bg-surface text-ink-2 hover:bg-line-soft'"
                  [attr.aria-pressed]="days() === d" (click)="setDays(d)">Last {{ d }} days</button>
              }
            </div>
            <p class="text-sm text-ink-muted">Data complete as of {{ asOf() | date: 'dd MMM, HH:mm' }} · {{ periodLabel() }} · {{ sourceLabel(t) }}@if (t.description) { · {{ t.description }} }</p>
          </div>
        </div>
        @if (result().data; as res) {
          <app-report-body [result]="res" [busy]="result().status === 'loading'" />
        } @else if (result().status === 'error') {
          <ui-card>
            <ui-empty title="The report could not be prepared" [text]="result().error || 'The server did not answer. Try again.'">
              <button type="button" class="btn btn-primary" (click)="loadRun()">Try again</button>
            </ui-empty>
          </ui-card>
        } @else {
          <div class="space-y-4" aria-busy="true" aria-label="Preparing the report">
            <div class="h-72 animate-pulse rounded-xl bg-line-soft"></div>
            <div class="h-64 animate-pulse rounded-xl bg-line-soft"></div>
          </div>
        }
      }
    </div>
  `,
})
export class MisBuilderPage {
  private readonly auth = inject(AuthService);
  protected readonly canWrite = computed(() => this.auth.hasPermission('Fleet', 'WRITE'));
  private readonly feed = inject(DopFeed);
  private readonly toast = inject(ToastService);
  protected readonly icons = { plus: Plus, back: ArrowLeft };
  protected readonly periods: Days[] = [7, 14, 30];

  protected readonly mode = signal<Mode>('list');
  protected readonly templates = signal<Loadable<MisTemplate[]>>({ status: 'loading', data: null, error: '' });
  protected readonly confirmId = signal('');
  protected readonly busyId = signal('');
  protected readonly editing = signal<MisTemplate | null>(null);
  protected readonly listSubtitle = computed(() => {
    const n = this.templates().data?.length;
    return n === undefined ? '' : `${n} ${n === 1 ? 'template' : 'templates'}`;
  });

  protected readonly running = signal<MisTemplate | null>(null);
  protected readonly days = signal<Days>(7);
  protected readonly result = signal<Loadable<ReportResult>>({ status: 'loading', data: null, error: '' });
  protected readonly asOf = signal(Date.now());
  private readonly range = computed(() => lastDays(this.days()));
  protected readonly periodLabel = computed(() => periodText(this.range().from, this.range().to));
  protected readonly canDownload = computed(() => this.result().status === 'ready' && (this.result().data?.rows.length ?? 0) > 0);
  private runId = 0;

  constructor() {
    this.load();
  }

  protected sourceLabel(t: MisTemplate): string {
    return misSource(t.source).label;
  }

  protected load(): void {
    this.templates.update(t => ({ ...t, status: 'loading', error: '' }));
    this.feed.misTemplates().subscribe({
      next: data => this.templates.set({ status: 'ready', data, error: '' }),
      error: (e: unknown) => this.templates.update(t => ({ status: 'error', data: t.data, error: e instanceof Error ? e.message : '' })),
    });
  }

  protected create(): void {
    this.editing.set(newMisTemplate());
    this.mode.set('build');
  }

  protected edit(t: MisTemplate): void {
    this.editing.set(t);
    this.mode.set('build');
  }

  protected saved(): void {
    this.mode.set('list');
    this.load();
  }

  protected duplicate(t: MisTemplate): void {
    this.busyId.set(t.id);
    this.feed.saveMisTemplate({ ...t, id: '', name: `Copy of ${t.name}`.slice(0, 60), createdBy: '' }).subscribe({
      next: () => {
        this.busyId.set('');
        this.toast.success('Template copied');
        this.load();
      },
      error: () => {
        this.busyId.set('');
        this.toast.error('The template was not copied. Try again.');
      },
    });
  }

  protected remove(t: MisTemplate): void {
    this.busyId.set(t.id);
    this.feed.deleteMisTemplate(t.id).subscribe({
      next: () => {
        this.busyId.set('');
        this.confirmId.set('');
        this.toast.success('Template deleted');
        this.load();
      },
      error: () => {
        this.busyId.set('');
        this.toast.error('The template was not deleted. Try again.');
      },
    });
  }

  protected run(t: MisTemplate): void {
    this.running.set(t);
    this.days.set(t.filters.periodDays || 7);
    this.result.set({ status: 'loading', data: null, error: '' });
    this.mode.set('run');
    this.loadRun();
  }

  protected setDays(d: Days): void {
    this.days.set(d);
    this.loadRun();
  }

  protected back(): void {
    this.mode.set('list');
    this.running.set(null);
  }

  protected loadRun(): void {
    const t = this.running();
    if (!t) return;
    const id = ++this.runId;
    const { from, to } = this.range();
    this.result.update(r => ({ ...r, status: 'loading', error: '' }));
    this.feed.runMisTemplate(t, { from, to, routeId: t.filters.routeId, regNo: t.filters.regNo, zone: t.filters.zone }).subscribe({
      next: data => {
        if (id !== this.runId) return;
        this.asOf.set(Date.now());
        this.result.set({ status: 'ready', data, error: '' });
      },
      error: (e: unknown) => {
        if (id === this.runId) this.result.update(r => ({ status: 'error', data: r.data, error: e instanceof Error ? e.message : '' }));
      },
    });
  }

  protected download(kind: DownloadKind): void {
    const t = this.running();
    const res = this.result().data;
    if (!t || !res) return;
    const def: ReportDef = {
      id: `mis-${t.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'report'}`,
      title: t.name,
      group: 'Management (MIS)',
      about: t.description,
      tender: '2.5 D(5): MIS Builder',
      build: () => ({ kpis: [], chart: null, columns: [], rows: [] }),
    };
    const f = t.filters;
    const filters = [f.routeId && 'Route: ' + f.routeId, f.regNo && 'Vehicle: ' + f.regNo, f.zone && 'Zone: ' + f.zone, f.type && 'Type: ' + f.type, f.severity && 'Severity: ' + f.severity].filter(
      (x): x is string => !!x
    );
    const ctx = { period: this.periodLabel(), filters };
    if (kind === 'csv') downloadCsv(def, res, ctx);
    else if (kind === 'excel') downloadExcel(def, res, ctx);
    else downloadPdf(def, res, ctx);
    this.toast.success(`${kind === 'csv' ? 'CSV' : kind === 'excel' ? 'Excel' : 'PDF'} downloaded`);
  }
}

