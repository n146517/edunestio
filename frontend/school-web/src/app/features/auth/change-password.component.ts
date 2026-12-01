import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { AuthStore } from '../../core/auth/auth.store';
import { NotificationService } from '../../core/services/notification.service';

/**
 * Shown right after sign-in when the password was set by an admin (a new staff member's temporary password),
 * and reachable any time to choose a new one. Nothing else opens until it is done.
 */
@Component({
  selector: 'app-change-password',
  imports: [FormsModule],
  template: `
    <main class="cp">
      <form class="cp__card" (ngSubmit)="submit()">
        <h1>{{ store.mustChangePassword() ? 'Choose your own password' : 'Change password' }}</h1>
        @if (store.mustChangePassword()) {
          <p class="cp__note">Your account was created with a temporary password. Please set a new one to continue.</p>
        }
        <label>Current (temporary) password
          <input type="password" name="cur" [(ngModel)]="current" autocomplete="current-password" required />
        </label>
        <label>New password
          <input type="password" name="new" [(ngModel)]="next" autocomplete="new-password" minlength="8" required />
          <small [class.bad]="next && !strong()">At least 8 characters with letters and numbers.</small>
        </label>
        <label>Confirm new password
          <input type="password" name="cf" [(ngModel)]="confirm" autocomplete="new-password" required />
          @if (confirm && confirm !== next) { <small class="bad">Passwords do not match.</small> }
        </label>
        <div class="cp__actions">
          <button type="submit" class="btn btn--primary" [disabled]="busy() || !ok()">Save password</button>
          @if (!store.mustChangePassword()) { <button type="button" class="btn" (click)="cancel()">Cancel</button> }
          @else { <button type="button" class="btn" (click)="signOut()">Sign out</button> }
        </div>
      </form>
    </main>
  `,
  styles: `
    .cp { min-height: 100vh; display: grid; place-items: center; background: #f1f5f9; padding: 1rem; }
    .cp__card { background: #fff; border-radius: 20px; padding: 2rem; width: 100%; max-width: 420px; display: grid; gap: .9rem; box-shadow: 0 20px 50px rgba(2,6,23,.12); }
    h1 { margin: 0; font-size: 1.35rem; }
    label { display: grid; gap: .3rem; font-weight: 600; font-size: .86rem; }
    small { color: #667085; font-weight: 400; } small.bad { color: #b42318; }
    .cp__note { margin: 0; background: #fffaeb; border: 1px solid #fedf89; color: #b54708; border-radius: 12px; padding: .6rem .8rem; font-size: .86rem; }
    .cp__actions { display: flex; gap: .6rem; }
  `
})
export class ChangePasswordComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly notify = inject(NotificationService);
  protected readonly store = inject(AuthStore);
  protected readonly busy = signal(false);
  protected current = '';
  protected next = '';
  protected confirm = '';

  protected strong(): boolean { return this.next.length >= 8 && /[A-Za-z]/.test(this.next) && /\d/.test(this.next); }
  protected ok(): boolean { return !!this.current && this.strong() && this.next === this.confirm && this.next !== this.current; }

  protected submit(): void {
    if (!this.ok() || this.busy()) return;
    this.busy.set(true);
    this.auth.changePassword(this.current, this.next).subscribe({
      next: () => {
        this.busy.set(false);
        this.store.markPasswordChanged();
        this.notify.success('Password changed.');
        void this.router.navigateByUrl('/');
      },
      error: () => this.busy.set(false)
    });
  }
  protected cancel(): void { void this.router.navigateByUrl('/'); }
  protected signOut(): void { this.auth.logout(); void this.router.navigate(['/login']); }
}