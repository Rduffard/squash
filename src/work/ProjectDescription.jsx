import "./ProjectDescription.css";

function DescriptionText({ text }) {
  const links = /\[([^\]\n]+)\]\((https?:\/\/[^\s<>]+?)\)|https?:\/\/[^\s<>]+/gi;
  const content = [];
  let offset = 0;
  for (const match of text.matchAll(links)) {
    const [token, label, destination] = match;
    const url = destination || token.replace(/[.,!?;:)]+$/, "");
    content.push(text.slice(offset, match.index));
    content.push(<a key={match.index} href={url}>{label || url}</a>);
    if (!destination) content.push(token.slice(url.length));
    offset = match.index + token.length;
  }
  return <p>{content}{text.slice(offset)}</p>;
}

export default function ProjectDescription({ description }) {
  const text = description?.trim();
  if (!text) return null;
  const firstParagraph = text.split(/\n\s*\n/, 1)[0];
  const long = text.length > 280 || text.split("\n").length > 4;
  if (!long) return <div className="sq-project-description"><DescriptionText text={text} /></div>;

  const plain = firstParagraph.replace(/\[([^\]]+)\]\(https?:\/\/[^\s)]+\)/gi, "$1");
  const preview = plain.length > 220 ? plain.slice(0, 220).replace(/\s+\S*$/, "") : plain;
  return <div className="sq-project-description">
    <p className="sq-description-preview">{preview}&hellip;</p>
    <details>
      <summary><span className="sq-description-expand">Read full description</span>
        <span className="sq-description-collapse">Collapse description</span></summary>
      <DescriptionText text={text} />
    </details>
  </div>;
}
