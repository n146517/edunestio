import { Routes } from '@angular/router';
import { permissionGuard } from '../../core/auth/auth.guard';

export const attendanceRoutes: Routes = [
  {
    path: 'attendance',
    canActivate: [permissionGuard('attendance.view')],
    loadComponent: () => import('./attendance.component').then((m) => m.AttendanceComponent)
  }
];
