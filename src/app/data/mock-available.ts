import { DopTrip, DopVehicle, Page, PageQuery } from './dop.models';
import {
  AvailableList,
  AvailableQuery,
  AvailableStatus,
  AvailableVehicle,
  NewShareRequest,
  ShareActionKind,
  ShareRequest,
  ShareStatus,
} from './available.models';

/**
 * Sample data of the Available vehicles tab (tender 2.3 D(9): sharing empty or under-used vehicles
 * with third party logistics customers). The vehicles are worked out from the sample trips: a
 * leg that has not started (or is under way) and carries less than 70 % of the vehicle's rated
 * payload. The load is the IT 2.0 bag weight (sample). Requests are kept in this browser only.
 */

const KEY = 'dop.shareRequests.v2';
/** A leg is offered when at least this share of the vehicle is free. */
const MIN_FREE_SHARE = 0.4;
/** A leg that has not started is offered only in the next few hours. */
const OFFER_AHEAD_MS = 14 * 3_600_000;

/** Same bag weight rule as the sample trips use, so a planned load turns into the same real load when the trip starts. */
function plannedLoadKg(tripId: string, capacityKg: number): number | null {
  let h = 2166136261;
  const s = tripId + ':load';
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h >>>= 0;
  if (h % 10 === 0) return null;
  const u = ((h >>> 4) % 1000) / 1000;
  return Math.round((capacityKg * (0.1 + 0.86 * Math.pow(u, 0.7))) / 5) * 5;
}

function load(): ShareRequest[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const v = JSON.parse(raw);
      if (Array.isArray(v)) return v as ShareRequest[];
    }
  } catch {
    /* start empty */
  }
  return [];
}

function save(rows: ShareRequest[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(rows));
  } catch {
    /* the change lasts until the page is reloaded */
  }
}

function slice<T>(rows: T[], q: PageQuery): Page<T> {
  const size = Math.max(1, Math.min(100, q.size));
  const page = Math.max(0, q.page);
  return { rows: rows.slice(page * size, page * size + size), total: rows.length, page, size };
}

const departure = (t: DopTrip): number => t.stops[0].expectedDeparture ?? t.stops[0].scheduledDeparture ?? 0;
const arrival = (t: DopTrip): number => {
  const s = t.stops[t.stops.length - 1];
  return s.expectedArrival ?? s.scheduledArrival ?? 0;
};

export function mockAvailable(trips: DopTrip[], vehicles: DopVehicle[], q: AvailableQuery, now: number): AvailableList {
  const requests = load();
  const taken = (tripId: string): number =>
    requests.filter(r => r.tripId === tripId && (r.status === 'approved' || r.status === 'booked')).reduce((a, r) => a + r.loadKg, 0);
  const statusOf = (tripId: string): AvailableStatus => {
    const mine = requests.filter(r => r.tripId === tripId);
    if (mine.some(r => r.status === 'booked')) return 'booked';
    return mine.some(r => r.status === 'requested' || r.status === 'approved') ? 'requested' : 'available';
  };

  const seen = new Set<string>();
  const all: AvailableVehicle[] = [];
  for (const t of [...trips].sort((a, b) => departure(a) - departure(b))) {
    if (t.state === 'completed' || !t.capacityKg || seen.has(t.vehicleId) || arrival(t) <= now) continue;
    if (t.state === 'scheduled' && departure(t) - now > OFFER_AHEAD_MS) continue;
    const load = t.loadKg ?? (t.state === 'scheduled' ? plannedLoadKg(t.id, t.capacityKg) : null);
    if (load == null) continue; // load not received from IT 2.0: not offered
    const free = t.capacityKg - load;
    if (free < t.capacityKg * MIN_FREE_SHARE) continue;
    const v = vehicles.find(x => x.id === t.vehicleId);
    seen.add(t.vehicleId);
    all.push({
      tripId: t.id,
      vehicleId: t.vehicleId,
      regNo: t.regNo,
      routeId: t.routeId,
      routeName: t.routeName,
      from: t.from,
      to: t.to,
      vehicleType: v?.vehicleType ?? 'Closed van',
      capacityKg: t.capacityKg,
      loadKg: load,
      freeKg: Math.max(0, free - taken(t.id)),
      freeFrom: Math.max(now, departure(t)),
      freeUntil: arrival(t),
      circle: v?.circle ?? '',
      mmsContact: `MMS in-charge, ${v?.circle ?? 'circle'}`,
      status: statusOf(t.id),
    });
  }

  const rows = all.filter(r => (!q.routeId || r.routeId === q.routeId) && (!q.circle || r.circle === q.circle) && r.freeKg >= (q.minFreeKg || 0));
  return {
    ...slice(rows, q),
    counts: {
      vehicles: all.filter(r => r.status === 'available').length,
      freeKg: all.filter(r => r.status === 'available').reduce((a, r) => a + r.freeKg, 0),
      openRequests: requests.filter(r => r.status === 'requested' || r.status === 'approved').length,
    },
    circles: [...new Set(all.map(r => r.circle))].sort(),
  };
}

/** Eight sample requests (two in each status) when this browser has none yet, so the list is never empty. */
export function seedShareRequests(vehicles: DopVehicle[], now: number): void {
  try {
    if (localStorage.getItem(KEY) !== null || vehicles.length === 0) return;
  } catch {
    return;
  }
  const customers: [string, string, string, string, string][] = [
    ['Shree Textiles Pvt Ltd', 'Mahesh Agarwal', '+91 98110 20431', 'Textile market godown', 'Dealer shop'],
    ['Bharat Books Distribution', 'Neelam Verma', '+91 99100 55218', 'Publisher warehouse', 'Book depot'],
    ['Kisan Agro Foods', 'Sandeep Patil', '+91 98220 41077', 'Cold store gate', 'Retail hub'],
    ['Sai Pharma Logistics', 'Dr. R. Menon', '+91 94470 31822', 'Pharma depot', 'District stockist'],
    ['Delta Handicrafts Exports', 'Farah Ansari', '+91 97170 88345', 'Craft cooperative', 'Export packer'],
    ['Southern Spices Co.', 'K. Venkatesh', '+91 98840 66120', 'Spice market', 'Wholesale dealer'],
    ['Maa Sharda Publications', 'Alok Mishra', '+91 99350 17609', 'Print press', 'Bookshop chain'],
    ['Gupta Electronics', 'Pankaj Gupta', '+91 98730 90412', 'Showroom store', 'Service centre'],
  ];
  const statuses: ShareStatus[] = ['requested', 'requested', 'approved', 'approved', 'booked', 'booked', 'rejected', 'rejected'];
  const rows: ShareRequest[] = customers.map(([customer, contactPerson, phone, pickup, drop], n) => {
    const v = vehicles[(n * 37 + 11) % vehicles.length];
    const ends = v.routeName.split(' (')[0].split(' - ');
    const t0 = now - (n + 1) * 5 * 3_600_000;
    const status = statuses[n];
    const loadKg = 300 + n * 120;
    const history: ShareRequest['history'] = [{ at: t0, by: 'Customer desk', text: `Request received from ${customer} for ${loadKg} kg` }];
    if (status !== 'requested') history.push({ at: t0 + 3_600_000, by: 'MMS in-charge', text: status === 'rejected' ? 'Rejected: the vehicle is needed for departmental mail' : 'Approved' });
    if (status === 'booked') history.push({ at: t0 + 2 * 3_600_000, by: 'MMS in-charge', text: 'Booked' });
    const need = new Date(now + (n + 1) * 3_600_000 * 6);
    const pad = (x: number): string => String(x).padStart(2, '0');
    return {
      id: `SR-SEED-${n}`,
      code: `SR-${1001 + n}`,
      tripId: `SEED-${v.id}-${n}`,
      vehicleId: v.id,
      regNo: v.regNo,
      routeName: v.routeName,
      from: ends[0],
      to: ends[ends.length - 1],
      customer,
      contactPerson,
      phone,
      loadKg,
      pickup,
      drop,
      needBy: `${need.getFullYear()}-${pad(need.getMonth() + 1)}-${pad(need.getDate())}T${pad(need.getHours())}:00`,
      note: '',
      status,
      requestedAt: t0,
      history,
    };
  });
  save(rows);
}

export function mockShareRequests(): ShareRequest[] {
  return load().sort((a, b) => b.requestedAt - a.requestedAt);
}

export function mockCreateShareRequest(
  input: NewShareRequest,
  trips: DopTrip[],
  vehicles: DopVehicle[],
  now: number,
  by: string
): ShareRequest {
  const row = mockAvailable(trips, vehicles, { page: 0, size: 100, routeId: '', circle: '', minFreeKg: 0 }, now).rows.find(
    r => r.tripId === input.tripId
  );
  if (!row) throw new Error('This vehicle is no longer available.');
  if (row.status === 'booked') throw new Error('This vehicle is already booked.');
  if (!(input.loadKg > 0) || input.loadKg > row.freeKg) throw new Error(`The load must be between 1 and ${row.freeKg} kg.`);
  const all = load();
  const req: ShareRequest = {
    id: `SR-${Date.now()}`,
    code: `SR-${1001 + all.length}`,
    tripId: row.tripId,
    vehicleId: row.vehicleId,
    regNo: row.regNo,
    routeName: row.routeName,
    from: row.from,
    to: row.to,
    customer: input.customer.trim(),
    contactPerson: input.contactPerson.trim(),
    phone: input.phone.trim(),
    loadKg: input.loadKg,
    pickup: input.pickup.trim(),
    drop: input.drop.trim(),
    needBy: input.needBy,
    note: input.note.trim(),
    status: 'requested',
    requestedAt: now,
    history: [{ at: now, by, text: `Request received from ${input.customer.trim()} for ${input.loadKg} kg` }],
  };
  save([...all, req]);
  return req;
}

const NEXT: Record<Exclude<ShareActionKind, 'note'>, { from: ShareStatus[]; to: ShareStatus; text: string }> = {
  approve: { from: ['requested'], to: 'approved', text: 'Approved' },
  reject: { from: ['requested', 'approved'], to: 'rejected', text: 'Rejected' },
  book: { from: ['approved'], to: 'booked', text: 'Booked' },
};

export function mockShareAction(id: string, kind: ShareActionKind, text: string, now: number, by: string): ShareRequest {
  const all = load();
  const r = all.find(x => x.id === id);
  if (!r) throw new Error('This request was not found.');
  if (kind === 'note') {
    r.history.push({ at: now, by, text: `Note: ${text}` });
  } else {
    const step = NEXT[kind];
    if (!step.from.includes(r.status)) throw new Error(`A request that is ${r.status} cannot be changed this way.`);
    r.status = step.to;
    r.history.push({ at: now, by, text: text ? `${step.text}: ${text}` : step.text });
  }
  save(all);
  return r;
}
