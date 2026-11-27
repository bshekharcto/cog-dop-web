import { CanDeactivateFn, Routes } from '@angular/router';
import { adminGuard, auditGuard, settingsEntryGuard } from '../../core/auth.guard';
import type { AccessControlPage } from './access-control.page';

/** Asks before leaving with unsaved permission edits (BUG-26). */
const leaveAccessControl: CanDeactivateFn<AccessControlPage> = page => page.canLeave();

export const ROUTES: Routes = [
  { path: '', pathMatch: 'full', canActivate: [settingsEntryGuard], children: [] },
  { path: 'access-control', canActivate: [adminGuard], canDeactivate: [leaveAccessControl], title: 'Users & roles', loadComponent: () => import('./access-control.page').then(m => m.AccessControlPage) },
  { path: 'alert-rules', canActivate: [adminGuard], title: 'Alert rules', loadComponent: () => import('./alert-rules.page').then(m => m.AlertRulesPage) },
  { path: 'audit-log', canActivate: [auditGuard], title: 'Audit log', loadComponent: () => import('./audit-log.page').then(m => m.AuditLogPage) },
  { path: 'privacy', canActivate: [adminGuard], title: 'Privacy and consent', loadComponent: () => import('./privacy.page').then(m => m.PrivacyPage) },
];
