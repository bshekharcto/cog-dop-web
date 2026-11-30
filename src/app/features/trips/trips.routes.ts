import { Routes } from '@angular/router';

/** "Hub & Trips": hub board, trips list and available vehicles share a tab bar; replay opens from a trip. */
export const ROUTES: Routes = [
  {
    path: '',
    children: [
      {
        path: '',
        loadComponent: () => import('./trips-layout.component').then(m => m.TripsLayoutComponent),
        children: [
          { path: '', title: 'Hub board', loadComponent: () => import('./hub-board.page').then(m => m.HubBoardPage) },
          { path: 'list', title: 'Trips', loadComponent: () => import('./trips-list.page').then(m => m.TripsListPage) },
          { path: 'routes', title: 'Routes & schedules', loadComponent: () => import('./routes-setup.page').then(m => m.RoutesSetupPage) },
          { path: 'available', title: 'Available vehicles', loadComponent: () => import('./available.page').then(m => m.AvailablePage) },
        ],
      },
      { path: 'replay/:tripId', title: 'Trip replay', loadComponent: () => import('./replay.page').then(m => m.ReplayPage) },
    ],
  },
];
