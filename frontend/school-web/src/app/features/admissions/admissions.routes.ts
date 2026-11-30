import { Routes } from '@angular/router';
import { permissionGuard } from '../../core/auth/auth.guard';

export const admissionsRoutes: Routes = [
  {
    path: 'admissions',
    canActivate: [permissionGuard('admission.view')],
    loadComponent: () => import('./admissions.component').then((m) => m.AdmissionsComponent)
  }
];
