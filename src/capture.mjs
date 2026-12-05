import { clean, readArxivHtml, readArxivLinks } from './arxiv.mjs';
import { identify, readRepoPaper, relatedSources } from './projects.mjs';

async function publicText(fetchText, url, headers = {}) {
  try { return await fetchText(url, headers); }
  catch { return ''; }
}

async function paperMetadata(source, fetchText) {
  const html = await publicText(fetchText, source.url);
  const metadata = readArxivHtml(html);
  return {
    ...metadata,
    metadataComplete: Boolean(metadata.title && metadata.description),
    publicSource: Boolean(metadata.title && metadata.description),
    related: relatedSources(readArxivLinks(html), source, ['github', 'website']),
  };
}

async function repositoryMetadata(source, fetchText) {
  const api = `https://api.github.com/repos/${source.key}`;
  const text = await publicText(fetchText, api, { Accept: 'application/vnd.github+json' });
  let repo;
  try { repo = JSON.parse(text); }
  catch { return {}; }
  if (repo?.private !== false || typeof repo.full_name !== 'string') return {};
  const readme = await publicText(fetchText, `${api}/readme`, { Accept: 'application/vnd.github.raw+json' });
  const papers = readRepoPaper(readme, source);
  const homepage = typeof repo.homepage === 'string' ? [repo.homepage] : [];
  return {
    title: clean(repo.full_name, 400),
    description: clean(repo.description, 2500),
    authors: [repo.full_name.split('/')[0]],
    metadataComplete: true,
    publicSource: true,
    related: [...papers, ...relatedSources(homepage, source, papers.length ? ['website'] : ['website', 'arxiv'])],
  };
}

function projectPageMetadata(html, source) {
  const template = document.createElement('template');
  template.innerHTML = html;
  const doc = template.content;
  const meta = name => doc.querySelector(`meta[name="${name}"], meta[property="${name}"]`)?.content || '';
  const root = doc.querySelector('main, article') || doc;
  const rawLinks = [...root.querySelectorAll('a[href]')].slice(0, 150).flatMap(link => {
    const label = `${link.textContent} ${link.getAttribute('aria-label') || ''}`.trim();
    if (!/^(?:(?:view|read|download|source|official)\s+)?(?:paper|arxiv|pdf|code|github|repository)\b/i.test(label)) return [];
    return [link.getAttribute('href')];
  });
  if (meta('citation_pdf_url')) rawLinks.push(meta('citation_pdf_url'));
  const links = rawLinks.flatMap(link => {
    try { return [new URL(link, source.url).href]; }
    catch { return []; }
  });
  const title = clean(meta('og:title') || doc.querySelector('h1')?.textContent || doc.querySelector('title')?.textContent, 400);
  return {
    title,
    description: clean(meta('og:description') || meta('description'), 2500),
    metadataComplete: Boolean(title),
    related: relatedSources(links, source, ['arxiv', 'github']),
  };
}

async function websiteWithEvidence(source, fetchText) {
  const metadata = projectPageMetadata(await publicText(fetchText, source.url), source);
  const linked = metadata.related.find(link => link.type === 'arxiv') || metadata.related.find(link => link.type === 'github');
  if (!linked) return metadata;
  const evidence = await (linked.type === 'arxiv' ? paperMetadata(linked, fetchText) : repositoryMetadata(linked, fetchText));
  return { ...metadata, publicEvidence: evidence.publicSource ? [{ ...linked, ...evidence }] : [] };
}

export async function captureLink(url, fetchText) {
  const source = identify(url.trim(), true);
  if (!source) throw new Error('请粘贴 arXiv 论文、GitHub 仓库或研究项目主页的 HTTPS 链接。');
  let metadata;
  if (source.type === 'arxiv') metadata = await paperMetadata(source, fetchText);
  else if (source.type === 'github') metadata = await repositoryMetadata(source, fetchText);
  else metadata = await websiteWithEvidence(source, fetchText);
  return {
    ...source,
    title: metadata.title || (source.type === 'arxiv' ? `arXiv ${source.key}` : source.key),
    description: metadata.description || '',
    authors: metadata.authors || [],
    tags: [],
    related: metadata.related || [],
    savedAt: Date.now(),
    tagUpdatedAt: 0,
    metadataComplete: Boolean(metadata.metadataComplete),
    publicSource: Boolean(metadata.publicSource),
    publicEvidence: metadata.publicEvidence || [],
  };
}
