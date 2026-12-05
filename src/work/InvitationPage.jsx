import { useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth.js";
import { workApi } from "./api.js";
import { projectPath } from "./workspaceViews.js";
import "../styles/entry.css";

export default function InvitationPage({ onAccepted }) {
  const { hash } = useLocation();
  const navigate = useNavigate();
  const { user, token, isLoading, logout } = useAuth();
  const invitation = /^#[a-f0-9]{64}$/i.test(hash) ? hash.slice(1) : "";
  const returnTo = "/invite#" + invitation;
  const api = useMemo(() => workApi(import.meta.env.VITE_API_BASE_URL || "http://localhost:3001", token), [token]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function accept() {
    setBusy(true);
    setError("");
    try {
      const project = await api("/squash/projects/invitations/accept", { method: "POST", body: { token: invitation } });
      onAccepted?.(project);
      navigate(projectPath(project), { replace: true });
    } catch (failure) {
      setError(failure.message);
      setBusy(false);
    }
  }

  return <main className="sq-entry">
    <section className="sq-entry-card">
      <Link to="/" className="sq-wordmark"><i aria-hidden="true" />Squash</Link>
      <h1>Squash project invitation</h1>
      {!invitation ? <p role="status">This invitation link is incomplete or invalid.</p> : isLoading ? <p role="status">Checking your session.</p> : <>
        {error && <p className="sq-entry-error" role="alert">{error}</p>}
        {user ? <>
          <p>Accept using the Crossworld account associated with the invited email.</p>
          <button type="button" className="sq-entry-primary" disabled={busy} onClick={accept}>Accept project invitation</button>
          <button type="button" disabled={busy} onClick={() => { setError(""); logout(); }}>Switch account</button>
        </> : <>
          <p>Use the invited email address to sign in or create an account.</p>
          <p><Link to="/login" state={{ from: returnTo }}>Log in</Link></p>
          <p><Link to="/register" state={{ from: returnTo }}>Create an account</Link></p>
        </>}
      </>}
    </section>
  </main>;
}
