import { Routes } from '@angular/router';

export const ROUTES: Routes = [{ path: '', loadComponent: () => import('./sla.page').then(m => m.IncidentSlaPage) }];
