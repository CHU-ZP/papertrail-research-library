import { ItemView, Notice, PluginSettingTab, SecretComponent, Setting } from 'obsidian';
import { keywordSearch } from './ai.mjs';
import { projectAiTags } from './library.mjs';
import { createNetworkState, drawNetwork } from './network.mjs';

export const TAG_GRAPH = 'papertrail-tag-graph';

function listResults(container, matches, openProject) {
  container.empty();
  const list = container.createEl('ul', { cls: 'papertrail-project-results' });
  for (const { project, score, reason } of matches) {
    const row = list.createEl('li');
    const button = row.createEl('button', { text: project.title, cls: 'papertrail-result-link', attr: { type: 'button' } });
    button.addEventListener('click', () => {
      openProject(project).catch(error => new Notice(error.message));
    });
    if (score != null) row.createSpan({ text: `${Math.round(score)} 分`, cls: 'papertrail-match-score' });
    if (reason) row.createEl('p', { text: reason, cls: 'papertrail-match-reason' });
  }
}

export class ResearchView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.camera = createNetworkState();
    this.selected = '';
    this.searchProjectIds = null;
  }

  getViewType() { return TAG_GRAPH; }
  getDisplayText() { return 'PaperTrail 图谱与搜索'; }
  getIcon() { return 'network'; }

  async onOpen() {
    const page = this.contentEl.createDiv({ cls: 'papertrail-research-view' });
    const form = page.createEl('form', { cls: 'papertrail-search' });
    const label = form.createEl('label');
    label.createSpan({ text: '搜索文献' });
    this.input = label.createEl('input', { attr: { type: 'search', required: 'required', maxlength: '500',
      placeholder: '例如，从稀疏视图重建 3D 场景' } });
    const controls = form.createDiv({ cls: 'papertrail-search-controls' });
    this.semantic = controls.createEl('button', { text: '语义搜索', cls: 'mod-cta', attr: { type: 'submit' } });
    const keyword = controls.createEl('button', { text: '关键词搜索', attr: { type: 'submit' } });
    const library = controls.createEl('button', { text: '文献库', attr: { type: 'button' } });
    library.addEventListener('click', () => this.plugin.openLibrary().catch(error => new Notice(error.message)));
    this.keyHint = form.createEl('p', { text: '在 PaperTrail 设置中选择 DeepSeek API 密钥后，即可使用语义搜索。',
      cls: 'setting-item-description papertrail-key-hint' });

    const content = page.createDiv({ cls: 'papertrail-research-content' });
    this.graph = content.createDiv({ cls: 'papertrail-graph' });
    const panel = content.createEl('section', { cls: 'papertrail-research-results', attr: { 'aria-label': '相关项目' } });
    this.resultTitle = panel.createEl('h2', { text: '相关项目' });
    this.status = panel.createEl('p', { text: '搜索文献或点击图谱中的标签。', attr: { role: 'status' } });
    this.results = panel.createDiv();

    this.input.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing && this.semantic.disabled) {
        event.preventDefault();
        form.requestSubmit(keyword);
      }
    });
    this.input.addEventListener('input', () => {
      if (!this.input.value.trim() && this.searchProjectIds) this.showTag([], '');
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      this.refreshSearchAvailability();
      const useAi = event.submitter === this.semantic || (event.submitter !== keyword && !this.semantic.disabled);
      void this.search(this.input.value.trim(), useAi);
    });
    this.refresh();
  }

  focusSearch() { this.input?.focus(); }

  refreshSearchAvailability() {
    if (!this.graph) return;
    const hasKey = Boolean(this.plugin.deepSeekKey());
    this.semantic.disabled = !hasKey;
    this.keyHint.hidden = hasKey;
  }

  async search(query, useAi) {
    if (!query) return;
    this.pendingSearch?.abort();
    const search = this.pendingSearch = new AbortController();
    this.selected = '';
    this.searchProjectIds = new Set();
    this.graphControls?.setMatches(null);
    this.graphControls?.setSelection('');
    this.resultTitle.textContent = useAi ? '语义搜索结果' : '关键词搜索结果';
    this.results.empty();
    this.status.textContent = useAi ? '正在匹配公开文献…' : '正在查找关键词…';
    try {
      const matches = useAi ? await this.plugin.searchByMeaning(query, search.signal) :
        keywordSearch(this.plugin.projects(), query);
      if (search.signal.aborted) return;
      this.searchProjectIds = new Set(matches.map(({ project }) => project.id));
      this.showSearchHighlights();
      if (matches.length) listResults(this.results, matches, project => this.plugin.openProject(project));
    } catch (error) {
      if (!search.signal.aborted) this.status.textContent = error.message;
    } finally {
      if (this.pendingSearch === search) this.pendingSearch = null;
    }
  }

  showSearchHighlights() {
    const count = this.searchProjectIds.size;
    const highlighted = this.graphControls?.setMatches(this.searchProjectIds);
    this.status.textContent = count ? `找到 ${count} 个项目。` : '没有找到匹配的项目。';
    if (count && !highlighted) this.status.textContent += '这些项目添加标签后就能在图谱中高亮。';
  }

  showTag(projects, tag) {
    this.pendingSearch?.abort();
    if (this.searchProjectIds) {
      this.searchProjectIds = null;
      this.graphControls?.setMatches(null);
    }
    this.selected = tag;
    this.resultTitle.textContent = tag || '相关项目';
    this.results.empty();
    if (!tag) {
      this.status.textContent = '搜索文献或点击图谱中的标签。';
      return;
    }
    const matches = projects.filter(project => project.tags.includes(tag)).map(project => ({ project }));
    this.status.textContent = `${matches.length} 个项目。`;
    listResults(this.results, matches, project => this.plugin.openProject(project));
  }

  refresh() {
    if (!this.graph) return;
    this.refreshSearchAvailability();
    const projects = this.plugin.projects().map(project => {
      const ai = projectAiTags(project);
      return { ...project, tags: ai.length ? ai : project.tags };
    });
    const selected = projects.some(project => project.tags.includes(this.selected)) ? this.selected : '';
    this.graphControls = drawNetwork(this.graph, projects, selected, tag => this.showTag(projects, tag), this.camera);
    if (this.searchProjectIds?.size) this.showSearchHighlights();
    if (this.selected) this.showTag(projects, selected);
  }

  async onClose() {
    this.pendingSearch?.abort();
    this.searchProjectIds = null;
    this.graphControls = null;
    this.graph = null;
    this.contentEl.empty();
  }
}

export class PaperTrailSettings extends PluginSettingTab {
  constructor(plugin) {
    super(plugin.app, plugin);
    this.plugin = plugin;
  }

  display() {
    this.containerEl.empty();
    const plugin = this.plugin;
    const update = value => plugin.updateSettings(value).catch(error => new Notice(error.message));
    new Setting(this.containerEl).setName('DeepSeek API 密钥')
      .setDesc('从 Obsidian 钥匙串选择或新建密钥。语义搜索会向 DeepSeek 发送查询和公开来源的标题、摘要及作者。')
      .addComponent(element => new SecretComponent(this.app, element).setValue(plugin.settings.deepSeekSecret)
        .onChange(secret => update({ deepSeekSecret: secret || '' })));
    new Setting(this.containerEl).setName('自动为新项目添加 AI 标签')
      .setDesc('密钥可用时，PaperTrail 会根据公开论文或代码仓库的资料为未分类的新项目打标签。')
      .addToggle(toggle => toggle.setValue(plugin.settings.autoTag).onChange(autoTag => update({ autoTag })));
  }
}
