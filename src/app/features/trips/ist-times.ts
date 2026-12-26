/** The API stores timetable times in UTC; the client works in India time. Days restart at 1 on the first timed stop. */
export interface TimedStop { plannedArrival?: string | null; plannedDeparture?: string | null; day?: number }

const IST_MIN = 330;

function shift<T extends TimedStop>(stops: T[], by: number): T[] {
  const abs = (t: string | null | undefined, day: number) => (t ? (day - 1) * 1440 + +t.slice(0, 2) * 60 + +t.slice(3, 5) + by : null);
  const hm = (v: number) => {
    const m = ((v % 1440) + 1440) % 1440;
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  };
  const rows = stops.map(s => ({ s, a: abs(s.plannedArrival, s.day || 1), d: abs(s.plannedDeparture, s.day || 1) }));
  const first = rows.flatMap(r => [r.a, r.d]).find(v => v !== null);
  const base = first == null ? 0 : Math.floor(first / 1440);
  return rows.map(({ s, a, d }) => {
    const v = a ?? d;
    if (v === null) return s;
    return { ...s, plannedArrival: a === null ? s.plannedArrival : hm(a), plannedDeparture: d === null ? s.plannedDeparture : hm(d), day: Math.max(1, Math.floor(v / 1440) - base + 1) };
  });
}

export const utcToIst = <T extends TimedStop>(stops: T[]): T[] => shift(stops, IST_MIN);
export const istToUtc = <T extends TimedStop>(stops: T[]): T[] => shift(stops, -IST_MIN);
