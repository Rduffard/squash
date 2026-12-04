import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import "../../styles/entry.css";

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
    <main className="sq-entry">
      <section className="sq-entry-card">
        <span className="sq-wordmark"><i aria-hidden="true" />Squash</span>
        <h1>Project workspace for Engineering and QA</h1>
        <Link to="/login" className="sq-entry-primary">Enter</Link>
        {demos.map(demo => <Link key={demo.id} to={"/public/project/" + demo.id}>Explore {demo.name}</Link>)}
      </section>
    </main>
  );
}
