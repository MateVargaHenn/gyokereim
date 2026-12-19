import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { Login } from './login';
import { authenticationInterceptor } from '../../core/interceptors/authentication-interceptor';
import { AuthenticationService } from '../../core/services/authentication.service';
import { environment } from '../../../environments/environment';

describe('Login', () => {
  let fixture: ComponentFixture<Login>;
  let backend: HttpTestingController;
  const route = { snapshot: { queryParamMap: convertToParamMap({}) } };

  beforeEach(() => {
    sessionStorage.clear();
    route.snapshot.queryParamMap = convertToParamMap({});
    TestBed.configureTestingModule({
      imports: [Login],
      providers: [
        provideHttpClient(withInterceptors([authenticationInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: route }
      ]
    });
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    backend.verify();
    sessionStorage.clear();
  });

  function render() {
    fixture = TestBed.createComponent(Login);
    fixture.detectChanges();
  }

  function submit() {
    for (const [id, value] of [['userName', 'admin'], ['password', 'TestPassword123']]) {
      const input: HTMLInputElement = fixture.nativeElement.querySelector(`#${id}`);
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    fixture.detectChanges();
  }

  it('explains why the user needs to sign in again after session expiry', () => {
    route.snapshot.queryParamMap = convertToParamMap({ reason: 'session-expired' });
    render();
    expect(fixture.nativeElement.querySelector('[role="status"]').textContent).toContain('A munkameneted lejárt');
  });

  it('does not show an expiry notice on an ordinary login', () => {
    render();
    expect(fixture.nativeElement.querySelector('[role="status"]')).toBeNull();
  });

  it.each([
    ['/admin/megrendelesek/12', '/admin/megrendelesek/12'],
    ['/admin/blog?oldal=2', '/admin/blog?oldal=2'],
    ['https://outside.example', '/admin'],
    ['//outside.example', '/admin'],
    ['/administrator', '/admin']
  ])('returns safely to %s after signing in', (returnUrl, expected) => {
    route.snapshot.queryParamMap = convertToParamMap({ returnUrl });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    render();
    submit();
    backend.expectOne(`${environment.apiUrl}/authentication/login`).flush({
      accessToken: 'access', refreshToken: 'refresh', expiresIn: 3600, tokenType: 'Bearer'
    });
    backend.expectOne(`${environment.apiUrl}/authentication/me`).flush({ name: 'admin', roles: ['Admin'] });
    expect(navigate).toHaveBeenCalledWith(expected);
    expect(TestBed.inject(AuthenticationService).currentUser()?.name).toBe('admin');
  });

  it('shows invalid credentials without attempting a token refresh or redirect', () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    render();
    submit();
    backend.expectOne(`${environment.apiUrl}/authentication/login`).flush(null, { status: 401, statusText: 'Unauthorized' });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Hibás felhasználónév vagy jelszó.');
    backend.expectNone(`${environment.apiUrl}/authentication/refresh`);
    expect(navigate).not.toHaveBeenCalled();
  });
});
