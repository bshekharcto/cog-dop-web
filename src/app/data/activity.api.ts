import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { ActivityQuery, ActivitySummary, SessionsResponse, StartRequest, StartResponse } from './activity.models';

/** cog-core-api /api/activity. The report call is made by the tracker itself (fetch, so it can outlive the page). */
@Injectable({ providedIn: 'root' })
export class ActivityApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/activity`;

  start(body: StartRequest): Observable<StartResponse> {
    return this.http.post<StartResponse>(`${this.base}/start`, body);
  }

  sessions(q: ActivityQuery, cursor: number | null, size = 50): Observable<SessionsResponse> {
    let p = this.params(q).set('size', size);
    if (cursor != null) p = p.set('cursor', cursor);
    return this.http.get<SessionsResponse>(`${this.base}/sessions`, { params: p });
  }

  summary(q: ActivityQuery): Observable<ActivitySummary> {
    return this.http.get<ActivitySummary>(`${this.base}/summary`, { params: this.params(q) });
  }

  private params(q: ActivityQuery): HttpParams {
    let p = new HttpParams().set('from', q.from).set('to', q.to);
    if (q.app) p = p.set('app', q.app);
    if (q.userId != null) p = p.set('userId', q.userId);
    if (q.clientId != null) p = p.set('clientId', q.clientId);
    return p;
  }
}
