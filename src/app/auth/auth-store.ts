import { computed, inject, Service, signal } from '@angular/core';
import { AuthApi, LoginRequest, User } from './auth-api';
import { firstValueFrom } from 'rxjs';

@Service()
export class AuthStore {
  private readonly authApi = inject(AuthApi);
  private readonly _accessToken = signal<string | null>(null);
  private readonly _currentUser = signal<User | null>(null);
  private refreshing: Promise<string> | null = null;

  readonly accessToken = this._accessToken.asReadonly();
  readonly currentUser = this._currentUser.asReadonly();
  readonly isAuthenticated = computed(() => this._currentUser() !== null);

  async login(credentials: LoginRequest): Promise<void> {
    try {
      const accessTokenResponse = await firstValueFrom(this.authApi.login(credentials));
      this._accessToken.set(accessTokenResponse.accessToken);
      const user = await firstValueFrom(this.authApi.me());
      this._currentUser.set(user);
    } catch (error) {
      this.clearSession();
      throw error;
    }
  }

  async restoreSession(): Promise<void> {
    try {
      await this.refreshAccessToken();
      const user = await firstValueFrom(this.authApi.me());
      this._currentUser.set(user);
    } catch {
      this.clearSession();
    }
  }

  async logout(): Promise<void> {
    await this.refreshing?.catch(() => {});
    try {
      await firstValueFrom(this.authApi.logout());
    } catch {
      // Local logout must succeed even when the server call fails.
    } finally {
      this.clearSession();
    }
  }

  clearSession(): void {
    this._accessToken.set(null);
    this._currentUser.set(null);
  }

  refreshAccessToken(): Promise<string> {
    return (this.refreshing ??= this.refreshAccessTokenInternal());
  }

  private async refreshAccessTokenInternal(): Promise<string> {
    try {
      const accessTokenResponse = await firstValueFrom(this.authApi.refresh());
      this._accessToken.set(accessTokenResponse.accessToken);
      return accessTokenResponse.accessToken;
    } finally {
      this.refreshing = null;
    }
  }
}
