import { Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FeeService } from '../../fees/data/fee.service';
import { TransportService } from '../../transport/data/transport.service';
import { MyTransport } from '../../../core/models/ops.models';
import { MyFees, OnlineResult, Receipt } from '../../../core/models/school.models';
import { MoneyPipe } from '../../../shared/ui/money.pipe';
import { PayNowComponent } from '../../fees/ui/pay-now.component';
import { ReceiptComponent } from '../../fees/ui/receipt.component';

/** Student / guardian view: what is due, pay online, download receipts. */
@Component({
  selector: 'app-my-fees',
  imports: [DatePipe, MoneyPipe, PayNowComponent, ReceiptComponent],
  template: `
    <div class="ux">
      <header class="fx-head">
        <div>
          <h1>My Fees</h1>
          @if (data(); as d) { <p>{{ d.student_name }} · {{ d.admission_number }} · {{ d.class_name || 'No class' }}{{ d.section_name ? ' - ' + d.section_name : '' }}</p> }
        </div>
      </header>

      @if (data(); as d) {
        <section class="kpis kpis--sm">
          <article class="kpi kpi--slate"><span class="kpi__ic">🧾</span><div><small>Total fees</small><b>{{ d.net_total | money: d.currency_code }}</b><em>after discounts</em></div></article>
          <article class="kpi kpi--green"><span class="kpi__ic">✅</span><div><small>Paid</small><b>{{ d.paid_total | money: d.currency_code }}</b><em>{{ d.payments.length }} receipt(s)</em></div></article>
          <article class="kpi" [class.kpi--red]="d.balance > 0" [class.kpi--teal]="d.balance <= 0"><span class="kpi__ic">{{ d.balance > 0 ? '⏳' : '🎉' }}</span><div><small>Balance due</small><b>{{ d.balance | money: d.currency_code }}</b><em>{{ d.balance > 0 ? 'please pay before due date' : 'all clear' }}</em></div></article>
        </section>

        @if (transport()?.transport; as t) {
          <article class="card" style="display:flex;gap:1rem;align-items:center;flex-wrap:wrap">
            <span class="av av--lg" style="background:#fef3c7">🚌</span>
            <div style="flex:1;min-width:220px">
              <h3 style="margin:0">School transport</h3>
              <p class="muted">{{ t.route_name }} · pickup at <b>{{ t.stop_name }}</b>{{ t.pickup_time ? ' (' + t.pickup_time.slice(0, 5) + ')' : '' }}</p>
              @if (t.vehicle; as v) { <p class="muted">Vehicle {{ v.reg_number }}{{ v.driver_name ? ' · driver ' + v.driver_name : '' }}{{ v.driver_phone ? ' (' + v.driver_phone + ')' : '' }}</p> }
            </div>
            <div style="text-align:right"><small class="muted">MONTHLY TRANSPORT FEE</small><br /><b style="font-size:1.3rem">{{ t.monthly_fare | money: t.currency_code }}</b></div>
          </article>
        }

        <app-pay-now [balance]="d.balance" [currency]="d.currency_code" [online]="d.online" (paid)="onPaid($event)" />

        <section class="grid-2" style="margin-top:1rem">
          <article class="card">
            <h3>Fee details</h3>
            <div class="tablewrap">
              <table class="tbl">
                <thead><tr><th>Fee</th><th class="r">Amount</th><th class="r">Paid</th><th class="r">Balance</th><th>Due</th><th>Status</th></tr></thead>
                <tbody>
                  @for (x of d.items; track x.fee_assignment_id) {
                    <tr>
                      <td><b>{{ x.fee_head_name }}</b>@if (x.note) { <small class="muted"> · {{ x.note }}</small> }</td>
                      <td class="r">{{ x.amount - x.discount | money: d.currency_code }}</td>
                      <td class="r">{{ x.paid | money: d.currency_code }}</td>
                      <td class="r"><b>{{ x.balance | money: d.currency_code }}</b></td>
                      <td>{{ x.due_date ? (x.due_date | date: 'dd MMM yyyy') : '—' }} @if (x.overdue) { <span class="chip chip--due">Overdue</span> }</td>
                      <td><span class="st st--{{ x.status.toLowerCase() }}">{{ x.status }}</span></td>
                    </tr>
                  } @empty { <tr><td colspan="6" class="muted pad">No fees have been assigned yet.</td></tr> }
                </tbody>
              </table>
            </div>
          </article>

          <article class="card">
            <h3>Payment history</h3>
            <ul class="rows">
              @for (p of d.payments; track p.payment_id) {
                <li>
                  <div><b>{{ p.amount | money: d.currency_code }}</b><small>{{ p.receipt_number }} · {{ p.mode }} · {{ p.paid_at | date: 'dd MMM yyyy' }}</small></div>
                  @if (p.reversed) { <span class="st st--bad">Reversed</span> }
                  <button type="button" class="btn btn--sm" (click)="open(p.payment_id)">🧾 Receipt</button>
                </li>
              } @empty { <li class="muted pad">No payments yet.</li> }
            </ul>
          </article>
        </section>
      } @else { <div class="skeleton">Loading your fees…</div> }

      @if (receipt(); as r) { <app-receipt [receipt]="r" [pdfPath]="'/fees/mine/receipt/' + r.payment_id + '/pdf'" (closed)="receipt.set(null)" /> }
    </div>
  `
})
export class MyFeesComponent {
  private readonly api = inject(FeeService);
  protected readonly data = signal<MyFees | null>(null);
  protected readonly receipt = signal<Receipt | null>(null);
  protected readonly transport = signal<MyTransport | null>(null);

  constructor() { this.load(); inject(TransportService).myTransport().subscribe({ next: (t) => this.transport.set(t), error: () => undefined }); }

  private load(): void { this.api.mine().subscribe((d) => this.data.set(d)); }
  protected open(id: number): void { this.api.myReceipt(id).subscribe((r) => this.receipt.set(r)); }
  protected onPaid(r: OnlineResult): void { this.load(); this.open(r.payment_id); }
}
