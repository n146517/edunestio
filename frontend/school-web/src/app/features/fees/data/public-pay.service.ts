import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { ApiResponse, ItemsData } from '../../../core/models/api.models';
import { OnlineOrder, OnlineResult, OnlineVerifyRequest, PublicPayInfo, Receipt } from '../../../core/models/school.models';

/** Public (no login) pay-link API used by guardians who open the WhatsApp link. */
@Injectable({ providedIn: 'root' })
export class PublicPayService {
  private readonly http = inject(HttpClient);
  private url(token: string): string { return `${environment.apiBaseUrl}/public/pay/${encodeURIComponent(token)}`; }

  info(token: string): Observable<PublicPayInfo | null> {
    return this.http.get<ApiResponse<PublicPayInfo>>(this.url(token)).pipe(map((r) => r.data));
  }
  order(token: string, amount: number | null): Observable<OnlineOrder | null> {
    return this.http.post<ApiResponse<OnlineOrder>>(`${this.url(token)}/order`, { Amount: amount }).pipe(map((r) => r.data));
  }
  verify(token: string, body: OnlineVerifyRequest): Observable<OnlineResult | null> {
    return this.http.post<ApiResponse<OnlineResult>>(`${this.url(token)}/verify`, body).pipe(map((r) => r.data));
  }
  receipt(token: string, id: number): Observable<Receipt | null> {
    return this.http.get<ApiResponse<Receipt>>(`${this.url(token)}/receipt/${id}`).pipe(map((r) => r.data));
  }
}
