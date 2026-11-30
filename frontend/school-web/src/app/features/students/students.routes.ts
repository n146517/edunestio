import { Routes } from '@angular/router';
import { permissionGuard, studentListGuard } from '../../core/auth/auth.guard';

export const studentsRoutes: Routes = [
  {
    path: 'students',
    canActivate: [studentListGuard],
    loadComponent: () => import('./management/students.component').then((m) => m.StudentsComponent)
  },
  {
    path: 'students/new',
    canActivate: [permissionGuard('student.create')],
    loadComponent: () => import('./management/student-form.component').then((m) => m.StudentFormComponent)
  },
  {
    path: 'students/:id/edit',
    canActivate: [permissionGuard('student.update')],
    loadComponent: () => import('./management/student-form.component').then((m) => m.StudentFormComponent)
  },
  {
    path: 'students/:id',
    canActivate: [permissionGuard('student.view')],
    loadComponent: () => import('./management/student-detail.component').then((m) => m.StudentDetailComponent)
  },
  {
    path: 'my-attendance',
    canActivate: [permissionGuard('attendance.view')],
    loadComponent: () => import('./portal/my-attendance.component').then((m) => m.MyAttendanceComponent)
  },
  {
    path: 'my-timetable',
    canActivate: [permissionGuard('timetable.view')],
    loadComponent: () => import('./portal/my-timetable.component').then((m) => m.MyTimetableComponent)
  },
  {
    path: 'my-assignments',
    canActivate: [permissionGuard('assignment.submit')],
    loadComponent: () => import('./portal/my-assignments.component').then((m) => m.MyAssignmentsComponent)
  },
  {
    path: 'my-fees',
    canActivate: [permissionGuard('fee.self')],
    loadComponent: () => import('./portal/my-fees.component').then((m) => m.MyFeesComponent)
  },
  {
    path: 'leave/apply',
    canActivate: [permissionGuard('leave.apply')],
    loadComponent: () => import('./portal/leave-apply.component').then((m) => m.LeaveApplyComponent)
  },
  {
    path: 'leave/mine',
    canActivate: [permissionGuard('leave.apply')],
    loadComponent: () => import('./portal/my-leaves.component').then((m) => m.MyLeavesComponent)
  }
];
