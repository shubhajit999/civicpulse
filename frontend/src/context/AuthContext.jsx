import { createContext, useCallback, useEffect, useMemo, useState } from 'react';
import {
  clearStoredAuth,
  getStoredActiveMembershipId,
  getStoredToken,
  registerUnauthorizedHandler,
  setStoredActiveMembershipId,
  setStoredToken,
} from '../services/apiClient.js';
import {
  acceptInvitationRequest,
  fetchCurrentUserRequest,
  loginRequest,
  registerCitizenRequest,
} from '../services/authService.js';
import {
  membershipHasAllPermissions,
  membershipHasAnyPermission,
  membershipHasPermission,
} from '../utils/rbac.js';

export const AuthContext = createContext(null);

function resolveActiveMembership(memberships, preferredMembershipId) {
  const activeList = (memberships || []).filter((m) => m.is_active);
  if (activeList.length === 0) {
    return null;
  }
  if (activeList.length === 1) {
    return activeList[0];
  }
  if (preferredMembershipId) {
    const matched = activeList.find((m) => m.id === preferredMembershipId);
    if (matched) {
      return matched;
    }
  }
  return null;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [activeMembershipId, setActiveMembershipId] = useState(() =>
    getStoredActiveMembershipId(),
  );
  const [isInitializing, setIsInitializing] = useState(() => Boolean(getStoredToken()));
  const [sessionNotice, setSessionNotice] = useState(null);

  const activeMemberships = useMemo(
    () => (user?.memberships || []).filter((m) => m.is_active),
    [user],
  );

  const activeMembership = useMemo(
    () => resolveActiveMembership(activeMemberships, activeMembershipId),
    [activeMemberships, activeMembershipId],
  );

  const resetAuthState = useCallback((notice = null) => {
    clearStoredAuth();
    setUser(null);
    setActiveMembershipId(null);
    setSessionNotice(notice);
  }, []);

  const hydrateCurrentUser = useCallback(async () => {
    const profile = await fetchCurrentUserRequest();
    const activeList = (profile?.memberships || []).filter((m) => m.is_active);
    const storedPref = getStoredActiveMembershipId();
    const resolved = resolveActiveMembership(activeList, storedPref);

    if (resolved) {
      setStoredActiveMembershipId(resolved.id);
      setActiveMembershipId(resolved.id);
    } else {
      setStoredActiveMembershipId(null);
      setActiveMembershipId(null);
    }

    setUser(profile);
    return { user: profile, activeMembership: resolved, activeMemberships: activeList };
  }, []);

  useEffect(() => {
    const unregister = registerUnauthorizedHandler(() => {
      resetAuthState('Your session has expired or is no longer valid. Please sign in again.');
    });
    return unregister;
  }, [resetAuthState]);

  useEffect(() => {
    let cancelled = false;
    const token = getStoredToken();
    if (!token) {
      setIsInitializing(false);
      return () => {
        cancelled = true;
      };
    }

    (async () => {
      try {
        const profile = await fetchCurrentUserRequest();
        if (cancelled) return;
        const activeList = (profile?.memberships || []).filter((m) => m.is_active);
        const storedPref = getStoredActiveMembershipId();
        const resolved = resolveActiveMembership(activeList, storedPref);

        if (resolved) {
          setStoredActiveMembershipId(resolved.id);
          setActiveMembershipId(resolved.id);
        } else {
          setStoredActiveMembershipId(null);
          setActiveMembershipId(null);
        }
        setUser(profile);
      } catch {
        if (!cancelled) {
          clearStoredAuth();
          setUser(null);
          setActiveMembershipId(null);
        }
      } finally {
        if (!cancelled) {
          setIsInitializing(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(
    async ({ email, password }) => {
      setSessionNotice(null);
      const tokenPayload = await loginRequest({ email, password });
      setStoredToken(tokenPayload.access_token);
      setStoredActiveMembershipId(null);
      setActiveMembershipId(null);

      try {
        return await hydrateCurrentUser();
      } catch (err) {
        clearStoredAuth();
        setUser(null);
        setActiveMembershipId(null);
        throw err;
      }
    },
    [hydrateCurrentUser],
  );

  const registerCitizen = useCallback(async (payload) => {
    return registerCitizenRequest(payload);
  }, []);

  const acceptInvitation = useCallback(async (payload) => {
    return acceptInvitationRequest(payload);
  }, []);

  const logout = useCallback(() => {
    resetAuthState(null);
  }, [resetAuthState]);

  const selectWorkspace = useCallback(
    (membershipId) => {
      const target = activeMemberships.find((m) => m.id === membershipId);
      if (!target) {
        return null;
      }
      setStoredActiveMembershipId(target.id);
      setActiveMembershipId(target.id);
      return target;
    },
    [activeMemberships],
  );

  const hasPermission = useCallback(
    (permission) => membershipHasPermission(activeMembership, permission),
    [activeMembership],
  );

  const hasAllPermissions = useCallback(
    (permissions) => membershipHasAllPermissions(activeMembership, permissions),
    [activeMembership],
  );

  const hasAnyPermission = useCallback(
    (permissions) => membershipHasAnyPermission(activeMembership, permissions),
    [activeMembership],
  );

  const clearSessionNotice = useCallback(() => {
    setSessionNotice(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      isAuthenticated: Boolean(user),
      isInitializing,
      activeMemberships,
      activeMembership,
      needsWorkspaceSelection: Boolean(user) && activeMemberships.length > 1 && !activeMembership,
      sessionNotice,
      login,
      registerCitizen,
      acceptInvitation,
      logout,
      selectWorkspace,
      hasPermission,
      hasAllPermissions,
      hasAnyPermission,
      clearSessionNotice,
      refreshUser: hydrateCurrentUser,
    }),
    [
      user,
      isInitializing,
      activeMemberships,
      activeMembership,
      sessionNotice,
      login,
      registerCitizen,
      acceptInvitation,
      logout,
      selectWorkspace,
      hasPermission,
      hasAllPermissions,
      hasAnyPermission,
      clearSessionNotice,
      hydrateCurrentUser,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
