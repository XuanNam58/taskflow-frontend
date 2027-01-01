import { Component, inject, signal } from '@angular/core';
import { AuthApi, RegisterRequest } from '../auth-api';
import {
  email,
  form,
  FormField,
  FormRoot,
  maxLength,
  minLength,
  pattern,
  required,
  validate,
} from '@angular/forms/signals';
import { firstValueFrom } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, RouterLink } from '@angular/router';

@Component({
  imports: [FormField, FormRoot, RouterLink],
  selector: 'app-register',
  templateUrl: './register.html',
})
export class Register {
  private readonly authApi = inject(AuthApi);
  private readonly router = inject(Router);

  registerModel = signal<RegisterRequest>({
    email: '',
    username: '',
    password: '',
  });

  registerForm = form(
    this.registerModel,
    (path) => {
      const utf8encoder = new TextEncoder();

      required(path.email, { message: 'Email is required' });
      email(path.email, { message: 'Email is invalid' });

      required(path.username, { message: 'Username is required' });
      pattern(path.username, /\S/, { message: 'Username is required' });
      minLength(path.username, 3, { message: 'Username must be at least 3 characters' });
      maxLength(path.username, 100, { message: 'Username must be at most 100 characters' });

      required(path.password, { message: 'Password is required' });
      pattern(path.password, /\S/, { message: 'Password is required' });
      minLength(path.password, 8, { message: 'Password must be at least 8 characters' });

      validate(path.password, (ctx) => {
        if (utf8encoder.encode(ctx.value()).length > 72) {
          return { kind: 'maxBytes', message: 'Password is too long' };
        }
        return undefined;
      });
    },
    {
      submission: {
        action: async (field) => {
          try {
            await firstValueFrom(this.authApi.register(field().value()));
          } catch (err) {
            if (err instanceof HttpErrorResponse && err.error?.code === 'USER_001') {
              return {
                kind: 'server',
                message: 'Email already exists',
                fieldTree: field.email,
              };
            } else if (err instanceof HttpErrorResponse && err.error?.code === 'USER_002') {
              return {
                kind: 'server',
                message: 'Username already exists',
                fieldTree: field.username,
              };
            }
            console.error(err);
            return {
              kind: 'server',
              message: 'Unknown error',
            };
          }
          await this.router.navigate(['/login'], { queryParams: { reason: 'registered' } });
          return;
        },
      },
    },
  );
}
