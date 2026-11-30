import { Routes } from '@angular/router';
import { permissionGuard } from '../../core/auth/auth.guard';

export const feesRoutes: Routes = [
  {
    path: 'fees',
    canActivate: [permissionGuard('fee.view')],
    loadComponent: () => import('./fees.component').then((m) => m.FeesComponent)
  }
];
