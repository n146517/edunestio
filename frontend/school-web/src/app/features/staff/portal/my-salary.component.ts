import { Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { StaffService } from '../data/staff.service';
import { MoneyPipe } from '../../../shared/ui/money.pipe';
import { PayslipComponent } from '../ui/payslip.component';
import { MySalary, PayslipDetail } from '../../../core/models/staff.models';

/** Teacher's own salary structure and paid payslips. */
@Component({
  selector: 'app-my-salary',
  imports: [DatePipe, MoneyPipe, PayslipComponent],
  template: `
    <div class="ux">
      <header class="fx-head"><div><h1>My Salary</h1><p>Your pay structure and monthly salary slips.</p></div></header>
      @if (data(); as d) {
        @if (d.current; as c) {
          <section class="kpis kpis--sm">
            <article class="kpi kpi--green"><span class="kpi__ic">💰</span><div><small>Monthly net salary</small><b>{{ c.net | money: d.currency_code }}</b><em>effective {{ c.effective_from | date: 'dd MMM yyyy' }}</em></div></article>
            <article class="kpi kpi--blue"><span class="kpi__ic">📈</span><div><small>Gross</small><b>{{ c.gross | money: d.currency_code }}</b><em>before deductions</em></div></article>
            <article class="kpi kpi--amber"><span class="kpi__ic">➖</span><div><small>Fixed deductions</small><b>{{ c.pf + c.tax + c.other_deduction | money: d.currency_code }}</b><em>PF, tax, other</em></div></article>
          </section>
          <section class="grid-2e">
            <article class="card"><h3>Earnings</h3>
              <ul class="rows">
                <li><div><b>Basic</b></div><b>{{ c.basic | money: d.currency_code }}</b></li>
                <li><div><b>House rent</b></div><b>{{ c.hra | money: d.currency_code }}</b></li>
                <li><div><b>Transport</b></div><b>{{ c.transport | money: d.currency_code }}</b></li>
                <li><div><b>Other allowance</b></div><b>{{ c.other_allowance | money: d.currency_code }}</b></li>
              </ul></article>
            <article class="card"><h3>Deductions</h3>
              <ul class="rows">
                <li><div><b>Provident fund</b></div><b>{{ c.pf | money: d.currency_code }}</b></li>
                <li><div><b>Tax</b></div><b>{{ c.tax | money: d.currency_code }}</b></li>
                <li><div><b>Other</b></div><b>{{ c.other_deduction | money: d.currency_code }}</b></li>
              </ul>
              <p class="hint">Absent days and unpaid leave are deducted from the month's slip based on your attendance.</p></article>
          </section>
        } @else {
          <div class="card empty"><div class="empty__ic">💼</div><h3>Your salary has not been set yet</h3><p>The admin will add your salary structure. You will be notified.</p></div>
        }
        <article class="card">
          <h3>Salary slips</h3>
          <div class="tablewrap"><table class="tbl">
            <thead><tr><th>Month</th><th class="r">Gross</th><th class="r">Net paid</th><th>Paid on</th><th></th></tr></thead>
            <tbody>
              @for (p of d.payslips; track p.payslip_id) {
                <tr><td><b>{{ monthName(p.month) }} {{ p.year }}</b></td><td class="r">{{ p.gross | money: d.currency_code }}</td><td class="r"><b>{{ p.net | money: d.currency_code }}</b></td>
                  <td>{{ p.paid_on ? (p.paid_on | date: 'dd MMM yyyy') : '—' }}{{ p.pay_mode ? ' · ' + p.pay_mode : '' }}</td>
                  <td class="acts"><button type="button" class="btn btn--sm" (click)="open(p.payslip_id)">🧾 View</button></td></tr>
              } @empty { <tr><td colspan="5" class="muted pad">No salary slips yet. Slips appear here once the salary is paid.</td></tr> }
            </tbody></table></div>
        </article>
      } @else { <div class="skeleton">Loading…</div> }
      @if (slip(); as s) { <app-payslip [slip]="s" [pdfPath]="'/staff/me/payslips/' + s.payslip_id + '/pdf'" (closed)="slip.set(null)" /> }
    </div>
  `
})
export class MySalaryComponent {
  private readonly api = inject(StaffService);
  protected readonly data = signal<MySalary | null>(null);
  protected readonly slip = signal<PayslipDetail | null>(null);
  private static readonly names = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  constructor() { this.api.mySalary().subscribe((d) => this.data.set(d)); }
  protected monthName(m: number): string { return MySalaryComponent.names[m] ?? ''; }
  protected open(id: number): void { this.api.myPayslip(id).subscribe((s) => this.slip.set(s)); }
}