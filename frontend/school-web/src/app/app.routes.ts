import { Routes } from '@angular/router';
import { authGuard, homeRedirectGuard } from './core/auth/auth.guard';
import { studentsRoutes } from './features/students/students.routes';
import { staffRoutes } from './features/staff/staff.routes';
import { academicRoutes } from './features/academic/academic.routes';
import { admissionsRoutes } from './features/admissions/admissions.routes';
import { attendanceRoutes } from './features/attendance/attendance.routes';
import { feesRoutes } from './features/fees/fees.routes';
import { holidaysRoutes } from './features/holidays/holidays.routes';
import { transportRoutes } from './features/transport/transport.routes';
import { idCardsRoutes } from './features/id-cards/id-cards.routes';
import { dashboardRoutes } from './features/dashboard/dashboard.routes';
import { examsRoutes } from './features/exams/exams.routes';
import { leaveRoutes } from './features/leave/leave.routes';
import { settingsRoutes } from './features/settings/settings.routes';
import { timetableRoutes } from './features/timetable/timetable.routes';
import { assignmentsRoutes } from './features/assignments/assignments.routes';
import { billingRoutes } from './features/billing/billing.routes';
import { accessRoutes } from './features/access/access.routes';
import { onboardingRoutes } from './features/onboarding/onboarding.routes';
import { ownerRoutes } from './features/owner/owner.routes';

/**
 * Application routes. Each feature owns its routes in features/<name>/<name>.routes.ts;
 * this file only composes them under the authenticated shell layout.
 * Order matters inside a feature (e.g. students/new before students/:id).
 */
export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () => import('./features/auth/login.component').then((m) => m.LoginComponent)
  },
  {
    path: 'subscription-pay/:token',
    loadComponent: () => import('./features/billing/pay-subscription-public.component').then((m) => m.PaySubscriptionPublicComponent)
  },
  ...ownerRoutes,
  {
    path: 'change-password',
    canActivate: [authGuard],
    loadComponent: () => import('./features/auth/change-password.component').then((m) => m.ChangePasswordComponent)
  },
  {
    path: 'forbidden',
    loadComponent: () => import('./features/errors/forbidden.component').then((m) => m.ForbiddenComponent)
  },
  {
    path: '',
    loadComponent: () => import('./layout/shell.component').then((m) => m.ShellComponent),
    canActivate: [authGuard],
    children: [
      { path: '', pathMatch: 'full', canActivate: [homeRedirectGuard], children: [] },
      ...studentsRoutes,
      ...staffRoutes,
      ...academicRoutes,
      ...admissionsRoutes,
      ...attendanceRoutes,
      ...feesRoutes,
      ...holidaysRoutes,
      ...transportRoutes,
      ...idCardsRoutes,
      ...dashboardRoutes,
      ...examsRoutes,
      ...leaveRoutes,
      ...settingsRoutes,
      ...timetableRoutes,
      ...assignmentsRoutes,
      ...billingRoutes,
      ...accessRoutes,
      ...onboardingRoutes,
      // Placeholder routes for planned modules (see docs/implementation-status.md).
      {
        path: 'placeholder/:module',
        loadComponent: () => import('./features/placeholder/placeholder.component').then((m) => m.PlaceholderComponent)
      }
    ]
  },
  { path: '**', redirectTo: '' }
];


