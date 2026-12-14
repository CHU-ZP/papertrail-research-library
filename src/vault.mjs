import { BASE, LIBRARY_VIEW, noteBody, noteFilename, originalBaseWithAi, planNotes, PROJECTS, projectFields, redundantFields, ROOT } from './library.mjs';

export class ProjectNotes {
  constructor(app, readFields, serializeFields) {
    this.app = app;
    this.vault = app.vault;
    this.readFields = readFields;
    this.serializeFields = serializeFields;
  }

  async createFolder(path) {
    const folder = this.vault.getAbstractFileByPath(path);
    if (Array.isArray(folder?.children)) return;
    if (folder) throw new Error(`“${path}”已经被同名文件占用。`);
    try {
      await this.vault.createFolder(path);
    } catch (error) {
      if (!Array.isArray(this.vault.getAbstractFileByPath(path)?.children)) throw error;
    }
  }

  async base() {
    await this.createFolder(ROOT);
    const file = this.vault.getAbstractFileByPath(BASE);
    if (!file) return this.vault.create(BASE, LIBRARY_VIEW);
    if (Array.isArray(file.children)) throw new Error(`“${BASE}”已经被同名文件夹占用。`);
    const before = await this.vault.read(file);
    if (originalBaseWithAi(before) !== before) await this.vault.process(file, originalBaseWithAi);
    return file;
  }

  async currentNotes() {
    const notes = [];
    for (const file of this.vault.getMarkdownFiles()) {
      const indexed = this.app.metadataCache.getFileCache(file)?.frontmatter;
      if (!file.path.startsWith(`${PROJECTS}/`) && typeof indexed?.papertrail_project_id !== 'string') continue;
      const fields = this.readFields(await this.vault.read(file));
      if (fields.papertrail_active !== true || typeof fields.papertrail_project_id !== 'string') continue;
      const id = fields.papertrail_project_id;
      const sourceIds = fields.papertrail_source_ids;
      notes.push({ file, path: file.path, fields, id, sourceIds: Array.isArray(sourceIds) ? sourceIds : [id] });
    }
    return notes;
  }

  async createNote(project, fields) {
    const name = noteFilename(project);
    let path = `${PROJECTS}/${name}.md`;
    for (let suffix = 2; this.vault.getAbstractFileByPath(path); suffix++) {
      path = `${PROJECTS}/${name} (${suffix}).md`;
    }
    return this.vault.create(path, `---\n${this.serializeFields(fields).trimEnd()}\n---\n\n${noteBody(project)}`);
  }

  async updateFields(note, fields, project, syncSources = false) {
    const removeSourceList = syncSources && !fields.papertrail_source_ids;
    if (!(removeSourceList && 'papertrail_source_ids' in note.fields) &&
        (!project || !redundantFields(note.fields, project).length)) {
      if (Object.entries(fields).every(([key, value]) =>
        JSON.stringify(note.fields[key]) === JSON.stringify(value))) return false;
    }
    await this.app.fileManager.processFrontMatter(note.file, frontmatter => {
      if (project) {
        for (const key of redundantFields(frontmatter, project)) delete frontmatter[key];
      }
      if (removeSourceList) delete frontmatter.papertrail_source_ids;
      Object.assign(frontmatter, fields);
    });
    return true;
  }

  async compact(entries) {
    const plan = planNotes(entries, await this.currentNotes());
    let updated = 0;
    for (const project of plan.projects) {
      const note = plan.assigned.get(project.id);
      if (note && await this.updateFields(note, {}, project)) updated++;
    }
    return updated;
  }

  async sync(entries) {
    await this.base();
    await this.createFolder(PROJECTS);
    const plan = planNotes(entries, await this.currentNotes());
    const bySource = new Map();
    const byProject = new Map();
    let created = 0;
    let updated = 0;
    for (const project of plan.projects) {
      const fields = projectFields(project);
      const note = plan.assigned.get(project.id);
      let file = note?.file;
      if (note) {
        if (await this.updateFields(note, fields, project, true)) updated++;
      } else {
        file = await this.createNote(project, fields);
        created++;
      }
      for (const link of project.resources) bySource.set(link.id, file);
      byProject.set(project.id, file);
    }
    for (const { note, project } of plan.merged.values()) {
      const main = byProject.get(project.id);
      const mainLink = this.app.fileManager.generateMarkdownLink(main, note.path);
      await this.updateFields(note, { papertrail_active: false, papertrail_merged_into: mainLink });
    }
    return { created, updated, projects: plan.projects.length, bySource };
  }
}
