import { inject } from '@angular/core';
import { HttpContext, HttpErrorResponse } from '@angular/common/http';
import {
  CanActivateFn,
  Router
} from '@angular/router';
import {
  catchError,
  map,
  of
} from 'rxjs';

import { AuthenticationService } from '../../core/services/authentication.service';
import { SKIP_AUTH_REDIRECT } from './auth-context';

export const authGuard: CanActivateFn = (_route, state) => {

  const authenticationService =
    inject(AuthenticationService);

  const router = inject(Router);
  const loginUrl = (expired = false) => router.createUrlTree(['/bejelentkezes'], {
    queryParams: {
      returnUrl: state.url,
      ...(expired ? { reason: 'session-expired' } : {})
    }
  });

  if (!authenticationService.isAuthenticated()) {
    return loginUrl();
  }

  const sessionVersion = authenticationService.getSessionVersion();

  return authenticationService
    .loadCurrentUser(new HttpContext().set(SKIP_AUTH_REDIRECT, true))
    .pipe(
      map(() => true),

      catchError((error: unknown) => {
        if (authenticationService.getSessionVersion() !== sessionVersion) {
          return of(authenticationService.isAuthenticated() ? false : loginUrl(
            error instanceof HttpErrorResponse && (error.status === 401 || error.status === 403)
          ));
        }

        if (error instanceof HttpErrorResponse && (error.status === 401 || error.status === 403)) {
          authenticationService.logout();
          return of(loginUrl(true));
        }

        // A temporary network/server error must not discard a valid session.
        return of(true);
      })
    );
};
