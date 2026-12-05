import { selectTags, TAXONOMY_VERSION } from './taxonomy.mjs';

const blockedSites = new Set([
  'arxiv.org', 'export.arxiv.org', 'github.com', 'doi.org', 'openreview.net',
  'huggingface.co', 'youtube.com', 'youtu.be', 'vimeo.com', 'paperswithcode.com',
  'linkedin.com', 'x.com', 'twitter.com', 'docs.google.com', 'drive.google.com'
]);

function webAddress(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' && !url.port && !url.username && !url.password) return url;
  } catch { /* An invalid URL is not a source. */ }
  return null;
}

export function identify(raw, allowWebsite = false) {
  const url = webAddress(raw);
  if (!url) return null;
  const host = url.hostname.replace(/^www\./, '');
  if (host === 'arxiv.org' || host === 'export.arxiv.org') {
    const match = url.pathname.match(/^\/(?:abs|pdf|html)\/((?:[a-z-]+(?:\.[a-z]{2})?\/\d{7}|\d{4}\.\d{4,5}))(?:v\d+)?(?:\.pdf)?\/?$/i);
    if (!match) return null;
    const key = match[1].toLowerCase();
    return { id: 'arxiv:' + key, key, type: 'arxiv', url: 'https://arxiv.org/abs/' + key };
  }
  if (host === 'github.com') {
    const [, owner, repo] = url.pathname.split('/');
    if (!/^[a-z\d][a-z\d-]*$/i.test(owner || '') || !/^[a-z\d_.-]+$/i.test(repo || '')) return null;
    const key = (owner + '/' + repo.replace(/\.git$/i, '')).toLowerCase();
    return { id: 'github:' + key, key, type: 'github', url: 'https://github.com/' + key };
  }
  if (!allowWebsite || blockedSites.has(host) || !/\.[a-z]{2,63}$/i.test(host)
      || /\.(?:local|localhost|test|invalid|example|onion)$/i.test(host)) return null;
  url.search = '';
  url.hash = '';
  const path = url.pathname.replace(/\/index\.html?$/i, '/').replace(/\/+$/, '');
  const key = host + path;
  return { id: 'website:' + key, key, type: 'website', url: url.href };
}

export function relatedSources(urls, source, types = ['arxiv', 'github', 'website']) {
  const byType = new Map();
  for (const raw of urls) {
    const link = identify(raw, true);
    if (!link || link.id === source.id || !types.includes(link.type)) continue;
    if (link.type === 'github' && !/^\/[^/]+\/[^/]+\/?$/.test(new URL(raw).pathname)) continue;
    if (!byType.has(link.type)) byType.set(link.type, new Map());
    byType.get(link.type).set(link.id, link);
  }
  return [...byType.values()].filter(matches => matches.size === 1).flatMap(matches => [...matches.values()]);
}

export function readRepoPaper(readme, source) {
  const intro = readme.slice(0, 6000).split(/^#{2,}\s+|<(?:h2|h3)(?:\s|>)/im)[0];
  if (/\bunofficial\b|\breimplementation\b|\bawesome list\b/i.test(intro)) return [];
  const urls = intro.match(/https:\/\/(?:www\.)?arxiv\.org\/(?:abs|pdf|html)\/[^\s"'<>)\]]+/gi) || [];
  return relatedSources(urls, source, ['arxiv']);
}

const rank = { arxiv: 0, github: 1, website: 2 };

export function groupProjects(entries) {
  const nodes = new Map();
  const edges = [];
  const inbound = new Map();
  const add = source => {
    if (!nodes.has(source.id)) nodes.set(source.id, {
      source, parent: source.id, paper: source.type === 'arxiv' ? source.id : null
    });
  };
  for (const entry of entries) add(entry);
  for (const entry of entries) {
    for (const link of entry.related || []) {
      add(link);
      if (!inbound.has(link.id)) inbound.set(link.id, { arxiv: new Set(), github: new Set(), website: new Set() });
      inbound.get(link.id)[entry.type].add(entry.id);
      const priority = entry.type === 'website' ? 1 : link.type === 'website' ? 2 : 0;
      edges.push({ entry, link, priority });
    }
  }

  function root(id) {
    let node = nodes.get(id);
    while (node.parent !== node.source.id) {
      node.parent = nodes.get(node.parent).parent;
      node = nodes.get(node.parent);
    }
    return node;
  }

  edges.sort((a, b) => a.priority - b.priority || a.entry.id.localeCompare(b.entry.id) || rank[a.link.type] - rank[b.link.type]);
  for (const { entry, link } of edges) {
    const owners = inbound.get(link.id);
    if (link.type === 'website' && (owners.arxiv.size > 1 || owners.github.size > 1)) continue;
    if (link.type === 'github' && (owners.arxiv.size > 1 || owners.website.size > 1)) continue;
    const a = root(entry.id);
    const b = root(link.id);
    if (a === b || (a.paper && b.paper && a.paper !== b.paper)) continue;
    b.parent = a.source.id;
    a.paper ||= b.paper;
  }

  const groups = new Map();
  for (const entry of entries) {
    const id = root(entry.id).source.id;
    if (!groups.has(id)) groups.set(id, { resources: [], links: [] });
    groups.get(id).resources.push(entry);
  }
  for (const node of nodes.values()) {
    const id = root(node.source.id).source.id;
    if (groups.has(id)) groups.get(id).links.push(node.source);
  }

  return [...groups.values()].map(({ resources, links }) => {
    resources.sort((a, b) => rank[a.type] - rank[b.type] || a.id.localeCompare(b.id));
    links.sort((a, b) => rank[a.type] - rank[b.type] || a.id.localeCompare(b.id));
    const primary = resources.find(entry => entry.type === 'arxiv' && entry.metadataComplete)
      || resources.find(entry => entry.type === 'website') || resources[0];
    const aiSources = [...new Map([
      ...resources.flatMap(entry => entry.publicEvidence || []),
      ...resources.filter(entry => entry.publicSource && entry.metadataComplete)
    ].map(entry => [entry.id, entry])).values()];
    const chosen = resources.filter(entry => entry.taxonomyVersion === TAXONOMY_VERSION)
      .sort((a, b) => (b.tagUpdatedAt || 0) - (a.tagUpdatedAt || 0))[0];
    const tags = chosen ? selectTags(chosen.tags) : selectTags(resources.flatMap(entry => entry.tags || []), { legacy: true });
    return {
      ...primary, id: resources[0].id, tags, classified: Boolean(chosen), aiSources,
      aiError: resources.find(entry => entry.aiError)?.aiError,
      resources, links, savedAt: Math.max(...resources.map(entry => entry.savedAt))
    };
  }).sort((a, b) => b.savedAt - a.savedAt);
}
