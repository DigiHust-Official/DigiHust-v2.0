import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { SESSION_INACTIVITY_TIMEOUT_MS } from '../config/siteConfig';
import { dbService, setDbPreviewReadOnly } from '../lib/dbService';
import { createInactivityTimer } from '../lib/inactivityTimer';
import {
  GENERIC_RESET_MESSAGE,
  requestSupabasePasswordReset,
  validatePassword,
} from '../lib/passwordPolicy';
import { getUserRoleTier } from '../lib/permissions';
import {
  getPreviewUserByTier,
  isLocalPreviewAllowed,
  isPreviewReadOnlySession,
  PREVIEW_STORAGE_KEY,
} from '../lib/previewAccounts';
import { realtimeSync } from '../lib/realtimeSync';
import { clearSensitiveBrowserStorage, scrubLegacySensitiveStorage } from '../lib/sessionStorageCleanup';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { User, UserRoleTier } from '../types';
import type { ShowToastFn } from './hooks/useToast';

export interface AuthContextType {
  isAuthenticated: boolean;
  authLoading: boolean;
  authError: string | null;
  isPreviewMode: boolean;
  currentUser: User | null;
  currentTier: UserRoleTier;
  setCurrentUser: React.Dispatch<React.SetStateAction<User | null>>;
  loginWithEmail: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  enterPreviewRole: (tier: UserRoleTier) => void;
  exitPreviewMode: () => void;
  logout: () => Promise<void>;
  changePassword: (newPassword: string) => Promise<{ success: boolean; error?: string }>;
  requestPasswordReset: (email: string) => Promise<{ success: boolean; message: string }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

interface AuthProviderProps {
  children: React.ReactNode;
  showToast: ShowToastFn;
  cancelCacheWriter?: () => void;
  onSignedOut?: () => void;
  onUserUpdated?: (user: User) => void;
}

export const AuthProvider: React.FC<AuthProviderProps> = ({
  children,
  showToast,
  cancelCacheWriter,
  onSignedOut,
  onUserUpdated,
}) => {
  const [isPreviewMode, setIsPreviewMode] = useState<boolean>(() => {
    if (!isLocalPreviewAllowed() || typeof window === 'undefined') return false;
    const savedTier = window.sessionStorage.getItem(PREVIEW_STORAGE_KEY) as UserRoleTier | null;
    const active = Boolean(savedTier && getPreviewUserByTier(savedTier));
    setDbPreviewReadOnly(active);
    return active;
  });

  const [authLoading, setAuthLoading] = useState<boolean>(isSupabaseConfigured && !isPreviewMode);
  const [authError, setAuthError] = useState<string | null>(null);

  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    if (isLocalPreviewAllowed() && typeof window !== 'undefined') {
      const savedTier = window.sessionStorage.getItem(PREVIEW_STORAGE_KEY) as UserRoleTier | null;
      const previewUser = savedTier ? getPreviewUserByTier(savedTier) : null;
      if (previewUser) return previewUser;
    }
    return null;
  });

  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    if (isLocalPreviewAllowed() && typeof window !== 'undefined') {
      const savedTier = window.sessionStorage.getItem(PREVIEW_STORAGE_KEY) as UserRoleTier | null;
      if (savedTier && getPreviewUserByTier(savedTier)) return true;
    }
    return false;
  });

  const authReqIdRef = useRef<number>(0);
  const logoutRef = useRef<() => Promise<void>>(async () => {});
  const cancelCacheWriterRef = useRef(cancelCacheWriter);
  const onSignedOutRef = useRef(onSignedOut);
  const onUserUpdatedRef = useRef(onUserUpdated);
  cancelCacheWriterRef.current = cancelCacheWriter;
  onSignedOutRef.current = onSignedOut;
  onUserUpdatedRef.current = onUserUpdated;

  const clearAuthAndPortalState = () => {
    cancelCacheWriterRef.current?.();
    setDbPreviewReadOnly(false);
    setIsPreviewMode(false);
    setCurrentUser(null);
    setIsAuthenticated(false);
    onSignedOutRef.current?.();
  };

  // Cross-tab LOGOUT broadcast listener
  useEffect(() => {
    return realtimeSync.subscribe((payload) => {
      if (payload.type === 'LOGOUT') {
        clearSensitiveBrowserStorage();
        clearAuthAndPortalState();
        setAuthLoading(false);
      }
    });
  }, []);

  // SEC-001 / SEC-013: Single source of truth for auth session & cross-tab sign-out via Supabase Auth
  useEffect(() => {
    scrubLegacySensitiveStorage();

    if (isPreviewMode) {
      setAuthLoading(false);
      return;
    }

    const sb = supabase;
    if (!isSupabaseConfigured || !sb) {
      setCurrentUser(null);
      setIsAuthenticated(false);
      setAuthLoading(false);
      return;
    }

    let active = true;
    const resolveSession = async (session: { user?: { id: string } } | null, clearStorageOnSignOut = false) => {
      const reqId = ++authReqIdRef.current;
      if (!session?.user?.id) {
        if (!active || reqId !== authReqIdRef.current) return;
        if (clearStorageOnSignOut) {
          clearSensitiveBrowserStorage();
          clearAuthAndPortalState();
        } else {
          setCurrentUser(null);
          setIsAuthenticated(false);
        }
        setAuthLoading(false);
        return;
      }

      const { user: profile, error: fetchErr } = await dbService.fetchUserByAuthId(session.user.id);
      if (!active || reqId !== authReqIdRef.current) return;

      if (!profile) {
        await sb.auth.signOut().catch(() => {});
        clearSensitiveBrowserStorage();
        clearAuthAndPortalState();
        if (!active || reqId !== authReqIdRef.current) return;
        setAuthError(fetchErr ? 'Unable to load account profile. Please try again.' : 'Account not set up, contact admin');
        setAuthLoading(false);
        return;
      }

      if (profile.status === 'suspended') {
        await sb.auth.signOut().catch(() => {});
        clearSensitiveBrowserStorage();
        clearAuthAndPortalState();
        if (!active || reqId !== authReqIdRef.current) return;
        setAuthError('This account has been suspended by Executive Management.');
        setAuthLoading(false);
        return;
      }

      setAuthError(null);
      setCurrentUser(profile);
      setIsAuthenticated(true);
      setAuthLoading(false);
    };

    sb.auth.getSession().then(({ data }) => {
      resolveSession(data.session, false);
    });

    const { data: { subscription } } = sb.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || !session) {
        resolveSession(null, true);
        return;
      }
      resolveSession(session, false);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [isPreviewMode]);

  const currentTier = getUserRoleTier(currentUser);

  const loginWithEmail = async (email: string, password: string): Promise<{ success: boolean; error?: string }> => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      return { success: false, error: 'Please enter your registered email address.' };
    }
    if (!password) {
      return { success: false, error: 'Password is required to authenticate.' };
    }
    if (!isSupabaseConfigured || !supabase) {
      return { success: false, error: 'Authentication service is not configured.' };
    }

    setAuthError(null);
    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });

    if (error || !data?.session?.user) {
      return { success: false, error: 'Email or password is incorrect.' };
    }

    const { user: profile, error: fetchErr } = await dbService.fetchUserByAuthId(data.session.user.id);
    if (!profile) {
      await supabase.auth.signOut();
      const msg = fetchErr ? 'Unable to load account profile. Please try again.' : 'Account not set up, contact admin';
      setAuthError(msg);
      return { success: false, error: msg };
    }

    if (profile.status === 'suspended') {
      await supabase.auth.signOut();
      const msg = 'This account has been suspended by Executive Management.';
      setAuthError(msg);
      return { success: false, error: msg };
    }

    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(PREVIEW_STORAGE_KEY);
    }
    setDbPreviewReadOnly(false);
    setIsPreviewMode(false);
    setAuthError(null);
    setCurrentUser(profile);
    setIsAuthenticated(true);
    return { success: true };
  };

  const enterPreviewRole = (tier: UserRoleTier) => {
    if (!isLocalPreviewAllowed()) return;
    const previewUser = getPreviewUserByTier(tier);
    if (!previewUser) return;
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(PREVIEW_STORAGE_KEY, tier);
    }
    setDbPreviewReadOnly(true);
    setIsPreviewMode(true);
    setCurrentUser(previewUser);
    setIsAuthenticated(true);
  };

  const exitPreviewMode = () => {
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(PREVIEW_STORAGE_KEY);
    }
    setDbPreviewReadOnly(false);
    setIsPreviewMode(false);
    setIsAuthenticated(false);
    setCurrentUser(null);
  };

  // LOGIC-007: Single inactivity timer for authenticated portal sessions only.
  useEffect(() => {
    if (!isAuthenticated || !currentUser) return;
    const timer = createInactivityTimer({
      timeoutMs: SESSION_INACTIVITY_TIMEOUT_MS,
      onTimeout: () => {
        void logoutRef.current().then(() => {
          showToast('You have been logged out due to inactivity.', 'info', 'Session Expired');
        });
      },
    });
    return () => {
      timer.stop();
    };
  }, [isAuthenticated, currentUser, showToast]);

  const logout = async () => {
    cancelCacheWriterRef.current?.();
    if (isPreviewMode) {
      exitPreviewMode();
      clearSensitiveBrowserStorage();
      clearAuthAndPortalState();
      realtimeSync.broadcast('LOGOUT', null);
      return;
    }
    if (isSupabaseConfigured && supabase) {
      await supabase.auth.signOut().catch(() => {});
    }
    clearSensitiveBrowserStorage();
    clearAuthAndPortalState();
    realtimeSync.broadcast('LOGOUT', null);
  };
  logoutRef.current = logout;

  const changePassword = async (newPassword: string): Promise<{ success: boolean; error?: string }> => {
    const check = validatePassword(newPassword);
    if (!check.valid) {
      return { success: false, error: check.error || 'Invalid password.' };
    }
    if (!isSupabaseConfigured || !supabase || !currentUser) {
      return { success: false, error: 'No active authenticated session.' };
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      return { success: false, error: error.message || 'Failed to update password.' };
    }
    const updatedUser: User = { ...currentUser, forcePasswordChange: false };
    onUserUpdatedRef.current?.(updatedUser);
    setCurrentUser(updatedUser);
    await dbService.clearFirstLoginFlag(currentUser.id);
    return { success: true };
  };

  const requestPasswordReset = async (email: string): Promise<{ success: boolean; message: string }> => {
    if (isPreviewReadOnlySession() || isPreviewMode) {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return { success: false, message: 'Please enter a valid email address.' };
      }
      return {
        success: true,
        message: GENERIC_RESET_MESSAGE,
      };
    }

    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://www.digihust.tech';
    return requestSupabasePasswordReset(isSupabaseConfigured ? supabase : null, email, `${origin}/reset-password`);
  };

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated,
        authLoading,
        authError,
        isPreviewMode,
        currentUser,
        currentTier,
        setCurrentUser,
        loginWithEmail,
        enterPreviewRole,
        exitPreviewMode,
        logout,
        changePassword,
        requestPasswordReset,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
};
