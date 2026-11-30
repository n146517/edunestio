import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { StaffService } from '../data/staff.service';
import { AuthStore } from '../../../core/auth/auth.store';
import { NotificationService } from '../../../core/services/notification.service';
import { ConfirmService } from '../../../shared/ui/confirm.service';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { MoneyPipe, formatMoney } from '../../../shared/ui/money.pipe';
import { PayslipComponent } from '../ui/payslip.component';
import { PayslipDetail, Payroll, PayrollRow, Position, SalaryHistoryRow, SalaryList, SalaryRow } from '../../../core/models/staff.models';

interface SalForm { teacherId: number; name: string; from: string; basic: number | null; hra: number | null; transport: number | null; other: number | null; pf: number | null; tax: number | null; otherDed: number | null; note: string; }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Admin: who earns how much, monthly payroll from attendance, mark paid. */
@Component({
  selector: 'app-payroll-admin',
  imports: [DatePipe, FormsModule, ModalComponent, MoneyPipe, PayslipComponent],
  template: `
    <nav class="tabs" aria-label="Payroll sections">
      <button type="button" [class.on]="sub() === 'salaries'" (click)="sub.set('salaries')">💼 Salaries</button>
      <button type="button" [class.on]="sub() === 'payroll'" (click)="sub.set('payroll'); loadPayroll()">🧾 Monthly payroll</button>
    </nav>

    @if (sub() === 'salaries') {
      @if (sal(); as s) {
        <section class="kpis kpis--sm">
          <article class="kpi kpi--green"><span class="kpi__ic">💰</span><div><small>Monthly net payout</small><b>{{ s.monthly_net_total | money: s.currency_code }}</b><em>all staff with a salary</em></div></article>
          <article class="kpi kpi--blue"><span class="kpi__ic">👩‍🏫</span><div><small>Staff</small><b>{{ s.items.length }}</b><em>active</em></div></article>
          <article class="kpi" [class.kpi--amber]="s.without_salary > 0" [class.kpi--slate]="s.without_salary === 0"><span class="kpi__ic">⚠️</span><div><small>Salary not set</small><b>{{ s.without_salary }}</b><em>staff</em></div></article>
        </section>
        <article class="card">
          <div class="card__head"><h3>Staff salaries</h3><div class="row-gap">
            <select [ngModel]="pos()" (ngModelChange)="pos.set($event); loadSalaries(); loadPayroll()" aria-label="Position"><option [ngValue]="null">All positions</option>@for (p of positions(); track p.position_id) { <option [ngValue]="p.position_id">{{ p.name }}</option> }</select>
            <input type="search" placeholder="Search staff" [ngModel]="search()" (ngModelChange)="search.set($event); loadSalaries()" /></div></div>
          <div class="tablewrap"><table class="tbl">
            <thead><tr><th>Staff</th><th class="r">Basic</th><th class="r">Allowances</th><th class="r">Gross</th><th class="r">Deductions</th><th class="r">Net / month</th><th>Since</th><th></th></tr></thead>
            <tbody>
              @for (r of s.items; track r.teacher_id) {
                <tr>
                  <td><b>{{ r.first_name }} {{ r.last_name }}</b><br /><small class="muted">{{ r.employee_code }} · {{ r.position_name || r.designation || 'Staff' }}</small></td>
                  @if (r.salary_id) {
                    <td class="r">{{ r.basic | money: s.currency_code }}</td><td class="r">{{ (r.gross ?? 0) - (r.basic ?? 0) | money: s.currency_code }}</td>
                    <td class="r">{{ r.gross | money: s.currency_code }}</td><td class="r">{{ (r.gross ?? 0) - (r.net ?? 0) | money: s.currency_code }}</td>
                    <td class="r"><b>{{ r.net | money: s.currency_code }}</b></td><td>{{ r.effective_from | date: 'dd MMM yyyy' }}</td>
                  } @else { <td colspan="6" class="muted">Salary not set</td> }
                  <td class="acts">@if (canManage) { <button type="button" class="btn btn--sm btn--primary" (click)="openSal(r)">{{ r.salary_id ? 'Revise' : 'Set salary' }}</button> }</td>
                </tr>
              } @empty { <tr><td colspan="8" class="muted pad">No teachers.</td></tr> }
            </tbody></table></div>
        </article>
      } @else { <div class="skeleton">Loading…</div> }
    }

    @if (sub() === 'payroll') {
      <article class="card">
        <div class="card__head">
          <div><h3>Monthly payroll</h3><p class="muted">Built from each teacher's attendance: absent and unpaid-leave days are deducted. Unmarked days are not deducted.</p></div>
          <div class="row-gap">
            <select [ngModel]="month()" (ngModelChange)="month.set(+$event); loadPayroll()" aria-label="Month">@for (m of months; track $index) { <option [ngValue]="$index + 1">{{ m }}</option> }</select>
            <input type="number" class="yr" [ngModel]="year()" (ngModelChange)="year.set(+$event); loadPayroll()" min="2020" max="2100" aria-label="Year" />
            @if (canManage) { <button type="button" class="btn btn--primary" [disabled]="busy()" (click)="generate()">⚙️ Generate / refresh</button> }
          </div>
        </div>
        @if (pay(); as p) {
          <section class="kpis kpis--sm">
            <article class="kpi kpi--slate"><span class="kpi__ic">🧾</span><div><small>Total payroll</small><b>{{ p.summary.total_net | money: p.currency_code }}</b><em>{{ p.summary.count }} payslips</em></div></article>
            <article class="kpi kpi--green"><span class="kpi__ic">✅</span><div><small>Paid</small><b>{{ p.summary.paid | money: p.currency_code }}</b><em>{{ p.summary.paid_count }} staff</em></div></article>
            <article class="kpi kpi--amber"><span class="kpi__ic">⏳</span><div><small>Pending</small><b>{{ p.summary.pending | money: p.currency_code }}</b><em>{{ p.summary.count - p.summary.paid_count }} staff</em></div></article>
          </section>
          @if (p.teachers_without_payslip > 0) { <p class="alert alert--warn">{{ p.teachers_without_payslip }} staff member(s) have no payslip for this month. Press “Generate / refresh” (teachers without a salary are skipped).</p> }
          <div class="tablewrap"><table class="tbl">
            <thead><tr><th class="w"><input type="checkbox" aria-label="Select all drafts" [checked]="allPicked()" (change)="toggleAll()" /></th><th>Staff</th><th class="r">Present</th><th class="r">Unpaid days</th><th class="r">Gross</th><th class="r">Deductions</th><th class="r">Bonus</th><th class="r">Net</th><th>Status</th><th></th></tr></thead>
            <tbody>
              @for (r of p.items; track r.payslip_id) {
                <tr>
                  <td class="w"><input type="checkbox" [disabled]="r.status === 'Paid'" [checked]="picked().has(r.payslip_id)" (change)="toggle(r.payslip_id)" [attr.aria-label]="'Select ' + r.first_name" /></td>
                  <td><b>{{ r.first_name }} {{ r.last_name }}</b><br /><small class="muted">{{ r.position_name }}{{ r.unmarked_days ? ' · ' + r.unmarked_days + ' unmarked' : '' }}</small></td>
                  <td class="r">{{ r.present_days }} / {{ r.working_days }}</td>
                  <td class="r"><b [style.color]="r.unpaid_days ? '#b42318' : ''">{{ r.unpaid_days }}</b></td>
                  <td class="r">{{ r.gross | money: p.currency_code }}</td>
                  <td class="r">{{ r.deductions + r.absence_deduction + r.adjustment | money: p.currency_code }}</td>
                  <td class="r">{{ r.bonus | money: p.currency_code }}</td>
                  <td class="r"><b>{{ r.net | money: p.currency_code }}</b></td>
                  <td><span class="st" [class.st--paid]="r.status === 'Paid'" [class.st--pending]="r.status === 'Draft'">{{ r.status === 'Paid' ? 'Paid' : 'Pending' }}</span>@if (r.paid_on) { <br /><small class="muted">{{ r.paid_on | date: 'dd MMM' }}</small> }</td>
                  <td class="acts">
                    <button type="button" class="ic" title="View slip" aria-label="View slip" (click)="view(r.payslip_id)">🧾</button>
                    @if (canManage && r.status === 'Draft') { <button type="button" class="ic" title="Bonus / adjustment" aria-label="Adjust" (click)="openAdj(r)">✏️</button> }
                  </td>
                </tr>
              } @empty { <tr><td colspan="10" class="muted pad">No payslips for {{ months[month() - 1] }} {{ year() }}. Press “Generate / refresh”.</td></tr> }
            </tbody></table></div>
          @if (canManage) {
            <div class="row-gap" style="margin-top:.8rem;justify-content:flex-end">
              <button type="button" class="btn btn--primary" [disabled]="!picked().size || busy()" (click)="openPay()">💸 Mark {{ picked().size || '' }} as paid</button>
            </div>
          }
        } @else { <div class="skeleton">Loading…</div> }
      </article>
    }

    <!-- salary modal -->
    @if (salForm(); as f) {
      <app-modal [title]="'Salary · ' + f.name" subtitle="A new row is saved so the history is kept. Slips already paid never change." size="md" (closed)="salForm.set(null)">
        <form class="form" (ngSubmit)="saveSal()" id="salform" novalidate>
          <div class="two">
            <label>Effective from <span class="req">*</span><input type="date" name="from" [(ngModel)]="f.from" /></label>
            <label>Basic salary <span class="req">*</span><input type="number" name="b" min="0" step="0.01" [(ngModel)]="f.basic" [class.bad]="touched() && errs(f)['basic']" />
              @if (touched() && errs(f)['basic']) { <small class="err">{{ errs(f)['basic'] }}</small> }</label>
          </div>
          <div class="sect">Allowances</div>
          <div class="three">
            <label>House rent<input type="number" name="h" min="0" step="0.01" [(ngModel)]="f.hra" /></label>
            <label>Transport<input type="number" name="t" min="0" step="0.01" [(ngModel)]="f.transport" /></label>
            <label>Other<input type="number" name="o" min="0" step="0.01" [(ngModel)]="f.other" /></label>
          </div>
          <div class="sect">Deductions</div>
          <div class="three">
            <label>Provident fund<input type="number" name="pf" min="0" step="0.01" [(ngModel)]="f.pf" /></label>
            <label>Tax<input type="number" name="x" min="0" step="0.01" [(ngModel)]="f.tax" /></label>
            <label>Other<input type="number" name="od" min="0" step="0.01" [(ngModel)]="f.otherDed" /></label>
          </div>
          @if (touched() && errs(f)['neg']) { <small class="err">{{ errs(f)['neg'] }}</small> }
          @if (touched() && errs(f)['ded']) { <small class="err">{{ errs(f)['ded'] }}</small> }
          <p class="due-note">Gross <b>{{ fmt(gross(f)) }}</b> · Deductions <b>{{ fmt(ded(f)) }}</b> · Net per month <b>{{ fmt(gross(f) - ded(f)) }}</b></p>
          <label>Note<input type="text" name="n" maxlength="300" [(ngModel)]="f.note" /></label>
          @if (hist().length) {
            <div class="sect">History</div>
            <ul class="rows">@for (h of hist(); track h.salary_id) { <li><div><b>{{ h.effective_from | date: 'dd MMM yyyy' }}</b><small>Basic {{ h.basic }} · Gross {{ h.gross }}</small></div><b>{{ h.net }}</b></li> }</ul>
          }
        </form>
        <div footer>
          <button type="button" class="btn" (click)="salForm.set(null)">Cancel</button>
          <button type="submit" form="salform" class="btn btn--primary" [disabled]="busy()">Save salary</button>
        </div>
      </app-modal>
    }

    <!-- adjust modal -->
    @if (adj(); as a) {
      <app-modal title="Bonus / adjustment" [subtitle]="a.name" size="sm" (closed)="adj.set(null)">
        <form class="form" (ngSubmit)="saveAdj()" id="adjform" novalidate>
          <label>Bonus (added)<input type="number" name="bo" min="0" step="0.01" [(ngModel)]="a.bonus" /></label>
          <label>Extra deduction<input type="number" name="ad" min="0" step="0.01" [(ngModel)]="a.adjustment" /></label>
          <label>Note<input type="text" name="nt" maxlength="300" [(ngModel)]="a.note" /></label>
          @if (touched() && adjErr(a)) { <small class="err">{{ adjErr(a) }}</small> }
        </form>
        <div footer><button type="button" class="btn" (click)="adj.set(null)">Cancel</button><button type="submit" form="adjform" class="btn btn--primary" [disabled]="busy()">Save</button></div>
      </app-modal>
    }

    <!-- pay modal -->
    @if (payForm(); as f) {
      <app-modal title="Mark salaries as paid" [subtitle]="picked().size + ' payslip(s) · ' + (pickedTotal() | money: pay()?.currency_code)" size="sm" (closed)="payForm.set(null)">
        <form class="form" (ngSubmit)="doPay()" id="payform" novalidate>
          <label>Paid on <span class="req">*</span><input type="date" name="d" [(ngModel)]="f.date" [max]="today" /></label>
          <label>Mode<select name="m" [(ngModel)]="f.mode"><option>Bank transfer</option><option>Cash</option><option>Cheque</option><option>UPI</option></select></label>
          <label>Reference<input type="text" name="r" maxlength="100" [(ngModel)]="f.ref" placeholder="Txn / cheque number" /></label>
          <p class="hint">Staff are notified and can then see the slip in their portal. Paid slips cannot be edited.</p>
        </form>
        <div footer><button type="button" class="btn" (click)="payForm.set(null)">Cancel</button><button type="submit" form="payform" class="btn btn--primary" [disabled]="busy()">Confirm payment</button></div>
      </app-modal>
    }

    @if (slip(); as s) { <app-payslip [slip]="s" [pdfPath]="'/staff/payroll/payslip/' + s.payslip_id + '/pdf'" (closed)="slip.set(null)" /> }
  `,
  styles: `.yr { width: 90px; }`
})
export class PayrollAdminComponent {
  private readonly api = inject(StaffService);
  private readonly notify = inject(NotificationService);
  private readonly confirm = inject(ConfirmService);
  protected readonly canManage = inject(AuthStore).hasPermission('payroll.manage');

  protected readonly months = MONTHS;
  protected readonly today = new Date().toLocaleDateString('en-CA');
  protected readonly sub = signal<'salaries' | 'payroll'>('salaries');
  protected readonly busy = signal(false);
  protected readonly touched = signal(false);

  protected readonly sal = signal<SalaryList | null>(null);
  protected readonly search = signal('');
  protected readonly pos = signal<number | null>(null);
  protected readonly positions = signal<Position[]>([]);
  protected readonly salForm = signal<SalForm | null>(null);
  protected readonly hist = signal<SalaryHistoryRow[]>([]);

  protected readonly year = signal(new Date().getFullYear());
  protected readonly month = signal(new Date().getMonth() + 1);
  protected readonly pay = signal<Payroll | null>(null);
  protected readonly picked = signal<Set<number>>(new Set());
  protected readonly pickedTotal = computed(() => (this.pay()?.items ?? []).filter((r) => this.picked().has(r.payslip_id)).reduce((s, r) => s + r.net, 0));
  protected readonly adj = signal<{ id: number; name: string; bonus: number | null; adjustment: number | null; note: string } | null>(null);
  protected readonly payForm = signal<{ date: string; mode: string; ref: string } | null>(null);
  protected readonly slip = signal<PayslipDetail | null>(null);

  constructor() { this.api.positions(true).subscribe((p) => this.positions.set(p?.items ?? [])); this.loadSalaries(); }

  // ---------- salaries ----------
  protected loadSalaries(): void { this.api.salaries(this.search().trim(), this.pos()).subscribe((s) => this.sal.set(s)); }

  protected n(v: number | null): number { return Number(v ?? 0); }
  protected gross(f: SalForm): number { return this.n(f.basic) + this.n(f.hra) + this.n(f.transport) + this.n(f.other); }
  protected ded(f: SalForm): number { return this.n(f.pf) + this.n(f.tax) + this.n(f.otherDed); }

  protected openSal(r: SalaryRow): void {
    this.touched.set(false);
    this.hist.set([]);
    this.salForm.set({
      teacherId: r.teacher_id, name: `${r.first_name} ${r.last_name ?? ''}`.trim(), from: this.today,
      basic: r.basic ?? null, hra: r.hra ?? 0, transport: r.transport ?? 0, other: r.other_allowance ?? 0, pf: r.pf ?? 0, tax: r.tax ?? 0, otherDed: r.other_deduction ?? 0, note: ''
    });
    this.api.salaryHistory(r.teacher_id).subscribe((h) => this.hist.set(h?.items ?? []));
  }

  protected errs(f: SalForm): Record<string, string> {
    const e: Record<string, string> = {};
    if (!f.basic || this.n(f.basic) <= 0) e['basic'] = 'Enter the basic salary.';
    if ([f.hra, f.transport, f.other, f.pf, f.tax, f.otherDed].some((v) => this.n(v) < 0)) e['neg'] = 'Amounts cannot be negative.';
    if (this.ded(f) > this.gross(f)) e['ded'] = 'Deductions cannot be more than the gross salary.';
    return e;
  }

  protected saveSal(): void {
    const f = this.salForm();
    if (!f) return;
    this.touched.set(true);
    if (Object.keys(this.errs(f)).length) return;
    this.busy.set(true);
    this.api.saveSalary({ TeacherId: f.teacherId, EffectiveFrom: f.from, Basic: this.n(f.basic), Hra: this.n(f.hra), Transport: this.n(f.transport), OtherAllowance: this.n(f.other), Pf: this.n(f.pf), Tax: this.n(f.tax), OtherDeduction: this.n(f.otherDed), Note: f.note.trim() || null }).subscribe({
      next: (r) => { this.busy.set(false); if (r.isSuccess) { this.notify.success('Salary saved. The teacher is notified.'); this.salForm.set(null); this.loadSalaries(); } else this.notify.error(r.resultCodeDescription ?? 'Failed.'); },
      error: () => this.busy.set(false)
    });
  }

  // ---------- payroll ----------
  protected loadPayroll(): void { this.picked.set(new Set()); this.api.payroll(this.year(), this.month(), this.pos()).subscribe((p) => this.pay.set(p)); }

  protected async generate(): Promise<void> {
    const c = await this.confirm.ask({ title: 'Generate payroll?', message: `Salaries for ${this.months[this.month() - 1]} ${this.year()} are calculated from attendance. Pending (unpaid) payslips are refreshed; paid ones are not touched.`, confirmText: 'Generate' });
    if (!c.ok) return;
    this.busy.set(true);
    this.api.generate(this.year(), this.month()).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r.isSuccess && r.data) { this.notify.success(`${r.data.generated} payslip(s) ready${r.data.without_salary ? ` · ${r.data.without_salary} staff skipped (no salary set)` : ''}.`); this.loadPayroll(); }
        else this.notify.error(r.resultCodeDescription ?? 'Failed.');
      },
      error: () => this.busy.set(false)
    });
  }

  protected toggle(id: number): void { const s = new Set(this.picked()); if (s.has(id)) s.delete(id); else s.add(id); this.picked.set(s); }
  private drafts(): PayrollRow[] { return (this.pay()?.items ?? []).filter((r) => r.status === 'Draft'); }
  protected allPicked(): boolean { const d = this.drafts(); return d.length > 0 && this.picked().size === d.length; }
  protected toggleAll(): void { this.picked.set(this.allPicked() ? new Set() : new Set(this.drafts().map((r) => r.payslip_id))); }

  protected view(id: number): void { this.api.payslip(id).subscribe((s) => this.slip.set(s)); }

  protected openAdj(r: PayrollRow): void { this.touched.set(false); this.adj.set({ id: r.payslip_id, name: `${r.first_name} ${r.last_name ?? ''}`.trim(), bonus: r.bonus, adjustment: r.adjustment, note: r.note ?? '' }); }
  protected adjErr(a: { bonus: number | null; adjustment: number | null }): string | null {
    if (this.n(a.bonus) < 0 || this.n(a.adjustment) < 0) return 'Amounts cannot be negative.';
    const row = (this.pay()?.items ?? []).find((r) => r.payslip_id === this.adj()?.id);
    if (row && row.gross - row.deductions - row.absence_deduction + this.n(a.bonus) - this.n(a.adjustment) < 0) return 'Net salary cannot be below zero.';
    return null;
  }
  protected saveAdj(): void {
    const a = this.adj();
    if (!a) return;
    this.touched.set(true);
    if (this.adjErr(a)) return;
    this.busy.set(true);
    this.api.adjust({ PayslipId: a.id, Bonus: this.n(a.bonus), Adjustment: this.n(a.adjustment), Note: a.note.trim() || null }).subscribe({
      next: (r) => { this.busy.set(false); if (r.isSuccess) { this.notify.success('Payslip updated.'); this.adj.set(null); this.loadPayroll(); } else this.notify.error(r.resultCodeDescription ?? 'Failed.'); },
      error: () => this.busy.set(false)
    });
  }

  protected openPay(): void { this.payForm.set({ date: this.today, mode: 'Bank transfer', ref: '' }); }
  protected doPay(): void {
    const f = this.payForm();
    if (!f || !f.date) return;
    this.busy.set(true);
    this.api.pay({ PayslipIds: [...this.picked()], PaidOn: f.date, Mode: f.mode, Reference: f.ref.trim() || null }).subscribe({
      next: (r) => { this.busy.set(false); if (r.isSuccess) { this.notify.success(`${r.data?.paid ?? 0} salary payment(s) recorded.`); this.payForm.set(null); this.loadPayroll(); } else this.notify.error(r.resultCodeDescription ?? 'Failed.'); },
      error: () => this.busy.set(false)
    });
  }

  protected fmt(v: number): string { return formatMoney(v, this.sal()?.currency_code); }
}
