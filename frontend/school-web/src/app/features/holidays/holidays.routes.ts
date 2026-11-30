import { Routes } from '@angular/router';

export const holidaysRoutes: Routes = [
  {
    path: 'holidays',
    loadComponent: () => import('./holidays.component').then((m) => m.HolidaysComponent)
  }
];
