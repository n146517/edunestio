import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { ApiResponse, ItemsData } from '../../../core/models/api.models';

export type IdCardKind = 'student' | 'staff';
export type IdCardLayout = 'sheet' | 'card';

export interface IdCardFormat { key: string; label: string; orientation: 'landscape' | 'portrait'; description: string; primary: string; accent: string; }
export interface IdCardOptions {
  classes: { class_id: number; name: string; sections: { section_id: number; name: string }[] }[];
  positions: { position_id: number; name: string }[];
}
export interface IdCardStudent {
  student_id: number; admission_number: string; roll_number: string | null; full_name: string;
  class_name: string | null; section_name: string | null; status: string; has_photo: boolean;
}
export interface IdCardStaff {
  teacher_id: number; employee_code: string; full_name: string; designation: string | null; position_name: string | null; status: string; has_photo: boolean;
}
export interface IdCardPrintRequest {
  Kind: IdCardKind; Ids?: number[] | null; ClassId?: number | null; SectionId?: number | null; PositionId?: number | null; Search?: string | null;
  Format: string; Layout: IdCardLayout; ValidTill?: string | null; SignatureLabel?: string | null;
}

/** Student and staff ID cards (api/id-cards). Needs idcard.generate. */
@Injectable({ providedIn: 'root' })
export class IdCardService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/id-cards`;

  formats(): Observable<IdCardFormat[]> {
    return this.http.get<ApiResponse<ItemsData<IdCardFormat>>>(`${this.base}/formats`).pipe(map((r) => r.data?.items ?? []));
  }
  options(): Observable<IdCardOptions> {
    return this.http.get<ApiResponse<IdCardOptions>>(`${this.base}/options`).pipe(map((r) => r.data ?? { classes: [], positions: [] }));
  }
  students(q: { classId?: number | null; sectionId?: number | null; search?: string }): Observable<IdCardStudent[]> {
    let p = new HttpParams();
    if (q.classId) p = p.set('classId', q.classId);
    if (q.sectionId) p = p.set('sectionId', q.sectionId);
    if (q.search) p = p.set('search', q.search);
    return this.http.get<ApiResponse<ItemsData<IdCardStudent>>>(`${this.base}/students`, { params: p }).pipe(map((r) => r.data?.items ?? []));
  }
  staff(q: { positionId?: number | null; search?: string }): Observable<IdCardStaff[]> {
    let p = new HttpParams();
    if (q.positionId) p = p.set('positionId', q.positionId);
    if (q.search) p = p.set('search', q.search);
    return this.http.get<ApiResponse<ItemsData<IdCardStaff>>>(`${this.base}/staff`, { params: p }).pipe(map((r) => r.data?.items ?? []));
  }
  /** photoUrl = data:image/jpeg;base64,... or null to remove the photo. */
  setPhoto(kind: IdCardKind, id: number, photoUrl: string | null): Observable<ApiResponse> {
    return this.http.put<ApiResponse>(`${this.base}/${kind === 'staff' ? 'staff' : 'students'}/${id}/photo`, { PhotoUrl: photoUrl });
  }
  print(body: IdCardPrintRequest): Observable<Blob> {
    return this.http.post(`${this.base}/print`, body, { responseType: 'blob' });
  }
  preview(kind: IdCardKind, format: string, layout: IdCardLayout): Observable<Blob> {
    const p = new HttpParams().set('kind', kind).set('format', format).set('layout', layout);
    return this.http.get(`${this.base}/preview`, { params: p, responseType: 'blob' });
  }
}
