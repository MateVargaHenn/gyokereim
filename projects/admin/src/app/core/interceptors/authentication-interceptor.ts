import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, of, switchMap, throwError } from 'rxjs';

import { AuthenticationService } from '../../core/services/authentication.service';
import { SKIP_AUTH_REDIRECT } from '../auth/auth-context';
import { environment } from '../../../environments/environment';

export const authenticationInterceptor: HttpInterceptorFn = (
  request,
  next
) => {
  const apiUrl = environment.apiUrl.replace(/\/$/, '');
  const requestUrl = request.url.split(/[?#]/)[0].replace(/\/$/, '');

  if (
    !requestUrl.startsWith(`${apiUrl}/`) ||
    requestUrl === `${apiUrl}/authentication/login` ||
    requestUrl === `${apiUrl}/authentication/refresh`
  ) {
    return next(request);
  }

  const authenticationService =
    inject(AuthenticationService);
  const router = inject(Router);

  const accessToken =
    authenticationService.getAccessToken();

  if (!accessToken) {
    return next(request);
  }

  const sessionVersion = authenticationService.getSessionVersion();
  const withToken = (token: string) => request.clone({
    setHeaders: { Authorization: `Bearer ${token}` }
  });
  const expireSession = () => {
    if (authenticationService.getSessionVersion() !== sessionVersion) {
      return;
    }

    authenticationService.logout();

    if (!request.context.get(SKIP_AUTH_REDIRECT)) {
      void router.navigate(['/bejelentkezes'], {
        queryParams: {
          reason: 'session-expired',
          returnUrl: router.url.startsWith('/admin') ? router.url : '/admin'
        },
        replaceUrl: true
      });
    }
  };

  return next(withToken(accessToken)).pipe(
    catchError((error: unknown) => {
      if (
        !(error instanceof HttpErrorResponse) ||
        error.status !== 401 ||
        authenticationService.getSessionVersion() !== sessionVersion
      ) {
        return throwError(() => error);
      }

      // Another response may already have renewed this request's old token.
      const currentToken = authenticationService.getAccessToken();
      const token$ = currentToken && currentToken !== accessToken
        ? of(currentToken)
        : authenticationService.refreshAccessToken();

      return token$.pipe(
        catchError((refreshError: unknown) => {
          if (
            refreshError instanceof HttpErrorResponse &&
            (refreshError.status === 401 || refreshError.status === 403)
          ) {
            expireSession();
          }

          return throwError(() => refreshError);
        }),
        switchMap(token => next(withToken(token)).pipe(
          catchError((retryError: unknown) => {
            if (retryError instanceof HttpErrorResponse && retryError.status === 401) {
              expireSession();
            }

            return throwError(() => retryError);
          })
        ))
      );
    })
  );
};
