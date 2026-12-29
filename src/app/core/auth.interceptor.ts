import { HttpErrorResponse, HttpEvent, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, map, throwError } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthService } from './auth.service';

const apiRoot = environment.apiUrl.replace(/\/api\/?$/, '');
const isApi = (url: string): boolean =>
  url.startsWith(environment.apiUrl) || url.startsWith(`${apiRoot}/geofences/`) || url.startsWith(`${apiRoot}/roads/`);

/**
 * Adds the JWT to every call to cog-core-api, and signs the person out when the server says the
 * token is no longer good (401). The login call itself is left alone: a wrong password is also a 401.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!isApi(req.url)) return next(req);
  const auth = inject(AuthService);
  const router = inject(Router);
  const token = auth.token();
  const isLogin = req.url.endsWith('/auth/login');
  const authed = token && !isLogin ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;
  return next(authed).pipe(
    catchError((e: unknown) => {
      if (e instanceof HttpErrorResponse && e.status === 401 && !isLogin && token) {
        auth.logout(router.url);
      }
      return throwError(() => e);
    })
  );
};

/** cog-core-api wraps every answer as { body: ... }. Hand the screens the inside, as the Beta app does. */
export const envelopeInterceptor: HttpInterceptorFn = (req, next) => {
  if (!isApi(req.url)) return next(req);
  return next(req).pipe(
    map((event: HttpEvent<unknown>) => {
      if (event instanceof HttpResponse) {
        const b = event.body as { body?: unknown } | null;
        if (b && typeof b === 'object' && 'body' in b) return event.clone({ body: b.body });
      }
      return event;
    })
  );
};
