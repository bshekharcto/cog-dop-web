import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

export interface TabItem {
  id: string;
  label: string;
  /** Router link: the tab is a page. Leave out to use the tab as a local switch. */
  link?: string;
  count?: number | null;
}

/** Tabs. With `link` on the items they are router links; without, bind `[(active)]`. */
@Component({
  selector: 'ui-tabs',
  standalone: true,
  imports: [RouterLink, RouterLinkActive],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div role="tablist" class="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      @for (t of items(); track t.id) {
        @if (t.link) {
          <a [routerLink]="t.link" routerLinkActive="is-on" [routerLinkActiveOptions]="{ exact: true }" role="tab" class="ui-tab">
            {{ t.label }} @if (t.count != null) { <span class="ui-tab-count">{{ t.count }}</span> }
          </a>
        } @else {
          <button type="button" role="tab" class="ui-tab" [class.is-on]="active() === t.id" [attr.aria-selected]="active() === t.id" (click)="active.set(t.id)">
            {{ t.label }} @if (t.count != null) { <span class="ui-tab-count">{{ t.count }}</span> }
          </button>
        }
      }
    </div>
  `,
  styles: [
    `
      .ui-tab {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        white-space: nowrap;
        padding: 10px 14px;
        margin-bottom: -1px;
        font-size: 14px;
        font-weight: 500;
        color: var(--ink-muted);
        border-bottom: 2px solid transparent;
        background: none;
        cursor: pointer;
      }
      .ui-tab:hover { color: var(--ink); }
      .ui-tab.is-on { color: var(--ip-red); border-bottom-color: var(--ip-red); }
      .ui-tab-count {
        border-radius: 999px;
        background: var(--line-soft);
        padding: 0 7px;
        font-size: 12px;
        color: var(--ink-2);
      }
      .is-on .ui-tab-count { background: var(--ip-red-wash); color: var(--ip-red); }
    `,
  ],
})
export class TabsComponent {
  readonly items = input.required<TabItem[]>();
  readonly active = model('');
}
