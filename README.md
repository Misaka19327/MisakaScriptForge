# MisakaScriptForge — Obsidian 文字游戏剧本工坊

专为文字游戏 / 视觉小说（AVG / Galgame）写作者打造的 Obsidian 插件：支持 **零模型快速 HTML 模板预设** 与 **OpenAI 兼容模型高级预设**（内置 DeepSeek 官方预设），并提供**交互分支树 + Mermaid 分歧流程图**实时统计与一键写回。

## 核心功能

1. **双模式预设体系（快速预设 + 高级 AI 预设）**
   - **快速预设（零模型，毫秒级即时生效）**：使用 Markdown + 内嵌 HTML 模板（如蓝色行内数值、红色下划线提示、彩色段落卡片、场景胶囊、可折叠分支模板）。有选区时直接包裹替换；无选区时直接插入空白模板并把光标自动定位到 `{{text}}` 占位处。
   - **高级预设（调用 OpenAI 兼容模型）**：结合基础提示词与预设提示词交由大模型处理，随后弹出**左右编译对比弹窗**，右侧实时同步下方源码编辑器的修改，确认后替换原文。
   - **HTML + 隐形 `data-sf-preset` 精准统计**：预设生成的 HTML 标签附带编译后不可见的 `data-sf` / `data-sf-preset` 属性，样式直接保存在 `.md` 笔记中，同时无需额外关联文件即可被精准归类统计。

2. **双风格分支预设 & Mermaid 分歧流程图**
   - 内置两种分支写法预设供切换选择：
     - **分支构建（标题锚点版）**：`> [!branch]` + `#### ↳ B1-1：...`
     - **分支构建（HTML 折叠块版）**：`> [!branch]` + `<details data-sf="branch-route">` 可折叠区块
   - 侧边栏「统计与分支树」支持定时自动刷新，并可在 **交互列表树**（点击跳转对应行 + 聚合每条路线内的数值/提示/字数）与 **Mermaid 分歧图** 之间切换，还支持**一键将 Mermaid 分歧图插入/更新到当前笔记**。

3. **基础提示词、预设管理与自然语言快速创建**
   - 设置中支持编辑全局基础提示词、增删排序启用/停用预设，以及通过自然语言快速生成「快速模板预设」或「高级 AI 预设」。

4. **通用 OpenAI 接口 + DeepSeek 预设**
   - 默认内置 **DeepSeek 官方预设**（`https://api.deepseek.com/v1`，支持 `deepseek-chat` 与 `deepseek-reasoner`），同时兼容 OpenAI、SiliconFlow、Moonshot、OpenRouter、Ollama 与自定义端点。

## 构建与安装到 Obsidian

```bash
npm install
npm run build
```

构建后将以下文件复制到 `<Vault>/.obsidian/plugins/misaka-script-forge/`：
- `manifest.json`
- `main.js`
- `styles.css`
