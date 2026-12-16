// Chat text helpers: links and @mentions. Everything here returns plain data;
// components render it as React nodes, never as HTML.

export type Piece = { kind: "text" | "link" | "mention"; text: string };

// http(s) links, without trailing punctuation like "see https://x.dev."
const LINK = /https?:\/\/[^\s<>"]+[^\s<>".,:;!?)\]'}]/g;

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// a name ends at the end of the text or before anything that isn't a letter or digit
const after = "(?![\\p{L}\\p{N}_])";

/** True when text @mentions name (any case). */
export function mentions(text: string, name: string): boolean {
  if (!name) return false;
  return new RegExp(`(^|[^\\p{L}\\p{N}_])@${esc(name)}${after}`, "iu").test(text);
}

/** Splits text into plain text, links and @mentions of the given names. */
export function pieces(text: string, names: string[]): Piece[] {
  const out: Piece[] = [];
  const known = [...new Set(names.filter(Boolean))].sort((a, b) => b.length - a.length).map(esc);
  const mention = known.length ? new RegExp(`(^|[^\\p{L}\\p{N}_])(@(?:${known.join("|")}))${after}`, "giu") : null;
  const pushText = (s: string) => {
    if (!s) return;
    if (!mention) return void out.push({ kind: "text", text: s });
    let last = 0;
    for (const m of s.matchAll(mention)) {
      const start = m.index! + m[1].length;
      if (start > last) out.push({ kind: "text", text: s.slice(last, start) });
      out.push({ kind: "mention", text: m[2] });
      last = start + m[2].length;
    }
    if (last < s.length) out.push({ kind: "text", text: s.slice(last) });
  };
  let last = 0;
  for (const m of text.matchAll(LINK)) {
    pushText(text.slice(last, m.index));
    out.push({ kind: "link", text: m[0] });
    last = m.index! + m[0].length;
  }
  pushText(text.slice(last));
  return out;
}

/** The "@query" being typed just before the caret, if any. */
export function mentionQuery(text: string, caret: number): { query: string; start: number } | null {
  const m = /(^|\s)@([^\s@]{0,20})$/.exec(text.slice(0, caret));
  return m ? { query: m[2], start: caret - m[2].length - 1 } : null;
}

export const REACTIONS = ["👍", "❤️", "😂", "🎉", "👀", "🙏"] as const;
