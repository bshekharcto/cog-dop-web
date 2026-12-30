import { Routes } from '@angular/router';

/** User activity: who signed in, from where, on what device, and how long on each screen. Root / Admin only. */
export const ROUTES: Routes = [
  {
    path: '',
    title: 'User activity',
    loadComponent: () => import('./user-activity.page').then(m => m.UserActivityPage),
  },
];
