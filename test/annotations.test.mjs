import assert from 'node:assert/strict';
import { test } from 'node:test';
import { annotationLinks, appendReadingSections, migrateLegacyAnnotations, parsePdfSelection, readingSection, renamedTopic } from '../src/annotations.mjs';

test('把三级标题追加到阅读笔记的末尾，保留已有正文和换行格式', () => {
  const before = '---\r\npapertrail_active: true\r\n---\r\n\r\n';
  const code = '````md\r\n```\r\n## 阅读笔记\r\n````\r\n\r\n';
  const body = '## 阅读笔记\r\n\r\n### 已有标题\r\n\r\n手写笔记。\r\n\r\n';
  const next = '## 方法\r\n';
  const markdown = before + code + body + next;
  const updated = appendReadingSections(markdown, ['### 实验条件'], before.length);
  assert.equal(updated, before + code + body + '### 实验条件\r\n\r\n\r\n' + next);
  assert.deepEqual(readingSection(updated, before.length).headings.map(item => item.title), ['已有标题', '实验条件']);
  assert.equal(appendReadingSections('# 标题\n', ['### 实验条件']), '# 标题\n\n## 阅读笔记\n\n### 实验条件\n\n');
});

test('旧批注转换为标题，保留多段文字并移除 PDF 链接和块编号', () => {
  const id = 'papertrail-quote-test';
  const before = '## 阅读笔记\n\n';
  const legacy = [
    '> [!quote] [[Paper.pdf#page=2&selection=1,2,3,4|论文第 2 页]]',
    '> Quote \\[1\\]', '>', '> **批注**', '>',
    '> 第一段。', '> ', '> - 第二段。', '', `^${id}`,
  ].join('\n');
  const after = '\n\n## 方法\n\n留在原处。\n';
  const range = { pdfPath: 'Paper.pdf', notePath: 'note.md', page: 2, offsets: [1, 2, 3, 4] };
  const converted = migrateLegacyAnnotations(before + legacy + after, [{ id, line: 2, highlights: [range] }]);
  assert.deepEqual(converted.mappings, [{ ...range, title: 'Quote [1]', legacyId: id }]);
  assert.match(converted.markdown, /### Quote \[1\]\n\n第一段。\n\n- 第二段。/);
  assert.ok(converted.markdown.endsWith('## 方法\n\n留在原处。\n'));
  assert.doesNotMatch(converted.markdown, /Paper\.pdf|papertrail-quote|批注/);
});

test('旧版只识别批注标题行中的 PDF 选区链接', () => {
  const id = 'papertrail-quote-test';
  const cache = {
    blocks: { [id]: { id, position: { start: { line: 5 } } } },
    links: [5, 10].map(line => ({
      link: 'Paper.pdf#page=2&selection=1,2,3,4', position: { start: { line } },
    })),
  };
  const parse = link => ({ path: link.split('#')[0], subpath: link.slice(link.indexOf('#')) });
  assert.deepEqual(annotationLinks(cache, parse), [{ id, path: 'Paper.pdf', line: 5, page: 2, offsets: [1, 2, 3, 4] }]);
  assert.equal(parsePdfSelection('#page=2&selection=3,3,2,1'), null);
});

test('只在可以辨认出单个标题改名时更新高亮关联', () => {
  const headings = (...titles) => titles.map(title => ({ title }));
  assert.deepEqual(renamedTopic(headings('实验条件', '结果'), headings('数据来源', '结果')),
    { from: '实验条件', to: '数据来源' });
  assert.equal(renamedTopic(headings('实验条件', '结果'), headings('结果', '实验条件')), null);
  assert.equal(renamedTopic(headings('实验条件', '结果'), headings('实验条件')), null);
});
