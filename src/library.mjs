import { clean } from './arxiv.mjs';
import { groupProjects, identify } from './projects.mjs';
import { selectTags } from './taxonomy.mjs';

export const ROOT = 'PaperTrail';
export const PROJECTS = `${ROOT}/项目`;
export const BASE = `${ROOT}/文献库.base`;

function stringList(value, label) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) {
    throw new Error(`${label}应当是文字列表。`);
  }
  return value;
}

function sourceAddress(record) {
  if (!record || typeof record.url !== 'string') throw new Error('缺少来源链接。');
  const source = identify(record.url, true);
  if (!source || source.id !== record.id || source.type !== record.type) {
    const url = new URL(record.url);
    if (record.type !== 'website' || !record.id?.startsWith('website:') ||
        url.protocol !== 'https:' || url.username || url.password || url.port) {
      throw new Error('来源链接与记录编号不一致。');
    }
  }
  return { id: record.id, key: record.key ?? source?.key, type: record.type, url: record.url };
}

function recordFrom(value) {
  const source = sourceAddress(value);
  const related = value.related ?? [];
  if (!Array.isArray(related)) throw new Error('项目关系应当是列表。');
  return {
    ...source,
    title: typeof value.title === 'string' && value.title.trim() ? value.title : source.url,
    description: typeof value.description === 'string' ? value.description : '',
    authors: stringList(value.authors, '作者'),
    tags: stringList(value.tags, '标签'),
    related: related.map(sourceAddress),
    savedAt: Number.isFinite(value.savedAt) ? value.savedAt : 0,
    tagUpdatedAt: Number.isFinite(value.tagUpdatedAt) ? value.tagUpdatedAt : 0,
    metadataComplete: value.metadataComplete === true,
    publicSource: isPublicSource(value),
    publicEvidence: Array.isArray(value.publicEvidence) ? value.publicEvidence.filter(isPublicSource).map(item => ({
      ...sourceAddress(item), title: clean(item.title, 400), description: clean(item.description, 5000),
      authors: stringList(item.authors, '作者'), metadataComplete: true, publicSource: true,
    })) : [],
    aiTags: selectTags(value.aiTags),
    aiTaggedAt: Number.isFinite(value.aiTaggedAt) ? value.aiTaggedAt : 0,
  };
}

function isPublicSource(record) {
  if (!record?.metadataComplete || typeof record.url !== 'string') return false;
  const published = identify(record.url);
  if (!published || published.id !== record.id || published.type !== record.type) return false;
  // Older Obsidian backups lacked the flag. Their arXiv metadata came from the public page.
  return record.publicSource === true || (record.type === 'arxiv' && record.publicSource == null);
}

export function parseLibrary(value) {
  if (typeof value === 'string') {
    try { value = JSON.parse(value.replace(/^\uFEFF/, '')); }
    catch { throw new Error('无法读取 JSON。请选择 PaperTrail 的文献库导出文件。'); }
  }
  const rows = Array.isArray(value) ? value : value?.entries;
  if (!Array.isArray(rows) || !rows.length) throw new Error('导出文件里没有文献记录。');
  const seen = new Set();
  return rows.map((value, index) => {
    try {
      const record = recordFrom(value);
      if (seen.has(record.id)) throw new Error('来源编号重复。');
      seen.add(record.id);
      return record;
    } catch (error) {
      throw new Error(`第 ${index + 1} 条记录无法导入。${error.message}`);
    }
  });
}

export function mergeLibrary(current, imported) {
  const records = new Map(current.map(entry => [entry.id, entry]));
  for (const entry of imported) {
    const previous = records.get(entry.id);
    if (!previous) {
      records.set(entry.id, entry);
      continue;
    }
    const related = new Map(previous.related.map(source => [source.id, source]));
    for (const source of entry.related) if (!related.has(source.id)) related.set(source.id, source);
    const useImportedTags = entry.tagUpdatedAt > previous.tagUpdatedAt ||
      (!previous.tags.length && previous.tagUpdatedAt === 0 && entry.tags.length > 0);
    const evidence = new Map((previous.publicEvidence ?? []).map(source => [source.id, source]));
    for (const source of entry.publicEvidence ?? []) evidence.set(source.id, source);
    const preferred = entry.metadataComplete && (!previous.metadataComplete ||
      (entry.publicSource && !previous.publicSource)) ? entry : previous;
    const aiEntry = (entry.aiTaggedAt || 0) > (previous.aiTaggedAt || 0) ? entry : previous;
    records.set(entry.id, {
      ...preferred,
      tags: useImportedTags ? entry.tags : previous.tags,
      tagUpdatedAt: useImportedTags ? entry.tagUpdatedAt : previous.tagUpdatedAt,
      related: [...related.values()],
      savedAt: previous.savedAt || entry.savedAt,
      publicEvidence: [...evidence.values()],
      aiTags: aiEntry.aiTags || [],
      aiTaggedAt: aiEntry.aiTaggedAt || 0,
    });
  }
  return [...records.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export function planNotes(entries, notes) {
  const projects = groupProjects(entries);
  const candidates = [];
  for (const project of projects) {
    const ids = new Set(project.resources.map(source => source.id));
    for (const note of notes) {
      const count = note.sourceIds.filter(id => ids.has(id)).length;
      if (count) candidates.push({ project, note, count });
    }
  }
  candidates.sort((a, b) => b.count - a.count ||
    Number(b.note.id === b.project.id) - Number(a.note.id === a.project.id) ||
    a.note.path.localeCompare(b.note.path) || a.project.id.localeCompare(b.project.id));
  const assigned = new Map();
  const used = new Set();
  for (const { project, note } of candidates) {
    if (assigned.has(project.id) || used.has(note.path)) continue;
    assigned.set(project.id, note);
    used.add(note.path);
  }
  const merged = new Map();
  for (const { project, note } of candidates) {
    if (!used.has(note.path) && !merged.has(note.path)) merged.set(note.path, { project, note });
  }
  return { projects, assigned, merged };
}

export function projectFields(project) {
  const links = type => project.links.filter(source => source.type === type).map(source => source.url);
  const sourceIds = project.resources.map(source => source.id);
  const fields = {
    papertrail_project_id: project.id,
    papertrail_active: true,
  };
  const lists = {
    papertrail_source_ids: sourceIds.length > 1 ? sourceIds : [],
    papertrail_tags: [...new Set(project.resources.flatMap(source => source.tags))],
    papertrail_ai_tags: projectAiTags(project),
    papertrail_arxiv: links('arxiv'),
    papertrail_github: links('github'),
    papertrail_websites: links('website'),
  };
  for (const [key, value] of Object.entries(lists)) {
    if (value.length) fields[key] = value;
  }
  return fields;
}

export function redundantFields(current, project) {
  const fields = [];
  if (current.papertrail_title === project.title) fields.push('papertrail_title');
  if (JSON.stringify(current.papertrail_authors) === JSON.stringify(project.authors)) fields.push('papertrail_authors');
  if (current.papertrail_source_ids?.length === 1 && current.papertrail_source_ids[0] === current.papertrail_project_id) {
    fields.push('papertrail_source_ids');
  }
  for (const key of ['papertrail_tags', 'papertrail_ai_tags', 'papertrail_arxiv', 'papertrail_github', 'papertrail_websites']) {
    if (Array.isArray(current[key]) && !current[key].length) fields.push(key);
  }
  return fields;
}

export function projectAiTags(project) {
  const recent = project.resources.filter(source => source.aiTags?.length)
    .sort((a, b) => b.aiTaggedAt - a.aiTaggedAt)[0];
  return recent?.aiTags || [];
}

export function originalBaseWithAi(content) {
  if (content === ORIGINAL_LIBRARY_VIEW) return LIBRARY_VIEW;
  const normalized = yaml => yaml.replace("'note.papertrail_active == true'", 'note.papertrail_active == true')
    .replace(/^(\s+- )note\.(papertrail_\w+)$/gm, '$1$2');
  return content === normalized(ORIGINAL_LIBRARY_VIEW) ? normalized(LIBRARY_VIEW) : content;
}

export function noteFilename(project) {
  const title = clean(project.title, 400).replace(/[\\/:*?"<>|\[\]#^\p{Cc}]/gu, ' ').replace(/\s+/g, ' ')
    .replace(/^[. ]+|[. ]+$/g, '');
  const encoder = new TextEncoder();
  let filename = '';
  let length = 0;
  for (const character of title) {
    length += encoder.encode(character).length;
    if (length > 190) break;
    filename += character;
  }
  filename = filename.replace(/[. ]+$/g, '');
  if (/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(filename)) return `论文 ${filename}`;
  return filename || '研究项目';
}

function markdownText(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function noteBody(project) {
  const title = markdownText(clean(project.title, 400)).replace(/([*_[\]`#\\])/g, '\\$1');
  const summary = project.description.trim();
  const abstract = summary ? `## 摘要\n\n${markdownText(summary.replace(/\s+/g, ' '))}\n\n` : '';
  return `# ${title}\n\n${abstract}## 阅读笔记\n\n`;
}

const ORIGINAL_LIBRARY_VIEW = `filters:
  and:
    - 'note.papertrail_active == true'
properties:
  file.name:
    displayName: 项目笔记
  note.papertrail_tags:
    displayName: 原始标签
  note.papertrail_arxiv:
    displayName: 论文
  note.papertrail_github:
    displayName: 代码
  note.papertrail_websites:
    displayName: 项目主页
views:
  - type: table
    name: 研究项目
    order:
      - file.name
      - note.papertrail_tags
      - note.papertrail_arxiv
      - note.papertrail_github
      - note.papertrail_websites
`;

export const LIBRARY_VIEW = ORIGINAL_LIBRARY_VIEW
  .replace('  note.papertrail_arxiv:\n', '  note.papertrail_ai_tags:\n    displayName: AI 标签\n  note.papertrail_arxiv:\n')
  .replace('      - note.papertrail_tags\n', '      - note.papertrail_tags\n      - note.papertrail_ai_tags\n');
