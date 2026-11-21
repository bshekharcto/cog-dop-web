import { Tone } from '../../ui';
import { DelayTone, delayText } from '../../data/dop-format';
import { HubBoardData, TripState } from '../../data/dop.models';

/** Delay tone of the feed (ok / warn / bad) as a badge tone. */
export const DELAY_BADGE: Record<DelayTone, Tone> = { ok: 'good', warn: 'warn', bad: 'bad' };

export const TRIP_STATE_TEXT: Record<TripState, string> = { running: 'Ongoing', scheduled: 'Scheduled', completed: 'Completed' };
export const TRIP_STATE_TONE: Record<TripState, Tone> = { running: 'info', scheduled: 'neutral', completed: 'neutral' };

export type HubRowState = HubBoardData['arrivals'][number]['state'];
export const HUB_STATE_TEXT: Record<HubRowState, string> = {
  scheduled: 'Scheduled',
  'en-route': 'On the way',
  'at-hub': 'At the hub',
  arrived: 'Arrived',
  departed: 'Left',
};

export { delayText };

/** Escapes text that goes into an AG Grid cell renderer string. */
export function esc(s: string | number | null | undefined): string {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

export const hhmm = (t: number | null): string =>
  t === null ? '' : new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

export const dayTime = (t: number | null): string =>
  t === null ? '' : new Date(t).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
