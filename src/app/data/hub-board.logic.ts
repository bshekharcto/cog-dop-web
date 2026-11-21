import { DopTrip, DopVehicle, VehicleStatus } from './dop.models';
import { delayTone, DelayTone, lateMin } from './dop-format';

const MIN = 60_000;
const HOUR = 3_600_000;
/** Finished arrivals and departures stay on the board this long. */
const KEEP_FINISHED = 3 * HOUR;
/** Planned ones show this far ahead. */
const SHOW_AHEAD = 8 * HOUR;

export type RowKind = 'arrival' | 'departure';
export type RowState =
  | 'scheduled' // trip has not left its origin yet
  | 'en-route' // on its way to the hub
  | 'at-hub' // inside the hub, not left yet
  | 'arrived' // arrival finished
  | 'departed'; // departure finished

export interface HubRow {
  key: string;
  kind: RowKind;
  state: RowState;
  vehicleId: string;
  regNo: string;
  routeName: string;
  /** Other end of the trip: where it comes from (arrivals) or goes to (departures). */
  other: string;
  scheduledAt: number;
  /** Real time if it happened, otherwise the live estimate. */
  expectedAt: number;
  actual: boolean;
  delayMin: number;
  tone: DelayTone;
  driverName: string;
  vehicleStatus: VehicleStatus;
}

export interface HubCounts {
  arrivingSoon: number;
  atHub: number;
  late: number;
  arrivedToday: number;
  departedToday: number;
}

export interface HubBoard {
  arrivals: HubRow[];
  departures: HubRow[];
  counts: HubCounts;
}

/** Hubs people can pick: every start or end point of a trip. */
export function hubNames(trips: DopTrip[]): string[] {
  const names = new Set<string>();
  for (const t of trips) {
    names.add(t.from);
    names.add(t.to);
  }
  return [...names].sort((a, b) => a.localeCompare(b));
}

const GROUP: Record<RowState, number> = {
  'at-hub': 0,
  'en-route': 1,
  scheduled: 1,
  arrived: 2,
  departed: 2,
};

function order(a: HubRow, b: HubRow): number {
  const g = GROUP[a.state] - GROUP[b.state];
  if (g !== 0) return g;
  // Upcoming: soonest first. Finished: most recent first.
  return GROUP[a.state] === 2
    ? b.expectedAt - a.expectedAt
    : a.expectedAt - b.expectedAt;
}

function startOfDay(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Arrivals and departures at one hub, worked out from every trip that touches it. */
export function buildHubBoard(
  trips: DopTrip[],
  vehicles: DopVehicle[],
  hub: string,
  now: number
): HubBoard {
  const byId = new Map(vehicles.map(v => [v.id, v] as const));
  const arrivals: HubRow[] = [];
  const departures: HubRow[] = [];
  const day = startOfDay(now);
  const counts: HubCounts = {
    arrivingSoon: 0,
    atHub: 0,
    late: 0,
    arrivedToday: 0,
    departedToday: 0,
  };

  for (const t of trips) {
    const j = t.stops.findIndex(s => s.name === hub);
    if (j < 0) continue;
    const s = t.stops[j];
    const v = byId.get(t.vehicleId);
    if (!v) continue;
    const last = t.stops.length - 1;
    const base = {
      vehicleId: t.vehicleId,
      regNo: t.regNo,
      routeName: t.routeName,
      driverName: v.driverName,
      vehicleStatus: v.status,
    };

    // Arrival at this hub (every stop except the trip's origin).
    if (j > 0 && s.scheduledArrival !== null && s.expectedArrival !== null) {
      const actual = s.arrivedAt !== null;
      const at = s.expectedArrival;
      const keep = actual
        ? at >= now - KEEP_FINISHED
        : at <= now + SHOW_AHEAD;
      if (keep) {
        const delay = Math.round((at - s.scheduledArrival) / MIN);
        const state: RowState = actual
          ? 'arrived'
          : t.state === 'running'
            ? 'en-route'
            : 'scheduled';
        arrivals.push({
          ...base,
          key: `${t.id}-arr`,
          kind: 'arrival',
          state,
          other: t.from,
          scheduledAt: s.scheduledArrival,
          expectedAt: at,
          actual,
          delayMin: delay,
          tone: delayTone(delay),
        });
        if (actual && at >= day) counts.arrivedToday++;
        if (!actual && at - now <= 2 * HOUR) counts.arrivingSoon++;
        if (!actual && delay >= lateMin()) counts.late++;
      }
    }

    // Departure from this hub (every stop except the trip's destination).
    if (j < last && s.scheduledDeparture !== null && s.expectedDeparture !== null) {
      const departed = s.departedAt !== null;
      const at = s.expectedDeparture;
      const keep = departed
        ? at >= now - KEEP_FINISHED
        : at <= now + SHOW_AHEAD;
      if (keep) {
        const delay = Math.round((at - s.scheduledDeparture) / MIN);
        const inside = s.arrivedAt !== null && !departed;
        // Waiting at the origin hub only counts for the trip the vehicle is on now.
        const atOrigin = j === 0 && !departed && v.tripId === t.id;
        const state: RowState = departed
          ? 'departed'
          : inside || atOrigin
            ? 'at-hub'
            : t.state === 'running'
              ? 'en-route'
              : 'scheduled';
        departures.push({
          ...base,
          key: `${t.id}-dep`,
          kind: 'departure',
          state,
          other: t.to,
          scheduledAt: s.scheduledDeparture,
          expectedAt: at,
          actual: departed,
          delayMin: delay,
          tone: delayTone(delay),
        });
        if (departed && at >= day) counts.departedToday++;
        if (state === 'at-hub') counts.atHub++;
        if (!departed && delay >= lateMin()) counts.late++;
      }
    }
  }

  arrivals.sort(order);
  departures.sort(order);
  return { arrivals, departures, counts };
}
