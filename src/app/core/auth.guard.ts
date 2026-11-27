import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

/** Only a signed-in person gets in; everyone else goes to /login and comes back afterwards. */
export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  if (auth.isAuthenticated()) return true;
  return inject(Router).createUrlTree(['/login'], { queryParams: state.url && state.url !== '/' ? { returnUrl: state.url } : {} });
};

/** The sign-in page is not shown to someone who is already signed in. */
export const guestGuard: CanActivateFn = () => {
  return inject(AuthService).isAuthenticated() ? inject(Router).createUrlTree(['/dashboard']) : true;
};

/** Only HQ / Admin roles can open settings screens (Alert rules, Privacy). */
export const adminGuard: CanActivateFn = () => {
  return inject(AuthService).canViewSettings() ? true : inject(Router).createUrlTree(['/dashboard']);
};

/** HQ / Admin and Auditor roles can inspect the Audit log. */
export const auditGuard: CanActivateFn = () => {
  return inject(AuthService).canViewAudit() ? true : inject(Router).createUrlTree(['/dashboard']);
};

/** Redirects `/settings` to the first settings screen the current role may view. */
export const settingsEntryGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (auth.canViewSettings()) return router.createUrlTree(['/settings/alert-rules']);
  if (auth.canViewAudit()) return router.createUrlTree(['/settings/audit-log']);
  return router.createUrlTree(['/dashboard']);
};

/** Blocks direct route navigation when a sub-module has been hidden from the user's role. */
export const moduleGuard = (subModule: string): CanActivateFn => () => {
  return inject(AuthService).hasPermission(subModule, 'READ')
    ? true
    : inject(Router).createUrlTree(['/dashboard']);
};
