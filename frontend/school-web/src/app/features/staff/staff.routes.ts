import { Routes } from '@angular/router';
import { permissionGuard, anyPermissionGuard } from '../../core/auth/auth.guard';

export const staffRoutes: Routes = [
  // Admin: teacher directory
  {
    path: 'teachers',
    canActivate: [permissionGuard('teacher.view')],
    loadComponent: () => import('./teacher/teachers.component').then((m) => m.TeachersComponent)
  },
  // Admin: communication (WhatsApp / notices)
  {
    path: 'communication',
    canActivate: [permissionGuard('communication.view')],
    loadComponent: () => import('../communication/communication.component').then((m) => m.CommunicationComponent)
  },
  // Teacher
  {
    path: 'my-profile',
    canActivate: [permissionGuard('teacher.self')],
    loadComponent: () => import('./teacher/portal/my-profile.component').then((m) => m.MyProfileComponent)
  },
  // All employees (teachers included)
  {
    path: 'my-staff-attendance',
    canActivate: [permissionGuard('teacher.self')],
    loadComponent: () => import('./portal/my-staff-attendance.component').then((m) => m.MyStaffAttendanceComponent)
  },
  {
    path: 'my-teacher-leaves',
    canActivate: [permissionGuard('teacher.self')],
    loadComponent: () => import('./portal/my-teacher-leaves.component').then((m) => m.MyTeacherLeavesComponent)
  },
  {
    path: 'my-timetable-teacher',
    canActivate: [permissionGuard('teacher.self')],
    loadComponent: () => import('./portal/my-class-schedule.component').then((m) => m.MyClassScheduleComponent)
  },
  {
    path: 'my-salary',
    canActivate: [permissionGuard('teacher.self')],
    loadComponent: () => import('./portal/my-salary.component').then((m) => m.MySalaryComponent)
  },
  {
    path: 'staff-hr',
    canActivate: [anyPermissionGuard('teacher.manage', 'payroll.view')],
    loadComponent: () => import('./hr/staff-hr.component').then((m) => m.StaffHrComponent)
  }
];


