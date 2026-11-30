import { Component, ElementRef, inject, input, output, viewChild } from '@angular/core';
import { DocumentService } from '../../../core/services/document.service';
import { DatePipe } from '@angular/common';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { MoneyPipe } from '../../../shared/ui/money.pipe';
import { RECEIPT_CSS } from '../../fees/ui/receipt.component';
import { PayslipDetail } from '../../../core/models/staff.models';

const SLIP_CSS = RECEIPT_CSS + `.ps-two{display:grid;grid-template-columns:1fr 1fr;gap:1rem;margin-top:1rem}.ps-col h4{margin:0 0 .4rem;font-size:.7rem;text-transform:uppercase;letter-spacing:.08em;color:#667085}.ps-row{display:flex;justify-content:space-between;padding:.3rem 0;border-bottom:1px dashed #e2e8f0;font-size:.86rem}.ps-att{display:grid;grid-template-columns:repeat(4,1fr);gap:.5rem;margin-top:1rem;text-align:center}.ps-att div{background:#f8fafc;border-radius:10px;padding:.5rem}.ps-att b{display:block;font-size:1.05rem}.ps-att span{font-size:.66rem;text-transform:uppercase;color:#667085;letter-spacing:.05em}`;

/** Printable salary slip (used by the teacher and by admin). */
@Component({
  selector: 'app-payslip',
  imports: [ModalComponent, MoneyPipe, DatePipe],
  template: `
    <app-modal title="Salary slip" size="md" (closed)="closed.emit()">
      @if (slip(); as s) {
        <div class="rc" #sheet>
          <div class="rc-head"><div class="rc-school">{{ s.school_name }}</div><div class="rc-title">SALARY SLIP · {{ monthName(s.month) }} {{ s.year }}</div></div>
          <span class="rc-stamp" [class.rev]="s.status !== 'Paid'">{{ s.status === 'Paid' ? 'PAID' : 'DRAFT' }}</span>
          <div class="rc-grid" style="margin-top:.9rem">
            <div><b>Teacher</b>{{ s.teacher_name }}</div><div><b>Employee code</b>{{ s.employee_code }}</div>
            <div><b>Designation</b>{{ s.designation || '—' }}</div><div><b>Paid on</b>{{ s.paid_on ? (s.paid_on | date: 'dd MMM yyyy') : 'Not paid yet' }}{{ s.pay_mode ? ' · ' + s.pay_mode : '' }}</div>
          </div>
          <div class="ps-att">
            <div><b>{{ s.working_days }}</b><span>Working days</span></div><div><b>{{ s.present_days }}</b><span>Present</span></div>
            <div><b>{{ s.paid_leave_days }}</b><span>Paid leave</span></div><div><b>{{ s.unpaid_days }}</b><span>Unpaid days</span></div>
          </div>
          <div class="ps-two">
            <div class="ps-col"><h4>Earnings</h4>
              <div class="ps-row"><span>Basic</span><span>{{ s.basic | money: s.currency_code }}</span></div>
              <div class="ps-row"><span>House rent</span><span>{{ s.hra | money: s.currency_code }}</span></div>
              <div class="ps-row"><span>Transport</span><span>{{ s.transport | money: s.currency_code }}</span></div>
              <div class="ps-row"><span>Other allowance</span><span>{{ s.other_allowance | money: s.currency_code }}</span></div>
              @if (s.bonus > 0) { <div class="ps-row"><span>Bonus</span><span>{{ s.bonus | money: s.currency_code }}</span></div> }
              <div class="ps-row"><b>Gross</b><b>{{ s.gross + s.bonus | money: s.currency_code }}</b></div></div>
            <div class="ps-col"><h4>Deductions</h4>
              <div class="ps-row"><span>Provident fund</span><span>{{ s.pf | money: s.currency_code }}</span></div>
              <div class="ps-row"><span>Tax</span><span>{{ s.tax | money: s.currency_code }}</span></div>
              <div class="ps-row"><span>Other</span><span>{{ s.other_deduction | money: s.currency_code }}</span></div>
              <div class="ps-row"><span>Absence ({{ s.unpaid_days }} d)</span><span>{{ s.absence_deduction | money: s.currency_code }}</span></div>
              @if (s.adjustment > 0) { <div class="ps-row"><span>Adjustment</span><span>{{ s.adjustment | money: s.currency_code }}</span></div> }
              <div class="ps-row"><b>Total</b><b>{{ s.pf + s.tax + s.other_deduction + s.absence_deduction + s.adjustment | money: s.currency_code }}</b></div></div>
          </div>
          <div class="rc-total"><span>Net salary</span><span>{{ s.net | money: s.currency_code }}</span></div>
          @if (s.note) { <div class="rc-foot">Note: {{ s.note }}</div> }
          <div class="rc-note">This is a computer-generated salary slip.</div>
        </div>
      }
      <div footer>
        <button type="button" class="b b--ghost" (click)="closed.emit()">Close</button>
        <button type="button" class="b b--ghost" (click)="print()">🖨 Print</button>
        @if (pdfPath()) { <button type="button" class="b" (click)="download()">⬇ Download PDF</button> }
      </div>
    </app-modal>
  `,
  styles: [RECEIPT_CSS, SLIP_CSS, `
    .b { padding: .55rem 1.1rem; border-radius: 10px; border: 1px solid #15803d; background: #16a34a; color: #fff; font: inherit; font-weight: 700; cursor: pointer; }
    .b--ghost { background: #fff; color: #475467; border-color: #d0d5dd; }
  `]
})
export class PayslipComponent {
  readonly slip = input.required<PayslipDetail | null>();
  /** API path of the server-made PDF (in the school's chosen salary-slip format). */
  readonly pdfPath = input<string | null>(null);
  readonly closed = output<void>();
  private readonly docs = inject(DocumentService);
  private readonly sheet = viewChild<ElementRef<HTMLElement>>('sheet');
  private static readonly names = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  protected monthName(m: number): string { return PayslipComponent.names[m] ?? ''; }

  protected download(): void {
    const p = this.pdfPath(); const s = this.slip();
    if (p && s) this.docs.pdf(p, `Salary-slip-${s.employee_code}-${s.year}-${String(s.month).padStart(2, '0')}.pdf`);
  }

  protected print(): void {
    const el = this.sheet()?.nativeElement;
    if (!el) return;
    const w = window.open('', '_blank', 'width=820,height=960');
    if (!w) return;
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Salary slip</title><style>body{margin:24px;background:#fff}${SLIP_CSS}</style></head><body>${el.outerHTML}</body></html>`);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 250);
  }
}