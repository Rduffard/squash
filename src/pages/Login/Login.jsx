import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import PublicEntry from "../../components/PublicEntry/PublicEntry.jsx";
import { useAuth } from "../../hooks/useAuth.js";

import { identityOrigin as API_BASE, replacement } from "../../utils/identity.js";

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
    <PublicEntry variant="login">
      <h1>Sign in to Squash</h1>
      {isLoading ? (
        <p role="status">{isSigningOut ? "Signing out…" : "Checking your Crossworld session…"}</p>
      ) : (
        <>
          <p className="sq-public-intro">Use your Crossworld account to sign in.</p>

          {replacement ? <a className="sq-public-action" href={API_BASE + "/sign-in"}>Sign in at Crossworld Account</a> :
          <form className="sq-public-form" onSubmit={handleSubmit}>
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

            {error && <p className="sq-public-error" role="alert">{error}</p>}

            <button className="sq-public-action" type="submit" disabled={pending}>
              {pending ? "Logging in…" : "Log in"} <ArrowRight aria-hidden="true" size={18} />
            </button>
          </form>}

          <p className="sq-public-register">
            New to Squash? <Link to="/register" state={location.state}>Create an account</Link>
          </p>
        </>
      )}
    </PublicEntry>
  );
}

export default Login;
