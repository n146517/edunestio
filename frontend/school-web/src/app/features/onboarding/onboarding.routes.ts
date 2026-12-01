import { Routes } from '@angular/router';
import { permissionGuard } from '../../core/auth/auth.guard';

export const onboardingRoutes: Routes = [
  {
    path: 'staff-onboarding',
    canActivate: [permissionGuard('teacher.manage')],
    loadComponent: () => import('./onboarding.component').then((m) => m.OnboardingComponent)
  }
];