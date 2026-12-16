import { KeyValueStore, pickBosonWsUrl, WS_BUCKET_KEY, WS_OVERRIDE_KEY } from './boson-ws-url';

const OLD = 'wss://telemetry.example/ws/live';
const NEW = 'wss://live.example/ws/live';

function memoryStore(initial: Record<string, string> = {}): KeyValueStore & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = v;
    },
  };
}

describe('pickBosonWsUrl', () => {
  it('uses the original host when there is no new host configured', () => {
    expect(pickBosonWsUrl({ bosonWsUrl: OLD }, memoryStore())).toEqual({ url: OLD, isNew: false });
  });

  it('uses the original host at 0 percent', () => {
    const s = memoryStore();
    expect(pickBosonWsUrl({ bosonWsUrl: OLD, bosonWsUrlNew: NEW, bosonWsNewPercent: 0 }, s).isNew).toBe(false);
  });

  it('uses the new host for everyone at 100 percent', () => {
    const s = memoryStore();
    expect(pickBosonWsUrl({ bosonWsUrl: OLD, bosonWsUrlNew: NEW, bosonWsNewPercent: 100 }, s, () => 0.99)).toEqual({ url: NEW, isNew: true });
  });

  it('splits browsers by their stored bucket and keeps the choice sticky', () => {
    const settings = { bosonWsUrl: OLD, bosonWsUrlNew: NEW, bosonWsNewPercent: 10 };
    const low = memoryStore();
    expect(pickBosonWsUrl(settings, low, () => 0.05).isNew).toBe(true); // bucket 5 < 10
    expect(low.data[WS_BUCKET_KEY]).toBe('5');
    expect(pickBosonWsUrl(settings, low, () => 0.9).isNew).toBe(true); // stays on the stored bucket

    const high = memoryStore();
    expect(pickBosonWsUrl(settings, high, () => 0.5).isNew).toBe(false); // bucket 50 >= 10
  });

  it('lets a tester force either host', () => {
    const settings = { bosonWsUrl: OLD, bosonWsUrlNew: NEW, bosonWsNewPercent: 0 };
    expect(pickBosonWsUrl(settings, memoryStore({ [WS_OVERRIDE_KEY]: 'new' })).url).toBe(NEW);
    expect(pickBosonWsUrl({ ...settings, bosonWsNewPercent: 100 }, memoryStore({ [WS_OVERRIDE_KEY]: 'old' })).url).toBe(OLD);
  });

  it('stays on the original host when storage is unavailable or throws', () => {
    const settings = { bosonWsUrl: OLD, bosonWsUrlNew: NEW, bosonWsNewPercent: 100 };
    expect(pickBosonWsUrl(settings, null).isNew).toBe(false);
    const broken: KeyValueStore = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(pickBosonWsUrl(settings, broken).isNew).toBe(false);
  });

  it('repairs a damaged stored bucket', () => {
    const s = memoryStore({ [WS_BUCKET_KEY]: 'abc' });
    const out = pickBosonWsUrl({ bosonWsUrl: OLD, bosonWsUrlNew: NEW, bosonWsNewPercent: 50 }, s, () => 0.2);
    expect(s.data[WS_BUCKET_KEY]).toBe('20');
    expect(out.isNew).toBe(true);
  });
});
