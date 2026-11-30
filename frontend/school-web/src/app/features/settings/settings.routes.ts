import { Routes } from '@angular/router';
import { permissionGuard } from '../../core/auth/auth.guard';

export const settingsRoutes: Routes = [
  {
    path: 'settings',
    canActivate: [permissionGuard('settings.view')],
    loadComponent: () => import('./settings.component').then((m) => m.SettingsComponent)
  }
];
