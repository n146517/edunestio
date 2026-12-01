import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { ApiResponse } from '../../../core/models/api.models';
import { AccessModule, AccessRole, AccessRoleSave, AccessUser, AccessUserSave } from '../../../core/models/access.models';

/** School access control API (api/access). Always scoped to the signed-in school. */
@Injectable({ providedIn: 'root' })
export class AccessService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/access`;

  catalog(): Observable<AccessModule[]> {
    return this.http.get<ApiResponse<{ modules: AccessModule[] }>>(`${this.base}/catalog`).pipe(map((r) => r.data?.modules ?? []));
  }
  roles(): Observable<AccessRole[]> {
    return this.http.get<ApiResponse<{ items: AccessRole[] }>>(`${this.base}/roles`).pipe(map((r) => r.data?.items ?? []));
  }
  saveRole(id: number | null, body: AccessRoleSave): Observable<ApiResponse<{ role_id: number }>> {
    return id ? this.http.put<ApiResponse<{ role_id: number }>>(`${this.base}/roles/${id}`, body) : this.http.post<ApiResponse<{ role_id: number }>>(`${this.base}/roles`, body);
  }
  deleteRole(id: number): Observable<ApiResponse<null>> { return this.http.delete<ApiResponse<null>>(`${this.base}/roles/${id}`); }

  users(search = ''): Observable<AccessUser[]> {
    let p = new HttpParams();
    if (search.trim()) p = p.set('search', search.trim());
    return this.http.get<ApiResponse<{ items: AccessUser[] }>>(`${this.base}/users`, { params: p }).pipe(map((r) => r.data?.items ?? []));
  }
  saveUser(id: number | null, body: AccessUserSave): Observable<ApiResponse<{ user_id: number }>> {
    return id ? this.http.put<ApiResponse<{ user_id: number }>>(`${this.base}/users/${id}`, body) : this.http.post<ApiResponse<{ user_id: number }>>(`${this.base}/users`, body);
  }
  setActive(id: number, active: boolean): Observable<ApiResponse<null>> { return this.http.post<ApiResponse<null>>(`${this.base}/users/${id}/active`, { active }); }
  resetPassword(id: number, password: string): Observable<ApiResponse<null>> { return this.http.post<ApiResponse<null>>(`${this.base}/users/${id}/password`, { password }); }
}