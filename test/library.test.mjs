import assert from 'node:assert/strict';
import { test } from 'node:test';
import { captureLink } from '../src/capture.mjs';
import { mergeLibrary, parseLibrary, planNotes, projectFields, redundantFields } from '../src/library.mjs';
import { identify } from '../src/projects.mjs';
import { ProjectNotes } from '../src/vault.mjs';

const paper = identify('https://arxiv.org/pdf/2401.12345v2');
const repository = identify('https://github.com/testing/paper');
const homepage = identify('https://papers.testing.org/project/', true);
const labels = ['Gaussian Splatting', 'Original Custom Label', '标签 3', '四', '五', '六'];
const source = (address, fields) => ({ ...address, title: address.id, savedAt: 5, metadataComplete: true, ...fields });

test('旧库完整保留标签和原始项目关系', () => {
  const stored = [source(paper, { tags: labels }), source(homepage, { related: [paper, repository] })];
  const entries = parseLibrary(JSON.stringify({ entries: stored, apiKey: 'not a library record' }));
  assert.deepEqual(entries[0].tags, labels);
  assert.deepEqual(entries[1].related, [paper, repository]);
  const { projects } = planNotes(entries, []);
  assert.equal(projects.length, 1);
  assert.deepEqual(projectFields(projects[0]).papertrail_tags, labels);
  assert.deepEqual(projectFields(projects[0]).papertrail_github, [repository.url]);
  assert.deepEqual(mergeLibrary(mergeLibrary([], entries), entries), mergeLibrary([], entries));
  assert.throws(() => parseLibrary({ entries: [...stored, null] }), /第 3 条/);
});

test('粘贴 arXiv PDF 链接会补齐元数据和关联仓库', async () => {
  const entry = await captureLink('https://arxiv.org/pdf/2401.12345v2', async url => {
    assert.equal(url, paper.url);
    return `<meta name="citation_title" content="Title">
      <meta name="citation_author" content="Author">
      <meta name="citation_abstract" content="Abstract text">
      <div class="comments"><a href="${repository.url}">Code</a></div>`;
  });
  assert.equal(entry.title, 'Title');
  assert.deepEqual(entry.authors, ['Author']);
  assert.deepEqual(entry.related, [repository]);
  assert.equal(entry.metadataComplete, true);
  const offline = await captureLink(repository.url, async () => { throw new Error('offline'); });
  assert.equal(offline.url, repository.url);
  assert.equal(offline.metadataComplete, false);
});

test('项目合并保留旧笔记的正文，重试不重复创建项目', async () => {
  const files = new Map();
  const fields = text => JSON.parse(text.split('\n---\n')[0].slice(4));
  const vault = {
    getAbstractFileByPath: path => files.get(path),
    getMarkdownFiles: () => [...files.values()].filter(file => file.path.endsWith('.md')),
    read: async file => file.content,
    createFolder: async path => files.set(path, { path, children: [] }),
    create: async (path, content) => {
      assert(!files.has(path));
      const file = { path, content };
      files.set(path, file);
      return file;
    },
  };
  const app = { vault, metadataCache: { getFileCache: () => null }, fileManager: {
    generateMarkdownLink: file => `[[${file.path}]]`,
    processFrontMatter: async (file, change) => {
      const current = fields(file.content);
      change(current);
      file.content = `---\n${JSON.stringify(current)}${file.content.slice(file.content.indexOf('\n---\n'))}`;
    },
  } };
  const notes = new ProjectNotes(app, fields, JSON.stringify);
  const entries = parseLibrary([source(paper), source(repository)]);
  assert.equal((await notes.sync(entries)).created, 2);
  const oldNotes = vault.getMarkdownFiles();
  for (const file of oldNotes) file.content += '\n用户的手写笔记。\n';
  const linked = mergeLibrary(entries, parseLibrary([source(homepage, { related: [paper, repository] })]));
  assert.equal((await notes.sync(linked)).projects, 1);
  assert.equal((await notes.sync(linked)).created, 0);
  assert.equal(vault.getMarkdownFiles().length, 2);
  assert.equal(oldNotes.filter(file => fields(file.content).papertrail_active).length, 1);
  for (const file of oldNotes) assert.match(file.content, /用户的手写笔记。/);
});


test('单一来源的笔记省去重复属性，同时保留手工属性和图谱标签', () => {
  const [project] = planNotes(parseLibrary([source(paper, {
    title: 'Paper title', authors: ['Author'], tags: labels,
  })]), []).projects;
  const current = {
    papertrail_project_id: project.id,
    papertrail_active: true,
    papertrail_source_ids: [project.id],
    papertrail_title: project.title,
    papertrail_authors: ['Author'],
    papertrail_websites: [],
    papertrail_github: ['https://github.com/user/project'],
    my_rating: 5,
  };
  assert.deepEqual(projectFields(project), {
    papertrail_project_id: project.id,
    papertrail_active: true,
    papertrail_tags: labels,
    papertrail_arxiv: [paper.url],
  });
  assert.deepEqual(redundantFields(current, project), [
    'papertrail_title', 'papertrail_authors', 'papertrail_source_ids', 'papertrail_websites',
  ]);
  assert.ok(!redundantFields({ ...current, papertrail_authors: ['My edit'] }, project).includes('papertrail_authors'));
});
