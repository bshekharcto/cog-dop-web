import { ApplicationConfig, inject, provideZoneChangeDetection } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter, withComponentInputBinding } from '@angular/router';

import { authInterceptor, envelopeInterceptor } from './core/auth.interceptor';
import { routes } from './app.routes';
import { DopFeed } from './data/dop-feed';
import { MockDopFeed } from './data/mock-dop-feed';
import { HttpDopFeed } from './data/http-dop-feed';
import { environment } from '../environments/environment';

/**
 * Determines whether to use sample/mock data or the live backend API.
 * - Respects `environment.useMock` (default).
 * - Can be toggled at runtime via localStorage ('dop.mode' = 'mock' | 'live')
 *   or URL query parameter (?mode=mock or ?mode=live).
 */
function shouldRunMock(): boolean {
  try {
    const urlParams = new URLSearchParams(window.location.search);
    const paramMode = urlParams.get('mode');
    if (paramMode === 'mock') return true;
    if (paramMode === 'live') return false;

    const storedMode = localStorage.getItem('dop.mode');
    if (storedMode === 'mock') return true;
    if (storedMode === 'live') return false;
  } catch {
    // Window or localStorage not available
  }
  return environment.useMock ?? true;
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes, withComponentInputBinding()),
    provideHttpClient(withInterceptors([authInterceptor, envelopeInterceptor])),
    {
      provide: DopFeed,
      useFactory: () => {
        const isMock = shouldRunMock();
        console.log(`[DoP Feed] Running in ${isMock ? 'DEMO (MOCK)' : 'LIVE (API)'} mode.`);
        return isMock ? inject(MockDopFeed) : inject(HttpDopFeed);
      },
    },
  ],
};
