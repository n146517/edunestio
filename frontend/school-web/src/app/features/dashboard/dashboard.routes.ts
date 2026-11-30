import { Routes } from '@angular/router';
import { dashboardGuard } from '../../core/auth/auth.guard';

export const dashboardRoutes: Routes = [
  {
    path: 'dashboard',
    canActivate: [dashboardGuard],
    loadComponent: () => import('./dashboard.component').then((m) => m.DashboardComponent)
  }
];
