import { ActivitySession } from '../../data/activity.models';
import { latLngText, placeText, mergedShares, sessionsOfIp, sessionsOfUser, usersOfIp, usersOfModule, dayText, deviceKind, deviceText, duration, istStamp, istToday, matchesSearch, pageShares, periodRange, roleGroups, roleText, share } from './activity-model';

const session = (o: Partial<ActivitySession> = {}): ActivitySession => ({
  id: 1, userId: 7, userName: 'asha.k', fullName: 'Asha Kumar', role: 'ROOT', app: 'DOP_WEB',
  loginAt: '2026-12-29T08:44:20Z', lastSeenAt: '2026-12-29T09:00:00Z', endedAt: null, status: 'active', activeNow: true,
  resumed: false, currentPage: 'Dashboard', signedInSeconds: 940, pageSeconds: 900, pages: [],
  ip: '203.0.113.7', deviceType: 'Desktop', os: 'macOS', browser: 'Chrome 131', screen: '1920x1080', lat: null, lng: null, accuracyM: null, clientId: 9, clientName: 'DOP', ...o,
});

describe('activity-model', () => {
  it('cuts the day in India time, not the browser time zone', () => {
    // 20:00 UTC on 28 Dec is already 29 Dec 01:30 in India
    expect(istToday(new Date('2026-12-28T20:00:00Z'))).toBe('2026-12-29');
    expect(istToday(new Date('2026-12-29T18:00:00Z'))).toBe('2026-12-29');
    expect(istToday(new Date('2026-12-29T18:31:00Z'))).toBe('2026-12-30');
  });

  it('a period of N days ends today and starts N-1 days before', () => {
    const now = new Date('2026-12-29T06:00:00Z');
    expect(periodRange(1, now)).toEqual({ from: '2026-12-29', to: '2026-12-29' });
    expect(periodRange(7, now)).toEqual({ from: '2026-12-23', to: '2026-12-29' });
    expect(periodRange(90, now)).toEqual({ from: '2026-10-01', to: '2026-12-29' });
  });

  it('writes durations in plain words', () => {
    expect(duration(0)).toBe('–');
    expect(duration(null)).toBe('–');
    expect(duration(45)).toBe('45 s');
    expect(duration(320)).toBe('5 min 20 s');
    expect(duration(3900)).toBe('1 h 05 min');
    expect(duration(660)).toBe('11 min');
  });

  it('shows times in India time', () => {
    expect(istStamp('2026-12-29T08:44:20Z')).toBe('29 Dec 2026, 14:14');
    expect(istStamp(null)).toBe('–');
    expect(istStamp('not a date')).toBe('–');
  });

  it('describes the device without gaps', () => {
    expect(deviceText(session())).toBe('Desktop · macOS · Chrome 131');
    expect(deviceText(session({ os: null, browser: null }))).toBe('Desktop');
    expect(deviceText(session({ deviceType: null, os: null, browser: null }))).toBe('–');
  });

  it('share is a whole percent and safe for an empty total', () => {
    expect(share(1, 3)).toBe(33);
    expect(share(5, 0)).toBe(0);
  });

  it('search looks at name, user name, role, IP, page and device', () => {
    const s = session();
    expect(matchesSearch(s, '')).toBe(true);
    expect(matchesSearch(s, 'asha')).toBe(true);
    expect(matchesSearch(s, '203.0.113')).toBe(true);
    expect(matchesSearch(s, 'dashboard')).toBe(true);
    expect(matchesSearch(s, 'macos')).toBe(true);
    expect(matchesSearch(s, 'zzz')).toBe(false);
  });

  it('shows a day as "29 Dec"', () => expect(dayText('2026-12-29')).toBe('29 Dec'));

  it('capitalises an all-capitals role and leaves mixed case alone', () => {
    expect(roleText('ROOT')).toBe('Root');
    expect(roleText('SiteSupervisor')).toBe('SiteSupervisor');
    expect(roleText(null)).toBe('Unknown');
  });

  it('orders screens by time and gives each its share', () => {
    const r = pageShares([{ page: 'A', seconds: 10, visits: 1 }, { page: 'B', seconds: 30, visits: 2 }]);
    expect(r.map(x => x.page)).toEqual(['B', 'A']);
    expect(r.map(x => x.pct)).toEqual([75, 25]);
  });

  it('picks the device icon kind', () => {
    expect(deviceKind('Mobile')).toBe('mobile');
    expect(deviceKind('Tablet')).toBe('tablet');
    expect(deviceKind(null)).toBe('desktop');
  });

  it('groups users under their role', () => {
    const g = roleGroups([
      { userId: 1, userName: 'b', fullName: 'Bee', role: 'ROOT', signIns: 2 },
      { userId: 2, userName: 'a', fullName: 'Ant', role: 'ROOT', signIns: 1 },
      { userId: 3, userName: 'c', fullName: 'Cat', role: 'Admin', signIns: 4 },
    ]);
    expect(g.map(x => x.role)).toEqual(['Admin', 'Root']);
    expect(g[1].users.map(u => u.name)).toEqual(['Ant', 'Bee']);
    expect(g[1].signIns).toBe(3);
  });

  describe('breakdowns', () => {
    const mk = (id: number, userId: number, ip: string, pages: { page: string; seconds: number; visits: number }[]): ActivitySession =>
      ({ id, userId, userName: 'u' + userId, fullName: 'User ' + userId, role: 'Root', ip, pages, pageSeconds: pages.reduce((n, p) => n + p.seconds, 0), lastSeenAt: '2026-12-30T04:00:00Z', deviceType: 'desktop', os: 'macOS', browser: 'Safari' }) as unknown as ActivitySession;
    const list = [
      mk(1, 10, '1.1.1.1', [{ page: 'Trips', seconds: 60, visits: 1 }, { page: 'Settings', seconds: 20, visits: 1 }]),
      mk(2, 10, '2.2.2.2', [{ page: 'Trips', seconds: 40, visits: 2 }]),
      mk(3, 11, '1.1.1.1', [{ page: 'Trips', seconds: 10, visits: 1 }]),
    ];

    it('filters sign-ins by user and by IP', () => {
      expect(sessionsOfUser(list, 10).map(s => s.id)).toEqual([1, 2]);
      expect(sessionsOfIp(list, '1.1.1.1').map(s => s.id)).toEqual([1, 3]);
    });

    it('adds module time over sign-ins, longest first', () => {
      const m = mergedShares(sessionsOfUser(list, 10));
      expect(m.map(x => [x.page, x.seconds, x.visits])).toEqual([['Trips', 100, 3], ['Settings', 20, 1]]);
    });

    it('lists who used a module and who used an IP', () => {
      expect(usersOfModule(list, 'Trips').map(r => [r.userId, r.seconds, r.signIns])).toEqual([[10, 100, 2], [11, 10, 1]]);
      expect(usersOfModule(list, 'Settings').map(r => r.userId)).toEqual([10]);
      expect(usersOfIp(list, '1.1.1.1').map(r => [r.userId, r.signIns])).toEqual([[10, 1], [11, 1]]);
    });
  });

  it('shows a position as lat, lng with 5 decimals', () => {
    expect(latLngText({ lat: 28.6139, lng: 77.209 })).toBe('28.61390, 77.20900');
    expect(latLngText({ lat: null, lng: 77.2 })).toBe('–');
  });

  it('shows the city, state and country when known, else the coordinates', () => {
    const s = { lat: 23.25993, lng: 77.41262 };
    expect(placeText(s)).toBe('23.25993, 77.41262');
    expect(placeText({ ...s, city: 'Bhopal', state: 'Madhya Pradesh', country: 'India' })).toBe('Bhopal, Madhya Pradesh, India');
    expect(placeText({ ...s, city: 'Delhi', state: 'Delhi', country: 'India' })).toBe('Delhi, India');
    expect(placeText({ ...s, city: null, state: 'Madhya Pradesh', country: 'India' })).toBe('Madhya Pradesh, India');
    expect(placeText({ lat: null, lng: null })).toBe('–');
  });
});
