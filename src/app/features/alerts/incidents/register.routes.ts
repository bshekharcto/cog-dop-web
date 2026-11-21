import { Routes } from '@angular/router';

export const ROUTES: Routes = [{ path: '', loadComponent: () => import('./register.page').then(m => m.IncidentRegisterPage) }];
