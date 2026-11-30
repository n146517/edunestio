import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { ApiResponse, ItemsData, FeeHead, FeeHeadUpsert, FeeAssignRequest, PaymentRequest, CollectionReport } from '../../../core/models/api.models';
import {
  DefaulterRow, FeeOverview, FeeStructureRow, FeeStudentHit, Ledger, MyFees, OnlineOrder, OnlineResult,
  OnlineVerifyRequest, PaymentPage, Receipt, SendSummary
} from '../../../core/models/school.models';

/** Typed client for the Fees & Finance module (staff + student portal). */
@Injectable({ providedIn: 'root' })
export class FeeService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/fees`;

  // heads & structures
  listHeads(): Observable<FeeHead[]> {
    return this.http.get<ApiResponse<ItemsData<FeeHead>>>(`${this.base}/heads`).pipe(map((r) => r.data?.items ?? []));
  }
  saveHead(body: FeeHeadUpsert): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.base}/heads`, body); }

  listStructures(): Observable<FeeStructureRow[]> {
    return this.http.get<ApiResponse<ItemsData<FeeStructureRow>>>(`${this.base}/structures`).pipe(map((r) => r.data?.items ?? []));
  }
  saveStructure(body: { FeeStructureId?: number | null; FeeHeadId: number; ClassId: number | null; Amount: number; Period: string }): Observable<ApiResponse> {
    return this.http.post<ApiResponse>(`${this.base}/structures`, body);
  }
  deleteStructure(id: number): Observable<ApiResponse> { return this.http.delete<ApiResponse>(`${this.base}/structures/${id}`); }

  // demands
  assign(body: FeeAssignRequest): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.base}/assign`, body); }
  updateAssignment(body: { FeeAssignmentId: number; Discount?: number | null; DueDate?: string | null; Note?: string | null; Waive?: boolean }): Observable<ApiResponse> {
    return this.http.post<ApiResponse>(`${this.base}/assignments/update`, body);
  }
  deleteAssignment(id: number): Observable<ApiResponse> { return this.http.delete<ApiResponse>(`${this.base}/assignments/${id}`); }
  generate(body: { ClassId: number; SectionId?: number | null; DueDate?: string | null; Label?: string | null; FeeStructureIds?: number[] }): Observable<ApiResponse<{ created: number; skipped: number; students: number }>> {
    return this.http.post<ApiResponse<{ created: number; skipped: number; students: number }>>(`${this.base}/generate`, body);
  }
  ledger(studentId: number): Observable<Ledger | null> {
    return this.http.get<ApiResponse<Ledger>>(`${this.base}/ledger/${studentId}`).pipe(map((r) => r.data));
  }
  searchStudents(search: string, classId?: number): Observable<FeeStudentHit[]> {
    let p = new HttpParams().set('search', search);
    if (classId) p = p.set('classId', classId);
    return this.http.get<ApiResponse<ItemsData<FeeStudentHit>>>(`${this.base}/students`, { params: p }).pipe(map((r) => r.data?.items ?? []));
  }

  // payments
  pay(body: PaymentRequest): Observable<ApiResponse<{ payment_id: number; receipt_number: string }>> {
    return this.http.post<ApiResponse<{ payment_id: number; receipt_number: string }>>(`${this.base}/payments`, body);
  }
  reverse(paymentId: number, reason: string): Observable<ApiResponse> {
    return this.http.post<ApiResponse>(`${this.base}/payments/reverse`, { PaymentId: paymentId, Reason: reason });
  }
  payments(q: { search?: string; mode?: string; from?: string; to?: string; state?: string; page?: number; pageSize?: number }): Observable<PaymentPage | null> {
    let p = new HttpParams().set('page', q.page ?? 1).set('pageSize', q.pageSize ?? 15);
    if (q.search) p = p.set('search', q.search);
    if (q.mode) p = p.set('mode', q.mode);
    if (q.from) p = p.set('from', q.from);
    if (q.to) p = p.set('to', q.to);
    if (q.state) p = p.set('state', q.state);
    return this.http.get<ApiResponse<PaymentPage>>(`${this.base}/payments`, { params: p }).pipe(map((r) => r.data));
  }
  receipt(id: number): Observable<Receipt | null> {
    return this.http.get<ApiResponse<Receipt>>(`${this.base}/payments/${id}`).pipe(map((r) => r.data));
  }

  // reports
  overview(): Observable<FeeOverview | null> { return this.http.get<ApiResponse<FeeOverview>>(`${this.base}/overview`).pipe(map((r) => r.data)); }
  defaulters(classId?: number): Observable<DefaulterRow[]> {
    let p = new HttpParams();
    if (classId) p = p.set('classId', classId);
    return this.http.get<ApiResponse<ItemsData<DefaulterRow>>>(`${this.base}/defaulters`, { params: p }).pipe(map((r) => r.data?.items ?? []));
  }
  collection(from?: string, to?: string): Observable<CollectionReport | null> {
    let p = new HttpParams();
    if (from) p = p.set('from', from);
    if (to) p = p.set('to', to);
    return this.http.get<ApiResponse<CollectionReport>>(`${this.base}/collection`, { params: p }).pipe(map((r) => r.data));
  }
  sendReminders(studentIds: number[]): Observable<ApiResponse<SendSummary>> {
    return this.http.post<ApiResponse<SendSummary>>(`${this.base}/reminders`, { StudentIds: studentIds });
  }

  /** Send the receipt (PDF or download link) to the guardian on WhatsApp again. */
  sendReceipt(paymentId: number): Observable<ApiResponse<SendSummary>> {
    return this.http.post<ApiResponse<SendSummary>>(`${this.base}/payments/${paymentId}/send`, {});
  }

  // student / guardian portal
  mine(): Observable<MyFees | null> { return this.http.get<ApiResponse<MyFees>>(`${this.base}/mine`).pipe(map((r) => r.data)); }
  myReceipt(id: number): Observable<Receipt | null> {
    return this.http.get<ApiResponse<Receipt>>(`${this.base}/mine/receipt/${id}`).pipe(map((r) => r.data));
  }
  onlineOrder(amount: number | null): Observable<OnlineOrder | null> {
    return this.http.post<ApiResponse<OnlineOrder>>(`${this.base}/online/order`, { Amount: amount }).pipe(map((r) => r.data));
  }
  onlineVerify(body: OnlineVerifyRequest): Observable<OnlineResult | null> {
    return this.http.post<ApiResponse<OnlineResult>>(`${this.base}/online/verify`, body).pipe(map((r) => r.data));
  }
}
