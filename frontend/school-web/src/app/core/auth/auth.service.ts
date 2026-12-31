import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse, CurrentUser, LoginRequest, LoginResult } from '../models/api.models';
import { AuthStore } from './auth.store';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly store = inject(AuthStore);
  private readonly baseUrl = `${environment.apiBaseUrl}/auth`;

  login(request: LoginRequest): Observable<LoginResult> {
    return this.http.post<ApiResponse<LoginResult>>(`${this.baseUrl}/login`, request).pipe(
      map((res) => {
        if (!res.isSuccess || !res.data) {
          throw new Error(res.resultCodeDescription ?? 'Login failed');
        }
        return res.data;
      }),
      tap((result) => this.store.set(result))
    );
  }

  me(): Observable<CurrentUser | null> {
    return this.http
      .get<ApiResponse<CurrentUser>>(`${this.baseUrl}/me`)
      .pipe(map((res) => res.data));
  }

  /** Replaces the signed-in user's own password. */
  changePassword(currentPassword: string, newPassword: string): Observable<ApiResponse> {
    return this.http.post<ApiResponse>(`${this.baseUrl}/change-password`, { currentPassword, newPassword });
  }
  /** Platform owner: open a school's portal (tenantId > 0) or go back to the owner portal (0). */
  switchSchool(tenantId: number): Observable<void> {
    type Switched = { tenantId: number; tenantName: string | null; roles: string[]; permissions: string[] };
    return this.http.post<ApiResponse<Switched>>(`${this.baseUrl}/switch-school`, { tenantId }).pipe(
      map((res) => {
        if (!res.isSuccess || !res.data) throw new Error(res.resultCodeDescription ?? 'Could not open the school');
        this.store.applySchool(res.data);
      })
    );
  }

  logout(): void {
    this.store.clear();
  }
}
