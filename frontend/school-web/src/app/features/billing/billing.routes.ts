import { Routes } from '@angular/router';
import { permissionGuard } from '../../core/auth/auth.guard';

export const billingRoutes: Routes = [
  {
    path: 'billing',
    canActivate: [permissionGuard('billing.view')],
    loadComponent: () => import('./billing.component').then((m) => m.BillingComponent)
  }
];
