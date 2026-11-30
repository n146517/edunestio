import { Routes } from '@angular/router';
import { permissionGuard } from '../../core/auth/auth.guard';

export const transportRoutes: Routes = [
  {
    path: 'transport',
    canActivate: [permissionGuard('transport.view')],
    loadComponent: () => import('./transport.component').then((m) => m.TransportComponent)
  }
];
