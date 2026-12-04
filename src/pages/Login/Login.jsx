import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../hooks/useAuth.js";
import "./Login.css";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:3001";

function Login() {
  const { login,user,isLoading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const from = location.state?.from || "/dashboard";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");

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
      console.error(err);
      setError(err.message || "Login failed");
    }
  }

  if (isLoading) return <p>Checking your Crossworld session…</p>;
  if (user) return <Navigate to={from} replace />;
  return (
    <main className="login">
      <div className="login__card fade-in">
        <h1 className="login__title">Login</h1>
        <p><a href="https://crossworldcreative.com/?continue=squash">Sign in with Crossworld</a></p>

        <form className="login__form" onSubmit={handleSubmit}>
          <label className="login__label">
            Email
            <input
              className="login__input"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
            />
          </label>

          <label className="login__label">
            Password
            <input
              className="login__input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </label>

          {error ? <p className="login__error">{error}</p> : null}

          <button className="login__button" type="submit">
            Log in
          </button>
        </form>

        <p className="login__hint">
          New to Squash? <Link to="/register" state={location.state}>Create an account</Link>
        </p>
      </div>
    </main>
  );
}

export default Login;
