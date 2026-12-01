import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { ApiResponse, ItemsData } from '../../../core/models/api.models';
import {
  BillingInvoice, BillingMessage, BillingPayment, InvoiceDetail, NotificationPage, OwnerDashboard, Paged, PayMethod, Plan, PlanInput,
  SchoolCreateInput, SchoolDetail, SchoolRow, SubReceipt, SubscriptionInput
} from '../../../core/models/billing.models';
import { SendSummary } from '../../../core/models/school.models';

function params(o: Record<string, string | number | boolean | null | undefined>): HttpParams {
  let p = new HttpParams();
  for (const [k, v] of Object.entries(o)) if (v !== null && v !== undefined && v !== '') p = p.set(k, String(v));
  return p;
}

/** Platform-owner API (api/owner). Only the SaaS super admin can call it. */
@Injectable({ providedIn: 'root' })
export class OwnerService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/owner`;

  dashboard(): Observable<OwnerDashboard | null> { return this.http.get<ApiResponse<OwnerDashboard>>(`${this.base}/dashboard`).pipe(map((r) => r.data)); }
  refresh(): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.base}/refresh`, {}); }

  plans(): Observable<Plan[]> { return this.http.get<ApiResponse<ItemsData<Plan>>>(`${this.base}/plans`).pipe(map((r) => r.data?.items ?? [])); }
  createPlan(b: PlanInput): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.base}/plans`, b); }
  updatePlan(id: number, b: PlanInput): Observable<ApiResponse> { return this.http.put<ApiResponse>(`${this.base}/plans/${id}`, b); }

  schools(q: { search?: string; status?: string; page?: number; pageSize?: number }): Observable<Paged<SchoolRow> | null> {
    return this.http.get<ApiResponse<Paged<SchoolRow>>>(`${this.base}/schools`, { params: params(q) }).pipe(map((r) => r.data));
  }
  school(id: number): Observable<SchoolDetail | null> { return this.http.get<ApiResponse<SchoolDetail>>(`${this.base}/schools/${id}`).pipe(map((r) => r.data)); }
  createSchool(b: SchoolCreateInput): Observable<ApiResponse<{ tenant_id: number }>> { return this.http.post<ApiResponse<{ tenant_id: number }>>(`${this.base}/schools`, b); }
  saveSubscription(id: number, b: SubscriptionInput): Observable<ApiResponse> { return this.http.put<ApiResponse>(`${this.base}/schools/${id}/subscription`, b); }
  extend(id: number, days: number, reason: string): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.base}/schools/${id}/extend`, { Days: days, Reason: reason }); }
  subscriptionState(id: number, action: 'cancel' | 'resume'): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.base}/schools/${id}/subscription/state`, { Action: action }); }
  setAccess(id: number, enabled: boolean, reason: string): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.base}/schools/${id}/access`, { Enabled: enabled, Reason: reason }); }
  generateInvoice(id: number): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.base}/schools/${id}/invoices/generate`, {}); }
  setUserActive(userId: number, active: boolean): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.base}/users/${userId}/active`, { Active: active }); }
  resetPassword(userId: number, password: string): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.base}/users/${userId}/password`, { Password: password }); }

  invoices(q: { tenantId?: number; status?: string; overdueOnly?: boolean; search?: string; page?: number; pageSize?: number }): Observable<Paged<BillingInvoice> | null> {
    return this.http.get<ApiResponse<Paged<BillingInvoice>>>(`${this.base}/invoices`, { params: params(q) }).pipe(map((r) => r.data));
  }
  invoice(id: number): Observable<InvoiceDetail | null> { return this.http.get<ApiResponse<InvoiceDetail>>(`${this.base}/invoices/${id}`).pipe(map((r) => r.data)); }
  cancelInvoice(id: number, reason: string): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.base}/invoices/${id}/cancel`, { Reason: reason }); }
  remind(id: number): Observable<SendSummary | null> { return this.http.post<ApiResponse<SendSummary>>(`${this.base}/invoices/${id}/remind`, {}).pipe(map((r) => r.data)); }

  payments(q: { tenantId?: number; method?: string; search?: string; from?: string; to?: string; page?: number; pageSize?: number }): Observable<(Paged<BillingPayment> & { total_amount: number }) | null> {
    return this.http.get<ApiResponse<Paged<BillingPayment> & { total_amount: number }>>(`${this.base}/payments`, { params: params(q) }).pipe(map((r) => r.data));
  }
  receipt(id: number): Observable<SubReceipt | null> { return this.http.get<ApiResponse<SubReceipt>>(`${this.base}/payments/${id}`).pipe(map((r) => r.data)); }
  recordPayment(b: { InvoiceId: number; Amount: number | null; Method: PayMethod; Reference: string | null; Note: string | null }): Observable<ApiResponse> {
    return this.http.post<ApiResponse>(`${this.base}/payments`, b);
  }
  receiptWhatsApp(id: number): Observable<SendSummary | null> { return this.http.post<ApiResponse<SendSummary>>(`${this.base}/payments/${id}/whatsapp`, {}).pipe(map((r) => r.data)); }

  notifications(q: { unreadOnly?: boolean; page?: number; pageSize?: number }): Observable<NotificationPage | null> {
    return this.http.get<ApiResponse<NotificationPage>>(`${this.base}/notifications`, { params: params(q) }).pipe(map((r) => r.data));
  }
  readNotification(id: number): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.base}/notifications/${id}/read`, {}); }
  readAllNotifications(): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.base}/notifications/read-all`, {}); }

  messages(q: { status?: string; search?: string; page?: number; pageSize?: number }): Observable<Paged<BillingMessage> | null> {
    return this.http.get<ApiResponse<Paged<BillingMessage>>>(`${this.base}/messages`, { params: params(q) }).pipe(map((r) => r.data));
  }
  markMessage(id: number, status: 'Sent' | 'Pending' | 'Skipped'): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.base}/messages/${id}/mark`, { Status: status }); }
}
