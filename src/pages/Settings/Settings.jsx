import { ArrowUpRight, CircleUserRound } from "lucide-react";
import { useAuth } from "../../hooks/useAuth.js";
import { getUserDisplayName } from "../../utils/userDisplay.js";
import "./Settings.css";

export default function Settings() {
  const { user } = useAuth();
  return <section className="settings-page">
    <h1>Account settings</h1>
    <div className="settings-account">
      <header>
        <CircleUserRound size={23} aria-hidden="true" />
        <div><h2>{getUserDisplayName(user)}</h2><p>{user?.email}</p></div>
      </header>
      <a href="https://crossworldcreative.com/settings">
        Manage Crossworld credentials and appearance <ArrowUpRight size={16} aria-hidden="true" />
      </a>
    </div>
  </section>;
}
