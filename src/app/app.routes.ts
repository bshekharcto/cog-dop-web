import { Routes } from '@angular/router';
import { authGuard, guestGuard } from './core/auth.guard';

/** One lazy route file per feature: features/<name>/<name>.routes.ts (each exports ROUTES). */
const feature = (name: string, load: () => Promise<{ ROUTES: Routes }>) => ({
  path: name,
  loadChildren: () => load().then(m => m.ROUTES),
});

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    title: 'Sign in · India Post',
    loadComponent: () => import('./features/login/login.page').then(m => m.LoginPage),
  },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./layout/shell.component').then(m => m.ShellComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      feature('dashboard', () => import('./features/dashboard/dashboard.routes')),
      feature('control-room', () => import('./features/control-room/control-room.routes')),
      feature('trips', () => import('./features/trips/trips.routes')),
      feature('alerts', () => import('./features/alerts/alerts.routes')),
      feature('devices', () => import('./features/devices/devices.routes')),
      feature('reports', () => import('./features/reports/reports.routes')),
      feature('settings', () => import('./features/settings/settings.routes')),
      feature('help', () => import('./features/help/help.routes')),
    ],
  },
  { path: '**', redirectTo: '' },
];
