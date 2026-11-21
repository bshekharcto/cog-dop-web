import { Routes } from '@angular/router';

export const ROUTES: Routes = [
  { path: '', title: 'Reports', loadComponent: () => import('./reports-home.page').then(m => m.ReportsHomePage) },
  { path: 'archive', title: 'Report archive', loadComponent: () => import('./report-archive.page').then(m => m.ReportArchivePage) },
  { path: 'schedules', title: 'Scheduled reports', loadComponent: () => import('./report-schedules.page').then(m => m.ReportSchedulesPage) },
  { path: 'mis-builder', title: 'MIS builder', loadComponent: () => import('./mis-builder.page').then(m => m.MisBuilderPage) },
  { path: ':id', title: 'Report', loadComponent: () => import('./report-view.page').then(m => m.ReportViewPage) },
];
