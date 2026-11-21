/**
 * The numbers that decide when something is an alert, late or slow. The control room can change
 * them on the Alert Rules screen (Configurator). Demo: kept in this browser only.
 *
 * Which of these come from the tender (section 9.4)?  Offline 15 min and the 5-minute
 * acknowledgement are in the tender. The others are ASSUMPTIONS to confirm with India Post:
 * speed limit, on-time grace, late limit, stoppage minutes, deviation distance.
 */
export interface DopSettings {
  /** Above this speed the platform raises an over-speed alert. */
  speedLimitKmph: number;
  /** A trip within this many minutes of the timetable is on time. */
  onTimeGraceMin: number;
  /** This many minutes behind the timetable counts as late. */
  lateMin: number;
  /** A halt away from a stop for this long raises a stoppage alert. */
  stoppageMin: number;
  /** A trip this far from its planned route raises a deviation alert. */
  deviationKm: number;
  /** A device silent for this long raises an offline alert (tender: 15). */
  offlineMin: number;
  /** Night driving is restricted from this hour (0 to 23) ... ASSUMPTION: the tender does not give the hours. */
  nightStartHour: number;
  /** ... until this hour (0 to 23). */
  nightEndHour: number;
  /** Driving without a break for this long raises a continuous-driving alert. ASSUMPTION: not in the tender. */
  maxContinuousDrivingMin: number;
}

export const DEFAULT_SETTINGS: DopSettings = {
  speedLimitKmph: 80,
  onTimeGraceMin: 5,
  lateMin: 30,
  stoppageMin: 20,
  deviationKm: 2,
  offlineMin: 15,
  nightStartHour: 22,
  nightEndHour: 6,
  maxContinuousDrivingMin: 240,
};

/** Allowed range of each setting, for the form. */
export const SETTING_LIMITS: Record<keyof DopSettings, { min: number; max: number; unit: string }> = {
  speedLimitKmph: { min: 30, max: 140, unit: 'km/h' },
  onTimeGraceMin: { min: 0, max: 30, unit: 'min' },
  lateMin: { min: 10, max: 180, unit: 'min' },
  stoppageMin: { min: 5, max: 180, unit: 'min' },
  deviationKm: { min: 0.5, max: 20, unit: 'km' },
  offlineMin: { min: 5, max: 40, unit: 'min' },
  nightStartHour: { min: 0, max: 23, unit: 'o\'clock' },
  nightEndHour: { min: 0, max: 23, unit: 'o\'clock' },
  maxContinuousDrivingMin: { min: 60, max: 600, unit: 'min' },
};

const KEY = 'dop.settings';

function load(): DopSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return clean({ ...DEFAULT_SETTINGS, ...JSON.parse(raw) });
  } catch {
    /* use the defaults */
  }
  return { ...DEFAULT_SETTINGS };
}

function clean(s: DopSettings): DopSettings {
  const out = { ...s };
  (Object.keys(SETTING_LIMITS) as (keyof DopSettings)[]).forEach(k => {
    const { min, max } = SETTING_LIMITS[k];
    const v = Number(out[k]);
    out[k] = Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : DEFAULT_SETTINGS[k];
  });
  return out;
}

let current: DopSettings = load();

/** The settings now in force. Read it when you need a value (do not keep it for long). */
export function dopSettings(): DopSettings {
  return current;
}

export function saveDopSettings(s: DopSettings): DopSettings {
  current = clean(s);
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* the change lasts until the page is reloaded */
  }
  return current;
}

export function resetDopSettings(): DopSettings {
  return saveDopSettings({ ...DEFAULT_SETTINGS });
}
