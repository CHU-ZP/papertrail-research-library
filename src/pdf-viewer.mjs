const TEXT_NODE = '.textLayerNode[data-idx]';
const PAGE = '.page[data-page-number]';
const LAYER = 'papertrail-pdf-highlights';

function selectedTextNode(node) {
  const element = node.nodeType === 1 ? node : node.parentElement;
  return element?.closest(TEXT_NODE);
}

function boundaryOffset(span, node, offset) {
  const prefix = span.ownerDocument.createRange();
  prefix.selectNodeContents(span);
  prefix.setEnd(node, offset);
  return prefix.toString().length;
}

export function pdfSelection(view) {
  const root = view.contentEl;
  if (!root || !view.file) return null;
  const selection = root.ownerDocument.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;
  const first = selectedTextNode(range.startContainer);
  const last = selectedTextNode(range.endContainer);
  if (!first || !last) return null;
  const firstPage = Number(first.closest(PAGE)?.dataset.pageNumber);
  const lastPage = Number(last.closest(PAGE)?.dataset.pageNumber);
  const text = selection.toString().replace(/[\u0000\u00ad]/g, '').trim();
  if (!firstPage || !lastPage || !text) return null;
  const ranges = [];
  for (let page = firstPage; page <= lastPage; page++) {
    const nodes = root.querySelectorAll(`.page[data-page-number="${page}"] .textLayer ${TEXT_NODE}`);
    if (!nodes.length) return null;
    const start = page === firstPage ? first : nodes[0];
    const end = page === lastPage ? last : nodes[nodes.length - 1];
    const from = page === firstPage ? boundaryOffset(start, range.startContainer, range.startOffset) : 0;
    const to = page === lastPage ? boundaryOffset(end, range.endContainer, range.endOffset) : end.textContent.length;
    if (start !== end || from < to) ranges.push({ page, offsets: [Number(start.dataset.idx), from, Number(end.dataset.idx), to] });
  }
  return ranges.length ? { file: view.file, text, ranges } : null;
}

function textBoundary(span, offset) {
  const walker = span.ownerDocument.createTreeWalker(span, 4); // NodeFilter.SHOW_TEXT
  let node;
  while ((node = walker.nextNode())) {
    if (offset <= node.length) return [node, offset];
    offset -= node.length;
  }
  return null;
}

function annotationRects(nodes, offsets) {
  const [start, from, end, to] = offsets;
  const rects = [];
  for (const node of nodes) {
    const index = Number(node.dataset.idx);
    if (index < start || index > end) continue;
    const begin = textBoundary(node, index === start ? from : 0);
    const finish = textBoundary(node, index === end ? to : node.textContent.length);
    if (!begin || !finish) continue;
    const range = node.ownerDocument.createRange();
    range.setStart(...begin);
    range.setEnd(...finish);
    rects.push(...Array.from(range.getClientRects()).filter(rect => rect.width > 0 && rect.height > 0));
  }
  return rects;
}

function paintPage(page, annotations, open) {
  page.querySelector(`.${LAYER}`)?.remove();
  if (!annotations?.length || !page.clientWidth || !page.clientHeight) return;
  const nodes = page.querySelectorAll(`.textLayer ${TEXT_NODE}`);
  if (!nodes.length) return;
  const doc = page.ownerDocument;
  const layer = doc.createElement('div');
  layer.className = LAYER;
  const bounds = page.getBoundingClientRect();
  const originX = bounds.left + page.clientLeft;
  const originY = bounds.top + page.clientTop;
  const targets = [];
  for (const annotation of annotations) {
    const rects = annotationRects(nodes, annotation.offsets);
    const elements = rects.map((rect, index) => {
      const mark = doc.createElement(index === 0 ? 'button' : 'span');
      mark.className = 'papertrail-pdf-mark';
      if (index === 0) {
        mark.type = 'button';
        mark.setAttribute('aria-label', '打开阅读笔记');
        mark.addEventListener('click', () => open(annotation));
      }
      mark.style.left = `${100 * (rect.left - originX) / page.clientWidth}%`;
      mark.style.top = `${100 * (rect.top - originY) / page.clientHeight}%`;
      mark.style.width = `${100 * rect.width / page.clientWidth}%`;
      mark.style.height = `${100 * rect.height / page.clientHeight}%`;
      layer.append(mark);
      return mark;
    });
    if (elements.length) targets.push({ annotation, elements });
  }
  if (targets.length) page.append(layer);
  return targets;
}

function changedPdf(mutation) {
  if (mutation.target.closest?.(`${PAGE}, .pdfViewer`) && mutation.type === 'attributes') return true;
  if (mutation.target.closest?.('.textLayer')) return true;
  return [...mutation.addedNodes, ...mutation.removedNodes].some(node =>
    node.matches?.(`${PAGE}, .textLayer`) || node.querySelector?.(`${PAGE}, .textLayer`));
}

function bindViewer(view, callbacks) {
  const root = view.contentEl;
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  root.classList.add('papertrail-pdf-view');
  const events = new win.AbortController();
  const { signal } = events;
  const targets = new Map();
  let frame = 0;
  let pointerStart;
  const refresh = () => {
    if (frame) return;
    frame = win.requestAnimationFrame(() => {
      frame = 0;
      const byPage = new Map();
      for (const annotation of callbacks.highlights(view.file)) {
        if (!byPage.has(annotation.page)) byPage.set(annotation.page, []);
        byPage.get(annotation.page).push(annotation);
      }
      targets.clear();
      for (const page of root.querySelectorAll(PAGE)) {
        const painted = paintPage(page, byPage.get(Number(page.dataset.pageNumber)), callbacks.open);
        if (painted?.length) targets.set(page, painted);
      }
    });
  };
  const observer = new win.MutationObserver(records => {
    if (records.some(changedPdf)) refresh();
  });
  // Obsidian replaces the text layer when it loads, zooms, or rotates a PDF page.
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-loaded', 'style'] });
  const action = view.addAction('highlighter', '关联阅读笔记', () => callbacks.annotate(view));
  const selectionAction = doc.createElement('button');
  selectionAction.type = 'button';
  selectionAction.className = 'papertrail-pdf-selection-action mod-cta';
  selectionAction.textContent = '关联笔记';
  selectionAction.hidden = true;
  selectionAction.addEventListener('pointerdown', event => event.preventDefault(), { signal });
  selectionAction.addEventListener('click', () => callbacks.annotate(view), { signal });
  root.append(selectionAction);

  function showSelectionAction() {
    const selection = doc.getSelection();
    selectionAction.hidden = true;
    if (!selection?.rangeCount || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    if (!root.contains(range.startContainer) || !root.contains(range.endContainer) ||
        !selectedTextNode(range.startContainer) || !selectedTextNode(range.endContainer)) return;
    const rect = Array.from(range.getClientRects()).at(-1);
    if (!rect) return;
    const bounds = root.getBoundingClientRect();
    const x = Math.max(bounds.left, Math.min(rect.right, bounds.right - 100));
    const y = Math.max(bounds.top, Math.min(rect.bottom + 6, bounds.bottom - 34));
    selectionAction.style.left = `${x - bounds.left}px`;
    selectionAction.style.top = `${y - bounds.top}px`;
    selectionAction.hidden = false;
  }

  function highlightAt(event) {
    const page = event.target.closest?.(PAGE);
    return targets.get(page)?.findLast(target => target.elements.some(element => {
      const rect = element.getBoundingClientRect();
      return rect.left <= event.clientX && rect.right >= event.clientX &&
        rect.top <= event.clientY && rect.bottom >= event.clientY;
    }));
  }

  doc.addEventListener('selectionchange', showSelectionAction, { signal });
  root.addEventListener('scroll', () => { selectionAction.hidden = true; }, { capture: true, signal });
  root.addEventListener('pointerdown', event => {
    pointerStart = [event.clientX, event.clientY];
  }, { signal });
  root.addEventListener('pointermove', event => {
    if (event.buttons) return;
    const hover = Boolean(highlightAt(event));
    root.classList.toggle('papertrail-pdf-hover', hover);
  }, { signal });
  root.addEventListener('pointerleave', () => root.classList.remove('papertrail-pdf-hover'), { signal });
  root.addEventListener('click', event => {
    if (event.button || !event.detail || event.target.closest('a, button')) return;
    if (doc.getSelection()?.isCollapsed === false) return;
    if (pointerStart && Math.hypot(event.clientX - pointerStart[0], event.clientY - pointerStart[1]) > 4) return;
    const target = highlightAt(event);
    if (target) callbacks.open(target.annotation);
  }, { signal });
  refresh();
  return { refresh, close() {
    observer.disconnect();
    events.abort();
    win.cancelAnimationFrame(frame);
    root.classList.remove('papertrail-pdf-hover', 'papertrail-pdf-view');
    for (const el of root.querySelectorAll(`.${LAYER}`)) el.remove();
    selectionAction.remove();
    action.remove();
  } };
}

export function registerPdfViewer(plugin, callbacks) {
  const workspace = plugin.app.workspace;
  const bindings = new Map();
  let enabled = true;
  const sync = () => {
    if (!enabled) return;
    const open = new Set(workspace.getLeavesOfType('pdf').map(leaf => leaf.view));
    for (const [view, binding] of bindings) {
      if (open.has(view)) continue;
      binding.close();
      bindings.delete(view);
    }
    for (const view of open) {
      if (!view.contentEl || typeof view.addAction !== 'function') continue;
      if (bindings.has(view)) bindings.get(view).refresh();
      else bindings.set(view, bindViewer(view, callbacks));
    }
  };
  plugin.registerEvent(workspace.on('layout-change', sync));
  plugin.registerEvent(workspace.on('active-leaf-change', sync));
  workspace.onLayoutReady(sync);
  plugin.register(() => {
    enabled = false;
    for (const binding of bindings.values()) binding.close();
    bindings.clear();
  });
  return () => { for (const binding of bindings.values()) binding.refresh(); };
}
