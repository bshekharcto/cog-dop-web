import { Routes } from '@angular/router';

export const ROUTES: Routes = [{ path: '', loadComponent: () => import('./shift-log.page').then(m => m.IncidentShiftLogPage) }];
