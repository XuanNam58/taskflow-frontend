import { TestBed } from '@angular/core/testing';
import { AuthStore } from './auth-store';
import { AccessTokenResponse, AuthApi, User } from './auth-api';
import { of, Subject, throwError } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';

describe('AuthStore', () => {
  let store: AuthStore;
  let authApi: {
    login: ReturnType<typeof vi.fn>;
    refresh: ReturnType<typeof vi.fn>;
    me: ReturnType<typeof vi.fn>;
    logout: ReturnType<typeof vi.fn>;
  };

  const user: User = { id: 1, email: 'a@gmail.com', username: 'alice' };
  const credentials = { email: 'a@gmail.com', password: 'secret' };

  beforeEach(() => {
    authApi = {
      login: vi.fn(),
      refresh: vi.fn(),
      me: vi.fn(),
      logout: vi.fn(),
    };
    TestBed.configureTestingModule({
      providers: [{ provide: AuthApi, useValue: authApi }],
    });
    store = TestBed.inject(AuthStore);
  });

  it('should set token and user after a successful login', async () => {
    authApi.login.mockReturnValue(of({ accessToken: 'token' }));
    authApi.me.mockReturnValue(of(user));
    await store.login(credentials);
    expect(store.currentUser()).toEqual(user);
    expect(store.accessToken()).toBe('token');
    expect(store.isAuthenticated()).toBe(true);
  });

  it('should clear the token and rethrow when me() fails', async () => {
    authApi.login.mockReturnValue(of({ accessToken: 'token' }));
    authApi.me.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 401 })));
    await expect(store.login(credentials)).rejects.toBeInstanceOf(HttpErrorResponse);
    expect(store.accessToken()).toBe(null);
    expect(store.isAuthenticated()).toBe(false);
  });

  it('should set token and user after a successful refresh', async () => {
    authApi.refresh.mockReturnValue(of({ accessToken: 'token' }));
    authApi.me.mockReturnValue(of(user));
    await store.restoreSession();
    expect(store.currentUser()).toEqual(user);
    expect(store.accessToken()).toBe('token');
    expect(store.isAuthenticated()).toBe(true);
  });

  it('should not throw and stay logged out when refrsh fails', async () => {
    authApi.refresh.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 401 })));
    await expect(store.restoreSession()).resolves.toBeUndefined();
    expect(store.isAuthenticated()).toBe(false);
    expect(authApi.me).not.toHaveBeenCalled();
  });

  it('should clear the token when me() fails after a successful refresh', async () => {
    authApi.refresh.mockReturnValue(of({ accessToken: 'token' }));
    authApi.me.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 401 })));
    await store.restoreSession();
    expect(store.currentUser()).toBe(null);
    expect(store.accessToken()).toBe(null);
    expect(store.isAuthenticated()).toBe(false);
  });

  it('should clear the access token and user on logout', async () => {
    authApi.login.mockReturnValue(of({ accessToken: 'token' }));
    authApi.me.mockReturnValue(of(user));
    await store.login(credentials);

    authApi.logout.mockReturnValue(of(undefined));
    await store.logout();
    expect(authApi.logout).toHaveBeenCalledOnce();
    expect(store.currentUser()).toBe(null);
    expect(store.accessToken()).toBe(null);
  });

  it('should clear the access token and user on logout even if logout fails', async () => {
    authApi.login.mockReturnValue(of({ accessToken: 'token' }));
    authApi.me.mockReturnValue(of(user));
    await store.login(credentials);

    authApi.logout.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 0 })));
    await expect(store.logout()).resolves.toBeUndefined();
    expect(store.currentUser()).toBe(null);
    expect(store.accessToken()).toBe(null);
  });

  it('should refresh once when multiple refresh calls are made concurrently', async () => {
    const pending = new Subject<AccessTokenResponse>();
    authApi.refresh.mockReturnValue(pending);

    const p1 = store.refreshAccessToken();
    const p2 = store.refreshAccessToken();

    pending.next({ accessToken: 'new' });
    pending.complete();

    expect(authApi.refresh).toHaveBeenCalledOnce();
    expect(await p1).toBe('new');
    expect(await p2).toBe('new');
    expect(p1).toBe(p2);
    expect(store.accessToken()).toBe('new');
  });

  it('should not clear state after a failed refresh', async () => {
    authApi.login.mockReturnValue(of({ accessToken: 'token' }));
    authApi.me.mockReturnValue(of(user));
    const error = new HttpErrorResponse({ status: 401, error: { code: 'AUTH_005' } });
    authApi.refresh.mockReturnValue(throwError(() => error));

    await store.login(credentials);

    await expect(store.refreshAccessToken()).rejects.toBe(error);
    expect(store.currentUser()).toEqual(user);
  });

  it('should wait for the refresh to complete before logging out', async () => {
    const pending = new Subject<AccessTokenResponse>();
    authApi.logout.mockReturnValue(of(undefined));
    authApi.refresh.mockReturnValue(pending);
    const refresh = store.refreshAccessToken();

    const out = store.logout();
    await Promise.resolve();

    expect(authApi.logout).not.toHaveBeenCalled();

    pending.next({ accessToken: 'new' });
    pending.complete();

    await refresh;
    await out;
    expect(authApi.logout).toHaveBeenCalledOnce();
    expect(store.accessToken()).toBe(null);
  });
});
