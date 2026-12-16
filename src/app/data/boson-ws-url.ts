/**
 * Which Boson WebSocket address this browser uses: the original host, or the separate live-stream server.
 *
 * The new host takes over gradually, with no load balancer in between:
 *  - `bosonWsNewPercent` (environment) is the share of browsers that use the new host. 0 = nobody (the default).
 *  - Each browser keeps a random bucket 0..99 in localStorage, so it stays on the same host between visits and the share
 *    is stable. A browser is on the new host when its bucket is below the percentage.
 *  - A tester can force a host in the browser console: localStorage.setItem('bosonWs', 'new') or 'old'
 *    (remove the key to go back to the percentage rule).
 * Both hosts run the same Boson code against the same Redis, so a ticket from Beta works on either.
 */
export interface WsHostSettings {
  bosonWsUrl: string;
  bosonWsUrlNew?: string;
  bosonWsNewPercent?: number;
}

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface WsTarget {
  url: string;
  isNew: boolean;
}

export const WS_OVERRIDE_KEY = 'bosonWs';
export const WS_BUCKET_KEY = 'bosonWsBucket';

export function pickBosonWsUrl(
  settings: WsHostSettings,
  store: KeyValueStore | null,
  random: () => number = Math.random,
): WsTarget {
  const original: WsTarget = { url: settings.bosonWsUrl, isNew: false };
  const fresh = settings.bosonWsUrlNew;
  if (!fresh) return original;
  const newHost: WsTarget = { url: fresh, isNew: true };

  try {
    const forced = store?.getItem(WS_OVERRIDE_KEY);
    if (forced === 'new') return newHost;
    if (forced === 'old') return original;

    const percent = Math.min(100, Math.max(0, Number(settings.bosonWsNewPercent ?? 0)));
    if (!store || !(percent > 0)) return original;

    let bucket = Number(store.getItem(WS_BUCKET_KEY));
    if (!Number.isInteger(bucket) || bucket < 0 || bucket > 99 || store.getItem(WS_BUCKET_KEY) === null) {
      bucket = Math.floor(random() * 100);
      store.setItem(WS_BUCKET_KEY, String(bucket));
    }
    return bucket < percent ? newHost : original;
  } catch {
    // Storage blocked (private mode, policy): never risk the new host without a stable choice.
    return original;
  }
}

/** localStorage, or null where it is missing or blocked (accessing it can throw in some browsers). */
export function browserStore(): KeyValueStore | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
