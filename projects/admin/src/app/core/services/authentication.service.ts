import {
  inject,
  Injectable,
  PLATFORM_ID,
  signal
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { HttpClient, HttpContext, HttpErrorResponse } from '@angular/common/http';
import {
  defer,
  finalize,
  map,
  Observable,
  shareReplay,
  switchMap,
  tap,
  throwError
} from 'rxjs';

import { environment } from '../../../environments/environment';
import { LoginRequestDto } from '../../shared/data-transfer-objects/login-request.dto';
import { LoginResponseDto } from '../../shared/data-transfer-objects/login-response.dto';
import { CurrentUserDto } from '../../shared/data-transfer-objects/current-user.dto';

@Injectable({
  providedIn: 'root'
})
export class AuthenticationService {

  private http = inject(HttpClient);
  private platformId = inject(PLATFORM_ID);
  private refreshRequest$: Observable<string> | null = null;
  private sessionVersion = 0;

  currentUser = signal<CurrentUserDto | null>(null);

  login(
    request: LoginRequestDto
  ): Observable<CurrentUserDto> {

    return defer(() => {
      this.logout();
      const sessionVersion = this.sessionVersion;

      return this.http
        .post<LoginResponseDto>(
          `${environment.apiUrl}/authentication/login`,
          request
        )
        .pipe(
          tap(response => {
            this.requireCurrentSession(sessionVersion);
            this.storeTokens(response);
          }),
          switchMap(() => this.loadCurrentUser())
        );
    });
  }

  loadCurrentUser(context = new HttpContext()): Observable<CurrentUserDto> {
    const sessionVersion = this.sessionVersion;

    return this.http
      .get<CurrentUserDto>(
        `${environment.apiUrl}/authentication/me`,
        { context }
      )
      .pipe(
        tap(user => {
          this.requireCurrentSession(sessionVersion);
          this.currentUser.set(user);
        })
      );
  }

  logout(): void {
    this.sessionVersion++;
    this.refreshRequest$ = null;

    if (isPlatformBrowser(this.platformId)) {
      sessionStorage.removeItem('accessToken');
      sessionStorage.removeItem('refreshToken');
    }

    this.currentUser.set(null);
  }

  getSessionVersion(): number {
    return this.sessionVersion;
  }

  refreshAccessToken(): Observable<string> {
    if (this.refreshRequest$) {
      return this.refreshRequest$;
    }

    const refreshToken = isPlatformBrowser(this.platformId)
      ? sessionStorage.getItem('refreshToken')
      : null;

    if (!refreshToken) {
      return throwError(() => new HttpErrorResponse({ status: 401 }));
    }

    const sessionVersion = this.sessionVersion;
    const refreshRequest$ = this.http
      .post<LoginResponseDto>(
        `${environment.apiUrl}/authentication/refresh`,
        { refreshToken }
      )
      .pipe(
        map(response => {
          this.requireCurrentSession(sessionVersion);
          this.storeTokens(response);
          return response.accessToken;
        }),
        finalize(() => {
          if (this.refreshRequest$ === refreshRequest$) {
            this.refreshRequest$ = null;
          }
        }),
        shareReplay({ bufferSize: 1, refCount: false })
      );

    this.refreshRequest$ = refreshRequest$;
    return refreshRequest$;
  }

  getAccessToken(): string | null {
    if (!isPlatformBrowser(this.platformId)) {
      return null;
    }

    return sessionStorage.getItem('accessToken');
  }

  isAuthenticated(): boolean {
    return this.getAccessToken() !== null;
  }

  hasRole(role: string): boolean {
    return this.currentUser()
      ?.roles
      .includes(role) ?? false;
  }

  private storeTokens(
    response: LoginResponseDto
  ): void {

    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    sessionStorage.setItem(
      'accessToken',
      response.accessToken
    );

    sessionStorage.setItem(
      'refreshToken',
      response.refreshToken
    );
  }

  private requireCurrentSession(sessionVersion: number): void {
    if (sessionVersion !== this.sessionVersion) {
      throw new Error('A bejelentkezési munkamenet időközben megváltozott.');
    }
  }
}
