import { FuzzySuggestModal, getFrontMatterInfo, MarkdownView, Modal, Notice, parseLinktext, requestUrl } from 'obsidian';
import { annotationLinks, appendReadingSections, migrateLegacyAnnotations, PDF_FOLDER,
  readingHeadings, readingSection, readingTitle, renamedTopic } from './annotations.mjs';
import { pdfSelection, registerPdfViewer } from './pdf-viewer.mjs';
import { identify } from './projects.mjs';

function arxivKey(fields) {
  const urls = Array.isArray(fields?.papertrail_arxiv) ? fields.papertrail_arxiv : [];
  const source = urls.map(url => identify(url)).find(item => item?.type === 'arxiv');
  if (source) return source.key;
  const id = fields?.papertrail_project_id;
  return typeof id === 'string' && id.startsWith('arxiv:') ? id.slice(6) : null;
}

function pdfArxivKey(file) {
  const match = /^((?:[a-z-]+(?:\.[a-z]{2})?_\d{7}|\d{4}\.\d{4,5}))(?:v\d+)?$/i.exec(file.basename);
  return match?.[1].replace('_', '/').toLowerCase();
}

class NotePicker extends FuzzySuggestModal {
  constructor(app, notes, choose) {
    super(app);
    this.notes = notes;
    this.choose = choose;
    this.setPlaceholder('选择要写阅读笔记的 PaperTrail 项目');
  }

  getItems() { return this.notes; }
  getItemText(note) { return note.file.basename; }
  onChooseItem(note) { this.choose(note); }
}

class ReadingTopicModal extends Modal {
  constructor(app, note, save, open) {
    super(app);
    this.note = note;
    this.save = save;
    this.openTopic = open;
  }

  onOpen() {
    this.setTitle('关联阅读笔记');
    this.contentEl.createEl('p', { text: this.note.basename });
    const form = this.contentEl.createEl('form');
    const label = form.createEl('label', { text: '阅读笔记标题' });
    const input = label.createEl('input', { cls: 'papertrail-topic-input', attr: { type: 'text', required: 'required' } });
    const status = form.createEl('div', { attr: { role: 'status' } });
    const button = form.createEl('button', { text: '保存并打开笔记', cls: 'mod-cta', attr: { type: 'submit' } });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (button.disabled) return;
      const title = readingTitle(input.value);
      if (!title) {
        status.textContent = '请输入标题。';
        input.focus();
        return;
      }
      button.disabled = true;
      let topic;
      try {
        topic = await this.save(title);
      } catch (error) {
        status.textContent = error.message;
        button.disabled = false;
        return;
      }
      this.close();
      this.openTopic(topic).catch(error => new Notice(error.message));
    });
    input.focus();
  }

  onClose() { this.contentEl.empty(); }
}

export function registerReading(plugin) {
  const { workspace, vault, metadataCache } = plugin.app;
  const legacyLinks = new Map();
  const headings = new Map();
  const downloads = new Map();
  const refresh = registerPdfViewer(plugin, {
    highlights: file => file ? reviewsFor(file) : [],
    open: annotation => openTopic(annotation).catch(showError),
    annotate: view => annotate(view).catch(showError),
  });
  const showError = error => new Notice(error.message);

  function index(file, cache, content) {
    if (file.extension !== 'md' || (!cache?.frontmatter?.papertrail_project_id && !legacyLinks.has(file) && !headings.has(file))) return false;
    const links = annotationLinks(cache, parseLinktext);
    if (links.length) legacyLinks.set(file, links);
    else legacyLinks.delete(file);
    const previous = headings.get(file);
    const current = content === undefined ? readingHeadings(cache?.headings) :
      readingSection(content, getFrontMatterInfo(content).contentStart).headings;
    if (current.length) headings.set(file, current);
    else headings.delete(file);
    const rename = previous && renamedTopic(previous, current);
    if (rename) {
      const path = file.path;
      void updateHighlights(item => item.notePath === path && item.title === rename.from
        ? { ...item, title: rename.to } : item);
    }
    return true;
  }

  function updateHighlights(update) {
    return plugin.enqueue(async () => {
      const next = plugin.highlights.map(update);
      if (next.some((item, index) => item !== plugin.highlights[index])) await plugin.saveHighlights(next);
      refresh();
    }).catch(showError);
  }

  workspace.onLayoutReady(() => {
    for (const file of vault.getMarkdownFiles()) index(file, metadataCache.getFileCache(file));
    refresh();
  });
  plugin.registerEvent(metadataCache.on('changed', (file, content, cache) => {
    if (index(file, cache, content)) refresh();
  }));
  plugin.registerEvent(vault.on('delete', file => {
    headings.delete(file);
    legacyLinks.delete(file);
    refresh();
  }));
  plugin.registerEvent(vault.on('rename', (file, oldPath) => {
    const move = path => path === oldPath || path.startsWith(oldPath + '/') ? file.path + path.slice(oldPath.length) : path;
    void updateHighlights(item => {
      const notePath = move(item.notePath);
      const pdfPath = move(item.pdfPath);
      return notePath === item.notePath && pdfPath === item.pdfPath ? item : { ...item, notePath, pdfPath };
    });
  }));
  plugin.registerEvent(metadataCache.on('resolved', refresh));

  function reviewsFor(pdf) {
    const annotations = [];
    for (const item of plugin.highlights) {
      if (item.pdfPath !== pdf.path) continue;
      const note = vault.getFileByPath(item.notePath);
      if (note && headings.get(note)?.some(heading => heading.title === item.title)) annotations.push({ ...item, note });
    }
    for (const [note, links] of legacyLinks) {
      for (const link of links) {
        if (metadataCache.getFirstLinkpathDest(link.path, note.path) === pdf) annotations.push({ ...link, note });
      }
    }
    return annotations;
  }

  async function openTopic({ note, title, id, created }) {
    let eState = { subpath: '#^' + id };
    let heading;
    if (title) {
      const markdown = await vault.cachedRead(note);
      heading = readingSection(markdown, getFrontMatterInfo(markdown).contentStart).headings.find(item => item.title === title);
      if (!heading) throw new Error(`找不到阅读笔记标题“${title}”。`);
      eState = { line: heading.line };
    }
    const leaf = workspace.getLeavesOfType('markdown').find(tab => tab.view.file === note) ?? workspace.getLeaf('tab');
    await leaf.openFile(note, { active: true, eState, ...(created ? { state: { mode: 'source' } } : {}) });
    if (created && leaf.view.editor) {
      leaf.view.editor.setCursor({ line: heading.line + 2, ch: 0 });
      leaf.view.editor.focus();
    }
  }

  async function saveEditors(note) {
    for (const leaf of workspace.getLeavesOfType('markdown')) {
      if (leaf.view.file === note) await leaf.view.save?.();
    }
  }

  function saveTopic(selection, note, title) {
    return plugin.enqueue(async () => {
      await saveEditors(note);
      if (vault.getFileByPath(selection.file.path) !== selection.file ||
          vault.getFileByPath(note.path) !== note) throw new Error('论文或项目笔记已移出文档库。');
      let created = false;
      await vault.process(note, markdown => {
        const contentStart = getFrontMatterInfo(markdown).contentStart;
        const matches = readingSection(markdown, contentStart).headings.filter(item => item.title === title);
        if (matches.length > 1) throw new Error('阅读笔记里有多个同名标题，请输入另一个标题。');
        if (matches.length) return markdown;
        created = true;
        return appendReadingSections(markdown, [`### ${title}`], contentStart);
      });
      const mappings = selection.ranges.map(range => ({
        notePath: note.path, pdfPath: selection.file.path, title, ...range,
      }));
      const additions = mappings.filter(item => !plugin.highlights.some(existing =>
        existing.pdfPath === item.pdfPath && existing.notePath === item.notePath && existing.title === item.title &&
        existing.page === item.page && existing.offsets.join(',') === item.offsets.join(',')));
      if (additions.length) await plugin.saveHighlights([...plugin.highlights, ...additions]);
      refresh();
      return { note, title, created };
    });
  }

  async function annotate(view, selection = pdfSelection(view)) {
    if (!selection) throw new Error('请先在 Obsidian 的 PDF 阅读器里选中一段文字。');
    view.contentEl.ownerDocument.getSelection()?.removeAllRanges();
    const notes = await plugin.notes.currentNotes();
    if (!notes.length) throw new Error('请先把论文或项目链接存入 PaperTrail，再关联阅读笔记。');
    const linked = new Set(reviewsFor(selection.file).map(item => item.note));
    const key = pdfArxivKey(selection.file);
    const matching = notes.filter(note => linked.has(note.file) || (key && arxivKey(note.fields) === key));
    const choose = ({ file }) => new ReadingTopicModal(plugin.app, file,
      title => saveTopic(selection, file, title), openTopic).open();
    if (matching.length === 1) choose(matching[0]);
    else new NotePicker(plugin.app, matching.length ? matching : notes, choose).open();
  }

  async function convertLegacy() {
    let count = 0;
    for (const [note, links] of [...legacyLinks]) {
      const groups = new Map();
      for (const { id, path, line, page, offsets } of links) {
        if (!groups.has(id)) groups.set(id, { id, line, highlights: [], unresolved: false });
        const group = groups.get(id);
        const pdf = metadataCache.getFirstLinkpathDest(path, note.path);
        if (pdf?.extension === 'pdf') group.highlights.push({ notePath: note.path, pdfPath: pdf.path, page, offsets });
        else group.unresolved = true;
      }
      await saveEditors(note);
      const before = await vault.read(note);
      const ready = [...groups.values()].filter(group => !group.unresolved).sort((a, b) => a.line - b.line);
      const conversion = migrateLegacyAnnotations(before, ready, getFrontMatterInfo(before).contentStart);
      if (!conversion.mappings.length) continue;
      const ids = new Set(conversion.mappings.map(item => item.legacyId));
      const current = plugin.highlights.filter(item => item.notePath !== note.path || !ids.has(item.legacyId));
      await plugin.saveHighlights([...current, ...conversion.mappings]);
      await vault.process(note, markdown => {
        if (markdown !== before) throw new Error('转换期间笔记发生了修改，请重新运行转换命令。');
        return conversion.markdown;
      });
      count += ids.size;
    }
    refresh();
    return count;
  }

  function cachedArxivPdf(key) {
    const basename = key.replace('/', '_');
    const file = vault.getFileByPath(`${PDF_FOLDER}/${basename}.pdf`);
    if (file) return file;
    return vault.getFiles().filter(item => item.extension === 'pdf' &&
      item.path.startsWith(PDF_FOLDER + '/') && pdfArxivKey(item) === key)
      .sort((a, b) => b.basename.localeCompare(a.basename, 'en', { numeric: true }))[0];
  }

  function arxivPdf(key) {
    const cached = cachedArxivPdf(key);
    if (cached) return cached;
    if (downloads.has(key)) return downloads.get(key);
    const task = (async () => {
      const address = identify('https://arxiv.org/abs/' + key);
      if (address?.key !== key) throw new Error('这条 arXiv 编号无效。');
      const response = await requestUrl({ url: 'https://arxiv.org/pdf/' + key, throw: false });
      if (response.status !== 200 || new TextDecoder().decode(response.arrayBuffer.slice(0, 5)) !== '%PDF-') {
        throw new Error(`无法下载 arXiv PDF（HTTP ${response.status}）。`);
      }
      const basename = key.replace('/', '_');
      await plugin.notes.createFolder('Attachments');
      await plugin.notes.createFolder(PDF_FOLDER);
      const path = `${PDF_FOLDER}/${basename}.pdf`;
      const existing = vault.getFileByPath(path);
      if (existing) return existing;
      try {
        return await vault.createBinary(path, response.arrayBuffer);
      } catch (error) {
        const concurrent = vault.getFileByPath(path);
        if (concurrent) return concurrent;
        throw error;
      }
    })().finally(() => downloads.delete(key));
    downloads.set(key, task);
    return task;
  }

  async function openPaper(note, key) {
    const saved = plugin.highlights.find(item => item.notePath === note.path);
    const linkedPdf = (saved && vault.getFileByPath(saved.pdfPath)) ??
      legacyLinks.get(note)?.map(link => metadataCache.getFirstLinkpathDest(link.path, note.path))
        .find(file => file?.extension === 'pdf');
    const pdf = key ? await arxivPdf(key) : linkedPdf;
    if (!pdf) throw new Error('这篇项目笔记尚未关联 PDF。');
    const leaf = workspace.getLeavesOfType('pdf').find(tab => tab.view.file === pdf) ?? workspace.getLeaf('tab');
    await leaf.openFile(pdf, { active: true });
  }

  plugin.addCommand({ id: 'annotate-pdf', name: '将 PDF 高亮关联到阅读笔记', checkCallback: checking => {
    const view = workspace.activeLeaf?.view;
    if (view?.getViewType() !== 'pdf') return false;
    const selection = pdfSelection(view);
    if (!selection) return false;
    if (!checking) annotate(view, selection).catch(showError);
    return true;
  } });
  plugin.addCommand({ id: 'convert-legacy-highlights', name: '将旧版 PDF 批注转换为阅读笔记标题', callback: () => {
    plugin.enqueue(convertLegacy).then(count => {
      new Notice(count ? `已将 ${count} 条旧批注转换为阅读笔记标题。` : '没有可转换的旧版 PDF 批注。');
    }).catch(showError);
  } });
  plugin.addCommand({ id: 'open-paper-pdf', name: '打开当前项目的论文 PDF', checkCallback: checking => {
    const file = workspace.getActiveViewOfType(MarkdownView)?.file;
    const fields = file && metadataCache.getFileCache(file)?.frontmatter;
    if (typeof fields?.papertrail_project_id !== 'string') return false;
    const key = arxivKey(fields);
    if (!key && !legacyLinks.has(file) && !plugin.highlights.some(item => item.notePath === file.path)) return false;
    if (!checking) openPaper(file, key).catch(showError);
    return true;
  } });
}
