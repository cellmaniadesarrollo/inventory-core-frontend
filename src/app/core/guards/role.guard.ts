import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { ACCESS } from '../constants/groups';
import { AuthService } from '../services/auth.service';

export const roleGuard: CanActivateFn = (route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const allowed = (route.data['roles'] ?? []) as readonly string[];

  if (auth.hasAnyGroup(allowed)) return true;

  const fallback = auth.hasAnyGroup(ACCESS.dashboard) ? '/dashboard' : '/login';
  if (state.url.startsWith(fallback)) return router.createUrlTree(['/login']);

  return router.createUrlTree([fallback]);
};