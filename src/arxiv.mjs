export const clean = (value, max) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';

function decodeHtml(value = '') {
  const names = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’' };
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (match, name) => {
    if (!name.startsWith('#')) return Object.hasOwn(names, name) ? names[name] : match;
    const code = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : match;
  });
}

export function readArxivHtml(html) {
  const metadata = new Map();
  for (const meta of html.match(/<meta\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi) || []) {
    const attrs = new Map();
    for (const attr of meta.matchAll(/\b(name|content)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
      attrs.set(attr[1].toLowerCase(), decodeHtml(attr[2] ?? attr[3]));
    }
    const name = attrs.get('name');
    if (!name || !attrs.has('content')) continue;
    if (!metadata.has(name)) metadata.set(name, []);
    metadata.get(name).push(attrs.get('content'));
  }
  const abstract = html.match(/<blockquote\b[^>]*class=["'][^"']*\babstract\b[^"']*["'][^>]*>([\s\S]*?)<\/blockquote>/i)?.[1];
  return {
    title: clean(metadata.get('citation_title')?.[0], 400),
    description: clean(metadata.get('citation_abstract')?.[0] || decodeHtml(abstract?.replace(/<[^>]+>/g, ' ') || '').trim().replace(/^Abstract\s*:\s*/i, ''), 5000),
    authors: (metadata.get('citation_author') || []).map(name => clean(name, 100)).filter(Boolean).slice(0, 40)
  };
}

export function readArxivLinks(html) {
  const comments = html.match(/<(td|div)\b[^>]*class=["'][^"']*\bcomments\b[^"']*["'][^>]*>([\s\S]*?)<\/\1>/i)?.[2] || '';
  return [...comments.matchAll(/\bhref\s*=\s*["'](https:\/\/[^"']+)["']/gi)].map(match => decodeHtml(match[1]));
}
