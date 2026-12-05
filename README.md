# PaperTrail Research Library

PaperTrail groups research papers, repositories, and project sites into project notes in Obsidian. You can search your library and see matching tags and connections in an interactive 3D graph. The plugin interface is in Simplified Chinese.

PaperTrail 把论文、代码仓库和项目主页归到同一篇项目笔记。每篇笔记有「阅读笔记」一节，可以用 Obsidian 的编辑器继续写。文献库表格列出项目笔记、原始标签和来源链接。

## 使用方法

- 点左侧边栏的 PaperTrail 图标，就能打开「图谱与搜索」。从这个页面点「文献库」，或在命令面板运行「PaperTrail: 打开文献库」，即可查看文献表。文献表保存在库里的 `PaperTrail/文献库.base`，项目笔记保存在 `PaperTrail/项目`。
- 在桌面版 Obsidian 的内置网页浏览器里打开论文或项目主页，再点地址栏右侧的「保存到 PaperTrail」。页面会继续留在当前标签页，保存结果会以通知显示。
- 在命令面板运行「PaperTrail: 粘贴链接入库」，输入 arXiv、GitHub 或研究项目主页的 HTTPS 地址。插件会尝试查询公开资料，并打开这条来源所属的项目笔记。遇到网站限制访问时，插件会先把链接存下来。
- 在命令面板运行「PaperTrail: 导入旧文献库」，选择 PaperTrail 导出的 JSON 文件。插件读取原始标签和来源之间的关联。重复导入同一份文件会复用已有的项目笔记。如果新来源把两篇项目笔记关联到一起，文献表会显示主要笔记，另一篇笔记仍保留正文，并在属性里附上去往主要笔记的链接。

## AI 标签、搜索和图谱

- 在 Obsidian 的「设置 → PaperTrail Research Library」里，从钥匙串选择或新建 DeepSeek API 密钥。启用自动打标签后，PaperTrail 会为有公开资料的新项目生成 AI 标签。要给已有项目生成标签，可以打开项目笔记，再运行「PaperTrail: 为当前项目生成 AI 标签」。AI 标签和原始标签分别存为笔记属性。
- 在「图谱与搜索」页面输入你记得的研究问题、方法或应用场景。语义搜索会把查询和公开论文或仓库的资料发给 DeepSeek，并显示匹配理由。关键词搜索在本地运行，也能查到原始标签。命令「PaperTrail: AI 语义搜索」会把焦点放到这个页面的搜索框。
- 图谱的连线表示两个标签曾在同一个项目中出现。搜索完成后，图谱会高亮命中项目的标签和连线。清空搜索框即可恢复总览。拖动可旋转，滚轮可缩放。点击标签后，同一页面的结果区会列出相关项目。图谱会用已有 AI 标签绘制项目，缺少 AI 标签时会使用原始标签中能归到四维分类的条目。

## 网络使用与费用 · Network use and fees

保存研究链接时，插件会请求你选择的网页。保存 GitHub 仓库时，插件会通过 GitHub API 读取公开仓库的简介和 README。插件也会从 arXiv 页面读取论文元数据。

生成 AI 标签时，插件会向 DeepSeek 发送公开论文或仓库的标题、作者和摘要等资料。语义搜索也会发送你输入的查询词。项目笔记正文保存在本地库。AI 功能需要 DeepSeek 账号和 API 密钥，调用按 DeepSeek 的价格计费。密钥保存在 Obsidian 钥匙串。导入本地旧库、关键词搜索和图谱可以在本地使用。

When you save a research link, PaperTrail requests the selected page. It also reads public repository summaries and READMEs through the GitHub API. The AI features send public project metadata and, for semantic search, your query to DeepSeek. They require your own DeepSeek account and API key, and usage may incur provider fees. Your note text stays in your vault, and Obsidian stores the API key in its keychain. Local import, keyword search, and the tag graph work offline.

## 安装到另一个库

手动安装时，从 GitHub Release 下载 `manifest.json`、`main.js` 和 `styles.css`，放到目标库的 `.obsidian/plugins/papertrail-research-library` 目录。打开 Obsidian 的「第三方插件」设置，刷新列表并启用 PaperTrail Research Library。文献表通过 Obsidian 自带的「数据库」核心插件显示。

如果安装过 0.2.4，可以先停用旧插件，把旧目录 `.obsidian/plugins/papertrail` 下的 `data.json` 复制到新插件目录，再启用新插件。新插件会读取原来的项目、标签和项目关系，并沿用旧设置里选中的 Obsidian 钥匙串条目。

## 开发

```sh
npm ci
npm run build
npm test
```

## 许可证

本项目使用 [MIT 许可证](LICENSE)。
