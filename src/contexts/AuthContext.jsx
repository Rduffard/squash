// src/contexts/AuthContext.jsx
import { createContext, useEffect, useRef, useState } from "react";

const AuthContext = createContext(null);

const AUTH_KEY = "cw_auth";
const LEGACY_TOKEN_KEY = "squash_token";
const LEGACY_USER_KEY = "squash_user";
const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:3001";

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

  return { token: null, user: null };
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
  const initial = readAuth();

  const [user, setUser] = useState(initial.user);
  const [token, setToken] = useState(initial.token);
  const [isLoading, setIsLoading] = useState(true);
  const epoch = useRef(0);

  function login(userData, newToken, shared = false) {
    if (!newToken) return;
    epoch.current++;
    setUser(userData);
    setToken(newToken);
    writeAuth({ token: newToken, user: userData, shared });
  }

  async function logout() {
    epoch.current++;
    setUser(null);
    setToken(null);
    clearAuth();
    await Promise.allSettled([
      fetch(`${API_BASE}/auth/session/logout`, { method: "POST", credentials: "include" }),
      ...(token ? [fetch(`${API_BASE}/auth/token/logout`, {
        method: "POST", headers: { Authorization: `Bearer ${token}` },
      })] : []),
    ]);
  }

  useEffect(() => {
    let cancelled = false;
    let pending = false;
    async function refresh() {
      if (pending) return;
      pending = true;
      const current = epoch.current;
      const stored = readAuth();
      try {
        const response = await fetch(`${API_BASE}/auth/session`, { credentials: "include", cache: "no-store" });
        if (response.ok) {
          const account = await response.json();
          if (!cancelled && current === epoch.current) login(account.user, account.token, true);
          return;
        }
        if (!stored.shared && stored.token) {
          const legacy = await fetch(`${API_BASE}/users/me`, { headers: { Authorization: `Bearer ${stored.token}` } });
          if (legacy.ok) {
            const me = await legacy.json();
            if (!cancelled && current === epoch.current) login(me, stored.token);
            return;
          }
        }
        if (!cancelled && current === epoch.current) {
          setUser(null);
          setToken(null);
          clearAuth();
        }
      } catch {
        // A connection error does not revoke an existing browser session.
      } finally {
        pending = false;
        if (!cancelled) setIsLoading(false);
      }
    }
    function visible() {
      if (document.visibilityState === "visible") void refresh();
    }
    function syncAccount(event) {
      if (event.storageArea !== localStorage || (event.key !== AUTH_KEY && event.key !== null)) return;
      const account = readAuth();
      epoch.current++;
      setUser(account.user);
      setToken(account.token);
    }
    window.addEventListener("storage", syncAccount);
    void refresh();
    const timer = window.setInterval(visible, 5 * 60 * 1000);
    document.addEventListener("visibilitychange", visible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("storage", syncAccount);
    };
  }, []);

  const value = { user, token, isLoading, login, logout };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export default AuthContext;
