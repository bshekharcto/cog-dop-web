import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { DeviceLocationService, LocationProblem, Place, locationHelp } from '../../core/device-location.service';
import { LoginPage } from './login.page';

describe('LoginPage location check', () => {
  const place: Place = { lat: 1, lng: 2, accuracyM: 10 };
  let result: Place | LocationProblem;
  let login: jasmine.Spy;
  let reload: jasmine.Spy;

  function setup(): LoginPage {
    login = jasmine.createSpy('login').and.returnValue(of({}));
    reload = jasmine.createSpy('reload');
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { login } },
        { provide: DeviceLocationService, useValue: { reload, get: () => Promise.resolve(result), onPermissionChange: () => () => undefined, state: () => Promise.resolve('denied') } },
      ],
    });
    spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
    const page = TestBed.createComponent(LoginPage).componentInstance as unknown as Record<string, unknown>;
    page['username'] = 'u';
    page['password'] = 'p';
    return page as unknown as LoginPage;
  }

  it('does not send the password while location is blocked', async () => {
    result = 'denied';
    const page = setup() as unknown as { submit(): Promise<void>; locationProblem(): string | null; busy(): boolean };
    await page.submit();
    expect(login).not.toHaveBeenCalled();
    expect(page.locationProblem()).toBe('denied');
    expect(page.busy()).toBeFalse();
  });

  it('"Try again" after a block reloads the page instead of asking again', () => {
    result = 'denied';
    const page = setup() as unknown as { locationProblem: { set(v: string): void }; retryLocation(): void };
    page.locationProblem.set('denied');
    page.retryLocation();
    expect(reload).toHaveBeenCalled();
  });

  it('signs in once a location is given', async () => {
    result = place;
    const page = setup() as unknown as { submit(): Promise<void>; locationProblem(): string | null };
    await page.submit();
    expect(login).toHaveBeenCalledOnceWith('u', 'p');
    expect(page.locationProblem()).toBeNull();
  });

  it('demo accounts skip the location check', async () => {
    result = 'denied';
    const page = setup() as unknown as { submit(skip: boolean): Promise<void> };
    await page.submit(true);
    expect(login).toHaveBeenCalled();
  });
});

describe('locationHelp', () => {
  const win = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';
  const edge = win + ' Edg/120';
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17 Safari/605.1.15';
  it('names the browser and system and adds the system-level step', () => {
    expect(locationHelp(win)).toEqual(jasmine.objectContaining({ browser: 'Chrome', system: 'Windows' }));
    expect(locationHelp(win).systemSteps.some(s => s.includes('Location services'))).toBeTrue();
    expect(locationHelp(edge).browser).toBe('Edge');
    const m = locationHelp(mac);
    expect([m.browser, m.system]).toEqual(['Safari', 'macOS']);
    expect(m.systemSteps.some(s => s.includes('System Settings'))).toBeTrue();
    expect(m.siteSteps.some(s => s.includes('Settings ▸ Websites'))).toBeTrue();
  });
});
