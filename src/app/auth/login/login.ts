import { Component, computed, inject, input, signal } from '@angular/core';
import { email, form, required, FormField, FormRoot } from '@angular/forms/signals';
import { LoginRequest } from '../auth-api';
import { HttpErrorResponse } from '@angular/common/http';
import { AuthStore } from '../auth-store';
import { Router, RouterLink } from '@angular/router';

@Component({
  imports: [FormField, FormRoot, RouterLink],
  selector: 'app-login',
  templateUrl: './login.html',
})
export class Login {
  private readonly authStore = inject(AuthStore);
  private readonly router = inject(Router);
  readonly returnUrl = input<string>();
  readonly reason = input<string>();
  protected readonly reasonMessage = computed(() => {
    switch (this.reason()) {
      case 'expired':
        return 'Your session has expired. Please log in again.';
      case 'disabled':
        return 'Your account has been disabled.';
      case 'registered':
        return 'Account created. Please log in.';
      default:
        return undefined;
    }
  });

  loginModel = signal<LoginRequest>({
    email: '',
    password: '',
  });

  loginForm = form(
    this.loginModel,
    (path) => {
      required(path.email, { message: 'Email is required' });
      email(path.email, { message: 'Email is invalid' });
      required(path.password, { message: 'Password is required' });
    },
    {
      submission: {
        action: async (field) => {
          try {
            await this.authStore.login(field().value());
            const url = this.returnUrl();
            await this.router.navigateByUrl(isSafe(url) ? url : '/');
            return;
          } catch (err) {
            if (err instanceof HttpErrorResponse && err.error?.code === 'AUTH_001') {
              return {
                kind: 'server',
                message: 'Invalid email or password',
              };
            }
            console.error(err);
            return {
              kind: 'server',
              message: 'Unknown error',
            };
          }
        },
      },
    },
  );
}

function isSafe(url: string | undefined): url is string {
  return (
    url !== undefined &&
    url.startsWith('/') &&
    !url.startsWith('//') &&
    !url.startsWith('/\\') &&
    !url.startsWith('/login')
  );
}
