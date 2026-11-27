/**
 * What each demo account is for, shown on the login page of the demo (showcase) site. Plain words, written from the tender's role list
 * (Annexure-II, INT-DOP-08: HQ, Circle, Division, RMS, CRO, FM, Auditor, Viewer) and the shift / escalation rules (3 shifts of
 * 1 floor manager + 2 operators; level 1 operator 5 min, level 2 floor manager, level 3 MMS / Circle).
 * The permissions behind each user are in demo-accounts.ts. Everything here is sample data held inside the app.
 */
import type { DemoGuideEntry } from './demo-guide.types';

export const DEMO_GUIDE: DemoGuideEntry[] = [
  {
    username: 'demo',
    title: 'HQ Administrator',
    sees: 'Every circle, every screen, including Settings.',
    can: 'Everything: users and roles, alert rules, audit log, privacy, report schedules, tickets, contacts.',
    tryFirst: 'Settings > Users & roles, then Alert rules and Audit log.',
  },
  {
    username: 'fm',
    title: 'Floor Manager (FM)',
    sees: 'All vehicles in every circle. Gets SOS, tamper and power-cut alerts at once.',
    can: 'Run the shift: acknowledge and resolve alerts, raise tickets, write the shift log and hand over the shift, keep the contacts list.',
    tryFirst: 'Alerts & Incidents > Shift log, then Incident register.',
  },
  {
    username: 'cro',
    title: 'Control Room Operator (CRO)',
    sees: 'The live map and all vehicles.',
    can: 'Acknowledge alerts within the 5-minute target, raise tickets, write shift entries.',
    tryFirst: 'Control Room, then Alerts & Incidents > Alerts.',
  },
  {
    username: 'rms',
    title: 'RMS / MMS Unit In-charge',
    sees: 'Only the Karnataka circle.',
    can: 'Acknowledge alerts, raise tickets and report breakdowns for the unit\'s vehicles. Cannot change settings.',
    tryFirst: 'Hub & Trips, then Device Health > Tickets.',
  },
  {
    username: 'circle',
    title: 'Circle Officer',
    sees: 'Only the Delhi circle.',
    can: 'Watch the circle\'s fleet and trips, acknowledge alerts, read reports.',
    tryFirst: 'Dashboard, then Reports.',
  },
  {
    username: 'division',
    title: 'Division Officer',
    sees: 'Only the Maharashtra circle (sample data has circles, not divisions yet; a division will be a slice of a circle).',
    can: 'Watch the fleet and trips, acknowledge alerts, read reports.',
    tryFirst: 'Hub & Trips, then Alerts & Incidents > SLA.',
  },
  {
    username: 'auditor',
    title: 'Auditor',
    sees: 'Every circle, read-only, including users, roles and the audit log.',
    can: 'Look and export. Cannot change or acknowledge anything.',
    tryFirst: 'Settings > Audit log, then Users & roles.',
  },
  {
    username: 'viewer',
    title: 'Viewer',
    sees: 'Every circle on the operational screens, read-only. No Settings.',
    can: 'Look only: no buttons that change data.',
    tryFirst: 'Dashboard, then Control Room.',
  },
];
