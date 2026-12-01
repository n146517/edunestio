import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { environment } from '../../../environments/environment';

interface DemoLogin { username: string; role: string; icon: string; }

@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule],
  templateUrl: './login.component.html',
  styleUrl: './login.component.scss'
})
export class LoginComponent {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly notifications = inject(NotificationService);

  protected readonly submitting = signal(false);
  protected readonly submitted = signal(false);
  protected readonly showPwd = signal(false);
  protected readonly capsOn = signal(false);
  protected readonly error = signal('');
  protected readonly year = new Date().getFullYear();

  /** Demo accounts are listed only in development builds, never in production. */
  protected readonly showDemo = !environment.production;
  protected readonly demo: DemoLogin[] = [
    { username: 'riverdale.admin', role: 'School Admin', icon: '🏫' },
    { username: 'riverdale.teacher', role: 'Teacher', icon: '👩‍🏫' },
    { username: 'riverdale.student', role: 'Student', icon: '🎓' },
    { username: 'hillside.admin', role: 'Hillside Admin', icon: '🏛️' }
  ];

  protected readonly form = this.fb.nonNullable.group({
    username: ['', [Validators.required, Validators.pattern(/\S/)]],
    password: ['', [Validators.required]]
  });

  protected bad(name: 'username' | 'password'): boolean {
    const c = this.form.controls[name];
    return c.invalid && (c.touched || this.submitted());
  }

  protected useDemo(username: string): void {
    this.form.setValue({ username, password: 'Demo@12345' });
    this.error.set('');
  }

  protected submit(): void {
    this.submitted.set(true);
    this.error.set('');
    if (this.form.invalid || this.submitting()) {
      this.form.markAllAsTouched();
      return;
    }
    this.submitting.set(true);
    const v = this.form.getRawValue();
    this.auth.login({ username: v.username.trim(), password: v.password }).subscribe({
      next: () => {
        this.notifications.success('Signed in.');
        const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl') ?? '/dashboard';
        void this.router.navigateByUrl(returnUrl);
      },
      error: (e: unknown) => {
        this.submitting.set(false);
        const err = e as { message?: string; status?: number; error?: { resultCodeDescription?: string } };
        if (err?.status === 403 && err.error?.resultCodeDescription) { this.error.set(err.error.resultCodeDescription); return; }
        const msg = err?.message;
        this.error.set(msg && !/http/i.test(msg) ? msg : 'Invalid username or password.');
      }
    });
  }
}
