import {
  DopIncident,
  EscalationLevel,
  IncidentType,
} from './dop.models';

/**
 * Escalation rules of the Incident Register, in one place. They follow the tender's escalation
 * matrix (section 9.4) and the control-room duties (9.2, 9.3):
 *
 *  Incident            First response        Level 2 (Floor manager)     Level 3                       Target
 *  Route deviation     call driver in 5 min  if it lasts > 20 min        MMS unit in-charge, > 60 min  < 60 min
 *  Unscheduled stop    call driver in 5 min  if unresolved > 20 min      MMS unit in-charge, > 60 min  < 60 min
 *  Tamper / power cut  tell FM at once +     coordinate, vendor support, Parcel Directorate            < 4 hours
 *                      vendor ticket         notify Circle
 *  Panic / SOS         tell FM at once +     notify Circle, coordinate   Circle + Parcel Directorate   immediate
 *                      police if needed      with the driver contractor
 *  Device offline 15m  raise vendor ticket   confirm ticket, call driver  vendor, if > 4 hours         < 8 hours
 *
 * Every alert must also be acknowledged within 5 minutes.
 *
 * The tender gives no time for some steps. These are assumptions, marked below, so that the
 * timers have a number: Level 3 for tamper / power cut (60 min), the "immediate" target for a
 * panic alert (30 min), the time to confirm a vendor ticket (20 min), and a default for
 * incidents of type "Other".
 */
const MIN = 60_000;

export const ACK_WITHIN_MIN = 5;

export const LEVEL_LABEL: Record<EscalationLevel, string> = {
  1: 'Operator',
  2: 'Floor manager',
  3: 'Circle / HQ',
};

export interface EscalationPolicy {
  /** Minutes after which it moves to level 2 and level 3 (0 = straight away). */
  l2AfterMin: number;
  l3AfterMin: number;
  /** Who is responsible at each level. */
  names: [string, string, string];
  /** What the first person has to do. */
  firstResponse: string;
  /** Time allowed to solve it, minutes. */
  resolveMin: number;
  /** The vendor PMU must be told as soon as it happens (a ticket is expected). */
  vendorAtOnce: boolean;
}

const STANDARD: EscalationPolicy = {
  l2AfterMin: 20,
  l3AfterMin: 60,
  names: ['Operator', 'Floor manager', 'MMS unit in-charge'],
  firstResponse: 'Call the driver within 5 minutes',
  resolveMin: 60,
  vendorAtOnce: false,
};

const POLICIES: Record<IncidentType, EscalationPolicy> = {
  ROUTE_DEVIATION: STANDARD,
  LONG_STOPPAGE: STANDARD,
  // The tender (2.5 A.7 and A.8) asks for these alerts but gives no response times. ASSUMPTION for all five
  // below: treated like a route deviation, a little faster for a zone breach or skipped checkpoint.
  ZONE_ENTRY_EXIT: {
    l2AfterMin: 10, // assumption
    l3AfterMin: 30, // assumption
    names: ['Operator', 'Floor manager', 'MMS unit in-charge'],
    firstResponse: 'Call the driver and check if the zone entry or exit was approved',
    resolveMin: 60, // assumption
    vendorAtOnce: false,
  },
  ZONE_DELAY: { ...STANDARD, firstResponse: 'Call the driver and ask why the vehicle is delayed in the zone' },
  SKIPPED_CHECKPOINT: {
    l2AfterMin: 20, // assumption
    l3AfterMin: 60, // assumption
    names: ['Operator', 'Floor manager', 'MMS unit in-charge'],
    firstResponse: 'Call the driver and ask why the checkpoint was skipped',
    resolveMin: 120, // assumption
    vendorAtOnce: false,
  },
  NIGHT_DRIVING: {
    l2AfterMin: 30, // assumption
    l3AfterMin: 120, // assumption
    names: ['Operator', 'Floor manager', 'MMS unit in-charge'],
    firstResponse: 'Check if this night run is approved; if not, call the driver',
    resolveMin: 120, // assumption
    vendorAtOnce: false,
  },
  CONTINUOUS_DRIVING: {
    l2AfterMin: 20, // assumption
    l3AfterMin: 60, // assumption
    names: ['Operator', 'Floor manager', 'MMS unit in-charge'],
    firstResponse: 'Call the driver and ask him to take a rest break',
    resolveMin: 60, // assumption
    vendorAtOnce: false,
  },
  TAMPER: {
    l2AfterMin: 0,
    l3AfterMin: 60, // assumption: the tender gives no time for level 3
    names: ['Operator', 'Floor manager', 'Parcel Directorate'],
    firstResponse: 'Tell the floor manager at once and raise a vendor ticket',
    resolveMin: 4 * 60,
    vendorAtOnce: true,
  },
  POWER_CUT: {
    l2AfterMin: 0,
    l3AfterMin: 60, // assumption: the tender gives no time for level 3
    names: ['Operator', 'Floor manager', 'Parcel Directorate'],
    firstResponse: 'Tell the floor manager at once and raise a vendor ticket',
    resolveMin: 4 * 60,
    vendorAtOnce: true,
  },
  SOS: {
    l2AfterMin: 0,
    l3AfterMin: 0,
    names: ['Operator', 'Floor manager', 'Circle and Parcel Directorate'],
    firstResponse: 'Tell the floor manager at once; call the police if needed',
    resolveMin: 30, // assumption: the tender says "immediate" without a number
    vendorAtOnce: false,
  },
  DEVICE_FAULT: {
    l2AfterMin: 20, // assumption: the tender gives no time to confirm the ticket
    l3AfterMin: 4 * 60,
    names: ['Operator', 'Floor manager', 'Vendor PMU'],
    firstResponse: 'Raise a vendor support ticket',
    resolveMin: 8 * 60,
    vendorAtOnce: true,
  },
  OTHER: {
    l2AfterMin: 20,
    l3AfterMin: 60,
    names: ['Operator', 'Floor manager', 'Circle / HQ'],
    firstResponse: 'Contact the driver and note the reason',
    resolveMin: 4 * 60,
    vendorAtOnce: false,
  },
};

export function policyFor(type: IncidentType): EscalationPolicy {
  return POLICIES[type];
}

export function levelName(type: IncidentType, level: EscalationLevel): string {
  return POLICIES[type].names[level - 1];
}

export interface IncidentTimers {
  /** The level that should be handling it now. */
  level: EscalationLevel;
  levelLabel: string;
  /** Milliseconds until it must be acknowledged; negative when late; null once acknowledged. */
  ackLeftMs: number | null;
  /** When it moves up the next level and how long that is from now; null at the top or when closed. */
  nextLevel: EscalationLevel | null;
  nextLevelLabel: string | null;
  nextLevelAt: number | null;
  nextLevelInMs: number | null;
  /** Deadline for solving it and the time left (negative when late). */
  resolveBy: number;
  resolveLeftMs: number;
  /** Share of the solving time already used, 0-100 (for the progress bar). */
  usedPct: number;
  pastResolveDeadline: boolean;
  /** The vendor PMU should have been told by now but no ticket was raised. */
  needsVendor: boolean;
  /** Route deviation or stoppage still pending after 60 minutes (a control-room target is broken). */
  kpiBreach: boolean;
  closed: boolean;
}

/** Escalation level, deadlines and warnings of an incident at a given moment. */
export function incidentTimers(i: DopIncident, now: number): IncidentTimers {
  const p = policyFor(i.type);
  const ackMin = i.ackMinutes ?? ACK_WITHIN_MIN;
  const l2AfterMin = i.l2AfterMin ?? p.l2AfterMin;
  const l3AfterMin = i.l3AfterMin ?? p.l3AfterMin;
  const resolveMin = i.resolveMin ?? p.resolveMin;
  const closed = i.status === 'resolved';
  const end = closed ? (i.resolvedAt ?? now) : now;
  const ageMs = Math.max(0, end - i.openedAt);

  const byAge: EscalationLevel =
    ageMs >= l3AfterMin * MIN ? 3 : ageMs >= l2AfterMin * MIN ? 2 : 1;
  const level = (i.forcedLevel !== null && i.forcedLevel > byAge ? i.forcedLevel : byAge) as EscalationLevel;

  let nextLevel: EscalationLevel | null = null;
  let nextLevelAt: number | null = null;
  if (!closed && level < 3) {
    nextLevel = (level + 1) as EscalationLevel;
    nextLevelAt = i.openedAt + (level === 1 ? l2AfterMin : l3AfterMin) * MIN;
  }

  const window = resolveMin * MIN;
  const resolveBy = i.openedAt + window;
  const pastResolveDeadline = !closed && now > resolveBy;
  return {
    level,
    levelLabel: p.names[level - 1],
    ackLeftMs:
      i.acknowledgedAt === null && !closed
        ? i.openedAt + ackMin * MIN - now
        : null,
    nextLevel,
    nextLevelLabel: nextLevel ? p.names[nextLevel - 1] : null,
    nextLevelAt,
    nextLevelInMs: nextLevelAt === null ? null : nextLevelAt - now,
    resolveBy,
    resolveLeftMs: resolveBy - now,
    usedPct: Math.min(100, Math.round((ageMs / window) * 100)),
    pastResolveDeadline,
    needsVendor:
      !closed &&
      p.vendorAtOnce &&
      i.vendorTicket === null &&
      ageMs > ackMin * MIN,
    kpiBreach:
      !closed &&
      (i.type === 'ROUTE_DEVIATION' || i.type === 'LONG_STOPPAGE') &&
      ageMs > 60 * MIN,
    closed,
  };
}

/** "12:05" for under an hour, "2 h 10 min" above; late values get the same text (caller adds "late"). */
export function timerText(ms: number): string {
  const total = Math.abs(Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h} h ${String(m).padStart(2, '0')} min`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** The solving time as a short phrase, for example "60 min" or "4 h". */
export function solveWindowText(type: IncidentType, overrideMin?: number): string {
  const min = overrideMin ?? policyFor(type).resolveMin;
  return min % 60 === 0 && min >= 60 ? `${min / 60} h` : `${min} min`;
}

/** How long a resolved incident took. */
export function durationText(fromMs: number, toMs: number): string {
  const min = Math.max(0, Math.round((toMs - fromMs) / MIN));
  const h = Math.floor(min / 60);
  return h > 0 ? `${h} h ${min % 60} min` : `${min} min`;
}
