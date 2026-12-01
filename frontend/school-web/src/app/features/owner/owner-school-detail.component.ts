import { Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { OwnerService } from './data/owner.service';
import { AdminUser, BillingInvoice, BillingPayment, Plan, SchoolDetail, SubReceipt } from '../../core/models/billing.models';
import { SendSummary } from '../../core/models/school.models';
import { ModalComponent } from '../../shared/ui/modal.component';
import { MoneyPipe, formatMoney } from '../../shared/ui/money.pipe';
import { ConfirmService } from '../../shared/ui/confirm.service';
import { NotificationService } from '../../core/services/notification.service';
import { DocumentService } from '../../core/services/document.service';
import { SendResultComponent } from '../communication/ui/send-result.component';
import { SubscriptionReceiptComponent } from '../billing/ui/subscription-receipt.component';
import { PayTarget, RecordPaymentComponent } from './record-payment.component';
import { SubFieldsComponent, SubForm, emptySubForm, toSubscriptionInput } from './sub-fields.component';
import { invoiceState, pricingText, subChip } from '../billing/billing.util';

type Tab = 'invoices' | 'payments' | 'logins';

/** One school: subscription, invoices, payments and logins. The owner changes plan/prices, adds free days, records payments and enables/disables access here. */
@Component({
  selector: 'app-owner-school-detail',
  imports: [DatePipe, FormsModule, RouterLink, ModalComponent, MoneyPipe, SubFieldsComponent, RecordPaymentComponent, SendResultComponent, SubscriptionReceiptComponent],
  template: `
    <section class="ux">
      <p><a routerLink="/owner/schools">← All schools</a></p>
      @if (!d()) { <div class="skeleton">Loading…</div> }
      @else if (d(); as s) {
        <div class="fx-head">
          <div>
            <h1>{{ s.name }}</h1>
            <p>{{ s.code }} · {{ s.student_count }} active student(s) @if (s.school_phone) { · {{ s.school_phone }} }</p>
          </div>
          <div class="row-gap">
            <span class="chip" [class.chip--ok]="s.tenant_status !== 'Suspended'" [class.chip--due]="s.tenant_status === 'Suspended'">Logins {{ s.tenant_status === 'Suspended' ? 'disabled' : 'enabled' }}</span>
            <button type="button" class="btn wr" [class.btn--danger-ghost]="s.tenant_status !== 'Suspended'" (click)="toggleAccess(s)">{{ s.tenant_status === 'Suspended' ? 'Enable logins' : 'Disable logins' }}</button>
          </div>
        </div>
        @if (s.tenant_status === 'Suspended') {
          <div class="alert alert--warn" style="margin-bottom:1rem">All logins of this school are blocked.{{ s.access_note ? ' Reason: ' + s.access_note : '' }}</div>
        }

        <div class="card">
          @if (s.subscription; as u) {
            <div class="card__head">
              <div><h3>{{ u.plan_name }} <span [class]="chip(u.status)">{{ u.status }}</span> @if (u.restricted) { <span class="chip chip--due">Restricted</span> }</h3>
                <p class="muted">{{ priceText(u) }}</p></div>
              <div class="row-gap">
                <button type="button" class="btn btn--primary" (click)="openSub()">Change plan / prices</button>
                <button type="button" class="btn wr" (click)="extend()">+ Free days</button>
                <button type="button" class="btn wr" (click)="generate()">Generate invoice</button>
                @if (u.status === 'Cancelled') { <button type="button" class="btn wr" (click)="state('resume')">Resume</button> }
                @else { <button type="button" class="btn btn--danger-ghost" (click)="state('cancel')">Cancel subscription</button> }
              </div>
            </div>
            <dl class="dl" style="grid-template-columns:180px 1fr 180px 1fr">
              <dt>{{ u.has_paid ? 'Valid until' : 'Trial / first period ends' }}</dt>
              <dd>{{ u.current_period_end | date: 'dd MMM yyyy' }} <span class="muted">({{ u.days_left >= 0 ? u.days_left + ' day(s) left' : -u.days_left + ' day(s) ago' }})</span></dd>
              <dt>Grace ends</dt><dd>{{ u.grace_end | date: 'dd MMM yyyy' }} ({{ u.grace_days }} day(s))</dd>
              <dt>Next invoice (est.)</dt><dd>{{ u.estimated_next_amount | money: u.currency_code }}</dd>
              <dt>Discount</dt><dd>{{ u.discount_percent }}%</dd>
              <dt>Billing contact</dt><dd>{{ u.contact_name || '-' }} · {{ u.contact_phone || 'no WhatsApp number' }}</dd>
              <dt>Auto restrict</dt><dd>{{ u.auto_restrict ? 'Yes, after grace period' : 'No' }}</dd>
            </dl>
          } @else {
            <div class="empty"><div class="empty__ic">🏷️</div><h3>No plan assigned</h3><p>This school is not billed yet. Assign a plan to start its subscription.</p>
              <button type="button" class="btn btn--primary" (click)="openSub()">Assign a plan</button></div>
          }
        </div>

        <div class="tabs">
          <button type="button" [class.on]="tab() === 'invoices'" (click)="tab.set('invoices')">Invoices</button>
          <button type="button" [class.on]="tab() === 'payments'" (click)="tab.set('payments')">Payments</button>
          <button type="button" [class.on]="tab() === 'logins'" (click)="tab.set('logins')">Admin logins</button>
        </div>

        @switch (tab()) {
          @case ('invoices') {
            <div class="card"><div class="tablewrap"><table class="tbl">
              <thead><tr><th>Invoice</th><th>Period</th><th>Due</th><th class="r">Amount</th><th class="r">Balance</th><th>Status</th><th class="r"></th></tr></thead>
              <tbody>
                @for (i of s.invoices; track i.invoice_id) {
                  <tr>
                    <td><b>{{ i.invoice_number }}</b><br /><small class="muted">{{ i.student_count }} students</small></td>
                    <td>{{ i.period_start | date: 'dd MMM' }} – {{ i.period_end | date: 'dd MMM yyyy' }}</td><td>{{ i.due_date | date: 'dd MMM yyyy' }}</td>
                    <td class="r">{{ i.total_amount | money: i.currency_code }}</td><td class="r">{{ i.balance | money: i.currency_code }}</td>
                    <td><span [class]="inv(i).css">{{ inv(i).label }}</span></td>
                    <td class="acts">
                      <button type="button" class="btn btn--sm" (click)="invoicePdf(i)">PDF</button>
                      @if (i.status === 'Pending' || i.status === 'Partial') {
                        <button type="button" class="btn btn--sm btn--primary" (click)="payTarget.set(target(s, i))">Record payment</button>
                        <button type="button" class="btn btn--sm btn--wa" (click)="remind(i)">💬</button>
                        @if (i.amount_paid === 0) { <button type="button" class="btn btn--sm btn--danger-ghost" (click)="cancelInvoice(i)">Cancel</button> }
                      }
                    </td>
                  </tr>
                } @empty { <tr><td colspan="7" class="pad muted">No invoices yet.</td></tr> }
              </tbody>
            </table></div></div>
          }
          @case ('payments') {
            <div class="card"><div class="tablewrap"><table class="tbl">
              <thead><tr><th>Receipt</th><th>Invoice</th><th>Date</th><th>Method</th><th class="r">Amount</th><th class="r"></th></tr></thead>
              <tbody>
                @for (p of s.payments; track p.payment_id) {
                  <tr><td><b>{{ p.receipt_number }}</b></td><td>{{ p.invoice_number }}</td><td>{{ p.paid_on | date: 'dd MMM yyyy, hh:mm a' }}</td>
                    <td>{{ p.method }}{{ p.reference ? ' · ' + p.reference : '' }}</td><td class="r">{{ p.amount | money: p.currency_code }}</td>
                    <td class="acts"><button type="button" class="btn btn--sm" (click)="openReceipt(p)">View receipt</button></td></tr>
                } @empty { <tr><td colspan="6" class="pad muted">No payments yet.</td></tr> }
              </tbody>
            </table></div></div>
          }
          @case ('logins') {
            <div class="card">
              <p class="muted">Administrator logins of this school. Disabling a login signs that person out immediately.</p>
              <div class="tablewrap"><table class="tbl">
                <thead><tr><th>Username</th><th>Name</th><th>Role</th><th>Last sign-in</th><th>Status</th><th class="r"></th></tr></thead>
                <tbody>
                  @for (a of s.admins; track a.user_id) {
                    <tr><td><b>{{ a.username }}</b></td><td>{{ a.full_name || '-' }}<br /><small class="muted">{{ a.email }}</small></td><td>{{ a.roles.join(', ') }}</td>
                      <td>{{ a.last_login_at ? (a.last_login_at | date: 'dd MMM yyyy, hh:mm a') : 'Never' }}</td>
                      <td><span class="chip" [class.chip--ok]="a.is_active" [class.chip--due]="!a.is_active">{{ a.is_active ? 'Enabled' : 'Disabled' }}</span></td>
                      <td class="acts wr"><button type="button" class="btn btn--sm" (click)="toggleUser(a)">{{ a.is_active ? 'Disable' : 'Enable' }}</button>
                        <button type="button" class="btn btn--sm" (click)="resetPassword(a)">Reset password</button></td></tr>
                  } @empty { <tr><td colspan="6" class="pad muted">No admin logins.</td></tr> }
                </tbody>
              </table></div>
            </div>
          }
        }

        @if (subForm(); as f) {
          <app-modal [title]="s.subscription ? 'Change plan & prices' : 'Assign a plan'" size="lg" (closed)="subForm.set(null)">
            <form id="subform" (ngSubmit)="saveSub()"><app-sub-fields [m]="f" [plans]="plansForForm()" [isNew]="!s.subscription" [canTrial]="!s.subscription?.has_paid" [students]="s.student_count" /></form>
            <div footer>
              <button type="button" class="btn" (click)="subForm.set(null)">Cancel</button>
              <button type="submit" form="subform" class="btn btn--primary" [disabled]="busy() || !f.planId">Save</button>
            </div>
          </app-modal>
        }
      }

      @if (payTarget(); as t) { <app-record-payment [target]="t" (done)="afterPayment($event)" (closed)="payTarget.set(null)" /> }
      @if (receipt(); as r) { <app-subscription-receipt [receipt]="r" [pdfPath]="'/owner/payments/' + r.payment_id + '/pdf'" [canSend]="true" (send)="receiptWhatsApp(r.payment_id)" (closed)="receipt.set(null)" /> }
      @if (sent(); as m) { <app-send-result title="WhatsApp message" [summary]="m" [markSent]="mark" (closed)="sent.set(null)" /> }
    </section>
  `
})
export class OwnerSchoolDetailComponent {
  private readonly api = inject(OwnerService);
  private readonly docs = inject(DocumentService);
  private readonly toast = inject(NotificationService);
  private readonly confirm = inject(ConfirmService);
  private readonly id = Number(inject(ActivatedRoute).snapshot.paramMap.get('id'));

  protected readonly d = signal<SchoolDetail | null>(null);
  protected readonly plans = signal<Plan[]>([]);
  protected readonly tab = signal<Tab>('invoices');
  protected readonly busy = signal(false);
  protected readonly subForm = signal<SubForm | null>(null);
  protected readonly payTarget = signal<PayTarget | null>(null);
  protected readonly receipt = signal<SubReceipt | null>(null);
  protected readonly sent = signal<SendSummary | null>(null);
  protected readonly chip = subChip;
  protected readonly inv = invoiceState;
  protected readonly mark = (mid: number): void => { this.api.markMessage(mid, 'Sent').subscribe(); };

  constructor() {
    this.api.plans().subscribe((p) => this.plans.set(p));
    this.load();
  }

  private load(): void { this.api.school(this.id).subscribe((x) => this.d.set(x)); }

  protected priceText(u: NonNullable<SchoolDetail['subscription']>): string {
    return pricingText(u.pricing_model, u.base_price, u.per_student_price, u.billing_cycle, (n) => formatMoney(n, u.currency_code));
  }

  /** Active plans, plus the school's current plan even if hidden. */
  protected plansForForm(): Plan[] {
    const cur = this.d()?.subscription?.plan_id;
    return this.plans().filter((p) => p.is_active || p.plan_id === cur);
  }

  protected target(s: SchoolDetail, i: BillingInvoice): PayTarget {
    return { invoice_id: i.invoice_id, invoice_number: i.invoice_number, school_name: s.name, balance: i.balance, currency_code: i.currency_code };
  }

  protected openSub(): void {
    const u = this.d()?.subscription;
    const f = emptySubForm();
    if (u) {
      Object.assign(f, { planId: u.plan_id, cycle: u.billing_cycle, base: u.base_price, per: u.per_student_price, discount: u.discount_percent, grace: u.grace_days,
        autoRestrict: u.auto_restrict, contactName: u.contact_name ?? '', contactPhone: u.contact_phone ?? '', contactEmail: u.contact_email ?? '', notes: u.notes ?? '' });
    } else {
      f.contactName = this.d()?.admins[0]?.full_name ?? '';
      f.contactPhone = this.d()?.school_phone ?? '';
      f.contactEmail = this.d()?.school_email ?? '';
    }
    this.subForm.set(f);
  }

  protected saveSub(): void {
    const f = this.subForm();
    if (!f?.planId) return;
    const s = this.d()!;
    this.busy.set(true);
    this.api.saveSubscription(this.id, toSubscriptionInput(f, { isNew: !s.subscription, canSetTrial: !s.subscription?.has_paid })).subscribe({
      next: () => { this.busy.set(false); this.subForm.set(null); this.toast.success('Subscription saved.'); this.load(); },
      error: () => this.busy.set(false)
    });
  }

  protected async extend(): Promise<void> {
    const r = await this.confirm.ask({
      title: 'Add free days', message: 'The school stays covered for these extra days and any open invoice moves back by the same number of days.',
      confirmText: 'Add days', tone: 'question',
      fields: [{ key: 'days', label: 'Free days', type: 'number', value: 7, min: 1, max: 366, required: true }, { key: 'reason', label: 'Reason (shown to the school)', type: 'text', maxLength: 200 }]
    });
    if (!r.ok) return;
    const days = Number(r.values['days']);
    this.api.extend(this.id, days, r.values['reason'] ?? '').subscribe(() => { this.toast.success(`${days} free day(s) added.`); this.load(); });
  }

  protected generate(): void {
    this.api.generateInvoice(this.id).subscribe((r) => {
      const made = (r.data as { invoice_id?: number | null } | null)?.invoice_id;
      this.toast.success(made ? 'Invoice generated.' : 'No invoice needed (zero amount). The period was extended.');
      this.load();
    });
  }

  protected async state(action: 'cancel' | 'resume'): Promise<void> {
    const ok = await this.confirm.yes(action === 'cancel' ? 'Cancel subscription?' : 'Resume subscription?',
      action === 'cancel' ? 'Billing stops and no more invoices or reminders are created. Logins keep working unless you disable them.' : 'Billing restarts from the current dates.',
      { confirmText: action === 'cancel' ? 'Cancel subscription' : 'Resume', danger: action === 'cancel' });
    if (ok) this.api.subscriptionState(this.id, action).subscribe(() => this.load());
  }

  protected async toggleAccess(s: SchoolDetail): Promise<void> {
    const enable = s.tenant_status === 'Suspended';
    const r = await this.confirm.ask({
      title: enable ? 'Enable school logins?' : 'Disable school logins?',
      message: enable ? 'All logins of this school will work again.' : 'Nobody from this school can sign in, and open sessions end immediately. Data is kept.',
      confirmText: enable ? 'Enable' : 'Disable', danger: !enable, tone: enable ? 'question' : 'danger', ...(enable ? {} : { reasonLabel: 'Reason (shown to the school)' })
    });
    if (r.ok) this.api.setAccess(this.id, enable, r.reason).subscribe(() => { this.toast.success(enable ? 'Logins enabled.' : 'Logins disabled.'); this.load(); });
  }

  protected async toggleUser(a: AdminUser): Promise<void> {
    const ok = await this.confirm.yes(a.is_active ? 'Disable this login?' : 'Enable this login?', `${a.username} ${a.is_active ? 'will be signed out and cannot sign in.' : 'can sign in again.'}`,
      { confirmText: a.is_active ? 'Disable' : 'Enable', danger: a.is_active });
    if (ok) this.api.setUserActive(a.user_id, !a.is_active).subscribe(() => this.load());
  }

  protected async resetPassword(a: AdminUser): Promise<void> {
    const r = await this.confirm.ask({
      title: `Reset password for ${a.username}`, message: 'Set a new password (minimum 8 characters). The user is signed out and must use the new password.',
      confirmText: 'Reset password', tone: 'warning', fields: [{ key: 'pw', label: 'New password', type: 'text', required: true, maxLength: 100 }]
    });
    if (!r.ok) return;
    this.api.resetPassword(a.user_id, r.values['pw'] ?? '').subscribe(() => this.toast.success('Password reset.'));
  }

  protected invoicePdf(i: BillingInvoice): void { this.docs.pdf(`/owner/invoices/${i.invoice_id}/pdf`, `Invoice-${i.invoice_number}.pdf`); }

  protected remind(i: BillingInvoice): void {
    this.api.remind(i.invoice_id).subscribe((m) => {
      if (!m) return;
      if (m.skipped > 0 && !m.queued && !m.sent) this.toast.error('No WhatsApp number on file. Add one under "Change plan & prices".');
      else if (m.sent > 0 && !m.queued) this.toast.success('Reminder sent on WhatsApp.');
      else this.sent.set(m);
    });
  }

  protected async cancelInvoice(i: BillingInvoice): Promise<void> {
    const r = await this.confirm.ask({ title: `Cancel ${i.invoice_number}?`, message: 'The invoice is voided. A new one can be generated afterwards.', confirmText: 'Cancel invoice', danger: true, reasonLabel: 'Reason' });
    if (r.ok) this.api.cancelInvoice(i.invoice_id, r.reason).subscribe(() => { this.toast.success('Invoice cancelled.'); this.load(); });
  }

  protected afterPayment(paymentId: number): void {
    this.payTarget.set(null);
    this.load();
    if (paymentId) this.api.receipt(paymentId).subscribe((r) => this.receipt.set(r));
  }

  protected openReceipt(p: BillingPayment): void { this.api.receipt(p.payment_id).subscribe((r) => this.receipt.set(r)); }

  protected receiptWhatsApp(paymentId: number): void {
    this.api.receiptWhatsApp(paymentId).subscribe((m) => {
      if (!m) return;
      if (m.sent > 0 && !m.queued) this.toast.success('Receipt sent on WhatsApp.');
      else if (m.queued > 0) { this.receipt.set(null); this.sent.set(m); }
      else this.toast.error('No WhatsApp number on file for this school.');
    });
  }
}
