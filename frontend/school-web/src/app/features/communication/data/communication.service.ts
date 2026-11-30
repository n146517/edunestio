import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { ApiResponse, ItemsData } from '../../../core/models/api.models';
import { ActivityRow, ActivityUpsert, CommConfig, OutboxPage, SendSummary } from '../../../core/models/school.models';

/** School activities + guardian WhatsApp message log. */
@Injectable({ providedIn: 'root' })
export class CommunicationService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/communication`;

  config(): Observable<CommConfig | null> { return this.http.get<ApiResponse<CommConfig>>(`${this.base}/config`).pipe(map((r) => r.data)); }

  activities(q: { scope?: string; type?: string; search?: string }): Observable<ActivityRow[]> {
    let p = new HttpParams();
    if (q.scope) p = p.set('scope', q.scope);
    if (q.type) p = p.set('type', q.type);
    if (q.search) p = p.set('search', q.search);
    return this.http.get<ApiResponse<ItemsData<ActivityRow>>>(`${this.base}/activities`, { params: p }).pipe(map((r) => r.data?.items ?? []));
  }
  saveActivity(body: ActivityUpsert): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.base}/activities`, body); }
  deleteActivity(id: number): Observable<ApiResponse> { return this.http.delete<ApiResponse>(`${this.base}/activities/${id}`); }
  notifyActivity(activityId: number, resend: boolean): Observable<ApiResponse<SendSummary>> {
    return this.http.post<ApiResponse<SendSummary>>(`${this.base}/activities/notify`, { ActivityId: activityId, Resend: resend });
  }
  announce(message: string, classId: number | null, sectionId: number | null): Observable<ApiResponse<SendSummary>> {
    return this.http.post<ApiResponse<SendSummary>>(`${this.base}/announce`, { Message: message, ClassId: classId, SectionId: sectionId });
  }

  outbox(q: { category?: string; status?: string; search?: string; page?: number; pageSize?: number }): Observable<OutboxPage | null> {
    let p = new HttpParams().set('page', q.page ?? 1).set('pageSize', q.pageSize ?? 15);
    if (q.category) p = p.set('category', q.category);
    if (q.status) p = p.set('status', q.status);
    if (q.search) p = p.set('search', q.search);
    return this.http.get<ApiResponse<OutboxPage>>(`${this.base}/outbox`, { params: p }).pipe(map((r) => r.data));
  }
  markOutbox(id: number, status: 'Sent' | 'Failed' | 'Pending'): Observable<ApiResponse> {
    return this.http.post<ApiResponse>(`${this.base}/outbox/${id}/mark`, { Status: status });
  }
  retryOutbox(id: number): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.base}/outbox/${id}/retry`, {}); }
}
