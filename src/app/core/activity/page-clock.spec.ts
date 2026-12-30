import { PageClock } from './page-clock';

describe('PageClock', () => {
  let t = 0;
  const now = (): number => t;
  const at = (ms: number): void => {
    t = ms;
  };

  beforeEach(() => at(0));

  it('counts whole seconds on the open page and keeps the leftover', () => {
    const c = new PageClock(now);
    c.setPage('Dashboard');
    at(10_500);
    expect(c.drain()).toEqual([{ page: 'Dashboard', seconds: 10, visits: 1 }]);
    at(12_000); // 0.5 s carried over + 1.5 s = 2 s
    expect(c.drain()).toEqual([{ page: 'Dashboard', seconds: 2, visits: 0 }]);
  });

  it('moving to another page counts a visit and splits the time', () => {
    const c = new PageClock(now);
    c.setPage('Dashboard');
    at(30_000);
    c.setPage('Reports');
    at(50_000);
    const out = c.drain();
    expect(out).toContain(jasmine.objectContaining({ page: 'Dashboard', seconds: 30, visits: 1 }));
    expect(out).toContain(jasmine.objectContaining({ page: 'Reports', seconds: 20, visits: 1 }));
  });

  it('staying on the same page is not a new visit', () => {
    const c = new PageClock(now);
    c.setPage('Dashboard');
    c.setPage('Dashboard');
    at(5000);
    expect(c.drain()).toEqual([{ page: 'Dashboard', seconds: 5, visits: 1 }]);
  });

  it('does not count time while the tab is hidden', () => {
    const c = new PageClock(now);
    c.setPage('Dashboard');
    at(20_000);
    c.setVisible(false);
    at(500_000);
    c.setVisible(true);
    at(510_000);
    expect(c.drain()).toEqual([{ page: 'Dashboard', seconds: 30, visits: 1 }]);
  });

  it('a long gap (laptop asleep) adds at most one capped step', () => {
    const c = new PageClock(now, 90_000);
    c.setPage('Dashboard');
    at(8 * 3600_000);
    expect(c.drain()).toEqual([{ page: 'Dashboard', seconds: 90, visits: 1 }]);
  });

  it('has nothing to report when nothing happened', () => {
    const c = new PageClock(now);
    expect(c.drain()).toEqual([]);
    c.setPage('Dashboard');
    c.drain();
    expect(c.drain()).toEqual([]);
  });

  it('restore puts failed seconds and visits back, added to what came since', () => {
    const c = new PageClock(now);
    c.setPage('Dashboard');
    at(10_000);
    const failed = c.drain();
    at(15_000);
    c.restore(failed);
    expect(c.drain()).toEqual([{ page: 'Dashboard', seconds: 15, visits: 1 }]);
  });

  it('does not count while idle, and resumes on activity', () => {
    const c = new PageClock(now);
    c.setPage('Reports');
    at(20_000);
    c.setIdle(true);
    at(600_000); // walked away
    expect(c.isIdle).toBeTrue();
    c.setIdle(false);
    at(605_000);
    expect(c.drain()).toEqual([{ page: 'Reports', seconds: 25, visits: 1 }]);
  });

  it('needs both: visible and not idle', () => {
    const c = new PageClock(now);
    c.setPage('X');
    c.setIdle(true);
    at(10_000);
    c.setVisible(false);
    c.setVisible(true); // visible again, but still idle
    at(20_000);
    c.setIdle(false);
    at(23_000);
    expect(c.drain()).toEqual([{ page: 'X', seconds: 3, visits: 1 }]);
  });
});
