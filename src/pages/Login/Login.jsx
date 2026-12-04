import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../hooks/useAuth.js";
import "../../styles/entry.css";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:3001";

function Login() {
  const { login, user, isLoading, isSigningOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const from = location.state?.from || "/dashboard";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setPending(true);

    try {
      const res = await fetch(`${API_BASE}/auth/signin`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "Signin failed");

      const { token } = data;

      const meRes = await fetch(`${API_BASE}/users/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      const me = await meRes.json().catch(() => ({}));
      if (!meRes.ok) throw new Error(me.message || "Failed to fetch user");

      login(me, token, Boolean(data.user));
      navigate(from, { replace: true });
    } catch (err) {
      setError(err.message || "Login failed");
    } finally {
      setPending(false);
    }
  }

  if (!isLoading && user) return <Navigate to={from} replace />;
  return (
    <main className="sq-entry">
      <section className="sq-entry-card">
        <Link to="/" className="sq-wordmark"><i aria-hidden="true" />Squash</Link>
        <h1>Sign in to Squash</h1>
        {isLoading ? (
          <p role="status">{isSigningOut ? "Signing out…" : "Checking your Crossworld session…"}</p>
        ) : (
          <>
            <p>Use your Crossworld account to sign in.</p>

            <form className="sq-entry-form" onSubmit={handleSubmit}>
              <label>
                Email
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  required
                />
              </label>

              <label>
                Password
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                />
              </label>

              {error && <p className="sq-entry-error" role="alert">{error}</p>}

              <button className="sq-entry-primary" type="submit" disabled={pending}>
                Log in
              </button>
            </form>

            <p>
              New to Squash? <Link to="/register" state={location.state}>Create an account</Link>
            </p>
          </>
        )}
      </section>
    </main>
  );
}

export default Login;
