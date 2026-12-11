import React from 'react';
import { Redirect } from 'expo-router';
import { homePathForRole, useSession, type Role } from '@/lib/session';
import { Loading } from './ui';

/** Renders children only for a signed-in user with the given role; otherwise redirects. */
export function RoleGate({ role, children }: { role: Role; children: React.ReactNode }) {
  const { user, booting } = useSession();
  if (booting) return <Loading />;
  if (!user) return <Redirect href={role === 'ADMIN' ? '/admin-login' : '/login'} />;
  // Someone signed in as a homeowner/tenant who opens the admin area is sent to admin sign-in, not back to their portal.
  if (role === 'ADMIN' && user.role !== 'ADMIN') return <Redirect href="/admin-login" />;
  if (user.role !== role) return <Redirect href={homePathForRole(user.role)} />;
  if (role !== 'ADMIN' && user.emailVerificationRequired) return <Redirect href="/verify-email" />;
  return <>{children}</>;
}
