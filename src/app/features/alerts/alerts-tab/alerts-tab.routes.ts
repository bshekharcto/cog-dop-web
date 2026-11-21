import { Routes } from '@angular/router';

export const ROUTES: Routes = [
  { path: '', loadComponent: () => import('./alerts-tab.page').then(m => m.AlertsTabPage) },
];
