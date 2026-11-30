import { Component, inject, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { StaffService } from '../data/staff.service';
import { NotificationService } from '../../../core/services/notification.service';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { AdminLeave, AdminLeaves } from '../../../core/models/staff.models';

/** Admin: approve, reject or change a decision on teacher leave. */
@Component({
  selector: 'app-staff-leaves-admin',
  imports: [DatePipe, FormsModule, ModalComponent],
  template: `
    <article class="card">
      <div class="card__head">
        <div><h3>Staff leave requests</h3><p class="muted">Approved leave is added to the person's attendance automatically (their weekly off is skipped).</p></div>
        <div class="row-gap">
          <select [ngModel]="status()" (ngModelChange)="status.set($event); load()" aria-label="Status">
            <option value="Pending">Pending</option><option value="Approved">Approved</option><option value="Rejected">Rejected</option><option value="Cancelled">Cancelled</option><option value="">All</option></select>
          <input type="search" placeholder="Search teacher" [ngModel]="search()" (ngModelChange)="search.set($event); load()" />
        </div>
      </div>
      <div class="tablewrap"><table class="tbl">
        <thead><tr><th>Staff</th><th>Dates</th><th>Type</th><th class="r">Days</th><th>Reason</th><th>Status</th><th></th></tr></thead>
        <tbody>
          @for (l of data()?.items; track l.leave_id) {
            <tr>
              <td><b>{{ l.first_name }} {{ l.last_name }}</b><br /><small class="muted">{{ l.position_name || l.employee_code }}</small></td>
              <td>{{ l.from_date | date: 'dd MMM' }} – {{ l.to_date | date: 'dd MMM yyyy' }}</td>
              <td>{{ l.leave_type }}@if (l.balance && l.balance.quota !== null) { <br /><small class="muted">{{ l.balance.used }} of {{ l.balance.quota }} used this year</small> }</td><td class="r">{{ l.days }}</td>
              <td style="max-width:260px">{{ l.reason }}@if (l.decision_note) { <br /><small class="muted">Note: {{ l.decision_note }}</small> }</td>
              <td><span class="st" [class.st--paid]="l.status === 'Approved'" [class.st--pending]="l.status === 'Pending'" [class.st--bad]="l.status === 'Rejected'" [class.st--inactive]="l.status === 'Cancelled'">{{ l.status }}</span></td>
              <td class="acts">
                @if (l.status === 'Pending') {
                  <button type="button" class="btn btn--primary btn--sm" (click)="open(l, 'Approved')">Approve</button>
                  <button type="button" class="btn btn--sm" (click)="open(l, 'Rejected')">Reject</button>
                } @else if (l.status === 'Approved') { <button type="button" class="btn btn--sm" (click)="open(l, 'Rejected')">Revoke</button> }
                @else if (l.status === 'Rejected') { <button type="button" class="btn btn--sm" (click)="open(l, 'Approved')">Approve</button> }
              </td>
            </tr>
          } @empty { <tr><td colspan="7" class="muted pad">No leave requests here.</td></tr> }
        </tbody></table></div>
    </article>

    @if (form(); as f) {
      <app-modal [title]="f.decision === 'Approved' ? 'Approve leave' : (f.leave.status === 'Approved' ? 'Revoke approved leave' : 'Reject leave')" [subtitle]="f.leave.first_name + ' ' + (f.leave.last_name ?? '') + ' · ' + f.leave.days + ' day(s)'" size="sm" (closed)="form.set(null)">
        <form class="form" (ngSubmit)="submit()" id="dform" novalidate>
          @if (f.leave.leave_type === 'Unpaid' && f.decision === 'Approved') { <p class="alert alert--warn">This is unpaid leave. These days will be deducted from the salary.</p> }
          <label>Note {{ f.decision === 'Rejected' ? '' : '(optional)' }} @if (f.decision === 'Rejected') { <span class="req">*</span> }
            <textarea name="n" rows="3" maxlength="500" [(ngModel)]="f.note" [class.bad]="touched() && f.decision === 'Rejected' && !f.note.trim()"></textarea>
            @if (touched() && f.decision === 'Rejected' && !f.note.trim()) { <small class="err">Please give a reason for rejecting.</small> }</label>
        </form>
        <div footer>
          <button type="button" class="btn" (click)="form.set(null)">Cancel</button>
          <button type="submit" form="dform" class="btn" [class.btn--primary]="f.decision === 'Approved'" [class.btn--danger]="f.decision === 'Rejected'" [disabled]="busy()">{{ f.decision === 'Approved' ? 'Approve' : 'Reject' }}</button>
        </div>
      </app-modal>
    }
  `
})
export class StaffLeavesAdminComponent {
  private readonly api = inject(StaffService);
  private readonly notify = inject(NotificationService);
  readonly changed = output<number>();

  protected readonly status = signal('Pending');
  protected readonly search = signal('');
  protected readonly data = signal<AdminLeaves | null>(null);
  protected readonly busy = signal(false);
  protected readonly touched = signal(false);
  protected readonly form = signal<{ leave: AdminLeave; decision: 'Approved' | 'Rejected'; note: string } | null>(null);

  constructor() { this.load(); }

  protected load(): void { this.api.leaves(this.status(), this.search().trim()).subscribe((d) => { this.data.set(d); if (d) this.changed.emit(d.pending); }); }
  protected open(l: AdminLeave, decision: 'Approved' | 'Rejected'): void { this.touched.set(false); this.form.set({ leave: l, decision, note: '' }); }

  protected submit(): void {
    const f = this.form();
    if (!f) return;
    this.touched.set(true);
    if (f.decision === 'Rejected' && !f.note.trim()) return;
    this.busy.set(true);
    this.api.decide(f.leave.leave_id, f.decision, f.note.trim() || null).subscribe({
      next: (r) => { this.busy.set(false); if (r.isSuccess) { this.notify.success(`Leave ${f.decision.toLowerCase()}. The teacher is notified.`); this.form.set(null); this.load(); } else this.notify.error(r.resultCodeDescription ?? 'Failed.'); },
      error: () => this.busy.set(false)
    });
  }
}
