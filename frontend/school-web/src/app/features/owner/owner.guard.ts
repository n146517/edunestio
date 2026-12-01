import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthStore } from '../../core/auth/auth.store';

/** Owner portal guard: only the signed-in platform owner (SaaSSuperAdmin) gets in; everyone else goes to the owner sign-in. The API enforces this too. */
export const ownerGuard: CanActivateFn = () => {
  const store = inject(AuthStore);
  const router = inject(Router);
  return store.isAuthenticated() && store.hasRole('PlatformOwner') ? true : router.createUrlTree(['/owner/login']);
};
