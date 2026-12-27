import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { AuthStore } from './auth-store';
import { inject } from '@angular/core';
import { catchError, from, switchMap, throwError } from 'rxjs';
import { Router } from '@angular/router';

const codeOf = (err: unknown): string | undefined =>
  err instanceof HttpErrorResponse ? err.error?.code : undefined;

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const store = inject(AuthStore);
  const router = inject(Router);
  const token = store.accessToken();
  const endSession = (code: string | undefined): void => {
    if (store.isAuthenticated() && !req.url.startsWith('/api/auth/')) {
      store.clearSession();
      router.navigate(['/login'], {
        queryParams: {
          reason: code === 'AUTH_007' ? 'disabled' : 'expired',
          returnUrl: router.url,
        },
      });
    }
  };
  const authReq = token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;

  return next(authReq).pipe(
    catchError((err) => {
      const code = codeOf(err);

      if (code === 'AUTH_003' && req.url !== '/api/auth/login' && req.url !== '/api/auth/refresh') {
        return from(store.refreshAccessToken()).pipe(
          catchError((refreshErr) => {
            endSession(codeOf(refreshErr));
            return throwError(() => err);
          }),
          switchMap((newToken) =>
            next(req.clone({ setHeaders: { Authorization: `Bearer ${newToken}` } })).pipe(
              catchError((retryErr) => {
                if (retryErr.status === 401 || codeOf(retryErr) === 'AUTH_007') {
                  endSession(codeOf(retryErr));
                }
                return throwError(() => retryErr);
              }),
            ),
          ),
        );
      }

      if (code === 'AUTH_002' || code === 'AUTH_007') {
        endSession(code);
      }
      return throwError(() => err);
    }),
  );
};
