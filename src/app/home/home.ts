import { Component, inject } from '@angular/core';
import { AuthStore } from '../auth/auth-store';
import { Router, RouterLink } from '@angular/router';

@Component({
  imports: [RouterLink],
  selector: 'app-home',
  styleUrl: './home.scss',
  templateUrl: './home.html',
})
export class Home {
  protected readonly authStore = inject(AuthStore);
  private readonly router = inject(Router);

  protected async logout(): Promise<void> {
    await this.authStore.logout();
    this.router.navigate(['/login']);
  }
}
