# PaperTrail Research Library

PaperTrail groups research papers, code repositories, and project websites into project notes in Obsidian. Each project note has a section for reading notes that you can edit in Obsidian. The library table lists your projects along with their original tags and source links.

The plugin interface is in Simplified Chinese. This guide gives English translations of its buttons and commands.

## Using the plugin

- Click the PaperTrail icon in the left ribbon to open **Graph and Search**. Click **Library** from that view or run **Open Library** from the command palette to see the library table. The `PaperTrail` folder in your vault holds the Bases file for the library and a subfolder for project notes.
- In Obsidian's desktop Web Viewer, open a paper or project page and click **Save to PaperTrail** to the right of the address bar. The page stays open, and a notification tells you whether it was saved.
- Run **Paste Link to Library** from the command palette and enter an HTTPS link to an arXiv paper, GitHub repository, or project website. PaperTrail looks up public metadata and opens the associated project note. If the site blocks the request, PaperTrail saves the link on its own.
- Run **Import Previous Library** and select a JSON export from PaperTrail. The import preserves the original tags and relationships between sources. Importing the same file again reuses your existing notes. If a new source connects two existing projects, the library table shows the primary note and the other note keeps its body and links to the primary note in its properties.

## PDF highlights and reading notes

1. In a project note, run **Open the current project's PDF** from the command palette. PaperTrail reuses arXiv PDFs in `Attachments/arXiv` and downloads the PDF if needed. You can also open a PDF from your vault directly in Obsidian.
2. Select text and click **Link to reading notes**. If the PDF matches multiple projects, choose a project note.
3. Enter a title and click **Save and open note**. PaperTrail adds a level-three heading under **阅读笔记** and opens the editor so you can write below it. Enter the title of an existing heading to link another selection to that topic.

Click a highlight to jump to its heading. PaperTrail saves the association in its plugin data, so each topic appears as an ordinary Markdown heading. Run **Convert old PDF annotations to reading-note headings** to keep your previous annotations as text under headings.

## Project note properties

New project notes show tags and source links when available, along with the fields PaperTrail uses to identify the project. The library keeps the original titles and authors. Run **Simplify existing project note properties** to remove empty PaperTrail fields and copies of information already stored in the library. This command preserves the note body and custom properties.

## AI tags, search, and graph

- In **Settings → PaperTrail Research Library**, choose or add a DeepSeek API key in Obsidian's keychain. With automatic tagging enabled, PaperTrail generates AI tags for new projects that have public metadata. To tag an existing project, open its note and run **Generate AI Tags for Current Project**. PaperTrail stores the original tags and AI tags in separate note properties.
- In **Graph and Search**, enter a research question, method, or application you remember. Semantic search uses DeepSeek to find matching projects and gives a reason for each match. Local keyword search includes the original tags. Run **AI Semantic Search** from the command palette to focus the search box.
- A graph edge connects two tags that appear in the same project. Search highlights the tags and edges that belong to matching projects. Clear the search box to restore the full graph. Drag to rotate, scroll to zoom, or click a tag to list related projects. The graph uses AI tags when available and falls back to original tags that match one of the four tag categories.

## Network use and fees

When you save a research link, PaperTrail requests the selected page. It reads paper metadata from arXiv and uses the GitHub API to read public repository descriptions and READMEs.

AI tagging sends public paper or repository metadata, such as titles, authors, and abstracts or descriptions, to DeepSeek. Semantic search also sends the query you enter. Your project note text stays in your vault. AI features require your own DeepSeek account and API key, and DeepSeek may charge for API usage. Obsidian stores the API key in its keychain. Local library import, keyword search, and the tag graph work offline.

## Installing in another vault

For manual installation, download `manifest.json`, `main.js`, and `styles.css` from the GitHub Release. Place them in `.obsidian/plugins/papertrail-research-library` in your vault. In Obsidian, refresh the list under **Settings → Community plugins** and enable **PaperTrail Research Library**. The library table uses Obsidian's **Bases** core plugin.

If you installed version 0.2.4, disable it and copy `data.json` from the old `.obsidian/plugins/papertrail` folder into the new plugin folder before enabling version 0.2.5. PaperTrail will load your existing projects, tags, and relationships and use the keychain entry you selected in the old settings.

## Development

```sh
npm ci
npm run build
npm test
```

## License

This project uses the [MIT License](LICENSE).
