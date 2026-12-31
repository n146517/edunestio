import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { AuthStore } from '../../core/auth/auth.store';
/**
 * Owner portal guard: only the signed-in platform owner (superadmin) gets in; everyone else goes to the owner sign-in.
 * If the owner still has a school's portal open, the session is switched back to the owner portal first. The API enforces this too.
 */
export const ownerGuard: CanActivateFn = () => {
  const store = inject(AuthStore);
  const router = inject(Router);
  const auth = inject(AuthService);
  if (!store.isAuthenticated() || !store.isOwner()) return router.createUrlTree(['/owner/login']);
  if (!store.isOwnerInSchool()) return true;
  return auth.switchSchool(0).pipe(map(() => true), catchError(() => of(router.createUrlTree(['/owner/login']))));
};
