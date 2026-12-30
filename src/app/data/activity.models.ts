/** Shapes of cog-core-api /api/activity (all times are ISO-8601 UTC strings). */

export interface StartRequest {
  app?: string;
  screen?: string;
  resumed?: boolean;
  location?: { lat: number; lng: number; accuracyM?: number };
}

export interface StartResponse {
  tracked: boolean;
  sessionId: number | null;
  /** How often to report, in seconds. Set by the server. */
  heartbeatSeconds: number;
  /** This app may not be used without a location (the server answered 428 when none was sent). */
  locationRequired?: boolean;
  /** Stop counting after this many seconds with no mouse, key or touch. 0 = never. */
  idleSeconds?: number;
  /** This user's role may open the User activity report (Beta setting activity.viewer-roles). */
  canView?: boolean;
}

/**
 * Time per module since the last report. moduleId and moduleName come from GET /auth/modules; null = a screen with
 * no module ("Other"). The server checks the id against its module table before storing it.
 */
export interface ReportRequest {
  pages: { moduleId: number | null; moduleName: string | null; seconds: number; visits: number }[];
  /** The module open now. */
  moduleId?: number | null;
  moduleName?: string | null;
  end?: boolean;
}

export interface PageTime {
  /** Beta module id (null = Other). */
  moduleId?: number | null;
  /** Module name, as shown. */
  page: string;
  seconds: number;
  visits: number;
}

export type SessionStatus = 'active' | 'signed-out' | 'closed';

export interface ActivitySession {
  id: number;
  userId: number;
  userName: string;
  fullName: string;
  role: string | null;
  app: string | null;
  loginAt: string;
  lastSeenAt: string;
  endedAt: string | null;
  status: SessionStatus;
  activeNow: boolean;
  resumed: boolean;
  currentPage: string | null;
  signedInSeconds: number;
  pageSeconds: number;
  pages: PageTime[];
  ip: string | null;
  deviceType: string | null;
  os: string | null;
  browser: string | null;
  screen: string | null;
  /** Only for roles allowed to see location. */
  lat: number | null;
  lng: number | null;
  accuracyM: number | null;
  /** City / state / country of lat-lng, looked up by the server; missing on older servers and until known. */
  city?: string | null;
  state?: string | null;
  country?: string | null;
  clientId: number | null;
  clientName: string | null;
}

export interface SessionsResponse {
  generatedAt: string;
  sessions: ActivitySession[];
  nextCursor: number | null;
}

export interface UserTotals {
  userId: number;
  userName: string;
  fullName: string;
  role: string | null;
  signIns: number;
  pageSeconds: number;
  lastSeenAt: string;
}

export interface IpTotals {
  ip: string;
  signIns: number;
  users: number;
  lastSeenAt: string;
}

export interface ActivitySummary {
  generatedAt: string;
  from: string;
  to: string;
  activeNow: number;
  signIns: number;
  users: number;
  totalPageSeconds: number;
  avgPageSecondsPerSession: number;
  byUser: UserTotals[];
  byPage: PageTime[];
  byIp: IpTotals[];
  /** Only for a superuser: sign-ins per client, for the client picker. */
  clients: ClientTotals[] | null;
}

export interface ClientTotals {
  clientId: number;
  name: string | null;
  signIns: number;
  users: number;
}

export interface ActivityQuery {
  /** First and last day, YYYY-MM-DD, India time. */
  from: string;
  to: string;
  app?: string;
  userId?: number;
  clientId?: number;
}
