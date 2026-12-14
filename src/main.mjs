import { getFrontMatterInfo, MarkdownView, Modal, Notice, parseYaml, Plugin, requestUrl, stringifyYaml } from 'obsidian';
import { deepseek, publicMetadata, semanticSearch, suggestTags } from './ai.mjs';
import { PaperTrailSettings, ResearchView, TAG_GRAPH } from './ai-ui.mjs';
import { captureLink } from './capture.mjs';
import { mergeLibrary, parseLibrary, projectAiTags } from './library.mjs';
import { groupProjects, identify } from './projects.mjs';
import { registerReading } from './reading.mjs';
import { ProjectNotes } from './vault.mjs';
import { currentWebPage, registerWebViewerAction } from './web-viewer.mjs';

function readFields(markdown) {
  const info = getFrontMatterInfo(markdown);
  return info.exists ? parseYaml(info.frontmatter) ?? {} : {};
}

async function fetchText(url, headers) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('网页请求超时。')), 8000);
  });
  try {
    const response = await Promise.race([requestUrl({ url, headers, throw: false }), timeout]);
    return response.status >= 200 && response.status < 300 ? response.text : '';
  } finally {
    clearTimeout(timer);
  }
}

class LibraryModal extends Modal {
  constructor(app, { title, caption, inputType, action, busy, submit }) {
    super(app);
    Object.assign(this, { title, caption, inputType, action, busy, submit });
  }

  onOpen() {
    this.setTitle(this.title);
    const form = this.contentEl.createEl('form');
    const label = form.createEl('label');
    label.createEl('p', { text: this.caption });
    const input = label.createEl('input', { attr: { type: this.inputType, required: 'required' } });
    if (this.inputType === 'file') input.accept = '.json,application/json';
    else {
      input.placeholder = 'https://arxiv.org/abs/…';
      input.setAttribute('size', '45');
      input.autocomplete = 'off';
    }
    const status = form.createEl('p', { attr: { role: 'status' } });
    const button = form.createEl('button', { text: this.action, cls: 'mod-cta', attr: { type: 'submit' } });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (button.disabled) return;
      button.disabled = true;
      status.textContent = this.busy;
      try {
        await this.submit(this.inputType === 'file' ? input.files[0] : input.value);
        this.close();
      } catch (error) {
        status.textContent = error.message;
        button.disabled = false;
      }
    });
    if (this.inputType !== 'file') input.focus();
  }

  onClose() { this.contentEl.empty(); }
}

export default class PaperTrailPlugin extends Plugin {
  async onload() {
    const stored = await this.loadData();
    this.entries = stored?.entries?.length ? parseLibrary(stored.entries) : [];
    this.settings = { deepSeekSecret: '', autoTag: true, ...stored?.settings };
    this.highlights = Array.isArray(stored?.highlights) ? stored.highlights : [];
    this.queue = Promise.resolve();
    this.aiLifetime = new AbortController();
    this.pendingTags = new Map();
    this.notes = new ProjectNotes(this.app, readFields, stringifyYaml);
    this.register(() => this.aiLifetime.abort());
    this.addSettingTab(new PaperTrailSettings(this));
    this.registerView(TAG_GRAPH, leaf => new ResearchView(leaf, this));
    this.addCommand({ id: 'library', name: '打开文献库', callback: () => this.openLibrary().catch(error => new Notice(error.message)) });
    this.addCommand({ id: 'import', name: '导入旧文献库', callback: () => this.importDialog() });
    this.addCommand({ id: 'capture', name: '粘贴链接入库', callback: () => this.captureDialog() });
    this.addCommand({ id: 'search', name: 'AI 语义搜索', callback: () => this.openResearch(true).catch(error => new Notice(error.message)) });
    this.addCommand({ id: 'compact-notes', name: '精简已有项目笔记属性', callback: () => {
      this.enqueue(() => this.notes.compact(this.entries)).then(count => {
        new Notice(count ? `已精简 ${count} 篇项目笔记的属性。` : '项目笔记的属性已是精简格式。');
      }).catch(error => new Notice(error.message));
    } });
    this.addCommand({ id: 'tag-graph', name: '打开 3D 标签图谱', callback: () => this.openResearch().catch(error => new Notice(error.message)) });
    this.addCommand({ id: 'ai-tags', name: '为当前项目生成 AI 标签', checkCallback: checking => {
      const file = this.app.workspace.getActiveViewOfType(MarkdownView)?.file;
      const fields = file && this.app.metadataCache.getFileCache(file)?.frontmatter;
      if (fields?.papertrail_active !== true || typeof fields.papertrail_project_id !== 'string') return false;
      if (!checking) this.classify(fields.papertrail_project_id).then(tags => {
        if (tags?.length) new Notice(`已添加 AI 标签。${tags.join('、')}`);
      }).catch(error => { if (!this.aiLifetime.signal.aborted) new Notice(error.message); });
      return true;
    } });
    this.addRibbonIcon('network', '打开 PaperTrail 图谱与搜索', () => this.openResearch().catch(error => new Notice(error.message)));
    registerWebViewerAction(this, (view, button) => this.saveBrowserPage(view, button));
    registerReading(this);
  }

  enqueue(operation) {
    const result = this.queue.then(operation);
    this.queue = result.catch(() => {});
    return result;
  }

  saveState(patch) {
    return this.saveData({ version: 2, entries: this.entries, settings: this.settings, highlights: this.highlights, ...patch });
  }

  async saveHighlights(highlights) {
    await this.saveState({ highlights });
    this.highlights = highlights;
  }

  updateSettings(patch) {
    return this.enqueue(async () => {
      const settings = { ...this.settings, ...patch };
      await this.saveState({ settings });
      this.settings = settings;
      for (const leaf of this.app.workspace.getLeavesOfType(TAG_GRAPH)) leaf.view.refreshSearchAvailability?.();
    });
  }

  deepSeekKey() {
    const id = this.settings.deepSeekSecret;
    return id ? this.app.secretStorage.getSecret(id)?.trim() || '' : '';
  }

  projects() { return groupProjects(this.entries); }

  async openResearch(focusSearch = false) {
    const workspace = this.app.workspace;
    let leaf = workspace.getLeavesOfType(TAG_GRAPH)[0];
    if (!leaf) {
      leaf = workspace.getLeaf('tab');
      await leaf.setViewState({ type: TAG_GRAPH, active: true });
    }
    await workspace.revealLeaf(leaf);
    workspace.setActiveLeaf(leaf, { focus: true });
    leaf.view.refreshSearchAvailability?.();
    if (focusSearch) leaf.view.focusSearch?.();
  }

  async openProject(project) {
    const notes = await this.notes.currentNotes();
    const note = notes.find(item => item.id === project.id || item.sourceIds.includes(project.id));
    if (!note) throw new Error('没有找到该项目的笔记。请打开文献库核对。');
    await this.app.workspace.getLeaf('tab').openFile(note.file);
  }

  async searchByMeaning(query, signal) {
    const apiKey = this.deepSeekKey();
    if (!apiKey) throw new Error('请先在 PaperTrail 设置中选择 DeepSeek API 密钥。');
    const lifetime = AbortSignal.any([signal, this.aiLifetime.signal]);
    return semanticSearch(this.projects(), query, (prompt, input, tokens) => deepseek(apiKey, prompt, input, tokens, lifetime));
  }

  async classify(sourceId, automatic = false) {
    const project = this.projects().find(item => item.resources.some(source => source.id === sourceId));
    if (!project) throw new Error('找不到该项目。');
    if (automatic && (projectAiTags(project).length || !publicMetadata(project).length)) return;
    const apiKey = this.deepSeekKey();
    if (!apiKey) {
      if (automatic) return;
      throw new Error('请先在 PaperTrail 设置中选择 DeepSeek API 密钥。');
    }
    if (this.pendingTags.has(project.id)) return this.pendingTags.get(project.id);
    const snapshot = JSON.stringify(publicMetadata(project, 3500));
    const task = (async () => {
      const signal = this.aiLifetime.signal;
      const tags = await suggestTags(project, (prompt, input, tokens) => deepseek(apiKey, prompt, input, tokens, signal));
      return this.enqueue(async () => {
        signal.throwIfAborted();
        const current = this.projects().find(item => item.resources.some(source => source.id === sourceId));
        if (current?.id !== project.id || JSON.stringify(publicMetadata(current, 3500)) !== snapshot) {
          throw new Error('项目资料已更新，请重新生成标签。');
        }
        const [record] = current.resources;
        const aiTaggedAt = Math.max(Date.now(), ...current.resources.map(source => (source.aiTaggedAt || 0) + 1));
        await this.saveEntries([{ ...record, aiTags: tags, aiTaggedAt }]);
        return tags;
      });
    })().finally(() => this.pendingTags.delete(project.id));
    this.pendingTags.set(project.id, task);
    return task;
  }

  async saveEntries(incoming) {
    const next = mergeLibrary(this.entries, incoming);
    if (JSON.stringify(next) !== JSON.stringify(this.entries)) {
      await this.saveState({ entries: next });
      this.entries = next;
    }
    const result = await this.notes.sync(this.entries);
    for (const leaf of this.app.workspace.getLeavesOfType(TAG_GRAPH)) leaf.view.refresh?.();
    return result;
  }

  async capture(url) {
    const captured = await this.enqueue(async () => {
      const source = identify(url.trim(), true);
      const previous = this.entries.find(entry => entry.id === source?.id);
      const entry = previous?.metadataComplete ? previous : parseLibrary([await captureLink(url, fetchText)])[0];
      const result = await this.saveEntries([entry]);
      return { file: result.bySource.get(entry.id), alreadySaved: Boolean(previous), entry };
    });
    if (!captured.alreadySaved && this.settings.autoTag && this.deepSeekKey()) {
      this.classify(captured.entry.id, true).catch(error => {
        if (!this.aiLifetime.signal.aborted) new Notice(`已保存文献。AI 打标签失败。${error.message}`);
      });
    }
    return captured;
  }

  async saveBrowserPage(view, button) {
    if (button.disabled) return;
    try {
      const url = currentWebPage(view);
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      const { alreadySaved, entry } = await this.capture(url);
      new Notice(alreadySaved ? '这条来源已经收录在 PaperTrail。' :
        entry.metadataComplete ? '已保存到 PaperTrail。' : '已保存链接，部分网页信息暂时无法读取。');
    } catch (error) {
      new Notice(error.message);
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  }

  async openLibrary() {
    const file = await this.enqueue(() => this.notes.base());
    const workspace = this.app.workspace;
    const prior = workspace.getLeavesOfType('bases').find(leaf => leaf.view.file?.path === file.path);
    if (prior) {
      await workspace.revealLeaf(prior);
      workspace.setActiveLeaf(prior, { focus: true });
    } else {
      await workspace.getLeaf('tab').openFile(file);
    }
  }

  importDialog() {
    new LibraryModal(this.app, {
      title: '导入旧文献库',
      caption: '请选择 PaperTrail 导出的 JSON 文件。插件会保留源记录里的标签和关联链接。',
      inputType: 'file', action: '导入', busy: '正在导入文献并生成项目笔记…',
      submit: async file => {
        const entries = parseLibrary(await file.text());
        const result = await this.enqueue(() => this.saveEntries(entries));
        new Notice(`已导入 ${entries.length} 条来源。文献库共有 ${result.projects} 个研究项目。`);
        await this.openLibrary();
      },
    }).open();
  }

  captureDialog() {
    new LibraryModal(this.app, {
      title: '粘贴链接入库',
      caption: '请粘贴 arXiv、GitHub 或研究项目主页链接。',
      inputType: 'url', action: '保存', busy: '正在读取公开资料并查找关联项目…',
      submit: async url => {
        const { file, alreadySaved, entry } = await this.capture(url);
        await this.app.workspace.getLeaf('tab').openFile(file);
        new Notice(alreadySaved ? '已打开这条来源所属的项目笔记。' :
          entry.metadataComplete ? '已保存来源并打开项目笔记。' : '已保存链接，部分网页信息暂时无法读取。');
      },
    }).open();
  }
}
