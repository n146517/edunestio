import { Routes } from '@angular/router';
import { permissionGuard } from '../../core/auth/auth.guard';

export const leaveRoutes: Routes = [
  {
    path: 'leave/requests',
    canActivate: [permissionGuard('leave.manage')],
    loadComponent: () => import('./leave-admin.component').then((m) => m.LeaveAdminComponent)
  }
];
