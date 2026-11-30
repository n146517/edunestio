import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { AuthStore } from '../../core/auth/auth.store';
import { DashboardService } from './data/dashboard.service';
import { AdminDashboard, Dashboard, TeacherDashboard } from '../../core/models/school.models';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { UpcomingHolidaysComponent } from '../holidays/ui/upcoming-holidays.component';

interface QuickLink { label: string; icon: string; route: string[]; perm: string; }

/** Role-aware dashboard: school overview for staff, "my day" for teachers. */
@Component({
  selector: 'app-dashboard',
  imports: [RouterLink, DatePipe, DecimalPipe, MoneyPipe, UpcomingHolidaysComponent],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss'
})
export class DashboardComponent {
  private readonly api = inject(DashboardService);
  protected readonly store = inject(AuthStore);

  protected readonly data = signal<Dashboard | null>(null);
  protected readonly failed = signal(false);
  protected readonly now = new Date();

  protected readonly admin = computed<AdminDashboard | null>(() => { const d = this.data(); return d?.kind === 'admin' ? d : null; });
  protected readonly teacher = computed<TeacherDashboard | null>(() => { const d = this.data(); return d?.kind === 'teacher' ? d : null; });
  /** Staff posts without school-wide access (e.g. guard, librarian) get a lighter home. */
  protected readonly staffHome = computed(() => !!this.admin() && !this.store.hasPermission('student.view'));
  protected readonly maxFee = computed(() => Math.max(1, ...(this.admin()?.fees?.trend.map((t) => t.amount) ?? [1])));
  protected readonly maxStaff = computed(() => Math.max(1, ...(this.admin()?.staff_by_position?.map((s) => s.count) ?? [1])));
  protected readonly maxClass = computed(() => Math.max(1, ...(this.admin()?.class_strength.map((c) => c.students) ?? [1])));

  private readonly allLinks: QuickLink[] = [
    { label: 'Mark attendance', icon: '✅', route: ['/attendance'], perm: 'attendance.mark' },
    { label: 'Collect fees', icon: '💳', route: ['/fees'], perm: 'fee.collect' },
    { label: 'Add student', icon: '👨‍🎓', route: ['/students', 'new'], perm: 'student.create' },
    { label: 'Enquiries', icon: '📞', route: ['/admissions'], perm: 'admission.view' },
    { label: 'Marks entry', icon: '📝', route: ['/exams', 'marks'], perm: 'exam.marks' },
    { label: 'Assignments', icon: '📒', route: ['/assignments'], perm: 'assignment.manage' },
    { label: 'Timetable', icon: '🗓️', route: ['/timetable'], perm: 'timetable.manage' },
    { label: 'Teachers', icon: '👩‍🏫', route: ['/staff-hr'], perm: 'teacher.view' },
    { label: 'Announcements', icon: '📢', route: ['/communication'], perm: 'communication.manage' },
    { label: 'Leave requests', icon: '🏖️', route: ['/leave', 'requests'], perm: 'leave.manage' },
    { label: 'My attendance', icon: '🗓️', route: ['/my-staff-attendance'], perm: 'teacher.self' },
    { label: 'My salary', icon: '💰', route: ['/my-salary'], perm: 'teacher.self' },
    { label: 'Staff HR', icon: '🧑‍💼', route: ['/staff-hr'], perm: 'teacher.manage' }
  ];
  protected readonly links = this.allLinks.filter((l) => this.store.hasPermission(l.perm));

  constructor() { this.load(); }

  protected load(): void {
    this.failed.set(false);
    this.api.get().subscribe({ next: (d) => this.data.set(d), error: () => this.failed.set(true) });
  }

  protected greeting(): string {
    const h = this.now.getHours();
    return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  }

  /** stroke-dasharray for a 0–100 ring with r=52 (circumference ≈ 326.7). */
  protected ring(p: number | null): string { const c = 326.7; const v = Math.max(0, Math.min(100, p ?? 0)); return `${(v / 100) * c} ${c}`; }

  protected barHeight(p: number | null): number { return p === null ? 0 : Math.max(3, p); }
  protected time(t: string | null): string { return t ? t.slice(0, 5) : ''; }
}
