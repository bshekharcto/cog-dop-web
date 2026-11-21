import { Routes } from '@angular/router';

/**
 * "Alerts & Incidents": one screen with tabs (the layout is owned by whoever finishes first; keep it tiny).
 * Tab pages: alerts-tab/ (live alert list), incidents/ (register, SLA, shift log, contacts).
 */
export const ROUTES: Routes = [
  {
    path: '',
    loadComponent: () => import('./alerts-layout.component').then(m => m.AlertsLayoutComponent),
    children: [
      { path: '', title: 'Alerts', loadChildren: () => import('./alerts-tab/alerts-tab.routes').then(m => m.ROUTES) },
      { path: 'register', title: 'Incident register', loadChildren: () => import('./incidents/register.routes').then(m => m.ROUTES) },
      { path: 'sla', title: 'SLA', loadChildren: () => import('./incidents/sla.routes').then(m => m.ROUTES) },
      { path: 'shift-log', title: 'Shift log', loadChildren: () => import('./incidents/shift-log.routes').then(m => m.ROUTES) },
      { path: 'contacts', title: 'Contacts', loadChildren: () => import('./incidents/contacts.routes').then(m => m.ROUTES) },
    ],
  },
];
