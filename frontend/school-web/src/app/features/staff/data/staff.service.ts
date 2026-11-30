import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { ApiResponse } from '../../../core/models/api.models';
import { TeacherDetail } from '../../../core/models/school.models';
import {
  AdminLeaves, AttReport, Inbox, MyAttendance, MyLeaves, MySalary, Payroll, PayslipDetail, Position, PositionList, PositionRole, PositionUpsert, SalaryHistoryRow, SalaryList, Sheet
} from '../../../core/models/staff.models';

/** Teacher self-service + staff HR (attendance, leave, salary, payroll) + inbox. */
@Injectable({ providedIn: 'root' })
export class StaffService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/staff`;
  private readonly inboxBase = `${environment.apiBaseUrl}/inbox`;
  private get<T>(url: string, params?: HttpParams): Observable<T | null> {
    return this.http.get<ApiResponse<T>>(url, { params }).pipe(map((r) => r.data));
  }

  // ---- teacher self ----
  me(): Observable<TeacherDetail | null> { return this.get<TeacherDetail>(`${this.base}/me`); }
  myAttendance(year?: number, month?: number): Observable<MyAttendance | null> {
    let p = new HttpParams();
    if (year) p = p.set('year', year);
    if (month) p = p.set('month', month);
    return this.get<MyAttendance>(`${this.base}/me/attendance`, p);
  }
  markMyAttendance(body: { Status: string; CheckIn?: string | null; Remark?: string | null }): Observable<ApiResponse> {
    return this.http.post<ApiResponse>(`${this.base}/me/attendance`, body);
  }
  myLeaves(): Observable<MyLeaves | null> { return this.get<MyLeaves>(`${this.base}/me/leaves`); }
  applyLeave(body: { FromDate: string; ToDate: string; LeaveType: string; Reason: string }): Observable<ApiResponse<{ leave_id: number; days: number }>> {
    return this.http.post<ApiResponse<{ leave_id: number; days: number }>>(`${this.base}/me/leaves`, body);
  }
  cancelLeave(id: number): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.base}/me/leaves/${id}/cancel`, {}); }
  mySalary(): Observable<MySalary | null> { return this.get<MySalary>(`${this.base}/me/salary`); }
  myPayslip(id: number): Observable<PayslipDetail | null> { return this.get<PayslipDetail>(`${this.base}/me/payslips/${id}`); }

  // ---- admin: attendance + leave ----
  sheet(date: string, positionId?: number | null): Observable<Sheet | null> {
    let p = new HttpParams().set('date', date);
    if (positionId) p = p.set('positionId', positionId);
    return this.get<Sheet>(`${this.base}/attendance/sheet`, p);
  }
  saveSheet(date: string, entries: { TeacherId: number; Status: string; CheckIn?: string | null; Remark?: string | null }[]): Observable<ApiResponse<{ saved: number }>> {
    return this.http.post<ApiResponse<{ saved: number }>>(`${this.base}/attendance`, { Date: date, Entries: entries });
  }
  attReport(year: number, month: number, positionId?: number | null): Observable<AttReport | null> {
    let p = new HttpParams().set('year', year).set('month', month);
    if (positionId) p = p.set('positionId', positionId);
    return this.get<AttReport>(`${this.base}/attendance/report`, p);
  }
  leaves(status: string, search: string): Observable<AdminLeaves | null> {
    let p = new HttpParams();
    if (status) p = p.set('status', status);
    if (search) p = p.set('search', search);
    return this.get<AdminLeaves>(`${this.base}/leaves`, p);
  }
  decide(leaveId: number, decision: 'Approved' | 'Rejected', note: string | null): Observable<ApiResponse> {
    return this.http.post<ApiResponse>(`${this.base}/leaves/decide`, { LeaveId: leaveId, Decision: decision, Note: note });
  }

  // ---- admin: salary + payroll ----
  salaries(search: string, positionId?: number | null): Observable<SalaryList | null> {
    let p = new HttpParams().set('search', search);
    if (positionId) p = p.set('positionId', positionId);
    return this.get<SalaryList>(`${this.base}/salaries`, p);
  }
  salaryHistory(teacherId: number): Observable<{ items: SalaryHistoryRow[] } | null> { return this.get(`${this.base}/salaries/${teacherId}/history`); }
  saveSalary(body: Record<string, unknown>): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.base}/salaries`, body); }
  payroll(year: number, month: number, positionId?: number | null): Observable<Payroll | null> {
    let p = new HttpParams().set('year', year).set('month', month);
    if (positionId) p = p.set('positionId', positionId);
    return this.get<Payroll>(`${this.base}/payroll`, p);
  }
  generate(year: number, month: number): Observable<ApiResponse<{ generated: number; already_paid: number; without_salary: number }>> {
    return this.http.post<ApiResponse<{ generated: number; already_paid: number; without_salary: number }>>(`${this.base}/payroll/generate`, { Year: year, Month: month });
  }
  adjust(body: { PayslipId: number; Bonus: number; Adjustment: number; Note: string | null }): Observable<ApiResponse> {
    return this.http.post<ApiResponse>(`${this.base}/payroll/adjust`, body);
  }
  pay(body: { PayslipIds: number[]; PaidOn: string; Mode: string; Reference: string | null }): Observable<ApiResponse<{ paid: number }>> {
    return this.http.post<ApiResponse<{ paid: number }>>(`${this.base}/payroll/pay`, body);
  }
  payslip(id: number): Observable<PayslipDetail | null> { return this.get<PayslipDetail>(`${this.base}/payroll/payslip/${id}`); }

  // ---- positions ----
  positions(activeOnly = false): Observable<PositionList | null> { return this.get<PositionList>(`${this.base}/positions`, new HttpParams().set('activeOnly', activeOnly)); }
  positionRoles(): Observable<{ items: PositionRole[] } | null> { return this.get(`${this.base}/positions/roles`); }
  savePosition(body: PositionUpsert): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.base}/positions`, body); }
  deletePosition(id: number): Observable<ApiResponse> { return this.http.delete<ApiResponse>(`${this.base}/positions/${id}`); }
  applyPositionSalary(positionId: number, effectiveFrom: string): Observable<ApiResponse<{ updated: number }>> {
    return this.http.post<ApiResponse<{ updated: number }>>(`${this.base}/positions/apply-salary`, { PositionId: positionId, EffectiveFrom: effectiveFrom });
  }

  // ---- inbox ----
  inbox(limit = 20): Observable<Inbox | null> { return this.get<Inbox>(this.inboxBase, new HttpParams().set('limit', limit)); }
  readOne(id: number): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.inboxBase}/${id}/read`, {}); }
  readAll(): Observable<ApiResponse> { return this.http.post<ApiResponse>(`${this.inboxBase}/read-all`, {}); }
}