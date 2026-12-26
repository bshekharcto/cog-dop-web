import { istToUtc, utcToIst } from './ist-times';

const ist = [
  { plannedArrival: '', plannedDeparture: '04:30', day: 1 },
  { plannedArrival: '07:30', plannedDeparture: '08:00', day: 1 },
  { plannedArrival: '01:00', plannedDeparture: '', day: 2 },
];

describe('IST timetable', () => {
  it('saves as UTC, moving the day when the date changes', () => {
    expect(istToUtc(ist)).toEqual([
      { plannedArrival: '', plannedDeparture: '23:00', day: 1 },
      { plannedArrival: '02:00', plannedDeparture: '02:30', day: 2 },
      { plannedArrival: '19:30', plannedDeparture: '', day: 2 },
    ]);
  });

  it('shows the same IST times again', () => {
    expect(utcToIst(istToUtc(ist))).toEqual(ist);
  });
});
