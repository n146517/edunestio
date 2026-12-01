import { Routes } from '@angular/router';
import { permissionGuard } from '../../core/auth/auth.guard';

export const accessRoutes: Routes = [
  {
    path: 'access',
    canActivate: [permissionGuard('access.manage')],
    loadComponent: () => import('./access.component').then((m) => m.AccessComponent)
  }
];