const WEB_VIEWER = 'webviewer';
export const SAVE_PAGE_LABEL = '保存到 PaperTrail';

export function currentWebPage(view) {
  const state = view.getState();
  if (state?.mode === 'blank' || !/^https?:\/\//i.test(state?.url ?? '')) {
    throw new Error('请先在网页浏览器里打开论文或项目主页。');
  }
  if (view.contentEl?.classList.contains('is-loading')) {
    throw new Error('网页正在加载，加载完成后就可以保存。');
  }
  return state.url;
}

export function registerWebViewerAction(plugin, save) {
  const workspace = plugin.app.workspace;
  const actions = new Map();
  let enabled = true;

  const refresh = () => {
    if (!enabled) return;
    const openViews = new Set(workspace.getLeavesOfType(WEB_VIEWER).map(leaf => leaf.view));
    for (const [view, button] of actions) {
      if (openViews.has(view) && view.containerEl.contains(button)) continue;
      button.remove();
      actions.delete(view);
    }
    for (const view of openViews) {
      if (actions.has(view) || typeof view.addAction !== 'function') continue;
      const button = view.addAction('bookmark-plus', SAVE_PAGE_LABEL, () => save(view, button));
      button.classList.add('papertrail-save-page');
      button.setAttribute('aria-label', SAVE_PAGE_LABEL);
      const label = button.ownerDocument.createElement('span');
      label.className = 'papertrail-save-page-label';
      label.textContent = SAVE_PAGE_LABEL;
      label.setAttribute('aria-hidden', 'true');
      button.append(label);
      actions.set(view, button);
    }
  };

  plugin.register(() => {
    enabled = false;
    for (const button of actions.values()) button.remove();
    actions.clear();
  });
  plugin.registerEvent(workspace.on('layout-change', refresh));
  plugin.registerEvent(workspace.on('active-leaf-change', refresh));
  workspace.onLayoutReady(refresh);
}
