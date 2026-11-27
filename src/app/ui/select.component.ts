import { CdkConnectedOverlay, CdkOverlayOrigin } from '@angular/cdk/overlay';
import { ChangeDetectionStrategy, Component, computed, ElementRef, input, model, signal, viewChild, booleanAttribute } from '@angular/core';
import { Check, ChevronDown, LucideAngularModule, Search, X } from 'lucide-angular';

export interface Opt {
  value: string;
  label: string;
  hint?: string;
}

/**
 * Dropdown with search and keyboard control (arrows, Enter, Esc, type to search).
 * Single: `[(value)]`. Several: `multiple` and `[(values)]`. Search shows by itself above 8 options.
 */
@Component({
  selector: 'ui-select',
  standalone: true,
  imports: [CdkConnectedOverlay, CdkOverlayOrigin, LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" cdkOverlayOrigin #origin="cdkOverlayOrigin" (click)="toggle()" [disabled]="disabled()"
      class="flex h-10 w-full items-center gap-2 rounded-lg border bg-surface px-3 text-left text-sm text-ink transition-colors hover:border-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red/25 disabled:cursor-not-allowed disabled:opacity-50"
      [class]="open() ? 'border-red ring-2 ring-red/20' : 'border-line-strong'"
      aria-haspopup="listbox" [attr.aria-expanded]="open()" [attr.aria-label]="label() || null">
      <span class="min-w-0 flex-1 truncate" [class.text-ink-muted]="!hasValue()">{{ shown() }}</span>
      @if (clearable() && hasValue()) {
        <span role="button" tabindex="-1" class="flex h-6 w-6 shrink-0 items-center justify-center rounded text-ink-muted hover:bg-line-soft hover:text-ink" aria-label="Clear" (click)="clear($event)">
          <lucide-icon [img]="icons.x" class="h-4 w-4"></lucide-icon>
        </span>
      }
      <lucide-icon [img]="icons.down" class="h-4 w-4 shrink-0 text-ink-muted transition-transform" [class.rotate-180]="open()"></lucide-icon>
    </button>

    <ng-template cdkConnectedOverlay [cdkConnectedOverlayOrigin]="origin" [cdkConnectedOverlayOpen]="open()"
      [cdkConnectedOverlayMinWidth]="minWidth()" [cdkConnectedOverlayPositions]="positions"
      cdkConnectedOverlayHasBackdrop cdkConnectedOverlayBackdropClass="cdk-overlay-transparent-backdrop"
      (backdropClick)="close()" (detach)="close()" (attach)="focusSearch()">
      <div class="mt-1.5 w-full overflow-hidden rounded-xl border border-line bg-surface shadow-pop" (keydown)="onKey($event)">
        @if (showSearch()) {
          <div class="border-b border-line-soft p-2">
            <div class="relative">
              <lucide-icon [img]="icons.search" class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"></lucide-icon>
              <input #q type="text" placeholder="Search" aria-label="Search options" autocomplete="off"
                class="h-9 w-full rounded-lg border border-line bg-canvas pl-9 pr-3 text-sm text-ink placeholder:text-ink-muted focus:border-red focus:outline-none focus-visible:outline-none focus:ring-2 focus:ring-red/20"
                [value]="query()" (input)="query.set(q.value); active.set(0)" />
            </div>
          </div>
        }
        <ul role="listbox" class="ui-scroll max-h-72 overflow-y-auto p-1.5" [attr.aria-multiselectable]="multiple()" tabindex="-1" #list>
          @for (o of filtered(); track o.value; let i = $index) {
            <li role="option" [attr.aria-selected]="isSelected(o.value)"
              class="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-ink"
              [class.bg-line-soft]="i === active() && !isSelected(o.value)" [class.bg-red-wash]="isSelected(o.value)" [class.font-medium]="isSelected(o.value)"
              (mouseenter)="active.set(i)" (click)="pick(o)">
              <span class="min-w-0 flex-1 truncate">{{ o.label }}</span>
              @if (o.hint) { <span class="shrink-0 text-xs font-normal text-ink-muted">{{ o.hint }}</span> }
              @if (isSelected(o.value)) { <lucide-icon [img]="icons.check" class="h-4 w-4 shrink-0 text-red"></lucide-icon> }
            </li>
          } @empty {
            <li class="px-3 py-4 text-center text-sm text-ink-muted">No match. Try another word.</li>
          }
        </ul>
      </div>
    </ng-template>
  `,
  host: { class: 'block', '(keydown)': 'hostKey($event)' },
})
export class SelectComponent {
  readonly options = input.required<Opt[]>();
  readonly placeholder = input('Select');
  readonly label = input('');
  readonly multiple = input(false, { transform: booleanAttribute });
  readonly clearable = input(false, { transform: booleanAttribute });
  readonly disabled = input(false, { transform: booleanAttribute });
  readonly searchable = input<boolean | null>(null);

  readonly value = model('');
  readonly values = model<string[]>([]);

  protected readonly icons = { down: ChevronDown, check: Check, search: Search, x: X };
  protected readonly open = signal(false);
  protected readonly query = signal('');
  protected readonly active = signal(0);
  private readonly qInput = viewChild<ElementRef<HTMLInputElement>>('q');
  private readonly origin = viewChild(CdkOverlayOrigin, { read: ElementRef });
  protected readonly minWidth = computed(() => this.origin()?.nativeElement.offsetWidth ?? 180);
  protected readonly positions = [
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top' },
    { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom' },
  ] as never;

  protected readonly showSearch = computed(() => this.searchable() ?? this.options().length > 8);
  protected readonly filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    return q ? this.options().filter(o => o.label.toLowerCase().includes(q)) : this.options();
  });
  protected readonly hasValue = computed(() => (this.multiple() ? this.values().length > 0 : this.value() !== ''));
  protected readonly shown = computed(() => {
    if (this.multiple()) {
      const v = this.values();
      if (!v.length) return this.placeholder();
      return v.length === 1 ? this.labelOf(v[0]) : `${v.length} selected`;
    }
    return this.value() === '' ? this.placeholder() : this.labelOf(this.value());
  });

  protected isSelected(v: string): boolean {
    return this.multiple() ? this.values().includes(v) : this.value() === v;
  }

  private labelOf(v: string): string {
    return this.options().find(o => o.value === v)?.label ?? v;
  }

  protected toggle(): void {
    this.open() ? this.close() : this.openPanel();
  }

  protected hostKey(e: KeyboardEvent): void {
    if (this.open()) return this.onKey(e);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      this.openPanel();
    }
  }

  protected focusSearch(): void {
    setTimeout(() => this.qInput()?.nativeElement.focus());
  }

  private openPanel(): void {
    this.query.set('');
    const i = this.options().findIndex(o => this.isSelected(o.value));
    this.active.set(Math.max(0, i));
    this.open.set(true);
  }

  protected close(): void {
    this.open.set(false);
  }

  protected clear(e: Event): void {
    e.stopPropagation();
    this.multiple() ? this.values.set([]) : this.value.set('');
  }

  protected pick(o: Opt): void {
    if (this.multiple()) {
      const v = this.values();
      this.values.set(v.includes(o.value) ? v.filter(x => x !== o.value) : [...v, o.value]);
    } else {
      this.value.set(o.value);
      this.close();
    }
  }

  protected onKey(e: KeyboardEvent): void {
    const n = this.filtered().length;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      this.active.set(Math.min(n - 1, this.active() + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      this.active.set(Math.max(0, this.active() - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const o = this.filtered()[this.active()];
      if (o) this.pick(o);
    } else if (e.key === 'Escape') {
      e.stopPropagation(); // closes only this dropdown, not the dialog, drawer or Full View around it (BUG-07)
      this.close();
    }
  }
}
