/** Typed contracts for Fees (v2), Teachers, Communication and Dashboard (snake_case from the API). */

// ---- Fees -----------------------------------------------------------------------
export interface LedgerLine {
  fee_assignment_id: number;
  fee_head_name: string;
  amount: number;
  discount: number;
  paid: number;
  balance: number;
  due_date: string | null;
  status: 'Pending' | 'Partial' | 'Paid' | 'Waived';
  note: string | null;
  overdue: boolean;
}

export interface Ledger {
  student_name: string;
  admission_number: string;
  class_name: string | null;
  section_name: string | null;
  guardian_name: string | null;
  guardian_phone: string | null;
  currency_code: string;
  items: LedgerLine[];
  net_total: number;
  paid_total: number;
  balance: number;
}

export interface PaymentRow {
  payment_id: number;
  receipt_number: string;
  student_id?: number;
  admission_number?: string;
  first_name?: string;
  last_name?: string;
  class_name?: string | null;
  amount: number;
  mode: string;
  reference: string | null;
  paid_at: string;
  reversed: boolean;
  reversed_reason?: string | null;
}

export interface PaymentPage { items: PaymentRow[]; total: number; page: number; page_size: number; }

export interface Receipt {
  payment_id: number;
  receipt_number: string;
  student_id: number;
  amount: number;
  mode: string;
  reference: string | null;
  paid_at: string;
  reversed: boolean;
  reversed_reason: string | null;
  school_name: string;
  currency_code: string;
  student_name: string;
  admission_number: string;
  class_name: string | null;
  section_name: string | null;
  guardian_name: string | null;
  balance: number;
  lines: { fee_head_name: string; note: string | null; amount: number }[];
}

export interface FeeStructureRow {
  fee_structure_id: number;
  fee_head_id: number;
  fee_head_name: string;
  class_id: number | null;
  class_name: string | null;
  amount: number;
  period: string;
}

export interface FeeStudentHit {
  student_id: number;
  admission_number: string;
  roll_number: string | null;
  first_name: string;
  last_name: string;
  class_name: string | null;
  section_name: string | null;
  guardian_name: string | null;
  guardian_phone: string | null;
  balance: number;
}

export interface DefaulterRow {
  student_id: number;
  admission_number: string;
  first_name: string;
  last_name: string;
  class_name: string | null;
  section_name: string | null;
  guardian_name: string | null;
  guardian_phone: string | null;
  balance: number;
  overdue: number;
  oldest_due: string | null;
}

export interface FeeOverview {
  currency_code: string;
  total_demand: number;
  total_collected: number;
  total_pending: number;
  total_overdue: number;
  defaulter_count: number;
  collected_today: number;
  collected_month: number;
  collection_rate: number;
  trend: { month: string; amount: number }[];
  by_mode: Record<string, number>;
  recent: { payment_id: number; receipt_number: string; amount: number; mode: string; paid_at: string; reversed: boolean; first_name: string; last_name: string; class_name: string | null }[];
  pending_by_class: { class_name: string; pending: number }[];
}

export interface OnlineInfo { available: boolean; message: string | null; provider: string; test_mode: boolean; }

export interface MyFees extends Ledger { payments: PaymentRow[]; online: OnlineInfo; }

export interface PublicPayInfo {
  school_name: string;
  currency_code: string;
  student_name: string;
  admission_number: string;
  class_name: string | null;
  section_name: string | null;
  guardian_name: string | null;
  ledger: { items: LedgerLine[]; net_total: number; paid_total: number; balance: number };
  recent_payments: { payment_id: number; receipt_number: string; amount: number; mode: string; paid_at: string }[];
  online: OnlineInfo;
}

export interface OnlineOrder {
  order_id: number;
  provider: 'Mock' | 'Razorpay';
  provider_order_id: string;
  key_id: string | null;
  test_mode: boolean;
  amount: number;
  currency: string;
  student_name: string;
  school_name: string;
  /** Optional text shown in the payment window (defaults to the fee text). */
  description?: string;
}

export interface OnlineVerifyRequest {
  OrderId: number;
  ProviderOrderId?: string | null;
  ProviderPaymentId: string | null;
  Signature?: string | null;
}

export interface OnlineResult { payment_id: number; receipt_number: string; amount: number; already: boolean; }

export interface QueuedMessage { outboxId: number; name: string | null; phone: string; body: string; }

export interface SendSummary { total: number; sent: number; queued: number; failed: number; skipped: number; duplicate: number; messages: QueuedMessage[]; }

// ---- Teachers -------------------------------------------------------------------
export type TeacherStatus = 'Active' | 'OnLeave' | 'Inactive' | 'Resigned';

export interface TeacherRow {
  teacher_id: number;
  user_id: number | null;
  employee_code: string;
  first_name: string;
  last_name: string | null;
  gender: string | null;
  phone: string | null;
  email: string | null;
  designation: string | null;
  qualification: string | null;
  specialization: string | null;
  experience_years: number | null;
  joining_date: string | null;
  status: TeacherStatus;
  class_teacher_class: string | null;
  class_teacher_section: string | null;
  username: string | null;
  has_login: boolean;
  subjects: string;
  position_id: number | null;
  position_name: string | null;
  is_teaching: boolean;
}

export interface TeacherSummary { total: number; active: number; on_leave: number; inactive: number; class_teachers: number; teaching: number; non_teaching: number; }

export interface TeacherPage { items: TeacherRow[]; total: number; page: number; page_size: number; summary: TeacherSummary; }

export interface TeacherDetail {
  teacher_id: number;
  user_id: number | null;
  username: string | null;
  employee_code: string;
  first_name: string;
  last_name: string | null;
  gender: string | null;
  date_of_birth: string | null;
  phone: string | null;
  email: string | null;
  qualification: string | null;
  specialization: string | null;
  experience_years: number | null;
  designation: string | null;
  joining_date: string | null;
  address: string | null;
  emergency_contact: string | null;
  status: TeacherStatus;
  status_reason: string | null;
  class_teacher_class_id: number | null;
  class_teacher_section_id: number | null;
  class_teacher_class: string | null;
  class_teacher_section: string | null;
  has_login: boolean;
  is_login_active: boolean;
  last_login_at: string | null;
  subjects: { subject_id: number; subject_name: string; class_id: number | null; class_name: string | null }[];
  weekly_periods: number;
  assignment_count: number;
  class_strength: number | null;
  position_id: number | null;
  position: {
    position_id: number; name: string; category: string; is_teaching: boolean; role_name: string; work_days_per_week: number; shift_start: string | null;
    grace_minutes: number; self_attendance: boolean; leave_balance: Record<string, { quota: number | null; used: number; pending: number; remaining: number | null }>;
  } | null;
  timetable: { day_of_week: number; period_no: number; start_time: string | null; end_time: string | null; class_name: string; section_name: string | null; subject_name: string | null; room: string | null }[];
}

export interface TeacherUpsert {
  TeacherId?: number | null;
  PositionId: number | null;
  ApplyDefaultSalary?: boolean;
  FirstName: string;
  LastName?: string | null;
  Gender?: string | null;
  DateOfBirth?: string | null;
  Phone: string;
  Email?: string | null;
  Qualification?: string | null;
  Specialization?: string | null;
  ExperienceYears?: number | null;
  Designation?: string | null;
  JoiningDate?: string | null;
  Address?: string | null;
  EmergencyContact?: string | null;
  ClassTeacherClassId?: number | null;
  ClassTeacherSectionId?: number | null;
  Subjects?: { SubjectId: number; ClassId?: number | null }[];
  CreateLogin?: boolean;
  Username?: string | null;
  Password?: string | null;
}

// ---- Communication --------------------------------------------------------------
export interface ActivityRow {
  activity_id: number;
  title: string;
  description: string | null;
  activity_type: string;
  start_date: string;
  end_date: string | null;
  start_time: string | null;
  venue: string | null;
  class_id: number | null;
  class_name: string | null;
  notified_at: string | null;
  notified_count: number;
}

export interface ActivityUpsert {
  ActivityId?: number | null;
  Title: string;
  Description?: string | null;
  ActivityType: string;
  StartDate: string;
  EndDate?: string | null;
  StartTime?: string | null;
  Venue?: string | null;
  ClassId?: number | null;
}

export interface OutboxRow {
  outbox_id: number;
  student_id: number | null;
  recipient_name: string | null;
  phone: string | null;
  category: string;
  body: string;
  status: 'Pending' | 'Sent' | 'Failed' | 'Skipped';
  provider: string | null;
  error: string | null;
  created_at: string;
  sent_at: string | null;
}

export interface OutboxPage { items: OutboxRow[]; total: number; page: number; page_size: number; stats: Record<string, number>; }

export interface CommConfig { automatic: boolean; provider: string; }

// ---- Dashboard ------------------------------------------------------------------
export interface DashActivity { activity_id: number; title: string; activity_type: string; start_date: string; end_date: string | null; start_time: string | null; venue: string | null; class_name?: string | null; }

export interface AdminDashboard {
  kind: 'admin';
  students: { total: number; new_this_month: number; male: number; female: number; inactive: number };
  teachers: { total: number; active: number; on_leave: number };
  attendance_today: { marked: number; present: number; absent: number; late: number; leave: number; percent: number | null };
  attendance_trend: { date: string; day: string; percent: number | null; marked: number }[];
  class_strength: { class_name: string; students: number }[];
  fees: FeeOverview | null;
  admissions: { open: number; followups_due: number; admitted_this_month: number } | null;
  leave: { pending: number; today: number } | null;
  messages: { sent_today: number; pending: number; failed: number } | null;
  activities: DashActivity[];
  exams: { exam_id: number; name: string; exam_type: string | null; start_date: string | null; end_date: string | null; is_published: boolean }[];
  staff_today?: { total: number; present: number; absent: number; leave: number; unmarked: number };
  staff_leave_pending?: number;
  payroll_draft?: number;
  staff_by_position?: { name: string; count: number }[];
  my_attendance?: { status: string; check_in: string | null; source: string } | null;
  is_sunday?: boolean;
  my_pending_leaves?: number;
  my_position?: string | null;
  has_staff_profile?: boolean;
  self_attendance?: boolean;
}

export interface TeacherDashboard {
  kind: 'teacher';
  teacher: { teacher_id: number; employee_code: string; name: string; designation: string | null } | null;
  today_periods: { period_no: number; start_time: string | null; end_time: string | null; class_name: string; section_name: string | null; subject_name: string | null; room: string | null }[];
  weekly_periods: number;
  assignments: { total: number; due_soon: number; to_grade: number };
  my_class: { class_name: string; section_name: string | null; students: number; attendance_marked: boolean; absent_today: number } | null;
  pending_leave: number;
  activities: DashActivity[];
  my_attendance?: { status: string; check_in: string | null; source: string } | null;
  is_sunday?: boolean;
  my_pending_leaves?: number;
  my_position?: string | null;
}

export type Dashboard = AdminDashboard | TeacherDashboard;
