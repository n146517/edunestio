import { Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { PublicPayService } from './data/public-pay.service';
import { OnlineResult, PublicPayInfo, Receipt } from '../../core/models/school.models';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { PayNowComponent } from './ui/pay-now.component';
import { ReceiptComponent } from './ui/receipt.component';

/**
 * Public fee payment page opened from the guardian's WhatsApp message. No login: the
 * secret token in the URL identifies the student. Mobile-first.
 */
@Component({
  selector: 'app-pay-public',
  imports: [DatePipe, MoneyPipe, PayNowComponent, ReceiptComponent],
  template: `
    <main class="pp ux">
      <header class="pp__top">
        <img src="logo-mark.svg" alt="" width="40" height="40" />
        <div><b>{{ info()?.school_name ?? 'School fee payment' }}</b><small>Secure fee payment</small></div>
      </header>

      @if (error()) {
        <section class="card empty"><div class="empty__ic">🔗</div><h3>{{ error() }}</h3><p>Please ask the school office to send a new payment link on WhatsApp.</p></section>
      } @else if (info(); as d) {
        <section class="card">
          <h2 class="pp__name">{{ d.student_name }}</h2>
          <p class="muted">{{ d.admission_number }} · {{ d.class_name || 'No class' }}{{ d.section_name ? ' - ' + d.section_name : '' }}</p>
          @if (d.guardian_name) { <p class="muted">Guardian: {{ d.guardian_name }}</p> }
        </section>

        @if (paid(); as r) {
          <section class="card alert alert--ok">
            <b>✅ Payment received</b><br />Receipt {{ r.receipt_number }} · {{ r.amount | money: d.currency_code }}.
            <button type="button" class="btn btn--sm" style="margin-left:.5rem" (click)="open(r.payment_id)">View receipt</button>
          </section>
        }

        <app-pay-now [balance]="d.ledger.balance" [currency]="d.currency_code" [online]="d.online" [token]="token" (paid)="onPaid($event)" />

        <section class="card" style="margin-top:1rem">
          <h3>Fee details</h3>
          <ul class="rows">
            @for (x of d.ledger.items; track x.fee_assignment_id) {
              <li>
                <div><b>{{ x.fee_head_name }}</b><small>{{ x.due_date ? 'Due ' + (x.due_date | date: 'dd MMM yyyy') : 'No due date' }}{{ x.note ? ' · ' + x.note : '' }}</small></div>
                <div style="text-align:right;flex:none"><b>{{ x.balance | money: d.currency_code }}</b><small><span class="st st--{{ x.status.toLowerCase() }}">{{ x.status }}</span></small></div>
              </li>
            } @empty { <li class="muted pad">No fees to show.</li> }
          </ul>
          <p class="hint">Total {{ d.ledger.net_total | money: d.currency_code }} · Paid {{ d.ledger.paid_total | money: d.currency_code }}</p>
        </section>

        @if (d.recent_payments.length) {
          <section class="card">
            <h3>Recent payments</h3>
            <ul class="rows">
              @for (p of d.recent_payments; track p.payment_id) {
                <li><div><b>{{ p.amount | money: d.currency_code }}</b><small>{{ p.receipt_number }} · {{ p.paid_at | date: 'dd MMM yyyy' }}</small></div>
                  <button type="button" class="btn btn--sm" (click)="open(p.payment_id)">Receipt</button></li>
              }
            </ul>
          </section>
        }
      } @else { <div class="skeleton">Loading…</div> }

      @if (receipt(); as r) { <app-receipt [receipt]="r" [pdfPath]="'/public/pay/' + token + '/receipt/' + r.payment_id + '/pdf'" (closed)="receipt.set(null)" /> }
    </main>
  `,
  styles: `
    :host { display: block; min-height: 100vh; background: linear-gradient(180deg, #ecfdf3 0, #f8fafc 260px); }
    .pp { max-width: 640px; margin: 0 auto; padding: 1rem 1rem 3rem; }
    .pp__top { display: flex; align-items: center; gap: .7rem; padding: .6rem 0 1rem; }
    .pp__top b { display: block; font-size: 1.05rem; color: #14532d; } .pp__top small { color: #667085; }
    .pp__name { margin: 0; font-size: 1.3rem; }
  `
})
export class PayPublicComponent {
  private readonly api = inject(PublicPayService);
  protected readonly token = inject(ActivatedRoute).snapshot.paramMap.get('token') ?? '';
  protected readonly info = signal<PublicPayInfo | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly receipt = signal<Receipt | null>(null);
  protected readonly paid = signal<OnlineResult | null>(null);

  constructor() { this.load(); }

  private load(): void {
    this.api.info(this.token).subscribe({
      next: (i) => this.info.set(i),
      error: () => this.error.set('This payment link is invalid or has expired.')
    });
  }

  protected open(id: number): void { this.api.receipt(this.token, id).subscribe((r) => this.receipt.set(r)); }
  protected onPaid(r: OnlineResult): void { this.paid.set(r); this.load(); this.open(r.payment_id); }
}
