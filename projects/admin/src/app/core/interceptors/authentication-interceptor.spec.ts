import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { environment } from '../../../environments/environment';
import { AuthenticationService } from '../services/authentication.service';
import { authenticationInterceptor } from './authentication-interceptor';
import { httpInterceptor } from './http-interceptor';

describe('admin authentication requests', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let auth: AuthenticationService;
  let navigate: ReturnType<typeof vi.spyOn>;
  const api = environment.apiUrl;
  const tokens = { tokenType: 'Bearer', accessToken: 'new-access', refreshToken: 'new-refresh', expiresIn: 3600 };

  beforeEach(() => {
    sessionStorage.clear();
    sessionStorage.setItem('accessToken', 'old-access');
    sessionStorage.setItem('refreshToken', 'old-refresh');
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([httpInterceptor, authenticationInterceptor])),
        provideHttpClientTesting()
      ]
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthenticationService);
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  });

  afterEach(() => {
    backend.verify();
    sessionStorage.clear();
  });

  it('sends the access token to the API', () => {
    http.get('services/admin/orders').subscribe();
    const request = backend.expectOne(`${api}/services/admin/orders`);
    expect(request.request.headers.get('Authorization')).toBe('Bearer old-access');
    request.flush([]);
    backend.expectNone(`${api}/authentication/refresh`);
  });

  it('refreshes an expired token and retries the original POST once with its body intact', () => {
    const body = { summary: 'Egyedi kutatás', price: 25000 };
    const result = vi.fn();
    http.post('services/admin/orders', body).subscribe(result);
    backend.expectOne(`${api}/services/admin/orders`).flush(null, { status: 401, statusText: 'Unauthorized' });

    const refresh = backend.expectOne(`${api}/authentication/refresh`);
    expect(refresh.request.method).toBe('POST');
    expect(refresh.request.body).toEqual({ refreshToken: 'old-refresh' });
    expect(refresh.request.headers.has('Authorization')).toBe(false);
    refresh.flush(tokens);

    const retry = backend.expectOne(`${api}/services/admin/orders`);
    expect(retry.request.method).toBe('POST');
    expect(retry.request.body).toEqual(body);
    expect(retry.request.headers.get('Authorization')).toBe('Bearer new-access');
    retry.flush({ id: 12 });
    expect(result).toHaveBeenCalledWith({ id: 12 });
    expect(sessionStorage.getItem('accessToken')).toBe('new-access');
    expect(sessionStorage.getItem('refreshToken')).toBe('new-refresh');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('shares one refresh between parallel dashboard requests', () => {
    const paths = ['services/admin/orders', 'blogs/admin', 'services/admin'];
    for (const path of paths) http.get(path).subscribe();
    for (const path of paths) backend.expectOne(`${api}/${path}`).flush(null, { status: 401, statusText: 'Unauthorized' });

    backend.expectOne(`${api}/authentication/refresh`).flush(tokens);
    for (const path of paths) {
      const retry = backend.expectOne(`${api}/${path}`);
      expect(retry.request.headers.get('Authorization')).toBe('Bearer new-access');
      retry.flush([]);
    }
  });

  it('reuses the refreshed token when an older request reports 401 later', () => {
    http.get('first').subscribe();
    http.get('second').subscribe();
    const first = backend.expectOne(`${api}/first`);
    const second = backend.expectOne(`${api}/second`);
    first.flush(null, { status: 401, statusText: 'Unauthorized' });
    backend.expectOne(`${api}/authentication/refresh`).flush(tokens);
    backend.expectOne(`${api}/first`).flush({});

    second.flush(null, { status: 401, statusText: 'Unauthorized' });
    const retry = backend.expectOne(`${api}/second`);
    expect(retry.request.headers.get('Authorization')).toBe('Bearer new-access');
    retry.flush({});
    backend.expectNone(`${api}/authentication/refresh`);
  });

  it('clears an expired session and redirects once when a shared refresh is rejected', () => {
    auth.currentUser.set({ name: 'admin', roles: ['Admin'] });
    const errors = vi.fn();
    http.get('first').subscribe({ error: errors });
    http.get('second').subscribe({ error: errors });
    backend.expectOne(`${api}/first`).flush(null, { status: 401, statusText: 'Unauthorized' });
    backend.expectOne(`${api}/second`).flush(null, { status: 401, statusText: 'Unauthorized' });
    backend.expectOne(`${api}/authentication/refresh`).flush(null, { status: 401, statusText: 'Unauthorized' });

    expect(errors).toHaveBeenCalledTimes(2);
    expect(auth.currentUser()).toBeNull();
    expect(sessionStorage.getItem('accessToken')).toBeNull();
    expect(sessionStorage.getItem('refreshToken')).toBeNull();
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(['/bejelentkezes'], {
      queryParams: { reason: 'session-expired', returnUrl: '/admin' }, replaceUrl: true
    });
  });

  it('redirects when no refresh token is available', () => {
    sessionStorage.removeItem('refreshToken');
    http.get('protected').subscribe({ error: vi.fn() });
    backend.expectOne(`${api}/protected`).flush(null, { status: 401, statusText: 'Unauthorized' });
    backend.expectNone(`${api}/authentication/refresh`);
    expect(auth.isAuthenticated()).toBe(false);
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it.each([0, 503])('retains the session after a temporary refresh failure (%s) and allows another attempt', status => {
    http.get('protected').subscribe({ error: vi.fn() });
    backend.expectOne(`${api}/protected`).flush(null, { status: 401, statusText: 'Unauthorized' });
    const refresh = backend.expectOne(`${api}/authentication/refresh`);
    if (status === 0) refresh.error(new ProgressEvent('error'));
    else refresh.flush(null, { status, statusText: 'Service Unavailable' });
    expect(sessionStorage.getItem('accessToken')).toBe('old-access');
    expect(navigate).not.toHaveBeenCalled();

    http.get('protected').subscribe();
    backend.expectOne(`${api}/protected`).flush(null, { status: 401, statusText: 'Unauthorized' });
    backend.expectOne(`${api}/authentication/refresh`).flush(tokens);
    backend.expectOne(`${api}/protected`).flush({});
  });

  it('does not refresh or log out after a forbidden API response', () => {
    http.get('protected').subscribe({ error: vi.fn() });
    backend.expectOne(`${api}/protected`).flush(null, { status: 403, statusText: 'Forbidden' });
    backend.expectNone(`${api}/authentication/refresh`);
    expect(auth.isAuthenticated()).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('ends the session if the retried request is still unauthorized, without a refresh loop', () => {
    http.get('protected').subscribe({ error: vi.fn() });
    backend.expectOne(`${api}/protected`).flush(null, { status: 401, statusText: 'Unauthorized' });
    backend.expectOne(`${api}/authentication/refresh`).flush(tokens);
    backend.expectOne(`${api}/protected`).flush(null, { status: 401, statusText: 'Unauthorized' });
    backend.expectNone(`${api}/authentication/refresh`);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(auth.isAuthenticated()).toBe(false);
  });

  it('leaves invalid login credentials to the login form', () => {
    http.post(`${api}/authentication/login`, { userName: 'admin', password: 'wrong' }).subscribe({ error: vi.fn() });
    const login = backend.expectOne(`${api}/authentication/login`);
    expect(login.request.headers.has('Authorization')).toBe(false);
    login.flush(null, { status: 401, statusText: 'Unauthorized' });
    backend.expectNone(`${api}/authentication/refresh`);
    expect(navigate).not.toHaveBeenCalled();
  });

  it.each(['https://outside.example/data', `${api}.outside.example/data`])('never sends tokens or refreshes for %s', url => {
    http.get(url).subscribe({ error: vi.fn() });
    const request = backend.expectOne(url);
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush(null, { status: 401, statusText: 'Unauthorized' });
    backend.expectNone(`${api}/authentication/refresh`);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('does not restore tokens or retry a mutation after logout while refresh is pending', () => {
    const error = vi.fn();
    http.post('services/admin/orders', { price: 50000 }).subscribe({ error });
    backend.expectOne(`${api}/services/admin/orders`).flush(null, { status: 401, statusText: 'Unauthorized' });
    const refresh = backend.expectOne(`${api}/authentication/refresh`);
    auth.logout();
    refresh.flush(tokens);
    backend.expectNone(`${api}/services/admin/orders`);
    expect(error).toHaveBeenCalledOnce();
    expect(auth.isAuthenticated()).toBe(false);
    expect(sessionStorage.getItem('refreshToken')).toBeNull();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('does not discard a newer session when a previous session request finishes late', () => {
    http.get('old-request').subscribe({ error: vi.fn() });
    const pending = backend.expectOne(`${api}/old-request`);
    auth.logout();
    sessionStorage.setItem('accessToken', 'other-session-access');
    sessionStorage.setItem('refreshToken', 'other-session-refresh');
    pending.flush(null, { status: 401, statusText: 'Unauthorized' });
    expect(sessionStorage.getItem('accessToken')).toBe('other-session-access');
    backend.expectNone(`${api}/authentication/refresh`);
    expect(navigate).not.toHaveBeenCalled();
  });
});
