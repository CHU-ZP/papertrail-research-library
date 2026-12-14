export const ANNOTATION_PREFIX = 'papertrail-quote-';
export const PDF_FOLDER = 'Attachments/arXiv';

export function parsePdfSelection(subpath) {
  const match = /^#page=([1-9]\d*)&selection=(\d+),(\d+),(\d+),(\d+)$/.exec(subpath);
  if (!match) return null;
  const [page, ...offsets] = match.slice(1).map(Number);
  if (![page, ...offsets].every(Number.isSafeInteger)) return null;
  const [start, from, end, to] = offsets;
  if (start > end || (start === end && from >= to)) return null;
  return { page, offsets };
}

export function annotationLinks(cache, parseLinktext) {
  const blocks = new Map();
  for (const block of Object.values(cache?.blocks ?? {})) {
    if (block.id.startsWith(ANNOTATION_PREFIX)) blocks.set(block.position.start.line, block.id);
  }
  return (cache?.links ?? []).flatMap(link => {
    const id = blocks.get(link.position.start.line);
    if (!id) return [];
    const { path, subpath } = parseLinktext(link.link);
    const selection = parsePdfSelection(subpath);
    return selection ? [{ id, path, line: link.position.start.line, ...selection }] : [];
  });
}

export function readingTitle(value) {
  return value.trim().replace(/^#{1,6}[ \t]+/, '').replace(/[ \t]+#+$/, '').trim();
}

export function readingHeadings(headings) {
  const topics = [];
  let inReading = false;
  for (const heading of headings ?? []) {
    if (heading.level <= 2) {
      if (inReading) break;
      inReading = heading.level === 2 && heading.heading === '阅读笔记';
    }
    if (inReading && heading.level === 3) topics.push({ title: heading.heading, line: heading.position.start.line });
  }
  return topics;
}

export function readingSection(markdown, contentStart = 0) {
  const headings = [];
  let start = null;
  let end = markdown.length;
  let offset = contentStart;
  let lineNumber = markdown.slice(0, contentStart).split('\n').length - 1;
  let fence = '';
  for (const line of markdown.slice(contentStart).split(/(?<=\n)/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)/.exec(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1].startsWith(fence) && !marker[2].trim()) fence = '';
    }
    const heading = !fence && /^ {0,3}(#{1,6})[ \t]+(.+?)\r?\n?$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const title = heading[2].trim().replace(/[ \t]+#+$/, '');
      if (start !== null && level <= 2) {
        end = offset;
        break;
      }
      if (start === null && level === 2 && title === '阅读笔记') start = offset + line.length;
      if (start !== null && level === 3) headings.push({ title, line: lineNumber });
    }
    offset += line.length;
    lineNumber++;
  }
  return { start, end, headings };
}

export function appendReadingSections(markdown, sections, contentStart = 0) {
  const newline = markdown.includes('\r\n') ? '\r\n' : '\n';
  const { start, end } = readingSection(markdown, contentStart);
  const before = markdown.slice(0, end);
  const after = markdown.slice(end);
  const separator = !before || before.endsWith(newline.repeat(2)) ? '' :
    before.endsWith(newline) ? newline : newline.repeat(2);
  const sectionHeader = start === null ? `## 阅读笔记${newline.repeat(2)}` : '';
  const addition = sections.map(section => section.replaceAll('\n', newline)).join(newline.repeat(2));
  return before + separator + sectionHeader + addition + newline.repeat(after ? 3 : 2) + after;
}

export function renamedTopic(previous, current) {
  if (previous.length !== current.length) return null;
  const changed = previous.flatMap((heading, index) => heading.title === current[index].title
    ? [] : [{ from: heading.title, to: current[index].title }]);
  if (changed.length !== 1) return null;
  const [rename] = changed;
  if (previous.filter(heading => heading.title === rename.from).length !== 1 ||
      current.filter(heading => heading.title === rename.to).length !== 1) return null;
  return rename;
}

function unquote(line) {
  return line.replace(/^> ?/, '');
}

export function migrateLegacyAnnotations(markdown, groups, contentStart = 0) {
  const section = readingSection(markdown, contentStart);
  if (section.start === null) return { markdown, mappings: [] };
  const newline = markdown.includes('\r\n') ? '\r\n' : '\n';
  const lines = markdown.split(/\r?\n/);
  const startLine = markdown.slice(0, section.start).split('\n').length - 1;
  const endLine = markdown.slice(0, section.end).split('\n').length - 1 + (section.end === markdown.length ? 1 : 0);
  const reserved = new Set(section.headings.map(heading => heading.title));
  const replacements = [];
  const mappings = [];
  for (const { id, line, highlights } of groups) {
    if (line < startLine || line >= endLine || !lines[line]?.startsWith('> [!quote] ')) continue;
    let last = line + 1;
    while (lines[last]?.startsWith('>')) last++;
    const body = lines.slice(line + 1, last).map(unquote);
    const divider = body.indexOf('**批注**');
    if (divider < 0) continue;
    while (last < endLine && lines[last] === '') last++;
    if (lines[last] !== '^' + id) continue;
    let title = readingTitle(body.slice(0, divider).join(' ').replace(/\\([\\`*_{}\[\]<>~!|=$#&])/g, '$1'))
      .replace(/\s+/g, ' ').slice(0, 72).trim() || '论文阅读笔记';
    const original = title;
    for (let suffix = 2; reserved.has(title); suffix++) title = `${original}（${suffix}）`;
    reserved.add(title);
    const comment = body.slice(divider + 1);
    while (comment.length && !comment[0].trim()) comment.shift();
    while (comment.length && !comment.at(-1).trim()) comment.pop();
    const heading = `### ${title}`;
    replacements.push({ line, last, section: comment.length ? `${heading}\n\n${comment.join('\n')}` : heading });
    mappings.push(...highlights.map(item => ({ ...item, title, legacyId: id })));
  }
  if (!mappings.length) return { markdown, mappings };
  for (const { line, last } of [...replacements].reverse()) lines.splice(line, last - line + 1);
  return {
    markdown: appendReadingSections(lines.join(newline), replacements.map(item => item.section), contentStart),
    mappings,
  };
}
