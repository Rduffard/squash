import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import "./Landing.css";

export default function Landing() {
  const [demos, setDemos] = useState([]);
  useEffect(() => {
    const controller = new AbortController();
    const api = import.meta.env.VITE_API_BASE_URL || "http://localhost:3001";
    fetch(api + "/squash/projects/demos", { signal: controller.signal, credentials: "omit", cache: "no-store" })
      .then(response => response.ok ? response.json() : [])
      .then(projects => { if (!controller.signal.aborted) setDemos(projects); }, () => {});
    return () => controller.abort();
  }, []);
  return (
    <main className="landing">
      <h1 className="landing__title">Welcome to Squash 🐛</h1>
      <p className="landing__subtitle">Your bug reporting app for devs & QA.</p>

      <Link to="/login" className="landing__login-btn">
        Log In
      </Link>
      {demos.map(demo => <Link key={demo.id} to={"/public/project/" + demo.id}>Explore {demo.name}</Link>)}
    </main>
  );
}
