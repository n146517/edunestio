import { Routes } from '@angular/router';
import { permissionGuard } from '../../core/auth/auth.guard';

export const timetableRoutes: Routes = [
  {
    path: 'timetable',
    canActivate: [permissionGuard('timetable.manage')],
    loadComponent: () => import('./timetable.component').then((m) => m.TimetableComponent)
  }
];
