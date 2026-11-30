import { Routes } from '@angular/router';
import { permissionGuard } from '../../core/auth/auth.guard';

export const assignmentsRoutes: Routes = [
  {
    path: 'assignments',
    canActivate: [permissionGuard('assignment.manage')],
    loadComponent: () => import('./assignments.component').then((m) => m.AssignmentsComponent)
  }
];
