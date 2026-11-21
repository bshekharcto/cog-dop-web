import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, tap } from 'rxjs';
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
 * Scheduled reports: backed by cog-core-api (/api/dop/reports/schedules) with local cache fallback.
 */
@Injectable({ providedIn: 'root' })
export class ReportScheduleService {
  private readonly http = inject(HttpClient);
  private readonly api = environment.apiUrl;

  load(): Observable<ReportSchedule[]> {
    return this.http.get<BackendScheduleDTO[]>(`${this.api}/dop/reports/schedules`).pipe(
      map(rows => (Array.isArray(rows) ? rows.map(fromDto) : [])),
      tap(rows => this.write(rows)),
      catchError(() => of(this.list()))
    );
  }

  create(s: Omit<ReportSchedule, 'id' | 'createdAt'>): Observable<ReportSchedule> {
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
      }),
      catchError(() => {
        const created: ReportSchedule = { ...s, id: 'S' + Date.now().toString(36), createdAt: Date.now() };
        this.write([...this.list(), created]);
        return of(created);
      })
    );
  }

  delete(id: string): Observable<void> {
    return this.http.delete<void>(`${this.api}/dop/reports/schedules/${id}`).pipe(
      tap(() => this.remove(id)),
      catchError(() => {
        this.remove(id);
        return of(undefined);
      })
    );
  }

  list(): ReportSchedule[] {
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
    try {
      localStorage.setItem(KEY, JSON.stringify(v));
    } catch {
      /* storage blocked: the list just does not persist */
    }
  }
}
