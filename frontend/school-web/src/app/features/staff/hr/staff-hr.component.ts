import { Component, inject, signal } from '@angular/core';
import { AuthStore } from '../../../core/auth/auth.store';
import { StaffService } from '../data/staff.service';
import { StaffAttendanceAdminComponent } from './staff-attendance-admin.component';
import { StaffLeavesAdminComponent } from './staff-leaves-admin.component';
import { PayrollAdminComponent } from './payroll-admin.component';
import { PositionsAdminComponent } from './positions-admin.component';

type Tab = 'attendance' | 'leave' | 'payroll' | 'positions';

/** Staff HR for admin/principal/HR/accountant: attendance, leave approvals, salary/payroll and positions. */
@Component({
  selector: 'app-staff-hr',
  imports: [StaffAttendanceAdminComponent, StaffLeavesAdminComponent, PayrollAdminComponent, PositionsAdminComponent],
  template: `
    <div class="ux">
      <header class="fx-head"><div><h1>Staff HR</h1><p>All staff: teachers, accountants, guards and every post your school defines. Staff leave is separate from student leave.</p></div></header>
      <nav class="tabs" aria-label="Staff HR sections">
        @if (canManage) {
          <button type="button" [class.on]="tab() === 'attendance'" (click)="tab.set('attendance')">🗓️ Attendance</button>
          <button type="button" [class.on]="tab() === 'leave'" (click)="tab.set('leave')">🏖️ Leave requests @if (pending() > 0) { <span class="chip chip--due">{{ pending() }}</span> }</button>
        }
        @if (canPayroll) { <button type="button" [class.on]="tab() === 'payroll'" (click)="tab.set('payroll')">💰 Salary &amp; payroll</button> }
        @if (canManage) { <button type="button" [class.on]="tab() === 'positions'" (click)="tab.set('positions')">🏷️ Positions</button> }
      </nav>
      @switch (tab()) {
        @case ('attendance') { <app-staff-attendance-admin /> }
        @case ('leave') { <app-staff-leaves-admin (changed)="pending.set($event)" /> }
        @case ('payroll') { <app-payroll-admin /> }
        @case ('positions') { <app-positions-admin /> }
      }
    </div>
  `
})
export class StaffHrComponent {
  private readonly store = inject(AuthStore);
  protected readonly canManage = this.store.hasPermission('teacher.manage');
  protected readonly canPayroll = this.store.hasPermission('payroll.view');
  protected readonly tab = signal<Tab>(this.canManage ? 'attendance' : 'payroll');
  protected readonly pending = signal(0);

  constructor() {
    if (this.canManage) inject(StaffService).leaves('Pending', '').subscribe((d) => this.pending.set(d?.pending ?? 0));
  }
}