import { Routes } from '@angular/router';

export const ROUTES: Routes = [
  {
    path: '',
    loadComponent: () => import('./dashboard-layout.component').then(m => m.DashboardLayoutComponent),
    children: [
      { path: '', title: 'Dashboard', loadComponent: () => import('./overview/overview.page').then(m => m.OverviewPage) },
      { path: 'heatmaps', title: 'Heat-maps', loadComponent: () => import('./heatmaps/heatmaps.page').then(m => m.HeatmapsPage) },
      { path: 'zones', title: 'Zones', loadComponent: () => import('./zones/zones.page').then(m => m.ZonesPage) },
    ],
  },
];
