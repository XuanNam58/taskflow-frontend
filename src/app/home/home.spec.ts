import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Home } from './home';
import { provideRouter, Router } from '@angular/router';
import { signal, Signal } from '@angular/core';
import { User } from '../auth/auth-api';
import { AuthStore } from '../auth/auth-store';

describe('Home', () => {
  let fixture: ComponentFixture<Home>;
  let authStore: {
    currentUser: Signal<User | null>;
    logout: ReturnType<typeof vi.fn>;
  };
  let navigate: ReturnType<typeof vi.spyOn>;
  const user: User = { id: 1, email: 'a@gmail.com', username: 'alice' };

  beforeEach(async () => {
    authStore = { currentUser: signal(user), logout: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [Home],
      providers: [{ provide: AuthStore, useValue: authStore }, provideRouter([])],
    }).compileComponents();

    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture = TestBed.createComponent(Home);
    await fixture.whenStable();
  });

  it('should logout and navigate to /login when user click logout', async () => {
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('button');

    authStore.logout.mockResolvedValue(undefined);

    button.click();
    await fixture.whenStable();

    expect(authStore.logout).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith(['/login']);
  });

  it('should navigate only after logout completes', async () => {
    let resolveLogout!: () => void;
    const pending = new Promise<void>((resolve) => resolveLogout = resolve);
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('button');

    authStore.logout.mockReturnValue(pending);

    button.click();
    await fixture.whenStable();

    expect(navigate).not.toHaveBeenCalled();
    resolveLogout();
    await fixture.whenStable();
    expect(navigate).toHaveBeenCalledWith(['/login']);
  });
});
