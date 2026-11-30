/** Teacher portal / staff HR contracts (snake_case from the API). */

export type StaffStatus = 'Present' | 'Absent' | 'Late' | 'HalfDay' | 'Leave';

export interface StaffDay { date: string; status: StaffStatus; check_in: string | null; remark: string | null; source: 'Self' | 'Admin' | 'Leave'; }

export interface MyAttendance {
  year: number;
  month: number;
  days: StaffDay[];
  summary: { present: number; late: number; half_day: number; absent: number; leave: number; working_days: number };
  today: { status: StaffStatus; check_in: string | null; remark: string | null; source: 'Self' | 'Admin' | 'Leave' } | null;
  today_is_sunday: boolean;
  days_per_week: number;
  self_attendance: boolean;
  shift_start: string | null;
  grace_minutes: number;
  position_name: string | null;
}

export interface SheetRow {
  teacher_id: number; employee_code: string; first_name: string; last_name: string | null; designation: string | null;
  status: StaffStatus | null; check_in: string | null; remark: string | null; source: 'Self' | 'Admin' | 'Leave' | null; on_leave: boolean;
  position_id: number | null; position_name: string | null; off_day: boolean;
}
export interface Sheet { date: string; is_sunday: boolean; items: SheetRow[]; summary: { present: number; late: number; half_day: number; absent: number; leave: number }; }

export interface AttReportRow { position_name: string | null; working_days: number; teacher_id: number; employee_code: string; first_name: string; last_name: string | null; present: number; late: number; half_day: number; absent: number; leave: number; }
export interface AttReport { year: number; month: number; items: AttReportRow[]; }

export type LeaveStatus = 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';
export interface StaffLeave {
  leave_id: number; from_date: string; to_date: string; days: number; leave_type: string; reason: string; status: LeaveStatus;
  decided_at: string | null; decision_note: string | null; created_at: string;
}
export interface LeaveBalanceRow { quota: number | null; used: number; pending: number; remaining: number | null; }
export type LeaveBalance = Record<string, LeaveBalanceRow>;
export interface MyLeaves { items: StaffLeave[]; balance: LeaveBalance; position_name: string | null; work_days_per_week: number; }
export interface AdminLeave extends StaffLeave { position_name: string | null; balance: LeaveBalanceRow | null; teacher_id: number; employee_code: string; first_name: string; last_name: string | null; }
export interface AdminLeaves { items: AdminLeave[]; pending: number; }

export interface SalaryParts { basic: number; hra: number; transport: number; other_allowance: number; pf: number; tax: number; other_deduction: number; }
export interface SalaryRow extends Partial<SalaryParts> {
  teacher_id: number; employee_code: string; first_name: string; last_name: string | null; designation: string | null; status: string;
  position_id: number | null; position_name: string | null;
  salary_id: number | null; effective_from: string | null; gross: number | null; net: number | null;
}
export interface SalaryList { items: SalaryRow[]; monthly_net_total: number; currency_code: string; without_salary: number; }
export interface SalaryHistoryRow extends SalaryParts { salary_id: number; effective_from: string; note: string | null; gross: number; net: number; }

export interface MySalary {
  currency_code: string;
  current: (SalaryParts & { effective_from: string; gross: number; net: number }) | null;
  payslips: { payslip_id: number; year: number; month: number; net: number; gross: number; paid_on: string | null; pay_mode: string | null }[];
}

export interface PayrollRow {
  payslip_id: number; teacher_id: number; employee_code: string; first_name: string; last_name: string | null; designation: string | null; position_name: string | null;
  working_days: number; present_days: number; paid_leave_days: number; unpaid_days: number; unmarked_days: number;
  gross: number; deductions: number; absence_deduction: number; bonus: number; adjustment: number; net: number;
  status: 'Draft' | 'Paid'; paid_on: string | null; pay_mode: string | null; note: string | null;
}
export interface Payroll {
  year: number; month: number; currency_code: string; items: PayrollRow[];
  summary: { total_net: number; paid: number; pending: number; count: number; paid_count: number };
  teachers_without_payslip: number;
}

export interface PayslipDetail extends SalaryParts {
  payslip_id: number; year: number; month: number; working_days: number; present_days: number; paid_leave_days: number; unpaid_days: number; unmarked_days: number;
  gross: number; absence_deduction: number; bonus: number; adjustment: number; net: number; status: 'Draft' | 'Paid'; paid_on: string | null;
  pay_mode: string | null; pay_ref: string | null; note: string | null;
  school_name: string; currency_code: string; teacher_name: string; employee_code: string; designation: string | null;
}

export interface InboxItem { notification_id: number; type: string; title: string; body: string | null; link: string | null; created_at: string; is_read: boolean; }
export interface Inbox { items: InboxItem[]; unread: number; }
// ---- Positions (posts defined by each school) ----
export interface Position {
  position_id: number; name: string; category: 'Teaching' | 'Administrative' | 'Support'; is_teaching: boolean; role_name: string; description: string | null;
  work_days_per_week: number; shift_start: string | null; grace_minutes: number; self_attendance: boolean;
  casual_leave: number | null; sick_leave: number | null; earned_leave: number | null;
  basic: number | null; hra: number; transport: number; other_allowance: number; pf: number; tax: number; other_deduction: number;
  gross: number | null; net: number | null; is_active: boolean; staff_count: number; total_count: number;
}
export interface PositionList { items: Position[]; currency_code: string; }
export interface PositionRole { role: string; permissions: string[]; }

export interface PositionUpsert {
  PositionId?: number | null; Name: string; Category: string; IsTeaching: boolean; RoleName: string; Description?: string | null;
  WorkDaysPerWeek: number; ShiftStart?: string | null; GraceMinutes: number; SelfAttendance: boolean;
  CasualLeave?: number | null; SickLeave?: number | null; EarnedLeave?: number | null;
  Basic?: number | null; Hra: number; Transport: number; OtherAllowance: number; Pf: number; Tax: number; OtherDeduction: number; IsActive: boolean;
}