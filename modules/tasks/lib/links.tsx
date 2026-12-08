import { Fragment, type ReactNode } from "react";

/** Web addresses in plain text: where they are and where they lead. */
export function findLinks(text: string): { from: number; to: number; href: string }[] {
  const out: { from: number; to: number; href: string }[] = [];
  for (const m of text.matchAll(/(?:https?:\/\/|\bwww\.)[^\s<>"]+/gi)) {
    let url = m[0];
    // A full stop or bracket right after an address belongs to the sentence, not to the address.
    for (;;) {
      const last = url.slice(-1);
      if (/[.,;:!?'*\]}]/.test(last) || (last === ")" && url.split(")").length > url.split("(").length)) url = url.slice(0, -1);
      else break;
    }
    if (url.replace(/^(https?:\/\/|www\.)/i, "").length < 3) continue;
    out.push({ from: m.index, to: m.index + url.length, href: /^http/i.test(url) ? url : `https://${url}` });
  }
  return out;
}

/** Plain text with its web addresses as links that open in a new tab. `rest` draws the text between them. */
export function Linkify({ text, rest = (t) => t, className = "text-primary" }: { text: string; rest?: (t: string) => ReactNode; className?: string }) {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const l of findLinks(text)) {
    if (l.from > at) parts.push(<Fragment key={at}>{rest(text.slice(at, l.from))}</Fragment>);
    parts.push(<a key={`l${l.from}`} href={l.href} target="_blank" rel="noopener noreferrer" className={`break-all underline underline-offset-2 hover:opacity-80 ${className}`}>{text.slice(l.from, l.to)}</a>);
    at = l.to;
  }
  if (at < text.length) parts.push(<Fragment key={at}>{rest(text.slice(at))}</Fragment>);
  return <>{parts}</>;
}
