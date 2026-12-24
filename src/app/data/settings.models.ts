import { Page, PageQuery } from './dop.models';

// ---- Audit log (tender 2.4 B: log access management, audit trails) -------------------------------

export type AuditAction =
  | 'login' | 'logout' | 'failed-login' | 'ack-alert' | 'resolve-incident' | 'raise-ticket' | 'close-ticket'
  | 'change-alert-rule' | 'export-report' | 'user-create' | 'user-edit' | 'user-delete' | 'role-create' | 'role-edit'
  | 'role-delete' | 'privacy-change' | 'run-mis'
  | 'contact-change' | 'breakdown-dispatch' | 'schedule-change' | 'shift-log' | 'update-ticket';

export const AUDIT_ACTION_LABEL: Record<AuditAction, string> = {
  login: 'Login',
  logout: 'Logout',
  'failed-login': 'Failed login',
  'ack-alert': 'Acknowledge alert',
  'resolve-incident': 'Resolve incident',
  'raise-ticket': 'Raise ticket',
  'close-ticket': 'Close ticket',
  'change-alert-rule': 'Change alert rule',
  'export-report': 'Export report',
  'user-create': 'Create user',
  'user-edit': 'Edit user',
  'user-delete': 'Delete user',
  'role-create': 'Create role',
  'role-edit': 'Edit role',
  'role-delete': 'Delete role',
  'privacy-change': 'Change privacy setting',
  'run-mis': 'Run MIS template',
  'contact-change': 'Change contact',
  'breakdown-dispatch': 'Breakdown dispatch',
  'schedule-change': 'Change report schedule',
  'shift-log': 'Shift log entry',
  'update-ticket': 'Update ticket',
};

export interface AuditEntry {
  id: string;
  /** Epoch ms. */
  at: number;
  user: string;
  role: string;
  action: AuditAction;
  /** What it was done to, e.g. "vehicle DL01 AB 1234" or "incident INC-20417". */
  object: string;
  result: 'success' | 'denied';
  /** Masked sample address, e.g. "10.20.x.x · Chrome". */
  source: string;
}

export interface AuditQuery extends PageQuery {
  /** yyyy-mm-dd, inclusive; '' = no limit. */
  from: string;
  to: string;
  user: string;
  action: AuditAction | '';
  result: 'success' | 'denied' | '';
  q: string;
}

export interface AuditList extends Page<AuditEntry> {
  /** Every user that appears in the log, for the user filter. */
  users: string[];
}

// ---- Privacy and consent (tender 2.4 B: DPDP Act, anonymisation, consent, retention) -------------

export interface PersonalDataItem {
  key: string;
  label: string;
  purpose: string;
  retentionMonths: number;
}

export interface PrivacySettings {
  items: PersonalDataItem[];
  maskDriverPhone: boolean;
  driverIdInsteadOfName: boolean;
  anonymiseOld: boolean;
  anonymiseAfterMonths: number;
}

export type ConsentStatus = 'given' | 'withdrawn' | 'pending';

export interface ConsentRecord {
  id: string;
  driverName: string;
  driverId: string;
  status: ConsentStatus;
  /** yyyy-mm-dd; '' while pending. */
  date: string;
  how: string;
}

export interface ConsentQuery extends PageQuery {
  status: ConsentStatus | '';
  q: string;
}

export interface ConsentList extends Page<ConsentRecord> {
  counts: Record<ConsentStatus, number>;
}

export interface DataRequest {
  id: string;
  type: 'access' | 'erasure';
  who: string;
  raisedOn: string;
  status: 'open' | 'in progress' | 'done';
  note: string;
}

// ---- Alert delivery (tender 2.4 B: SMS, WhatsApp (optional), email, dashboard) -------------------

export type DeliveryLevel = 1 | 2 | 3;

export interface DeliveryChannels {
  sms: boolean;
  whatsapp: boolean;
  email: boolean;
}

export interface Recipient {
  name: string;
  mobile: string;
  email: string;
}

/**
 * One escalation rule of the client (Beta escalation_setting): `afterMinutes` after an alert of `alertType` opens it is
 * at `level`, and users with role `roleId` get it. Read only in the app; set up by the platform team.
 * `alertType` DEFAULT applies to every type without its own rows.
 */
export interface EscalationRule {
  id: number;
  alertType: string;
  level: number;
  afterMinutes: number;
  roleId: number | null;
  roleLabel: string;
  channels: string;
}

export interface DeliveryRules {
  /** The channels used at level 1, 2 and 3 (the dashboard is always on). One set per level, the same for every alert type. */
  channels: Record<DeliveryLevel, DeliveryChannels>;
  recipients: Record<DeliveryLevel, Recipient[]>;
  /** Minutes before an alert that nobody dealt with moves to level 2, and from there to level 3. */
  level2AfterMin: number;
  level3AfterMin: number;
}

export const DELIVERY_LEVELS: { id: DeliveryLevel; label: string }[] = [
  { id: 1, label: 'Operator' },
  { id: 2, label: 'Floor manager' },
  { id: 3, label: 'Circle / MMS' },
];
