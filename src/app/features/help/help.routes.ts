import { Routes } from '@angular/router';

export const ROUTES: Routes = [
  { path: '', title: 'Help', loadComponent: () => import('./help.page').then(m => m.HelpPage) },
];
