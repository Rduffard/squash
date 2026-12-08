import "./ProjectDescription.css";

function* descriptionLinks(text) {
  const links = /\[([^\]\n]+)\]\((?=https?:\/\/)|https?:\/\/[^\s<>]+/gi;
  for (let match; (match = links.exec(text));) {
    const [token, label] = match;
    if (!label) {
      const url = token.replace(/[.,!?;:)]+$/, "");
      yield { start: match.index, end: match.index + url.length, url, label: url, markdown: false };
      continue;
    }

    const destinationStart = links.lastIndex;
    let depth = 0;
    for (let index = destinationStart; index < text.length; index++) {
      const character = text[index];
      if (/[\s<>]/.test(character)) break;
      if (character === "(") depth++;
      if (character !== ")") continue;
      if (depth > 0) {
        depth--;
        continue;
      }
      links.lastIndex = index + 1;
      yield { start: match.index, end: links.lastIndex, url: text.slice(destinationStart, index), label, markdown: true };
      break;
    }
  }
}

function DescriptionText({ text }) {
  const content = [];
  let offset = 0;
  for (const { start, end, url, label } of descriptionLinks(text)) {
    content.push(text.slice(offset, start));
    content.push(<a key={start} href={url}>{label}</a>);
    offset = end;
  }
  return <p>{content}{text.slice(offset)}</p>;
}

function descriptionPreview(text) {
  let plain = "";
  let offset = 0;
  for (const { start, end, label, markdown } of descriptionLinks(text)) {
    if (!markdown) continue;
    plain += text.slice(offset, start) + label;
    offset = end;
  }
  return plain + text.slice(offset);
}

export default function ProjectDescription({ description }) {
  const text = description?.trim();
  if (!text) return null;
  const firstParagraph = text.split(/\n\s*\n/, 1)[0];
  const long = text.length > 280 || text.split("\n").length > 4;
  if (!long) return <div className="sq-project-description"><DescriptionText text={text} /></div>;

  const plain = descriptionPreview(firstParagraph);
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
