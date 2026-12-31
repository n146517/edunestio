import { Routes } from '@angular/router';
import { permissionGuard } from '../../core/auth/auth.guard';
export const idCardsRoutes: Routes = [
  {
    path: 'id-cards',
    canActivate: [permissionGuard('idcard.generate')],
    loadComponent: () => import('./id-cards.component').then((m) => m.IdCardsComponent)
  }
];
