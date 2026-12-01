/** Types for the subscription billing module (owner portal + school billing). Field names mirror the API (snake_case from the database). */
export type SubStatus = 'Trial' | 'Active' | 'Grace' | 'Expired' | 'Cancelled';
export type BillingCycle = 'Monthly' | 'Yearly';
export type PricingModel = 'Flat' | 'PerStudent' | 'Hybrid';
export type InvoiceStatus = 'Pending' | 'Partial' | 'Paid' | 'Cancelled';
export type PayMethod = 'Cash' | 'BankTransfer' | 'UPI' | 'Cheque' | 'Other';

export interface Paged<T> { items: T[]; page: number; page_size: number; total_count: number; }

export interface Plan {
  plan_id: number;
  code: string;
  name: string;
  description: string | null;
  billing_cycle: BillingCycle;
  base_price: number;
  per_student_price: number;
  currency_code: string;
  trial_days: number;
  grace_days: number;
  is_active: boolean;
  sort_order: number;
  pricing_model: PricingModel;
  subscribers: number;
}

export interface PlanInput {
  Code: string; Name: string; Description: string | null; BillingCycle: BillingCycle; BasePrice: number; PerStudentPrice: number;
  CurrencyCode: string | null; TrialDays: number; GraceDays: number; IsActive: boolean; SortOrder: number;
}

export interface SubscriptionInput {
  PlanId?: number | null; BillingCycle?: BillingCycle | null; BasePrice?: number | null; PerStudentPrice?: number | null; DiscountPercent?: number | null;
  GraceDays?: number | null; AutoRestrict?: boolean | null; TrialDays?: number | null; StartDate?: string | null;
  ContactName?: string | null; ContactPhone?: string | null; ContactEmail?: string | null; Notes?: string | null;
}

export interface SchoolCreateInput extends SubscriptionInput {
  Name: string; Code: string; SchoolPhone?: string | null; SchoolEmail?: string | null; SchoolAddress?: string | null;
  AdminUsername: string; AdminFullName?: string | null; AdminEmail?: string | null; AdminPassword: string;
}

export interface OwnerDashboard {
  schools_total: number; schools_disabled: number; schools_no_plan: number;
  trial: number; active: number; grace: number; expired: number; cancelled: number;
  collected_this_month: number; collected_this_year: number; outstanding: number; monthly_recurring_estimate: number;
  overdue_count: number; unread_notifications: number;
  overdue: { tenant_id: number; school_name: string; invoice_id: number; invoice_number: string; due_date: string; balance: number; currency_code: string; days_overdue: number; subscription_status: SubStatus }[];
  expiring_soon: { tenant_id: number; school_name: string; plan_name: string; current_period_end: string; days_left: number; status: SubStatus }[];
  recent_payments: { payment_id: number; receipt_number: string; school_name: string; amount: number; currency_code: string; method: string; paid_on: string }[];
}

export interface SchoolRow {
  tenant_id: number; name: string; code: string; tenant_status: 'Active' | 'Suspended' | 'Trial'; access_note: string | null; created_at: string;
  plan_name: string | null; billing_cycle: BillingCycle | null; sub_status: SubStatus | null; current_period_end: string | null; grace_days: number | null; auto_restrict: boolean | null;
  base_price: number | null; per_student_price: number | null; discount_percent: number | null; currency_code: string | null;
  contact_name: string | null; contact_phone: string | null; student_count: number; outstanding: number; is_overdue: boolean;
}

export interface SchoolSubscription {
  subscription_id: number; plan_id: number | null; plan_name: string; billing_cycle: BillingCycle; base_price: number; per_student_price: number; discount_percent: number;
  currency_code: string; grace_days: number; auto_restrict: boolean; status: SubStatus; has_paid: boolean; start_date: string; current_period_end: string;
  contact_name: string | null; contact_phone: string | null; contact_email: string | null; notes: string | null;
  days_left: number; grace_end: string; restricted: boolean; estimated_next_amount: number; pricing_model: PricingModel;
}

export interface AdminUser { user_id: number; username: string; full_name: string | null; email: string | null; is_active: boolean; last_login_at: string | null; roles: string[]; }

export interface SchoolDetail {
  tenant_id: number; name: string; code: string; tenant_status: 'Active' | 'Suspended' | 'Trial'; access_note: string | null; created_at: string;
  school_phone: string | null; school_email: string | null; school_address: string | null; student_count: number;
  subscription: SchoolSubscription | null; admins: AdminUser[]; invoices: BillingInvoice[]; payments: BillingPayment[];
}

export interface BillingInvoice {
  invoice_id: number; invoice_number: string; tenant_id: number; school_name: string; plan_name: string; billing_cycle: BillingCycle;
  period_start: string; period_end: string; due_date: string; student_count: number; total_amount: number; amount_paid: number; balance: number;
  currency_code: string; status: InvoiceStatus; issued_at: string; paid_at: string | null; pay_token: string; is_overdue: boolean; days_overdue: number;
}

export interface InvoiceDetail extends BillingInvoice {
  base_amount: number; per_student_price: number; student_amount: number; discount_amount: number;
  school_address: string | null; school_phone: string | null; contact_name: string | null; contact_phone: string | null;
  payments: { payment_id: number; receipt_number: string; amount: number; method: string; reference: string | null; paid_on: string }[];
}

export interface BillingPayment {
  payment_id: number; receipt_number: string; tenant_id: number; school_name: string; invoice_id: number; invoice_number: string;
  amount: number; currency_code: string; method: string; reference: string | null; paid_on: string;
}

export interface SubReceipt {
  payment_id: number; receipt_number: string; amount: number; currency_code: string; method: string; reference: string | null; paid_on: string;
  school_name: string; school_address: string | null; school_phone: string | null; invoice_id: number; invoice_number: string; plan_name: string;
  billing_cycle: BillingCycle; period_start: string; period_end: string; student_count: number; invoice_total: number; invoice_paid: number;
  invoice_balance: number; invoice_status: InvoiceStatus;
}

export interface BillingNotification {
  notification_id: number; tenant_id: number; school_name: string; kind: string; severity: 'info' | 'success' | 'warning' | 'danger';
  title: string; body: string | null; invoice_id: number | null; is_read: boolean; created_at: string;
}
export interface NotificationPage extends Paged<BillingNotification> { unread_count: number; }

export interface BillingMessage {
  outbox_id: number; tenant_id: number; school_name: string; recipient_name: string | null; phone: string | null; body: string;
  status: 'Pending' | 'Sent' | 'Failed' | 'Skipped'; error: string | null; created_at: string; sent_at: string | null;
}

/** What a school admin sees about its own subscription. */
export interface SchoolBillingSummary {
  has_subscription: boolean;
  plan_name?: string; billing_cycle?: BillingCycle; pricing_model?: PricingModel; base_price?: number; per_student_price?: number; discount_percent?: number;
  currency_code?: string; status?: SubStatus; has_paid?: boolean; start_date?: string; current_period_end?: string; days_left?: number; grace_days?: number;
  grace_end?: string; restricted?: boolean; student_count?: number; estimated_next_amount?: number; outstanding?: number;
  open_invoice?: { invoice_id: number; invoice_number: string; total_amount: number; amount_paid: number; balance: number; due_date: string; period_start: string; period_end: string; status: InvoiceStatus; currency_code: string } | null;
  contact_name?: string | null; contact_phone?: string | null; contact_email?: string | null; unread_notifications?: number;
}

export interface PublicInvoice extends InvoiceDetail {
  online: { available: boolean; message: string | null; provider: string; test_mode: boolean };
}
