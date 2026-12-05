import { PublicHeader, PublicSignature } from "./PublicFrame.jsx";
import EntryScene from "./EntryScene.jsx";

export default function PublicEntry({ children, variant }) {
  return (
    <div className={`sq-public-page sq-public-page--${variant}`}>
      <PublicHeader />
      <main className="sq-public-main">
        <div className="sq-public-copy">{children}</div>
        <figure className="sq-public-figure">
          <EntryScene />
          <figcaption><span aria-hidden="true" /> Linty</figcaption>
        </figure>
      </main>
      <PublicSignature />
    </div>
  );
}
