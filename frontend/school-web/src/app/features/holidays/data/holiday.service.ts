import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { ApiResponse, ItemsData } from '../../../core/models/api.models';
import { Holiday, HolidayUpsert } from '../../../core/models/ops.models';
import { SendSummary } from '../../../core/models/school.models';

export interface HolidaySaveResult { holiday: Holiday; appNotified: number; whatsapp: SendSummary | null; }

/** School holiday calendar. */
@Injectable({ providedIn: 'root' })
export class HolidayService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/holidays`;

  holidays(q: { year?: number; upcoming?: boolean; limit?: number } = {}): Observable<Holiday[]> {
    let p = new HttpParams();
    if (q.year) p = p.set('year', q.year);
    if (q.upcoming) p = p.set('upcoming', true);
    if (q.limit) p = p.set('limit', q.limit);
    return this.http.get<ApiResponse<ItemsData<Holiday>>>(this.base, { params: p }).pipe(map((r) => r.data?.items ?? []));
  }
  saveHoliday(body: HolidayUpsert): Observable<ApiResponse<HolidaySaveResult>> { return this.http.post<ApiResponse<HolidaySaveResult>>(this.base, body); }
  deleteHoliday(id: number, notify: boolean): Observable<ApiResponse<{ whatsapp: SendSummary | null }>> {
    return this.http.delete<ApiResponse<{ whatsapp: SendSummary | null }>>(`${this.base}/${id}`, { params: new HttpParams().set('notify', notify) });
  }
}
