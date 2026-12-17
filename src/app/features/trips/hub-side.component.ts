import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { BadgeComponent, CardComponent } from '../../ui';
import { delayText, delayTone, relativeText } from '../../data/dop-format';
import { HubBoardData } from '../../data/dop.models';
import { DELAY_BADGE, HUB_STATE_TEXT } from './trip-ui';

type Row = HubBoardData['arrivals'][number];

interface Group {
  title: string;
  rows: Row[];
}

/** One side of the hub board (arrivals or departures): rows grouped by what the control room asks first. */
@Component({
  selector: 'app-hub-side',
  host: { class: 'block' },
  standalone: true,
  imports: [DatePipe, BadgeComponent, CardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card class="h-full" [title]="title()" [subtitle]="rows().length + ' in this time window'" [flush]="true">
      @if (groups().length === 0) {
        <p class="px-5 py-8 text-center text-sm text-ink-muted">No {{ title().toLowerCase() }} in this time window.</p>
      } @else {
        <table class="w-full table-fixed text-sm">
          <colgroup><col class="w-[22%]" /><col class="w-[26%]" /><col class="w-[19%]" /><col class="w-[33%]" /></colgroup>
          <thead>
            <tr class="th-muted text-left">
              <th scope="col" class="px-4 py-1.5 font-medium">Vehicle</th>
              <th scope="col" class="px-2 py-1.5 font-medium">{{ kind() === 'arrival' ? 'Coming from' : 'Going to' }}</th>
              <th scope="col" class="px-2 py-1.5 font-medium">{{ kind() === 'arrival' ? 'Arrival' : 'Departure' }}</th>
              <th scope="col" class="px-4 py-1.5 font-medium">Status</th>
            </tr>
          </thead>
          @for (g of groups(); track g.title) {
            <tbody>
              <tr class="bg-canvas">
                <th scope="colgroup" colspan="4" class="border-y border-line-soft px-4 py-1 text-left text-xs font-semibold text-ink-2">
                  {{ g.title }} <span class="font-normal text-ink-muted">({{ g.rows.length }})</span>
                </th>
              </tr>
              @for (r of g.rows; track r.key) {
                <tr class="border-b border-line-soft align-top last:border-0" [class.text-ink-muted]="r.actual">
                  <td class="px-4 py-2">
                    <div class="truncate font-semibold text-ink" [title]="r.regNo">{{ r.regNo }}</div>
                    <div class="truncate text-xs text-ink-muted" [title]="r.driverName">{{ r.driverName }}</div>
                  </td>
                  <td class="px-2 py-2">
                    <div class="truncate font-medium text-ink-2" [title]="r.other">{{ r.other }}</div>
                    <div class="truncate text-xs text-ink-muted" [title]="r.routeName">{{ r.routeName }}</div>
                  </td>
                  <td class="whitespace-nowrap px-2 py-2">
                    <div class="font-semibold text-ink">{{ r.expectedAt | date: 'HH:mm' }} <span class="text-xs font-normal text-ink-muted">· Plan {{ r.scheduledAt === null ? '–' : (r.scheduledAt | date: 'HH:mm') }}</span></div>
                    <div class="text-xs text-ink-muted">{{ verb(r) }}, {{ when(r) }}</div>
                  </td>
                  <td class="px-4 py-2">
                    <div class="flex flex-nowrap gap-1">
                      <ui-badge [tone]="r.state === 'at-hub' ? 'info' : 'neutral'">{{ stateText[r.state] }}</ui-badge>
                      <ui-badge [tone]="tone(r)">{{ delay(r) }}</ui-badge>
                    </div>
                    @if (r.vehicleStatus === 'offline' || notClosed(r)) {
                      <div class="mt-0.5 flex flex-nowrap gap-1">
                        @if (r.vehicleStatus === 'offline') { <ui-badge tone="bad">Device offline</ui-badge> }
                        @if (notClosed(r)) { <ui-badge tone="bad">Not closed</ui-badge> }
                      </div>
                    }
                  </td>
                </tr>
              }
            </tbody>
          }
        </table>
      }
    </ui-card>
  `,
})
export class HubSideComponent {
  readonly title = input.required<string>();
  readonly kind = input.required<'arrival' | 'departure'>();
  readonly rows = input.required<Row[]>();
  readonly now = input.required<number>();

  protected readonly stateText = HUB_STATE_TEXT;

  protected readonly groups = computed<Group[]>(() => {
    const arrival = this.kind() === 'arrival';
    const groups: Group[] = [
      { title: 'At the hub now', rows: [] },
      { title: arrival ? 'Arriving next' : 'Leaving next', rows: [] },
      { title: arrival ? 'Arrived' : 'Left', rows: [] },
    ];
    for (const r of this.rows()) {
      const slot = r.state === 'at-hub' ? 0 : r.state === 'arrived' || r.state === 'departed' ? 2 : 1;
      groups[slot].rows.push(r);
    }
    return groups.filter(g => g.rows.length > 0);
  });

  /** The server flag decides; the 30 min rule on the times is only for a feed that does not send it. */
  protected notClosed(r: Row): boolean {
    if (r.unclosedOverdue !== undefined) return r.unclosedOverdue;
    return r.kind === 'arrival' && !r.actual && r.state !== 'scheduled' && this.now() > (r.expectedAt ?? r.scheduledAt ?? Infinity) + 30 * 60_000;
  }
  protected verb(r: Row): string {
    return r.actual ? (r.kind === 'arrival' ? 'Arrived' : 'Left') : 'Expected';
  }
  protected when(r: Row): string {
    return relativeText(r.expectedAt, this.now());
  }
  protected delay(r: Row): string {
    return delayText(r.delayMin);
  }
  protected tone(r: Row) {
    return DELAY_BADGE[delayTone(r.delayMin)];
  }
}
