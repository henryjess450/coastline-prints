/**
 * Owner-editable text that mentions a web address: wherever `display` appears
 * in `text`, it becomes a link to `href`. (Editable wording is plain text, so
 * links are filled in by matching the address.)
 */
export function linked(text: string, display: string, href: string, style: React.CSSProperties) {
  if (!display || !text.includes(display)) return text;
  const parts = text.split(display);
  return parts.map((part, i) => (
    <span key={i}>
      {part}
      {i < parts.length - 1 && (
        <a href={href} style={style}>
          {display}
        </a>
      )}
    </span>
  ));
}
