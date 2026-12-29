import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { auth, googleProvider } from '../firebase/config';
import { evaluateUserRole, type UserRole } from '../lib/rbac';
import { syncUserProfile } from '../services/storeService';

export interface BackendAuthState {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  role: UserRole;
  isAdmin: boolean;
  customClaimRole: UserRole | null;
  customClaimMatches: boolean;
  customClaimsPending: boolean;
  reason: string;
}

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  role: UserRole;
  isAdmin: boolean;
  customClaimRole: UserRole | null;
  backendAuth: BackendAuthState | null;
  backendAuthError: string | null;
  accessDenied: boolean;
  authBusy: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  clearAccessDenied: () => void;
  refreshBackendAuth: () => Promise<BackendAuthState | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function computeLocalRole(user: User | null): { role: UserRole; isAdmin: boolean; customClaimRole: UserRole | null } {
  if (!user) return { role: 'customer', isAdmin: false, customClaimRole: null };
  const evaluated = evaluateUserRole({
    uid: user.uid,
    email: user.email,
    emailVerified: user.emailVerified,
  });
  return {
    role: evaluated.role,
    isAdmin: evaluated.isAdmin,
    customClaimRole: evaluated.customClaimRole,
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [backendAuth, setBackendAuth] = useState<BackendAuthState | null>(null);
  const [backendAuthError, setBackendAuthError] = useState<string | null>(null);
  const [claimRole, setClaimRole] = useState<UserRole | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const syncedUidRef = useRef<string | null>(null);

  const verifyWithBackend = useCallback(async (targetUser: User): Promise<BackendAuthState | null> => {
    try {
      const token = await targetUser.getIdToken();
      const res = await fetch('/api/auth/me', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setBackendAuthError(
          typeof body?.error === 'string'
            ? body.error
            : 'No se pudo validar la sesión en el servidor.'
        );
        setBackendAuth(null);
        return null;
      }
      const data = (await res.json()) as BackendAuthState;
      setBackendAuth(data);
      setClaimRole(data.customClaimRole);
      setBackendAuthError(null);
      return data;
    } catch {
      setBackendAuthError('Sin conexión con el servidor de validación.');
      return null;
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (!nextUser) {
        syncedUidRef.current = null;
        setUser(null);
        setBackendAuth(null);
        setBackendAuthError(null);
        setClaimRole(null);
        setAuthReady(true);
        return;
      }

      setUser(nextUser);
      setAuthError(null);

      // Inspect token custom claim if present without forcing server-side IAM calls.
      let tokenRoleClaim: unknown = undefined;
      try {
        const idTokenResult = await nextUser.getIdTokenResult();
        tokenRoleClaim = idTokenResult.claims?.role;
        const claimVal =
          tokenRoleClaim === 'admin' || tokenRoleClaim === 'customer'
            ? tokenRoleClaim
            : null;
        setClaimRole(claimVal);
      } catch {
        // Keep null if token result fails temporarily
      }

      const roleEval = evaluateUserRole({
        uid: nextUser.uid,
        email: nextUser.email,
        emailVerified: nextUser.emailVerified,
        roleClaim: tokenRoleClaim,
      });

      setAccessDenied(!roleEval.isAdmin);
      setAuthReady(true);

      // Sync verified user document in Firestore once per signed-in uid.
      if (nextUser.emailVerified && nextUser.email && syncedUidRef.current !== nextUser.uid) {
        syncedUidRef.current = nextUser.uid;
        void syncUserProfile({
          uid: nextUser.uid,
          email: nextUser.email,
          displayName: nextUser.displayName || nextUser.email.split('@')[0] || 'Cliente',
          photoURL: nextUser.photoURL ?? '',
          role: roleEval.isAdmin ? 'admin' : 'customer',
        }).catch(() => {
          // Allow retry on next auth change if offline
          syncedUidRef.current = null;
        });
      }

      void verifyWithBackend(nextUser);
    });

    return unsubscribe;
  }, [verifyWithBackend]);

  const signInWithGoogle = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    setAccessDenied(false);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = typeof err === 'object' && err && 'code' in err ? String(err.code) : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        // User closed dialog silently
      } else if (code === 'auth/unauthorized-domain') {
        setAuthError('Dominio no autorizado en Firebase Authentication.');
      } else {
        setAuthError('No se pudo iniciar sesión. Intentá nuevamente.');
      }
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthBusy(true);
    try {
      await signOut(auth);
      syncedUidRef.current = null;
      setUser(null);
      setBackendAuth(null);
      setBackendAuthError(null);
      setClaimRole(null);
      setAccessDenied(false);
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const clearAccessDenied = useCallback(() => {
    setAccessDenied(false);
  }, []);

  const refreshBackendAuth = useCallback(async () => {
    if (!auth.currentUser) return null;
    return verifyWithBackend(auth.currentUser);
  }, [verifyWithBackend]);

  const localEval = user
    ? evaluateUserRole({
        uid: user.uid,
        email: user.email,
        emailVerified: user.emailVerified,
        roleClaim: claimRole ?? undefined,
      })
    : computeLocalRole(null);

  // If backend responded, honor its verdict as authoritative for admin UI.
  const effectiveIsAdmin = backendAuth ? backendAuth.isAdmin && localEval.isAdmin : localEval.isAdmin;
  const effectiveRole: UserRole = effectiveIsAdmin ? 'admin' : 'customer';

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        role: effectiveRole,
        isAdmin: effectiveIsAdmin,
        customClaimRole: backendAuth?.customClaimRole ?? claimRole,
        backendAuth,
        backendAuthError,
        accessDenied,
        authBusy,
        authError,
        signInWithGoogle,
        signOutUser,
        clearAccessDenied,
        refreshBackendAuth,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return ctx;
}
