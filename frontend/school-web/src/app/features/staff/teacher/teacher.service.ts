import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { ApiResponse } from '../../../core/models/api.models';
import { TeacherDetail, TeacherPage, TeacherUpsert } from '../../../core/models/school.models';

/** Typed client for Teacher management. */
@Injectable({ providedIn: 'root' })
export class TeacherService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/teachers`;

  list(q: { search?: string; status?: string; subjectId?: number; positionId?: number; page?: number; pageSize?: number }): Observable<TeacherPage | null> {
    let p = new HttpParams().set('page', q.page ?? 1).set('pageSize', q.pageSize ?? 12);
    if (q.search) p = p.set('search', q.search);
    if (q.status) p = p.set('status', q.status);
    if (q.subjectId) p = p.set('subjectId', q.subjectId);
    if (q.positionId) p = p.set('positionId', q.positionId);
    return this.http.get<ApiResponse<TeacherPage>>(this.base, { params: p }).pipe(map((r) => r.data));
  }
  get(id: number): Observable<TeacherDetail | null> {
    return this.http.get<ApiResponse<TeacherDetail>>(`${this.base}/${id}`).pipe(map((r) => r.data));
  }
  save(body: TeacherUpsert): Observable<ApiResponse> { return this.http.post<ApiResponse>(this.base, body); }
  /** Staff photo as a data URL, or null when none is set. */
  photo(id: number): Observable<string | null> {
    return this.http.get<ApiResponse<{ photo_url: string | null }>>(`${this.base}/${id}/photo`).pipe(map((r) => r.data?.photo_url ?? null));
  }
  /** photoUrl = data:image/jpeg;base64,... or null to remove. */
  setPhoto(id: number, photoUrl: string | null): Observable<ApiResponse> {
    return this.http.put<ApiResponse>(`${this.base}/${id}/photo`, { PhotoUrl: photoUrl });
  }
  setStatus(teacherId: number, status: string, reason: string | null): Observable<ApiResponse> {
    return this.http.post<ApiResponse>(`${this.base}/status`, { TeacherId: teacherId, Status: status, Reason: reason });
  }
  resetPassword(teacherId: number, password: string): Observable<ApiResponse> {
    return this.http.post<ApiResponse>(`${this.base}/reset-password`, { TeacherId: teacherId, Password: password });
  }
  remove(id: number): Observable<ApiResponse> { return this.http.delete<ApiResponse>(`${this.base}/${id}`); }
}
