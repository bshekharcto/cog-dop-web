import { Injectable } from '@angular/core';

/** A position as the server wants it (see StartRequest.location). */
export interface Place {
  lat: number;
  lng: number;
  /** The browser's estimate of how far off the position may be, in metres. */
  accuracyM: number;
}

/** Why a position could not be read. 'denied' = the person (or the browser settings) said no. */
/** 'system' = the site is allowed in the browser but the computer itself (Location Services) refuses the browser. */
export type LocationProblem = 'denied' | 'system' | 'unavailable' | 'timeout' | 'insecure' | 'unsupported';

/** Where the person can switch location back on, for the steps shown on the sign-in screen. */
export interface LocationHelp {
  browser: 'Chrome' | 'Edge' | 'Firefox' | 'Safari' | 'your browser';
  system: 'Windows' | 'macOS' | 'your computer';
  /** Steps for allowing this site in the browser. */
  siteSteps: string[];
  /** Steps for allowing the browser itself in the computer's Location Services. */
  systemSteps: string[];
}

const FRESH_MS = 10 * 60_000;

/**
 * The device's own position (GPS, Wi-Fi or mobile network, as the browser works it out). The sign-in screen asks for
 * it BEFORE it sends the password, so nobody gets in without location; the activity tracker reuses that same position
 * for the sign-in record instead of asking again. Browsers only give it to https pages (and localhost).
 */
@Injectable({ providedIn: 'root' })
export class DeviceLocationService {
  private last: { place: Place; at: number } | null = null;

  /** The last position read, if it is recent enough to record with a sign-in. */
  fresh(maxAgeMs: number = FRESH_MS): Place | null {
    return this.last && Date.now() - this.last.at < maxAgeMs ? this.last.place : null;
  }

  /** Reloads the page: a browser that blocked location keeps saying no until then, even after the setting was changed. */
  reload(): void {
    window.location.reload();
  }

  forget(): void {
    this.last = null;
  }

  /** Asks the browser where the device is (it shows its Allow / Block popup the first time). */
  async get(): Promise<Place | LocationProblem> {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return 'unsupported';
    if (typeof window !== 'undefined' && window.isSecureContext === false) return 'insecure';
    let r = await this.read({ enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 });
    // many computers have no GPS and time out on a precise fix: take the ordinary one
    if (typeof r === 'string' && r !== 'denied') r = await this.read({ enableHighAccuracy: false, timeout: 15_000, maximumAge: 60_000 });
    // Allowed for the site yet refused: the computer's own Location Services is blocking the browser.
    if (r === 'denied' && (await this.state()) === 'granted') r = 'system';
    if (typeof r !== 'string') this.last = { place: r, at: Date.now() };
    return r;
  }

  /** The browser's saved answer for this site, without asking. 'unknown' when the browser cannot say. */
  async state(): Promise<'granted' | 'denied' | 'prompt' | 'unknown'> {
    try {
      const s = await navigator.permissions?.query({ name: 'geolocation' });
      return s ? s.state : 'unknown';
    } catch {
      return 'unknown';
    }
  }

  /** Calls `fn` when the person changes the site's location permission in the browser. Returns the way to stop. */
  onPermissionChange(fn: () => void): () => void {
    let status: PermissionStatus | undefined;
    let gone = false;
    navigator.permissions
      ?.query({ name: 'geolocation' })
      .then(s => {
        if (gone) return;
        status = s;
        s.onchange = fn;
      })
      .catch(() => undefined);
    return () => {
      gone = true;
      if (status) status.onchange = null;
    };
  }

  private read(options: PositionOptions): Promise<Place | LocationProblem> {
    return new Promise(resolve =>
      navigator.geolocation.getCurrentPosition(
        p => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: Math.round(p.coords.accuracy) }),
        e => resolve(e.code === e.PERMISSION_DENIED ? 'denied' : e.code === e.TIMEOUT ? 'timeout' : 'unavailable'),
        options
      )
    );
  }
}

/** Steps for switching location on again, for the browser and computer in use (Windows and macOS). */
export function locationHelp(userAgent: string = typeof navigator === 'undefined' ? '' : navigator.userAgent): LocationHelp {
  const ua = userAgent;
  const system: LocationHelp['system'] = /Windows/i.test(ua) ? 'Windows' : /Mac OS X|Macintosh/i.test(ua) ? 'macOS' : 'your computer';
  const browser: LocationHelp['browser'] = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) ? 'Safari' : 'your browser';
  const site: string[] = [];
  if (browser === 'Safari') {
    site.push('Open Safari ▸ Settings ▸ Websites ▸ Location.', 'Find this website and choose Allow.');
  } else if (browser === 'Firefox') {
    site.push('Click the icon at the left of the address bar (next to the web address).', 'Next to “Use your location”, remove the Blocked setting (click the ✕).');
  } else if (browser === 'Chrome' || browser === 'Edge') {
    site.push('Click the lock icon at the left of the address bar.', 'Set Location to Allow (open “Site settings” if you do not see it).');
  } else {
    site.push('Open this site’s settings from the address bar.', 'Set Location to Allow.');
  }
  const name = browser === 'your browser' ? 'your browser' : browser;
  const systemSteps: string[] = [];
  if (system === 'macOS') {
    systemSteps.push('Open System Settings ▸ Privacy & Security ▸ Location Services.', `Switch Location Services on and tick ${name}.`);
  } else if (system === 'Windows') {
    systemSteps.push('Open Settings ▸ Privacy & security ▸ Location.', `Switch Location services on and allow ${name} (desktop apps) to use your location.`);
  } else {
    systemSteps.push('Turn on location services for this computer, and allow your browser to use them.');
  }
  site.push('Come back here and press “Reload and try again”.');
  systemSteps.push('Come back here and press “Reload and try again” (restart the browser if it still fails).');
  return { browser, system, siteSteps: site, systemSteps };
}
