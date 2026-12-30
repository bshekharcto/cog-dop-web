import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ActivityApi } from '../../data/activity.api';
import { AuthService } from '../auth.service';
import { DeviceLocationService } from '../device-location.service';
import { ActivityTrackerService } from './activity-tracker.service';

describe('ActivityTrackerService module ids', () => {
  it('reports the id and name GET /auth/modules gave for a screen, and null for a screen with no module', () => {
    const catalog = signal(new Map([['dop-trips', { id: 20, name: 'Hub & Trips' }], ['report/home', { id: 13, name: 'Report' }]]));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { moduleCatalog: catalog } },
        { provide: ActivityApi, useValue: {} },
        { provide: DeviceLocationService, useValue: {} },
      ],
    });
    const t = TestBed.inject(ActivityTrackerService) as unknown as { moduleOf(p: string | null): unknown };
    expect(t.moduleOf('dop-trips')).toEqual({ moduleId: 20, moduleName: 'Hub & Trips' });
    expect(t.moduleOf('Report/Home/')).toEqual({ moduleId: 13, moduleName: 'Report' });
    expect(t.moduleOf('dop-devices')).toEqual({ moduleId: null, moduleName: null }); // not in this user's modules
    expect(t.moduleOf('')).toEqual({ moduleId: null, moduleName: null });
    expect(t.moduleOf(null)).toEqual({ moduleId: null, moduleName: null });
  });
});
