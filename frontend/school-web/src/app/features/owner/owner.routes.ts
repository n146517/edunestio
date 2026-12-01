import { Routes } from '@angular/router';
import { ownerGuard } from './owner.guard';

/** Owner portal routes. They sit outside the school shell, with their own sign-in and layout. */
export const ownerRoutes: Routes = [
  { path: 'owner/login', loadComponent: () => import('./owner-login.component').then((m) => m.OwnerLoginComponent) },
  {
    path: 'owner',
    canActivate: [ownerGuard],
    loadComponent: () => import('./owner-shell.component').then((m) => m.OwnerShellComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      { path: 'dashboard', loadComponent: () => import('./owner-dashboard.component').then((m) => m.OwnerDashboardComponent) },
      { path: 'schools', loadComponent: () => import('./owner-schools.component').then((m) => m.OwnerSchoolsComponent) },
      { path: 'schools/:id', loadComponent: () => import('./owner-school-detail.component').then((m) => m.OwnerSchoolDetailComponent) },
      { path: 'plans', loadComponent: () => import('./owner-plans.component').then((m) => m.OwnerPlansComponent) },
      { path: 'billing', loadComponent: () => import('./owner-billing.component').then((m) => m.OwnerBillingComponent) },
      { path: 'inbox', loadComponent: () => import('./owner-inbox.component').then((m) => m.OwnerInboxComponent) }
    ]
  }
];
