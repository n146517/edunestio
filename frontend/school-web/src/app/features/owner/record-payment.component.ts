import { Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { OwnerService } from './data/owner.service';
import { PayMethod } from '../../core/models/billing.models';
import { ModalComponent } from '../../shared/ui/modal.component';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { NotificationService } from '../../core/services/notification.service';

export interface PayTarget { invoice_id: number; invoice_number: string; school_name: string; balance: number; currency_code: string; }

/** Owner: record a payment received outside the app (cash, bank transfer, UPI, cheque). Issues a numbered receipt. */
@Component({
  selector: 'app-record-payment',
  imports: [FormsModule, ModalComponent, MoneyPipe],
  template: `
    <app-modal title="Record payment" [subtitle]="target().school_name + ' · ' + target().invoice_number" size="sm" (closed)="closed.emit()">
      <form class="form" id="recpay" (ngSubmit)="save()">
        <p class="due-note">Balance due: <b>{{ target().balance | money: target().currency_code }}</b></p>
        <label>Amount received
          <input type="number" name="amt" [(ngModel)]="amount" min="0.01" [max]="target().balance" step="0.01" [class.bad]="!!error()" required />
        </label>
        @if (error()) { <span class="err">{{ error() }}</span> }
        <label>Payment method
          <select name="m" [(ngModel)]="method">
            <option value="Cash">Cash</option><option value="BankTransfer">Bank transfer</option><option value="UPI">UPI</option><option value="Cheque">Cheque</option><option value="Other">Other</option>
          </select></label>
        <label>Reference (UTR / cheque no.)<input type="text" name="ref" [(ngModel)]="reference" maxlength="120" /></label>
        <label>Note<input type="text" name="note" [(ngModel)]="note" maxlength="300" /></label>
      </form>
      <div footer>
        <button type="button" class="btn" (click)="closed.emit()">Cancel</button>
        <button type="submit" form="recpay" class="btn btn--primary" [disabled]="busy() || !!error()">Record &amp; issue receipt</button>
      </div>
    </app-modal>
  `
})
export class RecordPaymentComponent {
  private readonly api = inject(OwnerService);
  private readonly toast = inject(NotificationService);
  readonly target = input.required<PayTarget>();
  readonly done = output<number>();
  readonly closed = output<void>();
  protected readonly busy = signal(false);
  protected amount: number | null = null;
  protected method: PayMethod = 'Cash';
  protected reference = '';
  protected note = '';

  ngOnInit(): void { this.amount = this.target().balance; }

  protected error(): string | null {
    const a = Number(this.amount);
    if (!a || a <= 0) return 'Enter the amount received.';
    if (a > this.target().balance + 0.001) return 'Amount is more than the balance due.';
    return null;
  }

  protected save(): void {
    if (this.error()) return;
    this.busy.set(true);
    this.api.recordPayment({ InvoiceId: this.target().invoice_id, Amount: Number(this.amount), Method: this.method, Reference: this.reference.trim() || null, Note: this.note.trim() || null }).subscribe({
      next: (r) => { this.busy.set(false); this.toast.success('Payment recorded and receipt issued.'); this.done.emit((r.data as { payment_id?: number } | null)?.payment_id ?? 0); },
      error: () => this.busy.set(false)
    });
  }
}
