import { Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { PublicSubscriptionService } from './data/billing.service';
import { PublicInvoice, SubReceipt } from '../../core/models/billing.models';
import { OnlineOrder, OnlineResult, OnlineVerifyRequest } from '../../core/models/school.models';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { CheckoutComponent } from '../fees/ui/checkout.component';
import { NotificationService } from '../../core/services/notification.service';
import { SubscriptionReceiptComponent } from './ui/subscription-receipt.component';
import { invoiceState } from './billing.util';

/**
 * Public subscription pay page opened from the WhatsApp message sent to the school admin. No login:
 * the secret token in the URL identifies the invoice. Mobile-first.
 */
@Component({
  selector: 'app-pay-subscription-public',
  imports: [DatePipe, MoneyPipe, CheckoutComponent, SubscriptionReceiptComponent],
  template: `
    <main class="pp ux">
      <header class="pp__top">
        <img src="logo-mark.svg" alt="" width="40" height="40" />
        <div><b>EduNestIO subscription</b><small>Secure payment</small></div>
      </header>
      @if (error()) {
        <section class="card empty"><div class="empty__ic">🔗</div><h3>{{ error() }}</h3><p>Please ask the platform owner to send a new payment link on WhatsApp.</p></section>
      } @else if (inv(); as d) {
        <section class="card">
          <h2 class="pp__name">{{ d.school_name }}</h2>
          <p class="muted">Invoice {{ d.invoice_number }} · {{ d.plan_name }} ({{ d.billing_cycle }})</p>
          <p class="muted">Period {{ d.period_start | date: 'dd MMM yyyy' }} to {{ d.period_end | date: 'dd MMM yyyy' }}</p>
          <span [class]="state(d).css">{{ state(d).label }}</span>
        </section>

        <section class="card pay">
          <div class="pay__row"><span>Invoice total</span><b>{{ d.total_amount | money: d.currency_code }}</b></div>
          @if (d.student_amount > 0) { <div class="pay__row muted"><span>{{ d.student_count }} students × {{ d.per_student_price | money: d.currency_code }}</span><span>{{ d.student_amount | money: d.currency_code }}</span></div> }
          @if (d.base_amount > 0) { <div class="pay__row muted"><span>Base charge</span><span>{{ d.base_amount | money: d.currency_code }}</span></div> }
          @if (d.discount_amount > 0) { <div class="pay__row muted"><span>Discount</span><span>- {{ d.discount_amount | money: d.currency_code }}</span></div> }
          <div class="pay__row"><span>Paid</span><b>{{ d.amount_paid | money: d.currency_code }}</b></div>
          <div class="pay__due"><span>Amount due</span><b>{{ d.balance | money: d.currency_code }}</b></div>
          <p class="muted">Due date: {{ d.due_date | date: 'dd MMM yyyy' }}</p>
          @if (d.status === 'Paid') {
            <div class="alert alert--ok">✅ This invoice is fully paid. Thank you!</div>
          } @else if (d.status === 'Cancelled') {
            <div class="alert alert--warn">This invoice was cancelled.</div>
          } @else if (!d.online.available) {
            <div class="alert alert--warn">{{ d.online.message || 'Online payment is not available right now.' }}</div>
          } @else {
            <button type="button" class="pay__go" [disabled]="busy()" (click)="pay()">{{ busy() ? 'Please wait…' : 'Pay ' + (d.balance | money: d.currency_code) + ' securely' }}</button>
            @if (d.online.test_mode) { <p class="hint">Test mode: payments are simulated and no money is charged.</p> }
          }
        </section>

        @if (d.payments.length) {
          <section class="card">
            <h3>Payments &amp; receipts</h3>
            <ul class="rows">
              @for (p of d.payments; track p.payment_id) {
                <li><div><b>{{ p.amount | money: d.currency_code }}</b><small>{{ p.receipt_number }} · {{ p.paid_on | date: 'dd MMM yyyy' }}</small></div>
                  <button type="button" class="btn btn--sm" (click)="open(p.payment_id)">Receipt</button></li>
              }
            </ul>
          </section>
        }
      } @else { <div class="skeleton">Loading…</div> }

      @if (order(); as o) { <app-checkout [order]="o" (paid)="verify($event)" (cancelled)="order.set(null)" /> }
      @if (receipt(); as r) { <app-subscription-receipt [receipt]="r" [pdfPath]="'/public/subscription/' + token + '/receipt/' + r.payment_id + '/pdf'" (closed)="receipt.set(null)" /> }
    </main>
  `,
  styles: `
    :host { display: block; min-height: 100vh; background: linear-gradient(180deg, #ecfdf3 0, #f8fafc 260px); }
    .pp { max-width: 640px; margin: 0 auto; padding: 1rem 1rem 3rem; }
    .pp__top { display: flex; align-items: center; gap: .7rem; padding: .6rem 0 1rem; }
    .pp__top b { display: block; font-size: 1.05rem; color: #14532d; } .pp__top small { color: #667085; }
    .pp__name { margin: 0; font-size: 1.3rem; }
    .pay__row { display: flex; justify-content: space-between; padding: .35rem 0; border-bottom: 1px dashed #e5e9ef; }
    .pay__due { display: flex; justify-content: space-between; align-items: center; margin: .7rem 0 .3rem; font-weight: 700; }
    .pay__due b { font-size: 1.9rem; letter-spacing: -.02em; color: #b42318; }
    .pay__go { width: 100%; margin-top: .6rem; padding: .9rem; border-radius: 12px; border: none; background: linear-gradient(135deg, #16a34a, #15803d); color: #fff; font: inherit; font-weight: 800; font-size: 1rem; cursor: pointer; }
    .pay__go:disabled { opacity: .6; cursor: default; }
  `
})
export class PaySubscriptionPublicComponent {
  private readonly api = inject(PublicSubscriptionService);
  private readonly toast = inject(NotificationService);
  protected readonly token = inject(ActivatedRoute).snapshot.paramMap.get('token') ?? '';
  protected readonly inv = signal<PublicInvoice | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly order = signal<OnlineOrder | null>(null);
  protected readonly receipt = signal<SubReceipt | null>(null);
  protected readonly busy = signal(false);
  protected readonly state = invoiceState;

  constructor() { this.load(); }

  private load(): void {
    this.api.info(this.token).subscribe({
      next: (i) => this.inv.set(i),
      error: () => this.error.set('This payment link is invalid or has expired.')
    });
  }

  protected pay(): void {
    this.busy.set(true);
    this.api.order(this.token).subscribe({
      next: (o) => { this.busy.set(false); this.order.set(o); },
      error: () => this.busy.set(false)
    });
  }

  protected verify(v: OnlineVerifyRequest): void {
    this.order.set(null);
    this.busy.set(true);
    this.api.verify(this.token, v).subscribe({
      next: (r: OnlineResult | null) => {
        this.busy.set(false);
        this.toast.success('Payment received. Thank you!');
        this.load();
        if (r) this.open(r.payment_id);
      },
      error: () => { this.busy.set(false); this.load(); }
    });
  }

  protected open(id: number): void { this.api.receipt(this.token, id).subscribe((r) => this.receipt.set(r)); }
}
