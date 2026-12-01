import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { AuthStore } from '../../core/auth/auth.store';
import { environment } from '../../../environments/environment';

/** Sign-in page for the platform owner. Uses the same look as the school sign-in (shared stylesheet). */
@Component({
  selector: 'app-owner-login',
  imports: [FormsModule],
  styleUrl: '../auth/login.component.scss',
  template: `
    <div class="lg">
      <aside class="lg__brand" aria-hidden="true">
        <div class="lg__brandtop">
          <img src="logo-mark.svg" alt="" width="40" height="40" />
          <span>EduNestIO</span>
        </div>
        <div class="lg__pitch">
          <span class="lg__eyebrow">Owner portal</span>
          <h2>Every school, plan and<br />payment in one place.</h2>
          <p>Create subscription plans, onboard schools, track who has paid and control access, all from your own portal.</p>
          <ul class="lg__features">
            <li><span>🏷️</span><div><b>Flexible plans</b><small>Monthly, yearly, fixed or per student</small></div></li>
            <li><span>💳</span><div><b>Payments &amp; receipts</b><small>Online and offline, with WhatsApp details</small></div></li>
            <li><span>⏳</span><div><b>Overdue alerts</b><small>Know who is late, expiring or expired</small></div></li>
            <li><span>🔒</span><div><b>Access control</b><small>Enable or disable a school's logins</small></div></li>
          </ul>
        </div>
        <div class="lg__stats">
          <div><b>Monthly</b><small>or yearly billing</small></div>
          <div><b>Per student</b><small>or fixed pricing</small></div>
          <div><b>Free days</b><small>grace and trial control</small></div>
        </div>
        <i class="lg__orb lg__orb--1"></i><i class="lg__orb lg__orb--2"></i><i class="lg__grid"></i>
      </aside>

      <main class="lg__main">
        <form class="lg__card" (ngSubmit)="submit()" novalidate>
          <div class="lg__mobilebrand"><img src="logo-mark.svg" alt="" width="34" height="34" /><span>EduNestIO</span></div>
          <h1>Platform owner sign in</h1>
          <p class="lg__sub">Sign in to manage schools, plans and payments.</p>
          <label class="fld">
            <span class="fld__label">Username</span>
            <span class="fld__box" [class.fld__box--bad]="bad('u')">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z"/></svg>
              <input type="text" name="u" [(ngModel)]="username" autocomplete="username" placeholder="Owner username" maxlength="150" />
            </span>
            @if (bad('u')) { <span class="fld__err">Username is required.</span> }
          </label>
          <label class="fld">
            <span class="fld__label">Password</span>
            <span class="fld__box" [class.fld__box--bad]="bad('p')">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z"/></svg>
              <input [type]="showPwd() ? 'text' : 'password'" name="p" [(ngModel)]="password" autocomplete="current-password" placeholder="Your password" maxlength="200" />
              <button type="button" class="fld__eye" (click)="showPwd.set(!showPwd())" [attr.aria-label]="showPwd() ? 'Hide password' : 'Show password'">{{ showPwd() ? 'Hide' : 'Show' }}</button>
            </span>
            @if (bad('p')) { <span class="fld__err">Password is required.</span> }
          </label>
          @if (error()) { <div class="lg__alert" role="alert">{{ error() }}</div> }
          <button type="submit" class="lg__btn" [disabled]="busy()">
            @if (busy()) { <span class="spin" aria-hidden="true"></span> Signing in… } @else { Sign in → }
          </button>
          @if (dev) {
            <div class="demo">
              <div class="demo__head"><b>Development login</b><small>Click to fill · password <code>Demo&#64;12345</code></small></div>
              <div class="demo__grid">
                <button type="button" class="demo__item demo__item--on" (click)="fillDemo()">
                  <span class="demo__ic">🏢</span><span class="demo__t"><b>Platform owner</b><small>platform.owner</small></span>
                </button>
              </div>
            </div>
          }
          <a class="lg__owner" href="/login">Are you a school user? Go to the school sign-in →</a>
          <p class="lg__foot">© {{ year }} EduNestIO · Secure sign-in</p>
        </form>
      </main>
    </div>
  `
})
export class OwnerLoginComponent {
  private readonly auth = inject(AuthService);
  private readonly store = inject(AuthStore);
  private readonly router = inject(Router);
  protected readonly dev = !environment.production;
  protected readonly year = new Date().getFullYear();
  protected username = '';
  protected password = '';
  protected readonly busy = signal(false);
  protected readonly showPwd = signal(false);
  protected readonly submitted = signal(false);
  protected readonly error = signal('');

  protected bad(f: 'u' | 'p'): boolean {
    return this.submitted() && (f === 'u' ? !this.username.trim() : !this.password);
  }

  protected fillDemo(): void { this.username = 'platform.owner'; this.password = 'Demo@12345'; this.error.set(''); }

  protected submit(): void {
    if (this.busy()) return;
    this.submitted.set(true);
    this.error.set('');
    if (!this.username.trim() || !this.password) return;
    this.busy.set(true);
    this.auth.login({ username: this.username.trim(), password: this.password, Portal: 'owner' }).subscribe({
      next: () => {
        this.busy.set(false);
        if (!this.store.hasRole('PlatformOwner')) {
          this.auth.logout();
          this.error.set('This portal is for the platform owner only. School users should use the school sign-in.');
          return;
        }
        void this.router.navigateByUrl('/owner');
      },
      error: (e: { status?: number; error?: { resultCodeDescription?: string } }) => {
        this.busy.set(false);
        this.error.set(e?.status === 403 ? (e.error?.resultCodeDescription ?? 'Access denied.') : 'Invalid username or password.');
      }
    });
  }
}
