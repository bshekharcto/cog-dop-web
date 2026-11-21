import { Routes } from '@angular/router';

export const ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'alert-rules' },
  { path: 'alert-rules', title: 'Alert rules', loadComponent: () => import('./alert-rules.page').then(m => m.AlertRulesPage) },
  { path: 'audit-log', title: 'Audit log', loadComponent: () => import('./audit-log.page').then(m => m.AuditLogPage) },
  { path: 'privacy', title: 'Privacy and consent', loadComponent: () => import('./privacy.page').then(m => m.PrivacyPage) },
];
