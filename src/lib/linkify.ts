export type TextPart = { text: string; href?: string };

/** Split a message into plain text and web links. Only http and https count. */
export const linkify = (message: string): TextPart[] => {
  const parts: TextPart[] = [];
  let end = 0;
  for (const match of message.matchAll(/https?:\/\/[^\s<>"]+/gi)) {
    // "see https://example.com." should not take the full stop with it.
    const url = match[0].replace(/[.,!?;:'\])}]+$/, '');
    if (!URL.canParse(url)) continue;
    if (match.index > end) parts.push({ text: message.slice(end, match.index) });
    parts.push({ text: url, href: url });
    end = match.index + url.length;
  }
  if (end < message.length) parts.push({ text: message.slice(end) });
  return parts;
};
