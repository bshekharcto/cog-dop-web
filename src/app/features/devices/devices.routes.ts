import { Routes } from '@angular/router';

/** Device health: devices, vendor tickets and installations on one page with local tabs. */
export const ROUTES: Routes = [
  {
    path: '',
    title: 'Device health',
    loadComponent: () => import('./devices.page').then(m => m.DevicesPage),
  },
];
