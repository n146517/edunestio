import { Component, ElementRef, inject, input, output, viewChild } from '@angular/core';
import { DocumentService } from '../../../core/services/document.service';
import { DatePipe } from '@angular/common';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { MoneyPipe } from '../../../shared/ui/money.pipe';
import { Receipt } from '../../../core/models/school.models';

/** Paper-style CSS shared by the on-screen receipt and the print window. */
export const RECEIPT_CSS = `
.rc{font-family:'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;background:#fff;border:1px solid #d9e2dc;border-radius:14px;padding:1.4rem 1.5rem;position:relative;overflow:hidden}
.rc::before{content:'';position:absolute;inset:0 0 auto 0;height:8px;background:linear-gradient(90deg,#14532d,#16a34a,#86efac)}
.rc-head{text-align:center;padding-top:.4rem;border-bottom:2px dashed #cbd5e1;padding-bottom:.9rem}
.rc-school{font-size:1.25rem;font-weight:800;letter-spacing:.02em;color:#14532d}
.rc-title{display:inline-block;margin-top:.35rem;font-size:.72rem;font-weight:800;letter-spacing:.18em;color:#475467;background:#f1f5f9;border-radius:999px;padding:.2rem .8rem}
.rc-meta{display:flex;justify-content:space-between;gap:1rem;margin:.9rem 0;font-size:.85rem;flex-wrap:wrap}
.rc-meta b{display:block;font-size:.68rem;text-transform:uppercase;letter-spacing:.06em;color:#667085;margin-bottom:.1rem}
.rc-grid{display:grid;grid-template-columns:1fr 1fr;gap:.55rem 1.2rem;background:#f8fafc;border-radius:10px;padding:.8rem 1rem;font-size:.86rem}
.rc-grid b{display:block;font-size:.68rem;text-transform:uppercase;letter-spacing:.06em;color:#667085}
.rc-tbl{width:100%;border-collapse:collapse;margin:1rem 0 .4rem;font-size:.88rem}
.rc-tbl th{text-align:left;font-size:.68rem;text-transform:uppercase;letter-spacing:.06em;color:#667085;border-bottom:1px solid #e2e8f0;padding:.4rem .3rem}
.rc-tbl td{padding:.5rem .3rem;border-bottom:1px dashed #e2e8f0}
.rc-tbl .r{text-align:right}
.rc-total{display:flex;justify-content:space-between;align-items:center;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:10px;padding:.7rem 1rem;margin-top:.6rem;font-weight:800;font-size:1.05rem;color:#14532d}
.rc-foot{display:flex;justify-content:space-between;gap:1rem;flex-wrap:wrap;margin-top:.8rem;font-size:.82rem;color:#475467}
.rc-note{margin-top:1rem;text-align:center;font-size:.72rem;color:#98a2b3;border-top:2px dashed #cbd5e1;padding-top:.7rem}
.rc-stamp{position:absolute;right:1.2rem;top:4.2rem;transform:rotate(-14deg);border:3px solid #16a34a;color:#16a34a;font-weight:900;font-size:1.3rem;letter-spacing:.12em;padding:.1rem .7rem;border-radius:8px;opacity:.75}
.rc-stamp.rev{border-color:#dc2626;color:#dc2626}
`;

@Component({
  selector: 'app-receipt',
  imports: [ModalComponent, MoneyPipe, DatePipe],
  template: `
    <app-modal title="Fee receipt" size="md" (closed)="closed.emit()">
      @if (receipt(); as r) {
        <div class="rc" #sheet>
          <div class="rc-head">
            <div class="rc-school">{{ r.school_name }}</div>
            <div class="rc-title">FEE RECEIPT</div>
          </div>
          <span class="rc-stamp" [class.rev]="r.reversed">{{ r.reversed ? 'REVERSED' : 'PAID' }}</span>
          <div class="rc-meta">
            <div><b>Receipt no.</b>{{ r.receipt_number }}</div>
            <div><b>Date</b>{{ r.paid_at | date: 'dd MMM yyyy, hh:mm a' }}</div>
          </div>
          <div class="rc-grid">
            <div><b>Student</b>{{ r.student_name }}</div>
            <div><b>Admission no.</b>{{ r.admission_number }}</div>
            <div><b>Class</b>{{ r.class_name || '—' }}{{ r.section_name ? ' - ' + r.section_name : '' }}</div>
            <div><b>Guardian</b>{{ r.guardian_name || '—' }}</div>
          </div>
          <table class="rc-tbl">
            <thead><tr><th>Fee</th><th class="r">Amount</th></tr></thead>
            <tbody>
              @for (l of r.lines; track $index) {
                <tr><td>{{ l.fee_head_name }}{{ l.note ? ' (' + l.note + ')' : '' }}</td><td class="r">{{ l.amount | money: r.currency_code }}</td></tr>
              } @empty {
                <tr><td>Fee payment</td><td class="r">{{ r.amount | money: r.currency_code }}</td></tr>
              }
            </tbody>
          </table>
          <div class="rc-total"><span>Amount paid</span><span>{{ r.amount | money: r.currency_code }}</span></div>
          <div class="rc-foot">
            <span>Mode: <b>{{ r.mode }}</b>{{ r.reference ? ' · Ref ' + r.reference : '' }}</span>
            <span>Balance due: <b>{{ r.balance | money: r.currency_code }}</b></span>
          </div>
          @if (r.reversed) { <div class="rc-foot" style="color:#b91c1c">Reversed: {{ r.reversed_reason || 'no reason recorded' }}</div> }
          <div class="rc-note">This is a computer-generated receipt and does not need a signature.</div>
        </div>
      }
      <div footer>
        <button type="button" class="btn btn--ghost" (click)="closed.emit()">Close</button>
        @if (canSend()) { <button type="button" class="btn btn--wa" (click)="send.emit()">💬 Send to guardian</button> }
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
export class ReceiptComponent {
  readonly receipt = input.required<Receipt | null>();
  /** API path of the server-made PDF (in the school's chosen format). */
  readonly pdfPath = input<string | null>(null);
  readonly canSend = input(false);
  readonly send = output<void>();
  readonly closed = output<void>();
  private readonly docs = inject(DocumentService);
  private readonly sheet = viewChild<ElementRef<HTMLElement>>('sheet');

  protected download(): void {
    const p = this.pdfPath();
    const r = this.receipt();
    if (p) this.docs.pdf(p, `Receipt-${r?.receipt_number ?? 'fee'}.pdf`);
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
