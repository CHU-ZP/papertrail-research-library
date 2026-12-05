import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deepseek, keywordSearch, publicMetadata, semanticSearch, suggestTags } from '../src/ai.mjs';
import { mergeLibrary, parseLibrary, projectFields } from '../src/library.mjs';
import { graphFor, graphForMatches } from '../src/network.mjs';
import { groupProjects, identify } from '../src/projects.mjs';

const paper = identify('https://arxiv.org/abs/2401.12345');
const home = identify('https://papers.example.org/paper', true);
const repo = identify('https://github.com/testuser/example');
const reference = { ...paper, title: 'A public paper', description: 'A public description', authors: ['A. Researcher'], metadataComplete: true };
const labels = ['Original private label', '3d gaussian splatting'];
const aiLabels = ['3D Reconstruction', 'Gaussian Splatting'];

test('分类只发送公开来源，AI 标签独立存储', async () => {
  const imported = parseLibrary([{ ...home, title: 'Private project title', description: 'Private site text',
    publicSource: true, metadataComplete: true, publicEvidence: [reference], tags: labels }]);
  const [project] = groupProjects(imported);
  assert.deepEqual(publicMetadata(project).map(source => source.title), ['A public paper']);
  const tags = await suggestTags(project, async (_instruction, input) => {
    assert.equal(input.sources.length, 1);
    assert.equal(input.sources[0].description, reference.description);
    assert(!JSON.stringify(input).includes('Private'));
    return { tags: [...aiLabels, 'Invented tag'] };
  });
  const updated = mergeLibrary(imported, [{ ...imported[0], aiTags: tags, aiTaggedAt: 10 }]);
  assert.deepEqual(projectFields(groupProjects(updated)[0]).papertrail_ai_tags, aiLabels);
  assert.deepEqual(projectFields(groupProjects(updated)[0]).papertrail_tags, labels);
  assert.deepEqual(mergeLibrary(updated, imported), updated);
});

test('语义搜索排除未验证的仓库，关键词搜索保留原始标签', async () => {
  const projects = groupProjects(parseLibrary([
    { ...reference, tags: labels },
    { ...repo, title: 'Private repository', description: 'Private code', metadataComplete: true },
  ]));
  const result = await semanticSearch(projects, '三维重建', async (_instruction, input) => {
    assert.equal(input.query, '三维重建');
    assert.equal(input.candidates.length, 1);
    assert(!JSON.stringify(input).includes('private'));
    return { matches: [{ id: 90, score: 99 }, { id: 0, score: 70, reason: '部分匹配' },
      { id: 0, score: 90, reason: '主题匹配' }, { id: 0, score: 15 }] };
  });
  assert.deepEqual(result.map(({ project, score, reason }) => [project.id, score, reason]), [[paper.id, 90, '主题匹配']]);
  assert.deepEqual(keywordSearch(projects, 'original private label').map(row => row.project.id), [paper.id]);
});

test('DeepSeek 请求使用固定服务地址和 JSON 输出', async () => {
  const result = await deepseek('simulated-secret', 'Return JSON', { query: 'example' }, 100, undefined,
    async (url, request) => {
      assert.equal(url, 'https://api.deepseek.com/chat/completions');
      assert.equal(request.redirect, 'error');
      assert.equal(request.headers.Authorization, 'Bearer simulated-secret');
      assert.equal(JSON.parse(request.body).response_format.type, 'json_object');
      return { ok: true, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: '{"ok":true}' } }] }) };
    });
  assert.deepEqual(result, { ok: true });
  await assert.rejects(deepseek('simulated-secret', '', {}, 10, undefined, async () => ({ status: 401 })), /密钥无效/);
});

test('图谱对每个项目中的重复标签只计一次', () => {
  const graph = graphFor([{ tags: ['A', 'B', 'A'] }, { tags: ['B', 'A', 'C'] }]);
  assert.equal(graph.byTag.get('A').count, 2);
  assert.equal(graph.links.find(link => link.a.tag === 'A' && link.b.tag === 'B').count, 2);
  assert.equal(graph.links.length, 3);
});

test('图谱只高亮同一个搜索命中项目内的连线，并认同组来源', () => {
  const projects = [
    { id: 'one', tags: ['A', 'B', 'A'] },
    { id: 'current-two', resources: [{ id: 'former-two' }], tags: ['C'] },
    { id: 'cross', tags: ['A', 'C', 'Other'] },
  ];
  const hits = graphForMatches(projects, new Set(['one', 'former-two']));
  assert.deepEqual(hits.nodes.map(node => node.tag), ['A', 'B', 'C']);
  assert.deepEqual(hits.links.map(({ a, b, count }) => [a.tag, b.tag, count]), [['A', 'B', 1]]);
  assert.equal(graphForMatches(projects, new Set()).nodes.length, 0);
});
