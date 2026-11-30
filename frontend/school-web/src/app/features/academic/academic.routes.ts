import { Routes } from '@angular/router';
import { permissionGuard } from '../../core/auth/auth.guard';

export const academicRoutes: Routes = [
  {
    path: 'academic-setup',
    canActivate: [permissionGuard('academic.manage')],
    loadComponent: () => import('./academic-setup.component').then((m) => m.AcademicSetupComponent)
  }
];
