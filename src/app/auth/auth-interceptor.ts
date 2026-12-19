import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { AuthStore } from './auth-store';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { Router } from '@angular/router';

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const store = inject(AuthStore);
  const router = inject(Router);
  const token = store.accessToken();
  const authReq = token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;
  return next(authReq).pipe(
    catchError((err) => {
      const code = err instanceof HttpErrorResponse ? err.error?.code : undefined;
      const endsSession = code === 'AUTH_002' || code === 'AUTH_007';
      if (endsSession && store.isAuthenticated() && !req.url.startsWith('/api/auth/')) {
        store.clearSession();
        router.navigate(['/login'], {
          queryParams: {
            reason: code === 'AUTH_007' ? 'disabled' : 'expired',
            returnUrl: router.url,
          },
        });
      }
      return throwError(() => err);
    }),
  );
};
