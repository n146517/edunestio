import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthStore } from '../core/auth/auth.store';
import { AuthService } from '../core/auth/auth.service';
import { BrandingStore } from '../core/services/branding.store';
import { AcademicYearStore } from '../features/academic/data/academic-year.store';
import { Router } from '@angular/router';
import { InboxBellComponent } from './inbox-bell.component';
import { SubscriptionBannerComponent } from '../features/billing/ui/subscription-banner.component';

interface NavItem {
  label: string;
  route: string[];
  /** Emoji/icon shown for a top-level group header. */
  icon?: string;
  /** When true, the item is a planned (not yet implemented) module. */
  planned?: boolean;
  /** Permission required to see this item (any one of them). Omit = always visible. */
  perm?: string | string[];
  /** Optional child items shown as a collapsible sub-menu. */
  children?: NavItem[];
}

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, FormsModule, InboxBellComponent, SubscriptionBannerComponent],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.scss'
})
export class ShellComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  protected readonly store = inject(AuthStore);
  protected readonly yearStore = inject(AcademicYearStore);

  /** Everyone (staff, students, guardians) gets the global academic-year switcher. */
  protected readonly showYearPicker = true;

  /** School logo, name and address in the header (shown to everyone in the school). */
  protected readonly branding = inject(BrandingStore);

  constructor() {
    if (this.showYearPicker) this.yearStore.load();
    this.branding.load();
  }

  /** Handle the header year dropdown change. */
  protected onYearChange(id: number): void {
    this.yearStore.select(Number(id));
  }

  protected readonly menuOpen = signal(false);
  /** Mobile sidebar drawer open state. */
  protected readonly navOpen = signal(false);

  protected toggleNav(): void { this.navOpen.update((v) => !v); }
  protected closeNav(): void { this.navOpen.set(false); }

  /** Groups are expanded by default (collapsible by the user). */
  protected readonly expanded = signal<Set<string>>(new Set<string>());

  /** Groups are open unless the user has explicitly collapsed them. */
  protected isExpanded(label: string): boolean {
    return !this.expanded().has(label); // set holds the COLLAPSED labels
  }

  protected toggleGroup(label: string): void {
    const next = new Set(this.expanded());
    if (next.has(label)) next.delete(label); else next.add(label);
    this.expanded.set(next);
  }

  /**
   * Navigation. Each item declares the permission(s) that reveal it, so the sidebar
   * only shows what the signed-in user can actually open. This matches the route
   * guards in app.routes.ts (a Teacher, for example, only sees Marks Entry +
   * Report Cards under the Exams group).
   */
  private readonly allNav: NavItem[] = [
    { label: 'Dashboard', route: ['/dashboard'], icon: '🏠' },
    { label: 'Holidays', route: ['/holidays'], icon: '🎉' },

    {
      label: 'Student Management', route: ['/students'], icon: '👨‍🎓',
      children: [
        { label: 'Students', route: ['/students'], perm: 'student.view' },
        { label: 'Admissions', route: ['/admissions'], perm: 'admission.view' },
        { label: 'Attendance', route: ['/attendance'], perm: 'attendance.view' },
        { label: 'Leave Requests', route: ['/leave/requests'], perm: 'leave.manage' }
      ]
    },

    {
      label: 'Academic Management', route: ['/academic-setup'], icon: '📚',
      children: [
        { label: 'Academic Setup', route: ['/academic-setup'], perm: 'academic.manage' },
        { label: 'Timetable', route: ['/timetable'], perm: 'timetable.manage' },
        { label: 'Assignments', route: ['/assignments'], perm: 'assignment.manage' },
        { label: 'Library', route: ['/placeholder', 'library'], planned: true }
      ]
    },

    {
      label: 'Examination', route: ['/exams'], icon: '📝',
      perm: ['exam.view', 'exam.marks', 'exam.reportcard'],
      children: [
        { label: 'Examination', route: ['/exams'], perm: 'exam.view' },
        { label: 'Marks Entry', route: ['/exams/marks'], perm: 'exam.marks' },
        { label: 'Results', route: ['/exams/results'], perm: 'exam.view' },
        { label: 'Report Cards', route: ['/exams/report-cards'], perm: 'exam.reportcard' }
      ]
    },

    {
      label: 'Fees & Finance', route: ['/fees'], icon: '💳', perm: 'fee.view',
      children: [
        { label: 'Fees & Finance', route: ['/fees'], perm: 'fee.view' }
      ]
    },

    {
      label: 'Administration', route: ['/teachers'], icon: '🧑‍💼',
      children: [
        { label: 'Staff', route: ['/teachers'], perm: 'teacher.view' },
        { label: 'Staff Onboarding', route: ['/staff-onboarding'], perm: 'teacher.manage' },
        { label: 'Communication', route: ['/communication'], perm: 'communication.view' },
        { label: 'Staff HR', route: ['/staff-hr'], perm: ['teacher.manage', 'payroll.view'] },
        { label: 'Transport', route: ['/transport'], perm: 'transport.view' },
        { label: 'ID Cards', route: ['/id-cards'], perm: 'idcard.generate' }
      ]
    },

    {
      label: 'Settings', route: ['/settings'], icon: '⚙️', perm: 'settings.view',
      children: [
        { label: 'General Settings', route: ['/settings'], perm: 'settings.view' },
        { label: 'Users & Access', route: ['/access'], perm: 'access.manage' },
        { label: 'Subscription & Billing', route: ['/billing'], perm: 'billing.view' },
        { label: 'Academic Year', route: ['/academic-setup'], perm: 'academic.manage' },
        { label: 'Classes & Sections', route: ['/academic-setup'], perm: 'academic.manage' }
      ]
    }
  ];

  /** Self-service group for every staff member (teacher, accountant, guard, ...). Shown to anyone with a staff profile. */
  private readonly myWork: NavItem = {
    label: 'My Work', route: ['/my-staff-attendance'], icon: '🧑‍🏫',
    children: [
      { label: 'My Profile', route: ['/my-profile'] },
      { label: 'My Timetable', route: ['/my-timetable-teacher'] },
      { label: 'My Attendance', route: ['/my-staff-attendance'] },
      { label: 'My Leave', route: ['/my-teacher-leaves'] },
      { label: 'My Salary', route: ['/my-salary'] }
    ]
  };
  /** True when the user has access to a nav item (no perm declared = visible). */
  private canSee(item: NavItem): boolean {
    if (!item.perm) return true;
    const perms = Array.isArray(item.perm) ? item.perm : [item.perm];
    return perms.some((p) => this.store.hasPermission(p));
  }

  /**
   * The nav for the current user. Self-service students/guardians get a dedicated
   * minimal menu (own profile + leave); everyone else gets the permission-filtered
   * staff navigation with empty groups hidden.
   */
  protected readonly nav: NavItem[] = this.buildNav();

  private buildNav(): NavItem[] {
    const sid = this.store.studentId();
    if (this.store.isStudentOrGuardian() && sid) {
      // Self-service: a flat, minimal menu.
      return [
        { label: 'My Profile', route: ['/students', String(sid)], icon: '👤' },
        { label: 'Holidays', route: ['/holidays'], icon: '🎉' },
        { label: 'My Timetable', route: ['/my-timetable'], icon: '🗓' },
        { label: 'My Assignments', route: ['/my-assignments'], icon: '📒' },
        { label: 'My Attendance', route: ['/my-attendance'], icon: '✅' },
        { label: 'My Fees', route: ['/my-fees'], icon: '💳' },
        { label: 'Apply Leave', route: ['/leave/apply'], icon: '📝' },
        { label: 'My Leaves', route: ['/leave/mine'], icon: '📋' }
      ];
    }
    const staff = this.store.hasPermission('teacher.self');
    // Posts without management access should not see "coming soon" placeholders.
    const hidePlanned = staff && !this.store.hasPermission('teacher.manage');
    const base = this.allNav
      .map((item) => item.children
        ? { ...item, children: item.children.filter((c) => this.canSee(c) && !(hidePlanned && c.planned)) }
        : item)
      // Keep a group only if it has at least one visible child; keep plain items the user can see.
      .filter((item) => item.children ? item.children.length > 0 : this.canSee(item));
    // Staff keep their post-based menu (from permissions) and get a My Work group; Settings stays admin-only via its permission.
    return staff ? [...base, this.myWork] : base;
  }

  protected toggleMenu(): void {
    this.menuOpen.update((v) => !v);
  }

  protected logout(): void {
    const owner = this.store.isOwner();
    this.auth.logout();
    void this.router.navigate([owner ? '/owner/login' : '/login']);
  }
  /** Platform owner: leave the school portal (the owner guard switches the session back). */
  protected backToOwner(): void {
    void this.router.navigate(['/owner/schools']);
  }
}
