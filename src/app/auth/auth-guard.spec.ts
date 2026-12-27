import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  CanActivateFn,
  provideRouter,
  Router,
  RouterStateSnapshot,
  UrlTree,
} from '@angular/router';
import { authGuard } from './auth-guard';
import { signal, WritableSignal } from '@angular/core';
import { AuthStore } from './auth-store';

describe('authGuard', () => {
  let authStore: {
    isAuthenticated: WritableSignal<boolean>;
  };
  const route = {} as ActivatedRouteSnapshot;
  const state = { url: '/tasks' } as RouterStateSnapshot;

  const executeGuard: CanActivateFn = (route, state) =>
    TestBed.runInInjectionContext(() => authGuard(route, state));

  beforeEach(() => {
    authStore = { isAuthenticated: signal(false) };
    TestBed.configureTestingModule({
      providers: [{ provide: AuthStore, useValue: authStore }, provideRouter([])],
    });
  });

  it('should allow navigation when user is authenticated', () => {
    authStore.isAuthenticated.set(true);
    const result = executeGuard(route, state);
    expect(result).toBe(true);
  });

  it('should redirect to login when user is not authenticated', () => {
    const result = executeGuard(route, state);
    expect(result).toBeInstanceOf(UrlTree);
    expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toEqual(
      '/login?returnUrl=%2Ftasks',
    );
  });
});
