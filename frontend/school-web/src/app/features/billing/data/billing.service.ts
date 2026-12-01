import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { ApiResponse } from '../../../core/models/api.models';
import {
  BillingInvoice, BillingPayment, InvoiceDetail, NotificationPage, Paged, PublicInvoice, SchoolBillingSummary, SubReceipt
} from '../../../core/models/billing.models';
import { OnlineOrder, OnlineResult, OnlineVerifyRequest, SendSummary } from '../../../core/models/school.models';

/** School-side subscription API (api/billing): own plan, invoices, payments, receipts, notifications. */
@Injectable({ providedIn: 'root' })
export class BillingService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/billing`;

  summary(): Observable<SchoolBillingSummary | null> { return this.http.get<ApiResponse<SchoolBillingSummary>>(`${this.base}/summary`).pipe(map((r) => r.data)); }
  invoices(page = 1, pageSize = 20): Observable<Paged<BillingInvoice> | null> {
    return this.http.get<ApiResponse<Paged<BillingInvoice>>>(`${this.base}/invoices`, { params: new HttpParams().set('page', page).set('pageSize', pageSize) }).pipe(map((r) => r.data));
  }
  invoice(id: number): Observable<InvoiceDetail | null> { return this.http.get<ApiResponse<InvoiceDetail>>(`${this.base}/invoices/${id}`).pipe(map((r) => r.data)); }
  payments(page = 1, pageSize = 20): Observable<Paged<BillingPayment> | null> {
    return this.http.get<ApiResponse<Paged<BillingPayment>>>(`${this.base}/payments`, { params: new HttpParams().set('page', page).set('pageSize', pageSize) }).pipe(map((r) => r.data));
  }
  receipt(id: number): Observable<SubReceipt | null> { return this.http.get<ApiResponse<SubReceipt>>(`${this.base}/payments/${id}`).pipe(map((r) => r.data)); }
  order(invoiceId: number): Observable<OnlineOrder | null> { return this.http.post<ApiResponse<OnlineOrder>>(`${this.base}/invoices/${invoiceId}/order`, {}).pipe(map((r) => r.data)); }
  verify(invoiceId: number, b: OnlineVerifyRequest): Observable<OnlineResult | null> { return this.http.post<ApiResponse<OnlineResult>>(`${this.base}/invoices/${invoiceId}/verify`, b).pipe(map((r) => r.data)); }
  whatsapp(invoiceId: number, phone: string | null): Observable<SendSummary | null> {
    return this.http.post<ApiResponse<SendSummary>>(`${this.base}/invoices/${invoiceId}/whatsapp`, { Phone: phone }).pipe(map((r) => r.data));
  }
  receiptWhatsApp(paymentId: number): Observable<SendSummary | null> { return this.http.post<ApiResponse<SendSummary>>(`${this.base}/payments/${paymentId}/whatsapp`, {}).pipe(map((r) => r.data)); }
  saveContact(b: { ContactName: string; ContactPhone: string; ContactEmail: string }): Observable<ApiResponse> { return this.http.put<ApiResponse>(`${this.base}/contact`, b); }
  notifications(unreadOnly = false, page = 1, pageSize = 20): Observable<NotificationPage | null> {
    return this.http.get<ApiResponse<NotificationPage>>(`${this.base}/notifications`, { params: new HttpParams().set('unreadOnly', unreadOnly).set('page', page).set('pageSize', pageSize) }).pipe(map((r) => r.data));
  }
  readNotification(id: number): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.base}/notifications/${id}/read`, {}); }
  readAll(): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.base}/notifications/read-all`, {}); }
}

/** Public (no login) pay-link API used by the school admin who opens the WhatsApp link. */
@Injectable({ providedIn: 'root' })
export class PublicSubscriptionService {
  private readonly http = inject(HttpClient);
  private url(token: string): string { return `${environment.apiBaseUrl}/public/subscription/${encodeURIComponent(token)}`; }
  info(token: string): Observable<PublicInvoice | null> { return this.http.get<ApiResponse<PublicInvoice>>(this.url(token)).pipe(map((r) => r.data)); }
  order(token: string): Observable<OnlineOrder | null> { return this.http.post<ApiResponse<OnlineOrder>>(`${this.url(token)}/order`, {}).pipe(map((r) => r.data)); }
  verify(token: string, b: OnlineVerifyRequest): Observable<OnlineResult | null> { return this.http.post<ApiResponse<OnlineResult>>(`${this.url(token)}/verify`, b).pipe(map((r) => r.data)); }
  receipt(token: string, id: number): Observable<SubReceipt | null> { return this.http.get<ApiResponse<SubReceipt>>(`${this.url(token)}/receipt/${id}`).pipe(map((r) => r.data)); }
}
