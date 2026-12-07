// src/contexts/AuthContext.jsx
import { createContext, useCallback, useEffect, useRef, useState } from "react";

const AuthContext = createContext(null);

const LEGACY_TOKEN_KEY = "squash_token";
const LEGACY_USER_KEY = "squash_user";
import { identityOrigin as API_BASE, replacement, sessionStorageKey as AUTH_KEY } from "../utils/identity.js";
const SESSION_INTERVAL = 5 * 60 * 1000;
const RETURN_INTERVAL = 30 * 1000;
const signedOut = { token: null, user: null, shared: false };

function identity({ user, token }) {
  return user && token ? user._id || user.id || user.email || token : null;
}

function readAuth() {
  const raw = localStorage.getItem(AUTH_KEY);

  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      const token = parsed?.token || null;
      const user = parsed?.user || null;

      return { token, user, shared: parsed?.shared === true };
    } catch {
      localStorage.removeItem(AUTH_KEY);
    }
  }

  if (replacement) return signedOut;
  const legacyToken = localStorage.getItem(LEGACY_TOKEN_KEY);
  const legacyUserRaw = localStorage.getItem(LEGACY_USER_KEY);

  let legacyUser = null;

  if (legacyUserRaw) {
    try {
      legacyUser = JSON.parse(legacyUserRaw);
    } catch {
      localStorage.removeItem(LEGACY_USER_KEY);
    }
  }

  if (legacyToken) {
    const migrated = { token: legacyToken, user: legacyUser };

    localStorage.setItem(AUTH_KEY, JSON.stringify(migrated));
    localStorage.removeItem(LEGACY_TOKEN_KEY);
    localStorage.removeItem(LEGACY_USER_KEY);

    return migrated;
  }

  return signedOut;
}

function writeAuth({ token, user, shared = false }) {
  localStorage.setItem(AUTH_KEY, JSON.stringify({ token, user, shared }));
}

function clearAuth() {
  localStorage.removeItem(AUTH_KEY);
  localStorage.removeItem(LEGACY_TOKEN_KEY);
  localStorage.removeItem(LEGACY_USER_KEY);
}

export function AuthProvider({ children }) {
  const [account, setAccount] = useState(readAuth);
  const active = useRef(account);
  const [isLoading, setIsLoading] = useState(true);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const logoutRequest = useRef(null);
  const epoch = useRef(0);
  const lastCheck = useRef(0);
  const check = useRef(null);
  const accountId = identity(account);
  const { user, token } = account;

  const applyAccount = useCallback((next) => {
    const previous = active.current;
    const sameUser = JSON.stringify(previous.user) === JSON.stringify(next.user);
    if (previous.token === next.token && previous.shared === next.shared && sameUser) return;
    const updated = { ...next, user: sameUser ? previous.user : next.user };
    active.current = updated;
    setAccount(updated);
  }, []);

  const login = useCallback((userData, newToken, shared = false) => {
    if (!newToken) return;
    epoch.current++;
    lastCheck.current = Date.now();
    const next = { token: newToken, user: userData, shared };
    writeAuth(next);
    applyAccount(next);
  }, [applyAccount]);

  function logout() {
    if (logoutRequest.current) return logoutRequest.current;
    const token = active.current.token;
    epoch.current++;
    setIsSigningOut(true);
    applyAccount(signedOut);
    clearAuth();
    logoutRequest.current = Promise.allSettled([
      fetch(`${API_BASE}/auth/session/logout`, { method: "POST", credentials: "include" }),
      ...(token ? [fetch(`${API_BASE}/auth/token/logout`, {
        method: "POST", headers: { Authorization: `Bearer ${token}` },
      })] : []),
    ]).finally(() => {
      logoutRequest.current = null;
      setIsSigningOut(false);
    });
    return logoutRequest.current;
  }

  // A request after a long sleep waits for session renewal before using the
  // short-lived API token. The client stays stable across same-account renewals.
  const getToken = useCallback(async () => {
    if (!accountId || accountId !== identity(active.current)) return null;
    const checkSession = check.current;
    if (checkSession?.pending) await checkSession.pending;
    else if (Date.now() - lastCheck.current >= SESSION_INTERVAL) await checkSession?.refresh();
    return accountId === identity(active.current) ? active.current.token : null;
  }, [accountId]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const sessionCheck = { pending: null, refresh };
    check.current = sessionCheck;

    function refresh() {
      if (logoutRequest.current) return logoutRequest.current;
      if (sessionCheck.pending) return sessionCheck.pending;
      lastCheck.current = Date.now();
      sessionCheck.pending = load();
      return sessionCheck.pending;
    }

    async function load() {
      const current = epoch.current;
      const stored = readAuth();
      try {
        const response = await fetch(`${API_BASE}/auth/session`, {
          credentials: "include", cache: "no-store", signal,
        });
        if (response.ok) {
          const account = await response.json();
          if (!signal.aborted && current === epoch.current) login(account.user, account.token, true);
          return;
        }
        if (![401, 403, 404].includes(response.status)) return;
        if (!replacement && !stored.shared && stored.token) {
          const legacy = await fetch(`${API_BASE}/users/me`, {
            headers: { Authorization: `Bearer ${stored.token}` }, signal,
          });
          if (legacy.ok) {
            const me = await legacy.json();
            if (!signal.aborted && current === epoch.current) login(me, stored.token);
            return;
          }
          if (![401, 403, 404].includes(legacy.status)) return;
        }
        if (!signal.aborted && current === epoch.current) {
          applyAccount(signedOut);
          clearAuth();
        }
      } catch {
        // A connection error does not revoke an existing browser session.
      } finally {
        sessionCheck.pending = null;
        if (!signal.aborted) setIsLoading(false);
      }
    }
    function visible() {
      if (!document.hidden && Date.now() - lastCheck.current >= RETURN_INTERVAL) void refresh();
    }
    function syncAccount(event) {
      if (event.storageArea !== localStorage || (event.key !== AUTH_KEY && event.key !== null)) return;
      epoch.current++;
      applyAccount(readAuth());
    }
    window.addEventListener("storage", syncAccount);
    void refresh();
    const timer = window.setInterval(visible, SESSION_INTERVAL);
    document.addEventListener("visibilitychange", visible);
    return () => {
      controller.abort();
      check.current = null;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("storage", syncAccount);
    };
  }, [applyAccount, login]);

  const value = { user, token, accountId, getToken, isLoading: isLoading || isSigningOut, isSigningOut, login, logout };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export default AuthContext;
