import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router, RouterOutlet } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { authGuard } from './auth.guard';
import { authenticationInterceptor } from '../interceptors/authentication-interceptor';
import { AuthenticationService } from '../services/authentication.service';
import { environment } from '../../../environments/environment';
import { routes } from '../../app.routes';

@Component({ template: '<router-outlet />', imports: [RouterOutlet] })
class TestLayout {}
@Component({ template: 'Admin content' })
class TestPage {}

describe('admin session navigation', () => {
  let backend: HttpTestingController;
  let harness: RouterTestingHarness;
  const meUrl = `${environment.apiUrl}/authentication/me`;
  const user = { name: 'admin', roles: ['Admin'] };

  beforeEach(async () => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authenticationInterceptor])),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'bejelentkezes', component: TestPage },
          {
            path: 'admin', component: TestLayout,
            canActivate: [authGuard],
            canActivateChild: [authGuard],
            children: [
              { path: 'orders', component: TestPage },
              { path: 'blog', component: TestPage }
            ]
          }
        ])
      ]
    });
    backend = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => {
    backend.verify();
    sessionStorage.clear();
  });

  async function enterAdmin() {
    sessionStorage.setItem('accessToken', 'old-access');
    sessionStorage.setItem('refreshToken', 'old-refresh');
    const navigation = harness.navigateByUrl('/admin/orders');
    (await vi.waitFor(() => backend.expectOne(meUrl))).flush(user);
    (await vi.waitFor(() => backend.expectOne(meUrl))).flush(user);
    await navigation;
  }

  it('protects the real admin child routes as well as the layout', () => {
    expect(routes.find(route => route.path === 'admin')?.canActivateChild).toContain(authGuard);
  });

  it('redirects an anonymous visitor to login with the requested page', async () => {
    await harness.navigateByUrl('/admin/orders');
    const router = TestBed.inject(Router);
    const url = router.parseUrl(router.url);
    expect(router.url).toMatch(/^\/bejelentkezes\?/);
    expect(url.queryParams['returnUrl']).toBe('/admin/orders');
    backend.expectNone(meUrl);
  });

  it('renews an expired session before switching admin pages even with a cached user', async () => {
    await enterAdmin();
    expect(TestBed.inject(AuthenticationService).currentUser()).toEqual(user);
    const navigation = harness.navigateByUrl('/admin/blog');
    (await vi.waitFor(() => backend.expectOne(meUrl))).flush(null, { status: 401, statusText: 'Unauthorized' });
    backend.expectOne(`${environment.apiUrl}/authentication/refresh`).flush({
      accessToken: 'new-access', refreshToken: 'new-refresh', expiresIn: 3600, tokenType: 'Bearer'
    });
    const retry = backend.expectOne(meUrl);
    expect(retry.request.headers.get('Authorization')).toBe('Bearer new-access');
    retry.flush(user);
    await navigation;
    expect(TestBed.inject(Router).url).toBe('/admin/blog');
    expect(harness.routeNativeElement?.textContent).toContain('Admin content');
  });

  it('returns to login with an expiry notice when both tokens have expired', async () => {
    await enterAdmin();
    const navigation = harness.navigateByUrl('/admin/blog');
    (await vi.waitFor(() => backend.expectOne(meUrl))).flush(null, { status: 401, statusText: 'Unauthorized' });
    backend.expectOne(`${environment.apiUrl}/authentication/refresh`).flush(null, { status: 401, statusText: 'Unauthorized' });
    await navigation;
    const router = TestBed.inject(Router);
    expect(router.url).toMatch(/^\/bejelentkezes\?/);
    expect(router.parseUrl(router.url).queryParams).toEqual({ returnUrl: '/admin/blog', reason: 'session-expired' });
    expect(TestBed.inject(AuthenticationService).currentUser()).toBeNull();
  });

  it('keeps the session during a temporary server outage', async () => {
    await enterAdmin();
    const navigation = harness.navigateByUrl('/admin/blog');
    (await vi.waitFor(() => backend.expectOne(meUrl))).flush(null, { status: 503, statusText: 'Service Unavailable' });
    await navigation;
    expect(sessionStorage.getItem('accessToken')).toBe('old-access');
    expect(TestBed.inject(Router).url).toBe('/admin/blog');
  });
});
