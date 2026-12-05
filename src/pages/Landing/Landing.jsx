import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import PublicEntry from "../../components/PublicEntry/PublicEntry.jsx";
import { PublicDemoLink } from "../../components/PublicEntry/PublicFrame.jsx";

export default function Landing() {
  return (
    <PublicEntry variant="landing">
      <p className="sq-public-kicker">A workspace for Engineering + QA</p>
      <h1>Make work <em>click.</em></h1>
      <p className="sq-public-intro">Plan the release, build the feature, and follow every bug from triage to verification.</p>
      <div className="sq-public-actions">
        <Link to="/login" className="sq-public-action">Enter Squash <ArrowRight aria-hidden="true" size={20} /></Link>
        <PublicDemoLink />
      </div>
    </PublicEntry>
  );
}
