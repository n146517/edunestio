import { Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { StaffService } from '../data/staff.service';
import { NotificationService } from '../../../core/services/notification.service';
import { ConfirmService } from '../../../shared/ui/confirm.service';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { MyLeaves, StaffLeave } from '../../../core/models/staff.models';

const TYPES = ['Casual', 'Sick', 'Earned', 'Unpaid', 'Other'];

/** Teacher leave (separate from student leave). */
@Component({
  selector: 'app-my-teacher-leaves',
  imports: [DatePipe, FormsModule, ModalComponent],
  template: `
    <div class="ux">
      <header class="fx-head">
        <div><h1>My Leave</h1><p>Apply for leave and track approvals. This is staff leave, separate from student leave. @if (data()?.position_name) { Your position <b>{{ data()!.position_name }}</b> decides the paid days below. }</p></div>
        <button type="button" class="btn btn--primary" (click)="openForm()">＋ Apply for leave</button>
      </header>

      @if (data(); as d) {
        <section class="kpis">
          @for (t of types; track t) {
            <article class="kpi" [class.kpi--green]="t === 'Casual'" [class.kpi--red]="t === 'Sick'" [class.kpi--blue]="t === 'Earned'" [class.kpi--slate]="t === 'Unpaid'" [class.kpi--violet]="t === 'Other'">
              <span class="kpi__ic">{{ icon(t) }}</span><div><small>{{ t }} leave</small><b>{{ remaining(d.balance[t]) }}</b><em>{{ sub(d.balance[t]) }}</em></div></article>
          }
        </section>

        <article class="card">
          <div class="tablewrap">
            <table class="tbl">
              <thead><tr><th>Dates</th><th>Type</th><th class="r">Days</th><th>Reason</th><th>Status</th><th>Admin note</th><th></th></tr></thead>
              <tbody>
                @for (l of d.items; track l.leave_id) {
                  <tr>
                    <td><b>{{ l.from_date | date: 'dd MMM' }}</b> – {{ l.to_date | date: 'dd MMM yyyy' }}<br /><small class="muted">Applied {{ l.created_at | date: 'dd MMM' }}</small></td>
                    <td>{{ l.leave_type }}</td><td class="r">{{ l.days }}</td>
                    <td style="max-width:260px">{{ l.reason }}</td>
                    <td><span class="st" [class.st--paid]="l.status === 'Approved'" [class.st--pending]="l.status === 'Pending'" [class.st--bad]="l.status === 'Rejected'" [class.st--inactive]="l.status === 'Cancelled'">{{ l.status }}</span></td>
                    <td>{{ l.decision_note || '—' }}</td>
                    <td class="acts">@if (canCancel(l)) { <button type="button" class="btn btn--sm" (click)="cancel(l)">Cancel</button> }</td>
                  </tr>
                } @empty { <tr><td colspan="7" class="muted pad">You have not applied for any leave yet.</td></tr> }
              </tbody>
            </table>
          </div>
        </article>
      } @else { <div class="skeleton">Loading…</div> }

      @if (form(); as f) {
        <app-modal title="Apply for leave" subtitle="Sent to the principal and admin for approval" size="sm" (closed)="form.set(null)">
          <form class="form" (ngSubmit)="submit()" id="lform" novalidate>
            <label>Leave type<select name="t" [(ngModel)]="f.type">@for (t of types; track t) { <option [value]="t">{{ t }}{{ t === 'Unpaid' ? ' (salary is cut)' : '' }}</option> }</select></label>
            <div class="two">
              <label>From <span class="req">*</span><input type="date" name="f" [(ngModel)]="f.from" [min]="minDate" (ngModelChange)="syncTo(f)" [class.bad]="touched() && errors(f)['from']" />
                @if (touched() && errors(f)['from']) { <small class="err">{{ errors(f)['from'] }}</small> }</label>
              <label>To <span class="req">*</span><input type="date" name="to" [(ngModel)]="f.to" [min]="f.from || minDate" [class.bad]="touched() && errors(f)['to']" />
                @if (touched() && errors(f)['to']) { <small class="err">{{ errors(f)['to'] }}</small> }</label>
            </div>
            @if (touched() && errors(f)['quota']) { <small class="err">{{ errors(f)['quota'] }}</small> }
            @if (days(f) > 0) { <p class="due-note">{{ days(f) }} working day(s) (your weekly off is not counted){{ quotaNote(f) }}</p> }
            <label>Reason <span class="req">*</span><textarea name="r" rows="3" maxlength="500" [(ngModel)]="f.reason" [class.bad]="touched() && errors(f)['reason']"></textarea>
              @if (touched() && errors(f)['reason']) { <small class="err">{{ errors(f)['reason'] }}</small> }</label>
          </form>
          <div footer>
            <button type="button" class="btn" (click)="form.set(null)">Cancel</button>
            <button type="submit" form="lform" class="btn btn--primary" [disabled]="busy()">{{ busy() ? 'Sending…' : 'Submit request' }}</button>
          </div>
        </app-modal>
      }
    </div>
  `
})
export class MyTeacherLeavesComponent {
  private readonly api = inject(StaffService);
  private readonly notify = inject(NotificationService);
  private readonly confirm = inject(ConfirmService);

  protected readonly types = TYPES;
  protected readonly data = signal<MyLeaves | null>(null);
  protected readonly busy = signal(false);
  protected readonly touched = signal(false);
  protected readonly form = signal<{ type: string; from: string; to: string; reason: string } | null>(null);
  protected readonly minDate = new Date(Date.now() - 7 * 86400000).toLocaleDateString('en-CA');

  constructor() { this.load(); }

  private load(): void { this.api.myLeaves().subscribe((d) => this.data.set(d)); }
  protected remaining(b: { quota: number | null; used: number; remaining: number | null } | undefined): string { return !b ? '0' : b.quota === null ? String(b.used) : String(b.remaining); }
  protected sub(b: { quota: number | null; used: number; pending: number } | undefined): string {
    if (!b) return '';
    return b.quota === null ? 'days used (no limit)' : `left of ${b.quota} · ${b.used} used${b.pending ? ' · ' + b.pending + ' pending' : ''}`;
  }

  protected icon(t: string): string { return ({ Casual: '🌴', Sick: '🤒', Earned: '🏖️', Unpaid: '💸', Other: '📌' } as Record<string, string>)[t] ?? '📌'; }

  protected canCancel(l: StaffLeave): boolean {
    const today = new Date().toLocaleDateString('en-CA');
    return l.status === 'Pending' || (l.status === 'Approved' && l.from_date.slice(0, 10) > today);
  }

  protected openForm(): void { this.touched.set(false); this.form.set({ type: 'Casual', from: '', to: '', reason: '' }); }
  protected syncTo(f: { from: string; to: string }): void { if (!f.to || f.to < f.from) f.to = f.from; }

  protected days(f: { from: string; to: string }): number {
    if (!f.from || !f.to || f.to < f.from) return 0;
    const five = (this.data()?.work_days_per_week ?? 6) <= 5;
    let n = 0;
    for (let d = new Date(f.from + 'T00:00:00'); d <= new Date(f.to + 'T00:00:00'); d.setDate(d.getDate() + 1)) if (d.getDay() !== 0 && !(five && d.getDay() === 6)) n++;
    return n;
  }

  protected quotaNote(f: { type: string; from: string; to: string }): string {
    const b = this.data()?.balance[f.type];
    if (!b || b.quota === null) return '';
    const d = this.days(f);
    return d > (b.remaining ?? 0) ? ` · only ${b.remaining} ${f.type} day(s) left` : ` · ${(b.remaining ?? 0) - d} will be left`;
  }

  protected errors(f: { type?: string; from: string; to: string; reason: string }): Record<string, string> {
    const e: Record<string, string> = {};
    const b = f.type ? this.data()?.balance[f.type] : undefined;
    if (b && b.quota !== null && f.from && f.to && f.to >= f.from && this.days(f) > (b.remaining ?? 0)) e['quota'] = `Only ${b.remaining} ${f.type} leave day(s) left this year. Choose fewer days or Unpaid leave.`;
    if (!f.from) e['from'] = 'Choose the first day.'; else if (f.from < this.minDate) e['from'] = 'Leave cannot start more than 7 days ago.';
    if (!f.to) e['to'] = 'Choose the last day.'; else if (f.from && f.to < f.from) e['to'] = 'Cannot be before the first day.';
    else if (f.from && this.days(f) === 0) e['to'] = 'These dates are all your weekly off.';
    else if (f.from && (new Date(f.to).getTime() - new Date(f.from).getTime()) / 86400000 > 90) e['to'] = 'Maximum 90 days.';
    if (f.reason.trim().length < 5) e['reason'] = 'Please give a reason (at least 5 characters).';
    return e;
  }

  protected submit(): void {
    const f = this.form();
    if (!f) return;
    this.touched.set(true);
    if (Object.keys(this.errors(f)).length) return;
    this.busy.set(true);
    this.api.applyLeave({ FromDate: f.from, ToDate: f.to, LeaveType: f.type, Reason: f.reason.trim() }).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r.isSuccess) { this.notify.success('Leave request sent to the principal and admin.'); this.form.set(null); this.load(); } else this.notify.error(r.resultCodeDescription ?? 'Could not apply.');
      },
      error: () => this.busy.set(false)
    });
  }

  protected async cancel(l: StaffLeave): Promise<void> {
    const c = await this.confirm.ask({ title: 'Cancel this leave?', message: `${l.leave_type} leave for ${l.days} day(s) will be cancelled and the admin informed.`, confirmText: 'Cancel leave', cancelText: 'Keep it', danger: true });
    if (!c.ok) return;
    this.api.cancelLeave(l.leave_id).subscribe((r) => { if (r.isSuccess) { this.notify.success('Leave cancelled.'); this.load(); } else this.notify.error(r.resultCodeDescription ?? 'Failed.'); });
  }
}