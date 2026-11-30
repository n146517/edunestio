import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { ApiResponse, ItemsData } from '../../../core/models/api.models';
import { MyTransport, RouteList, TransportCandidate, TransportStudent, Vehicle } from '../../../core/models/ops.models';

/** Transport: routes/stops, vehicles, students on transport and monthly fees. */
@Injectable({ providedIn: 'root' })
export class TransportService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/transport`;

  routes(): Observable<RouteList | null> { return this.http.get<ApiResponse<RouteList>>(`${this.base}/routes`).pipe(map((r) => r.data)); }
  saveRoute(body: { RouteId?: number | null; Name: string; StartPoint?: string | null; EndPoint?: string | null; Description?: string | null; IsActive: boolean; Stops: { StopId?: number | null; Name: string; PickupTime?: string | null; MonthlyFare: number }[] }): Observable<ApiResponse> {
    return this.http.post<ApiResponse>(`${this.base}/routes`, body);
  }
  deleteRoute(id: number): Observable<ApiResponse> { return this.http.delete<ApiResponse>(`${this.base}/routes/${id}`); }
  vehicles(): Observable<Vehicle[]> { return this.http.get<ApiResponse<ItemsData<Vehicle>>>(`${this.base}/vehicles`).pipe(map((r) => r.data?.items ?? [])); }
  saveVehicle(body: Record<string, unknown>): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.base}/vehicles`, body); }
  deleteVehicle(id: number): Observable<ApiResponse> { return this.http.delete<ApiResponse>(`${this.base}/vehicles/${id}`); }
  transportStudents(q: { routeId?: number | null; search?: string; status?: string }): Observable<TransportStudent[]> {
    let p = new HttpParams();
    if (q.routeId) p = p.set('routeId', q.routeId);
    if (q.search) p = p.set('search', q.search);
    if (q.status) p = p.set('status', q.status);
    return this.http.get<ApiResponse<ItemsData<TransportStudent>>>(`${this.base}/students`, { params: p }).pipe(map((r) => r.data?.items ?? []));
  }
  candidates(search: string): Observable<TransportCandidate[]> {
    return this.http.get<ApiResponse<ItemsData<TransportCandidate>>>(`${this.base}/candidates`, { params: new HttpParams().set('search', search) }).pipe(map((r) => r.data?.items ?? []));
  }
  assign(body: { StudentId: number; RouteId: number; StopId: number; StartDate?: string | null }): Observable<ApiResponse<{ st_id: number; billed: boolean }>> {
    return this.http.post<ApiResponse<{ st_id: number; billed: boolean }>>(`${this.base}/students`, body);
  }
  changeStop(body: { StId: number; RouteId: number; StopId: number }): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.base}/students/change`, body); }
  stopTransport(body: { StId: number; EndDate?: string | null; Reason?: string | null }): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.base}/students/stop`, body); }
  generateTransportFees(body: { Year: number; Month: number; DueDate?: string | null }): Observable<ApiResponse<{ created: number; skipped: number }>> {
    return this.http.post<ApiResponse<{ created: number; skipped: number }>>(`${this.base}/fees/generate`, body);
  }
  myTransport(): Observable<MyTransport | null> { return this.http.get<ApiResponse<MyTransport>>(`${this.base}/mine`).pipe(map((r) => r.data)); }
}
