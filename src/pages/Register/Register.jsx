import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../hooks/useAuth.js";
import "../../styles/entry.css";

import { identityOrigin as API_BASE, replacement } from "../../utils/identity.js";

function Register() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from || "/dashboard";

  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setPending(true);

    try {
      // 1) signup
      const res = await fetch(`${API_BASE}/auth/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          avatar: avatar || undefined,
          email,
          password,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "Signup failed");

      // 2) signin immediately after signup
      const loginRes = await fetch(`${API_BASE}/auth/signin`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const loginData = await loginRes.json().catch(() => ({}));
      if (!loginRes.ok) throw new Error(loginData.message || "Signin failed");

      const { token } = loginData;

      // 3) fetch /me
      const meRes = await fetch(`${API_BASE}/users/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      const me = await meRes.json().catch(() => ({}));
      if (!meRes.ok) throw new Error(me.message || "Failed to fetch user");

      // 4) store
      login(me, token, Boolean(loginData.user));

      navigate(from, { replace: true });
    } catch (err) {
      setError(err.message || "Register failed");
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="sq-entry">
      <section className="sq-entry-card">
        <Link to="/" className="sq-wordmark"><i aria-hidden="true" />Squash</Link>
        <h1>Create a Crossworld account</h1>

        {replacement ? <a href={API_BASE + "/register"}>Create an account at Crossworld Account</a> :
        <form className="sq-entry-form" onSubmit={handleSubmit}>
          <label>
            Name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              minLength={2}
              maxLength={30}
              required
            />
          </label>

          <label>
            Avatar URL (optional)
            <input
              type="url"
              value={avatar}
              onChange={(e) => setAvatar(e.target.value)}
              placeholder="https://..."
            />
          </label>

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
              autoComplete="new-password"
              minLength={6}
              required
            />
          </label>

          {error && <p className="sq-entry-error" role="alert">{error}</p>}

          <button className="sq-entry-primary" type="submit" disabled={pending}>
            Create account
          </button>
        </form>}

        <p>
          Already have an account? <Link to="/login" state={location.state}>Log in</Link>
        </p>
      </section>
    </main>
  );
}

export default Register;
