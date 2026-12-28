import { Routes } from '@angular/router';

/** Live packets: the device packets arriving now, from the moment the screen is opened. */
export const ROUTES: Routes = [
  {
    path: '',
    title: 'Live packets',
    loadComponent: () => import('./live-packets.page').then(m => m.LivePacketsPage),
  },
];
