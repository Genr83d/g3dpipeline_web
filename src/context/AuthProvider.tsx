import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { watchUser } from '../services/userService';
import { deriveFirstName } from '../services/authService';
import type { AppUser } from '../types';
import type { Actor, Assigner } from '../services/jobService';

export interface AuthState {
  /** undefined = still resolving */
  authUser: User | null | undefined;
  /** Live users/{uid} doc; null = signed in but no doc yet; undefined = loading */
  profile: AppUser | null | undefined;
  /** True when the profile read failed rather than finding no document. The
   *  two are not the same: a missing doc means a brand-new sign-up awaiting
   *  approval, while a failed read tells us nothing about the account. */
  profileError: boolean;
  firstName: string;
  isActive: boolean;
  isAdmin: boolean;
  isManagerOrAdmin: boolean;
  actor: Actor | null;
  /** Identity as stored in the live /users doc — the exact values assignment rules verify. */
  assigner: Assigner | null;
}

const AuthContext = createContext<AuthState>({
  authUser: undefined,
  profile: undefined,
  profileError: false,
  firstName: '',
  isActive: false,
  isAdmin: false,
  isManagerOrAdmin: false,
  actor: null,
  assigner: null,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [authUser, setAuthUser] = useState<User | null | undefined>(undefined);
  const [profile, setProfile] = useState<AppUser | null | undefined>(undefined);
  const [profileError, setProfileError] = useState(false);

  useEffect(() => onAuthStateChanged(auth, setAuthUser), []);

  const authUid = authUser === undefined ? undefined : (authUser?.uid ?? null);

  useEffect(() => {
    if (!authUid) {
      setProfile(authUid === null ? null : undefined);
      setProfileError(false);
      return;
    }
    let disposed = false;
    let settled = false;
    setProfile(undefined);
    setProfileError(false);
    // If the backend is unreachable on a cold cache, watchUser stays silent
    // rather than reporting a false "missing doc"; surface an error after a
    // generous grace period so the user is never trapped on an endless spinner.
    const coldCacheTimer = window.setTimeout(() => {
      if (disposed || settled) return;
      setProfile(null);
      setProfileError(true);
    }, 15_000);
    const unsubscribe = watchUser(
      authUid,
      (user) => {
        if (disposed) return;
        settled = true;
        window.clearTimeout(coldCacheTimer);
        setProfile(user);
        setProfileError(false);
      },
      () => {
        if (disposed) return;
        settled = true;
        window.clearTimeout(coldCacheTimer);
        setProfile(null);
        setProfileError(true);
      },
    );
    return () => {
      disposed = true;
      window.clearTimeout(coldCacheTimer);
      unsubscribe();
    };
  }, [authUid]);

  const value = useMemo<AuthState>(() => {
    const profileFirstName =
      profile?.firstName?.trim() || profile?.name?.trim().split(/\s+/)[0] || '';
    const firstName = profileFirstName || (authUser ? deriveFirstName(authUser) : '');
    const isActive = profile?.status === 'active';
    const isAdmin = isActive && profile?.role === 'admin';
    const isManagerOrAdmin = isActive && (profile?.role === 'manager' || profile?.role === 'admin');
    const displayName =
      profile?.name?.trim() || authUser?.displayName?.trim() || authUser?.email || firstName;
    const actor: Actor | null =
      authUser && isActive
        ? { uid: authUser.uid, firstName, displayName, email: authUser.email ?? '' }
        : null;
    const assigner: Assigner | null =
      profile && isActive ? { uid: profile.uid, name: profile.name, role: profile.role } : null;
    return {
      authUser,
      profile,
      profileError,
      firstName,
      isActive,
      isAdmin,
      isManagerOrAdmin,
      actor,
      assigner,
    };
  }, [authUser, profile, profileError]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  return useContext(AuthContext);
}
