import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { ApiResponse } from '../../../core/models/api.models';
import { OnboardRequest, OnboardResult, OnboardingDetail, OnboardingRow, OnboardingState } from '../../../core/models/onboarding.models';

/** Staff onboarding API (api/staff-onboarding). */
@Injectable({ providedIn: 'root' })
export class OnboardingService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/staff-onboarding`;

  onboard(body: OnboardRequest): Observable<OnboardResult | null> {
    return this.http.post<ApiResponse<OnboardResult>>(this.base, body).pipe(map((r) => r.data));
  }
  list(status: OnboardingState | '' = '', search = ''): Observable<OnboardingRow[]> {
    let p = new HttpParams();
    if (status) p = p.set('status', status);
    if (search.trim()) p = p.set('search', search.trim());
    return this.http.get<ApiResponse<{ items: OnboardingRow[] }>>(this.base, { params: p }).pipe(map((r) => r.data?.items ?? []));
  }
  get(teacherId: number): Observable<OnboardingDetail | null> {
    return this.http.get<ApiResponse<OnboardingDetail>>(`${this.base}/${teacherId}`).pipe(map((r) => r.data));
  }
  usernameAvailable(username: string): Observable<{ valid: boolean; available: boolean } | null> {
    return this.http.get<ApiResponse<{ valid: boolean; available: boolean }>>(`${this.base}/username-available`, { params: new HttpParams().set('username', username) }).pipe(map((r) => r.data));
  }
  setItem(teacherId: number, itemId: number, status: string, note: string | null): Observable<ApiResponse> {
    return this.http.post<ApiResponse>(`${this.base}/${teacherId}/items/${itemId}`, { status, note });
  }
  addItem(teacherId: number, label: string, required: boolean): Observable<ApiResponse> {
    return this.http.post<ApiResponse>(`${this.base}/${teacherId}/items`, { label, required });
  }
  complete(teacherId: number, force: boolean): Observable<ApiResponse> {
    return this.http.post<ApiResponse>(`${this.base}/${teacherId}/complete`, { force });
  }
}