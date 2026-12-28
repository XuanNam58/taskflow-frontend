import { TestBed } from '@angular/core/testing';
import { AuthApi, User } from './auth-api';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

describe('AuthApi', () => {
  let service: AuthApi;
  let httpTesting: HttpTestingController;

  const user: User = { id: 1, email: 'a@gmail.com', username: 'alice' };
  const request = { email: 'a@gmail.com', username: 'a-testing', password: 'secret' };
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClientTesting()],
    });
    service = TestBed.inject(AuthApi);
    httpTesting = TestBed.inject(HttpTestingController);
  });

  it('should register successfully with valid request body', () => {
    let received: unknown;
    service.register(request).subscribe({ next: (d) => (received = d) });
    const req = httpTesting.expectOne('/api/auth/register');
    expect(req.request.body).toEqual(request);
    expect(req.request.method).toBe('POST');

    req.flush(user);
    expect(received).toEqual(user);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
