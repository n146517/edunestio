import { Component, ElementRef, inject, input, output, viewChild } from '@angular/core';
import { DatePipe } from '@angular/common';
import { DocumentService } from '../../../core/services/document.service';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { MoneyPipe } from '../../../shared/ui/money.pipe';
import { SubReceipt } from '../../../core/models/billing.models';
import { RECEIPT_CSS } from '../../fees/ui/receipt.component';

/** Subscription payment receipt: on-screen view, print, PDF download and (optionally) resend on WhatsApp. */
@Component({
  selector: 'app-subscription-receipt',
  imports: [ModalComponent, MoneyPipe, DatePipe],
  template: `
    <app-modal title="Subscription receipt" size="md" (closed)="closed.emit()">
      @if (receipt(); as r) {
        <div class="rc" #sheet>
          <div class="rc-head">
            <div class="rc-school">EduNestIO</div>
            <div class="rc-title">PAYMENT RECEIPT</div>
          </div>
          <span class="rc-stamp">PAID</span>
          <div class="rc-meta">
            <div><b>Receipt no.</b>{{ r.receipt_number }}</div>
            <div><b>Date</b>{{ r.paid_on | date: 'dd MMM yyyy, hh:mm a' }}</div>
          </div>
          <div class="rc-grid">
            <div><b>School</b>{{ r.school_name }}</div>
            <div><b>Invoice</b>{{ r.invoice_number }}</div>
            <div><b>Plan</b>{{ r.plan_name }} ({{ r.billing_cycle }})</div>
            <div><b>Billing period</b>{{ r.period_start | date: 'dd MMM yyyy' }} to {{ r.period_end | date: 'dd MMM yyyy' }}</div>
            @if (r.student_count) { <div><b>Active students billed</b>{{ r.student_count }}</div> }
          </div>
          <table class="rc-tbl">
            <thead><tr><th>Description</th><th class="r">Amount</th></tr></thead>
            <tbody>
              <tr><td>Invoice total</td><td class="r">{{ r.invoice_total | money: r.currency_code }}</td></tr>
              <tr><td>Paid so far on this invoice</td><td class="r">{{ r.invoice_paid | money: r.currency_code }}</td></tr>
            </tbody>
          </table>
          <div class="rc-total"><span>Amount paid now</span><span>{{ r.amount | money: r.currency_code }}</span></div>
          <div class="rc-foot">
            <span>Method: <b>{{ r.method }}</b>{{ r.reference ? ' · Ref ' + r.reference : '' }}</span>
            <span>Balance due: <b>{{ r.invoice_balance | money: r.currency_code }}</b></span>
          </div>
          <div class="rc-note">This is a computer-generated receipt and does not need a signature.</div>
        </div>
      }
      <div footer>
        <button type="button" class="btn btn--ghost" (click)="closed.emit()">Close</button>
        @if (canSend()) { <button type="button" class="btn btn--wa" (click)="send.emit()">💬 Send on WhatsApp</button> }
        <button type="button" class="btn btn--ghost" (click)="print()">🖨 Print</button>
        @if (pdfPath()) { <button type="button" class="btn" (click)="download()">⬇ Download PDF</button> }
      </div>
    </app-modal>
  `,
  styles: [RECEIPT_CSS, `
    .btn { padding: .55rem 1.1rem; border-radius: 10px; border: 1px solid #15803d; background: #16a34a; color: #fff; font: inherit; font-weight: 700; cursor: pointer; }
    .btn--ghost { background: #fff; color: #475467; border-color: #d0d5dd; }
    .btn--wa { background: #25d366; border-color: #1ebe5b; }
  `]
})
export class SubscriptionReceiptComponent {
  readonly receipt = input.required<SubReceipt | null>();
  /** API path of the server-made PDF. */
  readonly pdfPath = input<string | null>(null);
  readonly canSend = input(false);
  readonly send = output<void>();
  readonly closed = output<void>();
  private readonly docs = inject(DocumentService);
  private readonly sheet = viewChild<ElementRef<HTMLElement>>('sheet');

  protected download(): void {
    const p = this.pdfPath();
    if (p) this.docs.pdf(p, `Receipt-${this.receipt()?.receipt_number ?? 'subscription'}.pdf`);
  }

  protected print(): void {
    const el = this.sheet()?.nativeElement;
    if (!el) return;
    const w = window.open('', '_blank', 'width=820,height=960');
    if (!w) return;
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Receipt ${this.receipt()?.receipt_number ?? ''}</title><style>body{margin:24px;background:#fff}${RECEIPT_CSS}</style></head><body>${el.outerHTML}</body></html>`);
    w.document.close();
    w.focus();
    setTimeout(() => { w.print(); }, 250);
  }
}
