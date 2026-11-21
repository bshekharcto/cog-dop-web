import { Routes } from '@angular/router';

export const ROUTES: Routes = [
  {
    path: '',
    title: 'Control room',
    loadComponent: () => import('./control-room.page').then(m => m.ControlRoomPage),
  },
];
