import { TestBed } from '@angular/core/testing';
import {
  HttpClient,
  HttpErrorResponse,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import { authInterceptor } from './auth-interceptor';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthStore } from './auth-store';
import { User } from './auth-api';
import { signal, Signal, WritableSignal } from '@angular/core';
import { provideRouter, Router } from '@angular/router';

describe('authInterceptor', () => {
  let store: AuthStore;
  let httpTesting: HttpTestingController;
  let httpClient: HttpClient;

  const user: User = { id: 1, email: 'a@gmail.com', username: 'alice' };
  const credentials = { email: 'a@gmail.com', password: 'secret' };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    store = TestBed.inject(AuthStore);
    httpTesting = TestBed.inject(HttpTestingController);
    httpClient = TestBed.inject(HttpClient);
  });

  it('should add Authorization header when there is a token', async () => {
    const done = store.login(credentials);
    httpTesting.expectOne('/api/auth/login').flush({ accessToken: 'token' });
    await new Promise((resolve) => setTimeout(resolve));
    const meReq = httpTesting.expectOne('/api/users/me');
    expect(meReq.request.headers.get('Authorization')).toBe('Bearer token');
    meReq.flush(user);
    await done;
  });

  it('should not add Authorization header when there is no token', () => {
    httpClient.get('/test').subscribe();
    const req = httpTesting.expectOne('/test');
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush({});
  });

  afterEach(() => {
    httpTesting.verify();
  });
});

describe('session end', () => {
  let isAuthenticated: WritableSignal<boolean>;
  let store: {
    accessToken: Signal<string | null>;
    isAuthenticated: WritableSignal<boolean>;
    clearSession: ReturnType<typeof vi.fn>;
  };
  let httpTesting: HttpTestingController;
  let httpClient: HttpClient;
  let navigate: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    isAuthenticated = signal(true);
    store = {
      accessToken: signal<string | null>('old'),
      isAuthenticated,
      clearSession: vi.fn(() => isAuthenticated.set(false)),
    };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthStore, useValue: store },
      ],
    });
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'url', 'get').mockReturnValue('/tasks');
    navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    httpTesting = TestBed.inject(HttpTestingController);
    httpClient = TestBed.inject(HttpClient);
  });

  it('should clear session and redirect to login on 401 AUTH_002', () => {
    let caught: unknown;
    httpClient.get('/api/tasks').subscribe({ error: (e) => (caught = e) });
    httpTesting
      .expectOne('/api/tasks')
      .flush({ code: 'AUTH_002' }, { status: 401, statusText: 'Unauthorized' });

    expect(caught).toBeInstanceOf(HttpErrorResponse);
    expect((caught as HttpErrorResponse).error.code).toBe('AUTH_002');
    expect(store.clearSession).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { reason: 'expired', returnUrl: '/tasks' },
    });
  });

  it('should clear session and redirect to login on 403 AUTH_007', () => {
    let caught: unknown;
    httpClient.get('/api/tasks').subscribe({ error: (e) => (caught = e) });
    httpTesting
      .expectOne('/api/tasks')
      .flush({ code: 'AUTH_007' }, { status: 403, statusText: 'Forbidden' });

    expect(caught).toBeInstanceOf(HttpErrorResponse);
    expect((caught as HttpErrorResponse).error.code).toBe('AUTH_007');
    expect(store.clearSession).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { reason: 'disabled', returnUrl: '/tasks' },
    });
  });

  it.each(['/api/auth/login', '/api/auth/refresh'])(
    'should not end the session on 401 AUTH_002 for %s',
    (url) => {
      let caught: unknown;
      httpClient.get(url).subscribe({ error: (e) => (caught = e) });
      httpTesting
        .expectOne(url)
        .flush({ code: 'AUTH_002' }, { status: 401, statusText: 'Unauthorized' });

      expect(caught).toBeInstanceOf(HttpErrorResponse);
      expect((caught as HttpErrorResponse).error.code).toBe('AUTH_002');
      expect(store.clearSession).not.toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
    },
  );

  it('should not end the session when not authenticated', () => {
    store.isAuthenticated.set(false);
    let caught: unknown;
    httpClient.get('/api/tasks').subscribe({ error: (e) => (caught = e) });
    httpTesting
      .expectOne('/api/tasks')
      .flush({ code: 'AUTH_002' }, { status: 401, statusText: 'Unauthorized' });

    expect(caught).toBeInstanceOf(HttpErrorResponse);
    expect((caught as HttpErrorResponse).error.code).toBe('AUTH_002');
    expect(store.clearSession).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('should end the session only once for concurrent failures', () => {
    httpClient.get('/api/a').subscribe({ error: () => {} });
    httpClient.get('/api/b').subscribe({ error: () => {} });
    httpTesting
      .expectOne('/api/a')
      .flush({ code: 'AUTH_002' }, { status: 401, statusText: 'Unauthorized' });
    httpTesting
      .expectOne('/api/b')
      .flush({ code: 'AUTH_002' }, { status: 401, statusText: 'Unauthorized' });

    expect(store.clearSession).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledOnce();
  });

  afterEach(() => {
    httpTesting.verify();
  });
});

describe('refresh', () => {
  let isAuthenticated: WritableSignal<boolean>;
  let store: {
    accessToken: Signal<string | null>;
    isAuthenticated: WritableSignal<boolean>;
    clearSession: ReturnType<typeof vi.fn>;
    refreshAccessToken: ReturnType<typeof vi.fn>;
  };
  let httpTesting: HttpTestingController;
  let httpClient: HttpClient;
  let navigate: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    isAuthenticated = signal(true);
    store = {
      accessToken: signal<string | null>('old'),
      isAuthenticated,
      clearSession: vi.fn(() => isAuthenticated.set(false)),
      refreshAccessToken: vi.fn(),
    };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthStore, useValue: store },
      ],
    });
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'url', 'get').mockReturnValue('/tasks');
    navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    httpTesting = TestBed.inject(HttpTestingController);
    httpClient = TestBed.inject(HttpClient);
  });

  it('should retry with the new token on 401 AUTH_003', async () => {
    let received: unknown;
    store.refreshAccessToken.mockResolvedValue('new');
    httpClient.get('/api/tasks').subscribe({ next: (d) => (received = d) });
    httpTesting
      .expectOne('/api/tasks')
      .flush({ code: 'AUTH_003' }, { status: 401, statusText: 'Unauthorized' });
    await new Promise((r) => setTimeout(r));
    const retry = httpTesting.expectOne('/api/tasks');

    expect(retry.request.headers.get('Authorization')).toBe('Bearer new');

    retry.flush({ id: 1 });
    expect(received).toEqual({ id: 1 });
  });

  it('should clear session on the second expired access token', async () => {
    store.refreshAccessToken.mockResolvedValue('new');
    httpClient.get('/api/tasks').subscribe({ error: () => {} });
    httpTesting
      .expectOne('/api/tasks')
      .flush({ code: 'AUTH_003' }, { status: 401, statusText: 'Unauthorized' });
    await new Promise((r) => setTimeout(r));
    httpTesting
      .expectOne('/api/tasks')
      .flush({ code: 'AUTH_003' }, { status: 401, statusText: 'Unauthorized' });

    expect(store.refreshAccessToken).toHaveBeenCalledOnce();
    expect(store.clearSession).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { reason: 'expired', returnUrl: '/tasks' },
    });
  });

  it('should clear session on expired refresh token', async () => {
    let caught: unknown;
    store.refreshAccessToken.mockRejectedValue(
      new HttpErrorResponse({
        status: 401,
        error: { code: 'AUTH_005' },
      }),
    );
    httpClient.get('/api/tasks').subscribe({ error: (e) => (caught = e) });
    httpTesting
      .expectOne('/api/tasks')
      .flush({ code: 'AUTH_003' }, { status: 401, statusText: 'Unauthorized' });
    await new Promise((r) => setTimeout(r));

    expect(store.clearSession).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { reason: 'expired', returnUrl: '/tasks' },
    });
    expect((caught as HttpErrorResponse).error.code).toBe('AUTH_003');
  });

  it('should retry logout with the new token', async () => {
    store.refreshAccessToken.mockResolvedValue('new');
    httpClient.post('/api/auth/logout', null).subscribe();
    httpTesting
      .expectOne('/api/auth/logout')
      .flush({ code: 'AUTH_003' }, { status: 401, statusText: 'Unauthorized' });
    await new Promise((r) => setTimeout(r));

    const retry = httpTesting.expectOne('/api/auth/logout');

    expect(retry.request.headers.get('Authorization')).toBe('Bearer new');
  });

  it('should clear session on disabled user', async () => {
    store.refreshAccessToken.mockRejectedValue(
      new HttpErrorResponse({
        status: 403,
        error: { code: 'AUTH_007' },
      }),
    );
    httpClient.get('/api/tasks').subscribe({ error: () => {} });
    httpTesting
      .expectOne('/api/tasks')
      .flush({ code: 'AUTH_003' }, { status: 401, statusText: 'Unauthorized' });
    await new Promise((r) => setTimeout(r));

    expect(store.clearSession).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { reason: 'disabled', returnUrl: '/tasks' },
    });
  });

  it('should keep the session when the retried request failed with 500', async () => {
    let caught: unknown;
    store.refreshAccessToken.mockResolvedValue('new');
    httpClient.get('/api/tasks').subscribe({
      error: (e) => {
        caught = e;
      },
    });
    httpTesting
      .expectOne('/api/tasks')
      .flush({ code: 'AUTH_003' }, { status: 401, statusText: 'Unauthorized' });
    await new Promise((r) => setTimeout(r));
    httpTesting
      .expectOne('/api/tasks')
      .flush(null, { status: 500, statusText: 'Internal Server Error' });

    expect(store.refreshAccessToken).toHaveBeenCalledOnce();
    expect(store.clearSession).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect((caught as HttpErrorResponse).status).toBe(500);
  });

  it.each(['/api/auth/login', '/api/auth/refresh', '/api/auth/register'])(
    'should not send the access token to %s',
    (url) => {
      httpClient.post(url, null).subscribe();
      const req = httpTesting.expectOne(url);

      expect(req.request.headers.has('Authorization')).toBe(false);
    },
  );

  afterEach(() => {
    httpTesting.verify();
  });
});
