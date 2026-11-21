import { Routes } from '@angular/router';

export const ROUTES: Routes = [{ path: '', loadComponent: () => import('./contacts.page').then(m => m.IncidentContactsPage) }];
