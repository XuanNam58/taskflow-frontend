import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Register } from './register';
import { provideRouter, Router } from '@angular/router';
import { AuthApi, User } from '../auth-api';
import { of, throwError } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';

const valid = { email: 'a@gmail.com', username: 'alice', password: 'password123' };
describe('Register', () => {
  let component: Register;
  let fixture: ComponentFixture<Register>;
  let authApi: { register: ReturnType<typeof vi.fn> };
  let navigate: ReturnType<typeof vi.spyOn>;

  const user: User = { id: 1, email: 'a@gmail.com', username: 'alice' };

  beforeEach(async () => {
    authApi = { register: vi.fn().mockReturnValue(of(user)) };
    await TestBed.configureTestingModule({
      imports: [Register],
      providers: [{ provide: AuthApi, useValue: authApi }, provideRouter([])],
    }).compileComponents();

    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture = TestBed.createComponent(Register);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should not call register when the form is empty', async () => {
    const form: HTMLFormElement = fixture.nativeElement.querySelector('form');

    form.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(authApi.register).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelectorAll('[role="alert"]').length).toBe(3);
  });

  it.each([
    ['email', 'abc', 'Email is invalid'],
    ['username', 'ab', 'Username must be at least 3 characters'],
    ['username', 'a'.repeat(101), 'Username must be at most 100 characters'],
    ['username', '   ', 'Username is required'],
    ['password', '1234567', 'Password must be at least 8 characters'],
    ['password', ' '.repeat(8), 'Password is required'],
    ['password', 'a'.repeat(73), 'Password is too long'],
    ['password', 'ế'.repeat(25), 'Password is too long'],
  ])('should reject %s "%s" with "%s"', async (field, value, message) => {
    component.registerModel.set({ ...valid, [field]: value });
    const form: HTMLFormElement = fixture.nativeElement.querySelector('form');
    form.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(authApi.register).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelectorAll('[role="alert"]').length).toBe(1);
    expect(fixture.nativeElement.querySelector(`#${field}-error`).textContent).toContain(message);
  });

  it.each([
    ['USER_001', 'email', 'Email already exists'],
    ['USER_002', 'username', 'Username already exists'],
  ])('should reject server error %s on %s with "%s"', async (code, field, message) => {
    authApi.register.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 409, error: { code: code } })),
    );
    component.registerModel.set(valid);
    const form: HTMLFormElement = fixture.nativeElement.querySelector('form');
    form.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector(`#${field}-error`).textContent).toContain(message);
    expect(fixture.nativeElement.querySelectorAll('[role="alert"]').length).toBe(1);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('should register successfully and navigate to /login', async () => {
    const model = { email: 'a@gmail.com', username: 'abc', password: 'a'.repeat(72) };
    component.registerModel.set(model);
    const form: HTMLFormElement = fixture.nativeElement.querySelector('form');
    form.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(authApi.register).toHaveBeenCalledWith(model);
    expect(navigate).toHaveBeenCalledWith(['/login'], { queryParams: { reason: 'registered' } });
  });

  it('should show generic error message on unknown server error', async () => {
    authApi.register.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 500, error: { code: 'COMMON_001' } })),
    );
    component.registerModel.set(valid);
    const form: HTMLFormElement = fixture.nativeElement.querySelector('form');
    form.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain(
      'Unknown error',
    );
    expect(fixture.nativeElement.querySelectorAll('[role="alert"]').length).toBe(1);
    expect(navigate).not.toHaveBeenCalled();
  });
});
