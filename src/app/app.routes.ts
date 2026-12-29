import { Routes } from '@angular/router';
import { authGuard, guestGuard, pathGuard } from './core/auth.guard';

/** One lazy route file per feature: features/<name>/<name>.routes.ts (each exports ROUTES). */
const feature = (name: string, load: () => Promise<{ ROUTES: Routes }>) => ({
  path: name,
  loadChildren: () => load().then(m => m.ROUTES),
});

export const routes: Routes = [
  {
    path: 'landing',
    title: 'India Post · Fleet Tracking Platform',
    loadComponent: () => import('./features/landing/landing.page').then(m => m.LandingPage),
  },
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
      { ...feature('control-room', () => import('./features/control-room/control-room.routes')), canActivate: [pathGuard('control-room')] },
      { ...feature('live-packets', () => import('./features/live-packets/live-packets.routes')), canActivate: [pathGuard('live-packets')] },
      { ...feature('trips', () => import('./features/trips/trips.routes')), canActivate: [pathGuard('trips')] },
      { ...feature('alerts', () => import('./features/alerts/alerts.routes')), canActivate: [pathGuard('alerts')] },
      { ...feature('devices', () => import('./features/devices/devices.routes')), canActivate: [pathGuard('devices')] },
      { ...feature('reports', () => import('./features/reports/reports.routes')), canActivate: [pathGuard('reports')] },
      { ...feature('user-activity', () => import('./features/user-activity/user-activity.routes')), canActivate: [pathGuard('user-activity')] },
      feature('settings', () => import('./features/settings/settings.routes')),
      feature('help', () => import('./features/help/help.routes')),
    ],
  },
  { path: '**', redirectTo: '' },
];
