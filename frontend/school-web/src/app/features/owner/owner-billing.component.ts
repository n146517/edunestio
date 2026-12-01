import { Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { OwnerService } from './data/owner.service';
import { BillingInvoice, BillingPayment, SubReceipt } from '../../core/models/billing.models';
import { SendSummary } from '../../core/models/school.models';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { NotificationService } from '../../core/services/notification.service';
import { DocumentService } from '../../core/services/document.service';
import { SendResultComponent } from '../communication/ui/send-result.component';
import { SubscriptionReceiptComponent } from '../billing/ui/subscription-receipt.component';
import { PayTarget, RecordPaymentComponent } from './record-payment.component';
import { invoiceState } from '../billing/billing.util';

type Tab = 'invoices' | 'payments';

/** All invoices and payments across schools: find who has not paid, record offline payments, open receipts. */
@Component({
  selector: 'app-owner-billing',
  imports: [DatePipe, FormsModule, RouterLink, MoneyPipe, RecordPaymentComponent, SendResultComponent, SubscriptionReceiptComponent],
  template: `
    <section class="ux">
      <div class="fx-head"><div><h1>Invoices &amp; payments</h1><p>Every invoice and payment across all schools.</p></div></div>
      <div class="tabs">
        <button type="button" [class.on]="tab() === 'invoices'" (click)="setTab('invoices')">Invoices</button>
        <button type="button" [class.on]="tab() === 'payments'" (click)="setTab('payments')">Payments &amp; receipts</button>
      </div>

      @if (tab() === 'invoices') {
        <div class="filters">
          <label>Search<input type="search" [(ngModel)]="search" (keyup.enter)="reload()" placeholder="School or invoice no." /></label>
          <label>Status
            <select [(ngModel)]="status" (ngModelChange)="reload()">
              <option value="">All</option><option value="Pending">Pending</option><option value="Partial">Part paid</option><option value="Paid">Paid</option><option value="Cancelled">Cancelled</option>
            </select></label>
          <label class="check"><input type="checkbox" [(ngModel)]="overdueOnly" (ngModelChange)="reload()" /> Overdue only</label>
          <div class="filters__btns"><button type="button" class="btn" (click)="reload()">Search</button></div>
        </div>
        <div class="card"><div class="tablewrap"><table class="tbl">
          <thead><tr><th>Invoice</th><th>School</th><th>Period</th><th>Due</th><th class="r">Amount</th><th class="r">Balance</th><th>Status</th><th class="r"></th></tr></thead>
          <tbody>
            @for (i of invoices(); track i.invoice_id) {
              <tr>
                <td><b>{{ i.invoice_number }}</b></td>
                <td><a [routerLink]="['/owner/schools', i.tenant_id]">{{ i.school_name }}</a></td>
                <td>{{ i.period_start | date: 'dd MMM' }} – {{ i.period_end | date: 'dd MMM yyyy' }}</td><td>{{ i.due_date | date: 'dd MMM yyyy' }}</td>
                <td class="r">{{ i.total_amount | money: i.currency_code }}</td><td class="r">{{ i.balance | money: i.currency_code }}</td>
                <td><span [class]="inv(i).css">{{ inv(i).label }}</span></td>
                <td class="acts">
                  <button type="button" class="btn btn--sm" (click)="invoicePdf(i)">PDF</button>
                  @if (i.status === 'Pending' || i.status === 'Partial') {
                    <button type="button" class="btn btn--sm btn--primary" (click)="payTarget.set(target(i))">Record payment</button>
                    <button type="button" class="btn btn--sm btn--wa" (click)="remind(i)">💬</button>
                  }
                </td>
              </tr>
            } @empty { <tr><td colspan="8" class="pad muted">No invoices found.</td></tr> }
          </tbody>
        </table></div>
        <div class="pager"><span>{{ total() }} invoice(s)</span>
          <span><button type="button" class="btn btn--sm" [disabled]="page() <= 1" (click)="go(page() - 1)">Prev</button><span class="pg">Page {{ page() }}</span>
          <button type="button" class="btn btn--sm" [disabled]="page() * 20 >= total()" (click)="go(page() + 1)">Next</button></span></div></div>
      } @else {
        <div class="filters">
          <label>Search<input type="search" [(ngModel)]="search" (keyup.enter)="reload()" placeholder="School, receipt, invoice or reference" /></label>
          <label>Method
            <select [(ngModel)]="method" (ngModelChange)="reload()">
              <option value="">All</option><option value="Online">Online</option><option value="Cash">Cash</option><option value="BankTransfer">Bank transfer</option><option value="UPI">UPI</option><option value="Cheque">Cheque</option><option value="Other">Other</option>
            </select></label>
          <label>From<input type="date" [(ngModel)]="from" (ngModelChange)="reload()" /></label>
          <label>To<input type="date" [(ngModel)]="to" (ngModelChange)="reload()" /></label>
          <div class="filters__btns"><button type="button" class="btn" (click)="reload()">Search</button></div>
        </div>
        <div class="card">
          <p class="hint" style="margin:0 0 .6rem">Total shown: <b>{{ sum() | money }}</b></p>
          <div class="tablewrap"><table class="tbl">
            <thead><tr><th>Receipt</th><th>School</th><th>Invoice</th><th>Date</th><th>Method</th><th class="r">Amount</th><th class="r"></th></tr></thead>
            <tbody>
              @for (p of payments(); track p.payment_id) {
                <tr><td><b>{{ p.receipt_number }}</b></td><td><a [routerLink]="['/owner/schools', p.tenant_id]">{{ p.school_name }}</a></td><td>{{ p.invoice_number }}</td>
                  <td>{{ p.paid_on | date: 'dd MMM yyyy, hh:mm a' }}</td><td>{{ p.method }}{{ p.reference ? ' · ' + p.reference : '' }}</td><td class="r">{{ p.amount | money: p.currency_code }}</td>
                  <td class="acts"><button type="button" class="btn btn--sm" (click)="openReceipt(p)">View receipt</button></td></tr>
              } @empty { <tr><td colspan="7" class="pad muted">No payments found.</td></tr> }
            </tbody>
          </table></div>
          <div class="pager"><span>{{ total() }} payment(s)</span>
            <span><button type="button" class="btn btn--sm" [disabled]="page() <= 1" (click)="go(page() - 1)">Prev</button><span class="pg">Page {{ page() }}</span>
            <button type="button" class="btn btn--sm" [disabled]="page() * 20 >= total()" (click)="go(page() + 1)">Next</button></span></div>
        </div>
      }

      @if (payTarget(); as t) { <app-record-payment [target]="t" (done)="afterPayment($event)" (closed)="payTarget.set(null)" /> }
      @if (receipt(); as r) { <app-subscription-receipt [receipt]="r" [pdfPath]="'/owner/payments/' + r.payment_id + '/pdf'" [canSend]="true" (send)="receiptWhatsApp(r.payment_id)" (closed)="receipt.set(null)" /> }
      @if (sent(); as m) { <app-send-result title="WhatsApp message" [summary]="m" [markSent]="mark" (closed)="sent.set(null)" /> }
    </section>
  `
})
export class OwnerBillingComponent {
  private readonly api = inject(OwnerService);
  private readonly docs = inject(DocumentService);
  private readonly toast = inject(NotificationService);

  protected readonly tab = signal<Tab>('invoices');
  protected readonly invoices = signal<BillingInvoice[]>([]);
  protected readonly payments = signal<BillingPayment[]>([]);
  protected readonly total = signal(0);
  protected readonly sum = signal(0);
  protected readonly page = signal(1);
  protected readonly payTarget = signal<PayTarget | null>(null);
  protected readonly receipt = signal<SubReceipt | null>(null);
  protected readonly sent = signal<SendSummary | null>(null);
  protected readonly inv = invoiceState;
  protected readonly mark = (id: number): void => { this.api.markMessage(id, 'Sent').subscribe(); };
  protected search = '';
  protected status = '';
  protected overdueOnly = inject(ActivatedRoute).snapshot.queryParamMap.get('overdue') === '1';
  protected method = '';
  protected from = '';
  protected to = '';

  constructor() { this.load(); }

  protected setTab(t: Tab): void { this.tab.set(t); this.search = ''; this.reload(); }
  protected reload(): void { this.page.set(1); this.load(); }
  protected go(p: number): void { this.page.set(p); this.load(); }

  private load(): void {
    if (this.tab() === 'invoices') {
      this.api.invoices({ search: this.search.trim(), status: this.status, overdueOnly: this.overdueOnly, page: this.page(), pageSize: 20 })
        .subscribe((r) => { this.invoices.set(r?.items ?? []); this.total.set(r?.total_count ?? 0); });
    } else {
      this.api.payments({ search: this.search.trim(), method: this.method, from: this.from, to: this.to, page: this.page(), pageSize: 20 })
        .subscribe((r) => { this.payments.set(r?.items ?? []); this.total.set(r?.total_count ?? 0); this.sum.set(r?.total_amount ?? 0); });
    }
  }

  protected target(i: BillingInvoice): PayTarget {
    return { invoice_id: i.invoice_id, invoice_number: i.invoice_number, school_name: i.school_name, balance: i.balance, currency_code: i.currency_code };
  }

  protected invoicePdf(i: BillingInvoice): void { this.docs.pdf(`/owner/invoices/${i.invoice_id}/pdf`, `Invoice-${i.invoice_number}.pdf`); }

  protected remind(i: BillingInvoice): void {
    this.api.remind(i.invoice_id).subscribe((m) => {
      if (!m) return;
      if (m.skipped > 0 && !m.queued && !m.sent) this.toast.error('This school has no WhatsApp number on file.');
      else if (m.sent > 0 && !m.queued) this.toast.success('Reminder sent on WhatsApp.');
      else this.sent.set(m);
    });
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
