import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { Link, NavLink, useMatch } from "react-router-dom";
import signature from "./crossworld-creative.png";
import "../../styles/publicEntry.css";

export function PublicHeader() {
  const demo = useMatch("/public/*");

  return (
    <header className="sq-public-header">
      <Link to="/" className="sq-public-brand" aria-label="Squash home">
        <span aria-hidden="true" />Squash
      </Link>
      <nav aria-label="Public navigation">
        <NavLink to="/" end>Home</NavLink>
        <Link to="/public/demo" aria-current={demo ? "page" : undefined}>Public demo</Link>
        <NavLink to="/login" className="sq-public-sign-in">Sign in <ArrowUpRight aria-hidden="true" size={15} /></NavLink>
      </nav>
    </header>
  );
}

export function PublicSignature() {
  return (
    <footer className="sq-public-signature">
      <a href="https://crossworldcreative.com/">
        <img src={signature} alt="" width="44" height="38" />
        <span>Crossworld Creative</span>
      </a>
    </footer>
  );
}

export function PublicDemoLink({ children = "Explore the public demo" }) {
  return (
    <Link to="/public/demo" className="sq-public-secondary">
      {children} <ArrowDownRight aria-hidden="true" size={18} />
    </Link>
  );
}
