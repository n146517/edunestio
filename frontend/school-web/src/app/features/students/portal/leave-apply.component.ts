import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { LeaveService } from '../../leave/data/leave.service';
import { NotificationService } from '../../../core/services/notification.service';

/** Student self-service: apply for a leave. */
@Component({
  selector: 'app-leave-apply',
  imports: [FormsModule, RouterLink],
  templateUrl: './leave-apply.component.html',
  styleUrl: './leave.component.scss'
})
export class LeaveApplyComponent {
  private readonly api = inject(LeaveService);
  private readonly notify = inject(NotificationService);
  private readonly router = inject(Router);

  protected fromDate = '';
  protected toDate = '';
  protected leaveType = 'Sick';
  protected reason = '';
  protected readonly busy = signal(false);
  protected readonly types = ['Sick', 'Casual', 'Other'];

  protected readonly touched = signal(false);
  protected errs(): Record<string, string> {
    const e: Record<string, string> = {};
    if (!this.fromDate) e['from'] = 'Choose the start date.';
    if (!this.toDate) e['to'] = 'Choose the end date.';
    else if (this.fromDate && this.toDate < this.fromDate) e['to'] = 'To date cannot be before From date.';
    if (!this.reason.trim()) e['reason'] = 'Please enter a reason.';
    else if (this.reason.trim().length < 5) e['reason'] = 'Reason is too short.';
    return e;
  }

  protected submit(): void {
    if (this.busy()) return;
    this.touched.set(true);
    if (Object.keys(this.errs()).length) { this.notify.error('Please fix the highlighted fields.'); return; }

    this.busy.set(true);
    this.api.apply({
      FromDate: this.fromDate,
      ToDate: this.toDate,
      LeaveType: this.leaveType,
      Reason: this.reason.trim()
    }).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.isSuccess) {
          this.notify.success('Leave request submitted.');
          void this.router.navigate(['/leave/mine']);
        } else {
          this.notify.error(res.resultCodeDescription ?? 'Could not submit leave.');
        }
      },
      error: () => { this.busy.set(false); this.notify.error('A network or server error occurred.'); }
    });
  }
}
