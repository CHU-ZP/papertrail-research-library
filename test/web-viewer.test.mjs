import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentWebPage, registerWebViewerAction, SAVE_PAGE_LABEL } from '../src/web-viewer.mjs';

function browserView(url) {
  const view = {
    state: { url, mode: 'webview' },
    loading: false,
    buttons: new Set(),
    getState() { return this.state; },
    addAction(icon, title, click) {
      assert.equal(title, SAVE_PAGE_LABEL);
      const button = {
        click,
        classList: new Set(),
        attributes: new Map(),
        ownerDocument: { createElement: () => ({ setAttribute() {} }) },
        setAttribute(key, value) { this.attributes.set(key, value); },
        append(label) { this.label = label; },
        remove: () => this.buttons.delete(button),
      };
      this.buttons.add(button);
      return button;
    },
  };
  view.contentEl = { classList: { contains: () => view.loading } };
  view.containerEl = { contains: button => view.buttons.has(button) };
  return view;
}

test('网页按钮按标签页添加，点击时读取当前地址，卸载后移除', () => {
  const paper = browserView('https://arxiv.org/abs/2203.13944');
  const project = browserView('https://example.org/project');
  let views = [paper, project];
  const events = new Map();
  const cleanup = [];
  const saved = [];
  const workspace = {
    getLeavesOfType: type => type === 'webviewer' ? views.map(view => ({ view })) : [],
    on: (type, callback) => events.set(type, callback),
    onLayoutReady: refresh => refresh(),
  };
  const plugin = { app: { workspace }, register: callback => cleanup.push(callback), registerEvent() {} };
  registerWebViewerAction(plugin, (view, button) => {
    assert.equal(button.attributes.get('aria-label'), SAVE_PAGE_LABEL);
    saved.push(currentWebPage(view));
  });

  events.get('layout-change')();
  assert.equal(paper.buttons.size, 1);
  assert.equal(project.buttons.size, 1);
  const [first] = paper.buttons;
  assert.equal(first.label.textContent, SAVE_PAGE_LABEL);
  paper.state.url = 'https://arxiv.org/pdf/2401.12345';
  first.click();
  [...project.buttons][0].click();
  assert.deepEqual(saved, ['https://arxiv.org/pdf/2401.12345', 'https://example.org/project']);

  views = [project];
  events.get('active-leaf-change')();
  assert.equal(paper.buttons.size, 0);
  cleanup[0]();
  events.get('layout-change')();
  assert.equal(project.buttons.size, 0);
});

test('空白页和正在导航的网页不会误存', () => {
  const view = browserView('https://arxiv.org/abs/2203.13944');
  view.loading = true;
  assert.throws(() => currentWebPage(view), /网页正在加载/);
  view.loading = false;
  view.state.mode = 'blank';
  assert.throws(() => currentWebPage(view), /请先/);
  view.state = { mode: 'reader', url: 'https://arxiv.org/abs/2203.13944' };
  assert.equal(currentWebPage(view), view.state.url);
});
