import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, catchError, map, of, tap } from 'rxjs';
import { AuthService } from '../core/auth.service';
import { environment } from '../../environments/environment';

export type Frequency = 'daily' | 'weekly' | 'monthly';

export interface ReportSchedule {
  id: string;
  reportId: string;
  routeId: string;
  frequency: Frequency;
  /** Time of day it should be ready, "HH:mm". */
  time: string;
  /** Who should get it (e-mail addresses, separated by commas). */
  recipients: string;
  createdAt: number;
}

export interface ReportRun {
  id: number;
  scheduleId: number | null;
  reportCode: string;
  periodFrom: string;
  periodTo: string;
  recipients: string;
  sentAt: string | null;
  status: string;
}

interface BackendScheduleDTO {
  id?: number | string;
  reportCode?: string;
  routeFilter?: string;
  frequency?: string;
  timeOfDay?: string;
  recipients?: string;
  active?: boolean;
}

const KEY = 'dop.reportSchedules';

function fromDto(d: BackendScheduleDTO): ReportSchedule {
  const freqRaw = (d.frequency ?? 'daily').toLowerCase();
  const frequency: Frequency = freqRaw === 'weekly' || freqRaw === 'monthly' ? freqRaw : 'daily';
  const rawTime = d.timeOfDay ?? '09:00';
  return {
    id: String(d.id ?? ''),
    reportId: d.reportCode ?? '',
    routeId: d.routeFilter ?? '',
    frequency,
    time: rawTime.length >= 5 ? rawTime.slice(0, 5) : '09:00',
    recipients: d.recipients ?? '',
    createdAt: Date.now(),
  };
}

/**
 * Scheduled reports: backed by cog-core-api (/api/dop/reports/schedules). In live mode a failed save, delete or
 * load is reported to the caller, never turned into fake success; localStorage only mirrors the last good list
 * (and is the store for demo sessions).
 */
@Injectable({ providedIn: 'root' })
export class ReportScheduleService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly api = environment.apiUrl;
  readonly runs = signal<ReportRun[]>([]);
  /** True while the last read of the run history failed, so the page can say so instead of showing an empty list (BUG-32). */
  readonly runsFailed = signal(false);

  refreshRuns(): Observable<ReportRun[]> {
    if (this.auth.isDemoSession()) return of([]);
    return this.http.get<ReportRun[]>(`${this.api}/dop/reports/runs`).pipe(
      map(rows => (Array.isArray(rows) ? rows : [])),
      tap(rows => {
        this.runs.set(rows);
        this.runsFailed.set(false);
      }),
      catchError(() => {
        this.runsFailed.set(true);
        return of(this.runs()); // the last loaded runs stay available
      })
    );
  }

  runServerSchedule(id: string): Observable<ReportRun | null> {
    if (this.auth.isDemoSession()) return of(null);
    return this.http.post<ReportRun>(`${this.api}/dop/reports/schedules/${id}/run`, {}).pipe(
      tap(() => this.refreshRuns().subscribe())
    );
  }

  load(): Observable<ReportSchedule[]> {
    if (this.auth.isDemoSession()) return of(this.list());
    return this.http.get<BackendScheduleDTO[]>(`${this.api}/dop/reports/schedules`).pipe(
      map(rows => (Array.isArray(rows) ? rows.map(fromDto) : [])),
      tap(rows => this.write(rows))
    );
  }

  create(s: Omit<ReportSchedule, 'id' | 'createdAt'>): Observable<ReportSchedule> {
    if (this.auth.isDemoSession()) {
      const created: ReportSchedule = { ...s, id: 'S' + Date.now().toString(36), createdAt: Date.now() };
      this.write([...this.list(), created]);
      return of(created);
    }
    const body = {
      reportCode: s.reportId,
      routeFilter: s.routeId || null,
      frequency: s.frequency.toUpperCase(),
      timeOfDay: s.time.length === 5 ? `${s.time}:00` : s.time,
      recipients: s.recipients,
      active: true,
    };
    return this.http.post<BackendScheduleDTO>(`${this.api}/dop/reports/schedules`, body).pipe(
      map(dto => fromDto(dto)),
      tap(created => {
        const next = [...this.list().filter(x => x.id !== created.id), created];
        this.write(next);
      })
    );
  }

  delete(id: string): Observable<void> {
    if (this.auth.isDemoSession()) {
      this.remove(id);
      return of(undefined);
    }
    return this.http.delete(`${this.api}/dop/reports/schedules/${id}`, { responseType: 'text' }).pipe(
      tap(() => this.remove(id)),
      map(() => undefined)
    );
  }

  list(): ReportSchedule[] {
    if (!this.auth.isDemoSession()) return []; // live schedules come from the server only: browser storage is shared with demo sessions and other users
    try {
      const raw = localStorage.getItem(KEY);
      const v = raw ? (JSON.parse(raw) as ReportSchedule[]) : [];
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  }

  add(s: Omit<ReportSchedule, 'id' | 'createdAt'>): ReportSchedule[] {
    const next = [
      ...this.list(),
      { ...s, id: 'S' + Date.now().toString(36), createdAt: Date.now() },
    ];
    this.write(next);
    return next;
  }

  remove(id: string): ReportSchedule[] {
    const next = this.list().filter(s => s.id !== id);
    this.write(next);
    return next;
  }

  private write(v: ReportSchedule[]): void {
    if (!this.auth.isDemoSession()) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(v));
    } catch {
      /* storage blocked: the list just does not persist */
    }
  }
}
