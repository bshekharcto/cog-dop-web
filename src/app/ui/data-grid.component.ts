import { ChangeDetectionStrategy, Component, computed, inject, input, output, booleanAttribute } from '@angular/core';
import { ThemeService } from '../core/theme.service';
import { AgGridAngular } from 'ag-grid-angular';
import { AllCommunityModule, ColDef, ModuleRegistry, RowClickedEvent, themeQuartz } from 'ag-grid-community';

ModuleRegistry.registerModules([AllCommunityModule]);

/** The one grid look for every table: India Post red accent, soft header, IBM Plex Sans. */
export const GRID_THEME = themeQuartz.withParams({
  fontFamily: '"IBM Plex Sans", system-ui, sans-serif',
  fontSize: 14,
  accentColor: '#A91D22',
  foregroundColor: '#1C1F26',
  backgroundColor: '#FFFFFF',
  borderColor: '#E1E4EA',
  headerBackgroundColor: '#F4F5F7',
  headerTextColor: '#3D4452',
  headerFontWeight: 600,
  rowHoverColor: '#F8F4F4',
  selectedRowBackgroundColor: '#FBECEB',
  oddRowBackgroundColor: '#FFFFFF',
  rowBorder: { color: '#EEF0F4' },
  wrapperBorder: false,
  headerHeight: 44,
  rowHeight: 48,
  cellHorizontalPadding: 16,
});

/** Night version of the same look. */
export const GRID_THEME_DARK = themeQuartz.withParams({
  fontFamily: '"IBM Plex Sans", system-ui, sans-serif',
  fontSize: 14,
  accentColor: '#D93A40',
  foregroundColor: '#E8EBF0',
  backgroundColor: '#171B22',
  borderColor: '#2B323D',
  headerBackgroundColor: '#1D222A',
  headerTextColor: '#C5CBD6',
  headerFontWeight: 600,
  rowHoverColor: '#1F252E',
  selectedRowBackgroundColor: '#3A1B1F',
  oddRowBackgroundColor: '#171B22',
  rowBorder: { color: '#222831' },
  wrapperBorder: false,
  headerHeight: 44,
  rowHeight: 48,
  cellHorizontalPadding: 16,
});

/**
 * Table. Rows are rendered virtually (only what is on screen), so hundreds of rows stay fast.
 * `paging`: 'client' = the grid pages the rows it has; 'none' = no pager (use `ui-pager` when the
 * server sends one page at a time). Column defs are plain AG Grid ColDef.
 */
@Component({
  selector: 'ui-grid',
  standalone: true,
  imports: [AgGridAngular],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <ag-grid-angular
      class="block w-full"
      [style.height]="autoHeight() ? null : height()"
      [theme]="theme()"
      [rowData]="rows()"
      [columnDefs]="columns()"
      [defaultColDef]="defaults"
      [pagination]="paging() === 'client'"
      [paginationPageSize]="pageSize()"
      [paginationPageSizeSelector]="[10, 25, 50, 100]"
      [domLayout]="autoHeight() ? 'autoHeight' : 'normal'"
      [suppressCellFocus]="true"
      [autoSizeStrategy]="autoFitStrategy()"
      [rowSelection]="undefined"
      [getRowId]="rowId()"
      [overlayNoRowsTemplate]="'<span style=&quot;color:var(--ink-muted)&quot;>Nothing to show</span>'"
      (rowClicked)="rowClicked.emit($event)" />
  `,
})
export class DataGridComponent<T = unknown> {
  readonly rows = input.required<T[]>();
  readonly columns = input.required<ColDef<T>[]>();
  readonly height = input('520px');
  readonly autoHeight = input(false, { transform: booleanAttribute });
  readonly paging = input<'client' | 'none'>('client');
  readonly pageSize = input(25);
  readonly rowId = input<((p: { data: T }) => string) | undefined>(undefined);
  readonly rowClicked = output<RowClickedEvent<T>>();

  private readonly mode = inject(ThemeService);
  protected readonly theme = computed(() => (this.mode.isDark() ? GRID_THEME_DARK : GRID_THEME));
  /** Columns share the width of the card, so nothing is cut off at the right edge (unless columns declare flex). */
  protected readonly fit = { type: 'fitGridWidth' as const, defaultMinWidth: 110 };
  protected readonly autoFitStrategy = computed(() => (this.columns().some(c => typeof c.flex === 'number' && c.flex > 0) ? undefined : this.fit));
  protected readonly defaults: ColDef = { sortable: true, resizable: true, suppressMovable: true, minWidth: 90 };
}
