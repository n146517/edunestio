import { Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { BillingService } from './data/billing.service';
import { DocumentService } from '../../core/services/document.service';
import { NotificationService } from '../../core/services/notification.service';
import { AuthStore } from '../../core/auth/auth.store';
import { BillingInvoice, BillingNotification, BillingPayment, SchoolBillingSummary, SubReceipt } from '../../core/models/billing.models';
import { OnlineOrder, OnlineVerifyRequest, SendSummary } from '../../core/models/school.models';
import { MoneyPipe, formatMoney } from '../../shared/ui/money.pipe';
import { CheckoutComponent } from '../fees/ui/checkout.component';
import { SendResultComponent } from '../communication/ui/send-result.component';
import { SubscriptionReceiptComponent } from './ui/subscription-receipt.component';
import { invoiceState, pricingText, subChip } from './billing.util';

type Tab = 'invoices' | 'payments' | 'notifications' | 'contact';

/**
 * School admin: subscription plan, expiry, invoices, online payment, receipts, WhatsApp payment details
 * and notifications. This page stays open even when the subscription has expired so the school can pay.
 */
@Component({
  selector: 'app-billing',
  imports: [DatePipe, FormsModule, MoneyPipe, CheckoutComponent, SendResultComponent, SubscriptionReceiptComponent],
  template: `
    <section class="ux">
      <div class="fx-head">
        <div><h1>Subscription &amp; Billing</h1><p>Your EduNestIO plan, invoices, payments and receipts.</p></div>
      </div>

      @if (!loaded()) { <div class="skeleton">Loading…</div> }
      @else if (!sum()?.has_subscription) {
        <div class="card empty"><div class="empty__ic">🧾</div><h3>No subscription yet</h3><p>The platform owner has not assigned a plan to your school. Please contact them.</p></div>
      } @else if (sum(); as s) {
        @if (s.status === 'Expired') {
          <div class="alert alert--warn banner"><b>Your subscription has expired.</b> The grace period ended on {{ s.grace_end | date: 'dd MMM yyyy' }}. Pay the pending invoice to restore access to all modules.</div>
        } @else if (s.status === 'Grace') {
          <div class="alert alert--warn banner"><b>Payment overdue.</b> Your plan expired on {{ s.current_period_end | date: 'dd MMM yyyy' }}. You are in the free grace period until {{ s.grace_end | date: 'dd MMM yyyy' }}. Please pay to avoid restriction.</div>
        } @else if ((s.days_left ?? 99) <= 7 && s.status !== 'Cancelled') {
          <div class="alert banner"><b>{{ s.status === 'Trial' ? 'Trial' : 'Subscription' }} ends in {{ s.days_left }} day(s)</b> ({{ s.current_period_end | date: 'dd MMM yyyy' }}).{{ s.open_invoice ? ' Pay the invoice below to continue without interruption.' : '' }}</div>
        }

        <div class="grid-2e">
          <div class="card">
            <div class="card__head">
              <div><h3>{{ s.plan_name }}</h3><p class="muted">{{ priceText(s) }}</p></div>
              <span [class]="chip(s.status)">{{ s.status }}</span>
            </div>
            <dl class="dl">
              <dt>Billing cycle</dt><dd>{{ s.billing_cycle }}</dd>
              <dt>{{ s.status === 'Trial' ? 'Trial ends' : 'Valid until' }}</dt>
              <dd>{{ s.current_period_end | date: 'dd MMM yyyy' }} <span class="muted">({{ (s.days_left ?? 0) >= 0 ? s.days_left + ' day(s) left' : 'expired ' + (-(s.days_left ?? 0)) + ' day(s) ago' }})</span></dd>
              <dt>Grace period</dt><dd>{{ s.grace_days }} day(s) after expiry</dd>
              <dt>Active students</dt><dd>{{ s.student_count }}</dd>
              <dt>Next invoice (est.)</dt><dd>{{ s.estimated_next_amount ?? 0 | money: s.currency_code }}</dd>
              @if ((s.discount_percent ?? 0) > 0) { <dt>Discount</dt><dd>{{ s.discount_percent }}%</dd> }
            </dl>
          </div>

          <div class="card due">
            <h3>Payment due</h3>
            @if (s.open_invoice; as o) {
              <div class="due__amt">{{ o.balance | money: o.currency_code }}</div>
              <p class="muted">Invoice {{ o.invoice_number }} · period {{ o.period_start | date: 'dd MMM' }} to {{ o.period_end | date: 'dd MMM yyyy' }}</p>
              <p class="muted">Due date: <b>{{ o.due_date | date: 'dd MMM yyyy' }}</b></p>
              @if (canPay()) {
                <div class="row-gap" style="margin-top:.8rem">
                  <button type="button" class="btn btn--primary" [disabled]="busy()" (click)="pay(o.invoice_id)">💳 Pay {{ o.balance | money: o.currency_code }} now</button>
                  <button type="button" class="btn btn--wa" [disabled]="busy()" (click)="whatsapp(o.invoice_id)">💬 Send details to WhatsApp</button>
                </div>
              }
            } @else {
              <div class="due__amt due__amt--ok">All paid</div>
              <p class="muted">No payment is pending. Your next invoice is created automatically a few days before expiry and sent to your WhatsApp.</p>
            }
          </div>
        </div>

        <div class="tabs">
          <button type="button" [class.on]="tab() === 'invoices'" (click)="setTab('invoices')">Invoices</button>
          <button type="button" [class.on]="tab() === 'payments'" (click)="setTab('payments')">Payments &amp; receipts</button>
          <button type="button" [class.on]="tab() === 'notifications'" (click)="setTab('notifications')">Notifications @if ((s.unread_notifications ?? 0) > 0) { <span class="dotbadge">{{ s.unread_notifications }}</span> }</button>
          <button type="button" [class.on]="tab() === 'contact'" (click)="setTab('contact')">Billing contact</button>
        </div>

        @switch (tab()) {
          @case ('invoices') {
            <div class="card">
              <div class="tablewrap"><table class="tbl">
                <thead><tr><th>Invoice</th><th>Period</th><th>Due</th><th class="r">Amount</th><th class="r">Balance</th><th>Status</th><th class="r"></th></tr></thead>
                <tbody>
                  @for (i of invoices(); track i.invoice_id) {
                    <tr>
                      <td><b>{{ i.invoice_number }}</b><br /><small class="muted">{{ i.plan_name }}</small></td>
                      <td>{{ i.period_start | date: 'dd MMM' }} – {{ i.period_end | date: 'dd MMM yyyy' }}</td>
                      <td>{{ i.due_date | date: 'dd MMM yyyy' }}</td>
                      <td class="r">{{ i.total_amount | money: i.currency_code }}</td>
                      <td class="r">{{ i.balance | money: i.currency_code }}</td>
                      <td><span [class]="state(i).css">{{ state(i).label }}</span></td>
                      <td class="acts">
                        <button type="button" class="btn btn--sm" (click)="invoicePdf(i)">PDF</button>
                        @if (canPay() && (i.status === 'Pending' || i.status === 'Partial')) {
                          <button type="button" class="btn btn--sm btn--primary" [disabled]="busy()" (click)="pay(i.invoice_id)">Pay</button>
                          <button type="button" class="btn btn--sm btn--wa" [disabled]="busy()" (click)="whatsapp(i.invoice_id)">WhatsApp</button>
                        }
                      </td>
                    </tr>
                  } @empty { <tr><td colspan="7" class="pad muted">No invoices yet.</td></tr> }
                </tbody>
              </table></div>
            </div>
          }
          @case ('payments') {
            <div class="card">
              <div class="tablewrap"><table class="tbl">
                <thead><tr><th>Receipt</th><th>Invoice</th><th>Date</th><th>Method</th><th class="r">Amount</th><th class="r"></th></tr></thead>
                <tbody>
                  @for (p of payments(); track p.payment_id) {
                    <tr>
                      <td><b>{{ p.receipt_number }}</b></td><td>{{ p.invoice_number }}</td>
                      <td>{{ p.paid_on | date: 'dd MMM yyyy, hh:mm a' }}</td><td>{{ p.method }}{{ p.reference ? ' · ' + p.reference : '' }}</td>
                      <td class="r">{{ p.amount | money: p.currency_code }}</td>
                      <td class="acts">
                        <button type="button" class="btn btn--sm" (click)="openReceipt(p.payment_id)">View receipt</button>
                        <button type="button" class="btn btn--sm" (click)="receiptPdf(p)">PDF</button>
                      </td>
                    </tr>
                  } @empty { <tr><td colspan="6" class="pad muted">No payments yet.</td></tr> }
                </tbody>
              </table></div>
            </div>
          }
          @case ('notifications') {
            <div class="card">
              <div class="card__head"><h3>Notifications</h3>
                @if ((s.unread_notifications ?? 0) > 0) { <button type="button" class="btn btn--sm" (click)="readAll()">Mark all as read</button> }
              </div>
              <ul class="rows">
                @for (n of notes(); track n.notification_id) {
                  <li [class.unread]="!n.is_read" (click)="read(n)">
                    <span class="nic">{{ icon(n.severity) }}</span>
                    <div><b>{{ n.title }}</b><small>{{ n.body }}</small><small>{{ n.created_at | date: 'dd MMM yyyy, hh:mm a' }}</small></div>
                  </li>
                } @empty { <li class="muted pad">No notifications.</li> }
              </ul>
            </div>
          }
          @case ('contact') {
            <div class="card">
              <h3>Billing contact</h3>
              <p class="muted">Payment details, invoices, reminders and receipts are sent to this WhatsApp number.</p>
              <form class="form" style="max-width:520px" (ngSubmit)="saveContact()">
                <label>Contact name<input type="text" name="cn" [(ngModel)]="contact.name" maxlength="150" /></label>
                <label>WhatsApp number<input type="tel" name="cp" [(ngModel)]="contact.phone" maxlength="20" placeholder="e.g. 9876543210" /></label>
                <label>Email<input type="email" name="ce" [(ngModel)]="contact.email" maxlength="200" /></label>
                @if (!canPay()) { <p class="hint">Only the school admin can change this.</p> }
                <div><button type="submit" class="btn btn--primary" [disabled]="busy() || !canPay()">Save contact</button></div>
              </form>
            </div>
          }
        }
      }

      @if (order(); as o) { <app-checkout [order]="o" (paid)="verify($event)" (cancelled)="order.set(null)" /> }
      @if (receipt(); as r) {
        <app-subscription-receipt [receipt]="r" [pdfPath]="'/billing/payments/' + r.payment_id + '/pdf'" [canSend]="canPay()" (send)="receiptWhatsApp(r.payment_id)" (closed)="receipt.set(null)" />
      }
      @if (sent(); as m) { <app-send-result title="WhatsApp payment details" [summary]="m" (closed)="sent.set(null)" /> }
    </section>
  `,
  styles: `
    .banner { margin-bottom: 1rem; }
    .due__amt { font-size: 2.1rem; font-weight: 800; letter-spacing: -.03em; color: #b42318; margin: .3rem 0; }
    .due__amt--ok { color: #067647; }
    .dotbadge { background: #ef4444; color: #fff; border-radius: 999px; font-size: .66rem; padding: 0 .4rem; margin-left: .25rem; }
    .rows li { cursor: default; padding: .7rem .5rem; }
    .rows li.unread { background: #f0fdf4; cursor: pointer; border-radius: 10px; }
    .rows li small { display: block; }
    .nic { font-size: 1.3rem; flex: none; }
  `
})
export class BillingComponent {
  private readonly api = inject(BillingService);
  private readonly docs = inject(DocumentService);
  private readonly toast = inject(NotificationService);
  private readonly auth = inject(AuthStore);

  protected readonly loaded = signal(false);
  protected readonly sum = signal<SchoolBillingSummary | null>(null);
  protected readonly tab = signal<Tab>('invoices');
  protected readonly invoices = signal<BillingInvoice[]>([]);
  protected readonly payments = signal<BillingPayment[]>([]);
  protected readonly notes = signal<BillingNotification[]>([]);
  protected readonly busy = signal(false);
  protected readonly order = signal<OnlineOrder | null>(null);
  protected readonly receipt = signal<SubReceipt | null>(null);
  protected readonly sent = signal<SendSummary | null>(null);
  protected contact = { name: '', phone: '', email: '' };
  private payingInvoice = 0;

  protected readonly canPay = () => this.auth.hasPermission('billing.pay');
  protected readonly chip = subChip;
  protected readonly state = invoiceState;

  constructor() { this.load(); }

  protected priceText(s: SchoolBillingSummary): string {
    return pricingText(s.pricing_model, s.base_price, s.per_student_price, s.billing_cycle, (n) => formatMoney(n, s.currency_code));
  }
  protected icon(sev: string): string { return sev === 'danger' ? '⛔' : sev === 'warning' ? '⚠️' : sev === 'success' ? '✅' : 'ℹ️'; }

  private load(): void {
    this.api.summary().subscribe({
      next: (s) => {
        this.sum.set(s);
        this.loaded.set(true);
        if (s?.has_subscription) {
          this.contact = { name: s.contact_name ?? '', phone: s.contact_phone ?? '', email: s.contact_email ?? '' };
          this.loadTab();
          this.api.invoices(1, 50).subscribe((p) => this.invoices.set(p?.items ?? []));
          this.api.payments(1, 50).subscribe((p) => this.payments.set(p?.items ?? []));
        }
      },
      error: () => this.loaded.set(true)
    });
  }

  private loadTab(): void {
    if (this.tab() === 'notifications') this.api.notifications(false, 1, 50).subscribe((p) => this.notes.set(p?.items ?? []));
  }

  protected setTab(t: Tab): void { this.tab.set(t); this.loadTab(); }

  protected pay(invoiceId: number): void {
    this.busy.set(true);
    this.payingInvoice = invoiceId;
    this.api.order(invoiceId).subscribe({
      next: (o) => { this.busy.set(false); this.order.set(o); },
      error: () => this.busy.set(false)
    });
  }

  protected verify(v: OnlineVerifyRequest): void {
    this.order.set(null);
    this.busy.set(true);
    this.api.verify(this.payingInvoice, v).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.toast.success('Payment received. Thank you!');
        this.load();
        if (r) this.openReceipt(r.payment_id);
      },
      error: () => { this.busy.set(false); this.load(); }
    });
  }

  protected whatsapp(invoiceId: number): void {
    this.busy.set(true);
    this.api.whatsapp(invoiceId, null).subscribe({
      next: (m) => {
        this.busy.set(false);
        if (!m) return;
        if (m.skipped > 0 && m.queued === 0 && m.sent === 0) {
          this.toast.error('No WhatsApp number on file. Add one in the Billing contact tab.');
          this.tab.set('contact');
        } else if (m.sent > 0 && m.queued === 0) this.toast.success('Payment details sent to your WhatsApp.');
        else this.sent.set(m);
      },
      error: () => this.busy.set(false)
    });
  }

  protected receiptWhatsApp(paymentId: number): void {
    this.api.receiptWhatsApp(paymentId).subscribe((m) => {
      if (!m) return;
      if (m.sent > 0 && m.queued === 0) this.toast.success('Receipt sent to your WhatsApp.');
      else if (m.queued > 0) { this.receipt.set(null); this.sent.set(m); }
      else this.toast.error('No WhatsApp number on file. Add one in the Billing contact tab.');
    });
  }

  protected openReceipt(id: number): void { this.api.receipt(id).subscribe((r) => this.receipt.set(r)); }
  protected receiptPdf(p: BillingPayment): void { this.docs.pdf(`/billing/payments/${p.payment_id}/pdf`, `Receipt-${p.receipt_number}.pdf`); }
  protected invoicePdf(i: BillingInvoice): void { this.docs.pdf(`/billing/invoices/${i.invoice_id}/pdf`, `Invoice-${i.invoice_number}.pdf`); }

  protected read(n: BillingNotification): void {
    if (n.is_read) return;
    this.api.readNotification(n.notification_id).subscribe(() => {
      this.notes.update((l) => l.map((x) => x.notification_id === n.notification_id ? { ...x, is_read: true } : x));
      this.sum.update((s) => s ? { ...s, unread_notifications: Math.max(0, (s.unread_notifications ?? 1) - 1) } : s);
    });
  }
  protected readAll(): void {
    this.api.readAll().subscribe(() => {
      this.notes.update((l) => l.map((x) => ({ ...x, is_read: true })));
      this.sum.update((s) => s ? { ...s, unread_notifications: 0 } : s);
    });
  }

  protected saveContact(): void {
    this.busy.set(true);
    this.api.saveContact({ ContactName: this.contact.name, ContactPhone: this.contact.phone, ContactEmail: this.contact.email }).subscribe({
      next: () => { this.busy.set(false); this.toast.success('Billing contact saved.'); },
      error: () => this.busy.set(false)
    });
  }
}
