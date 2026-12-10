import {
  AiUsageStats,
  FormatPreset,
  ModelProviderPresetId,
  ProviderPresetDefinition,
  ScriptForgeSettings,
} from "./types";

export const PROVIDER_PRESETS: Record<
  ModelProviderPresetId,
  ProviderPresetDefinition
> = {
  deepseek: {
    id: "deepseek",
    label: "DeepSeek 官方 (默认推荐)",
    baseUrl: "https://api.deepseek.com",
    defaultModel: "deepseek-flash",
    suggestedModels: ["deepseek-flash", "deepseek-v4-pro"],
    note: "按 DeepSeek 官方文档配置：Base URL 为 https://api.deepseek.com，模型使用 deepseek-flash（当前为 DeepSeek-V4.1-Flash）或 deepseek-v4-pro。支持思考模式开关与缓存命中统计。",
  },
  openai: {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    suggestedModels: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini"],
    note: "OpenAI 官方接口。",
  },
  siliconflow: {
    id: "siliconflow",
    label: "SiliconFlow (硅基流动)",
    baseUrl: "https://api.siliconflow.cn/v1",
    defaultModel: "deepseek-ai/DeepSeek-V3",
    suggestedModels: [
      "deepseek-ai/DeepSeek-V3",
      "deepseek-ai/DeepSeek-R1",
      "Qwen/Qwen2.5-72B-Instruct",
    ],
    note: "国内高并发 OpenAI 兼容聚合平台。",
  },
  moonshot: {
    id: "moonshot",
    label: "Moonshot (Kimi)",
    baseUrl: "https://api.moonshot.cn/v1",
    defaultModel: "moonshot-v1-8k",
    suggestedModels: ["moonshot-v1-8k", "moonshot-v1-32k"],
    note: "Kimi 开放平台接口。",
  },
  openrouter: {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "deepseek/deepseek-chat",
    suggestedModels: [
      "deepseek/deepseek-chat",
      "anthropic/claude-3.5-sonnet",
      "google/gemini-2.5-flash",
    ],
    note: "多模型聚合路由网关。",
  },
  ollama: {
    id: "ollama",
    label: "Ollama 本地模型",
    baseUrl: "http://localhost:11434/v1",
    defaultModel: "qwen2.5:14b",
    suggestedModels: ["qwen2.5:14b", "llama3.1:8b"],
    note: "本地运行的兼容 OpenAI 接口的模型服务（API Key 可留空或填 ollama）。",
  },
  custom: {
    id: "custom",
    label: "自定义 OpenAI 兼容接口",
    baseUrl: "https://api.example.com/v1",
    defaultModel: "",
    suggestedModels: [],
    note: "任意支持 /v1/chat/completions 的服务端点。",
  },
};

export const DEFAULT_BASE_PROMPT = `你是一位专业的文字游戏 / 视觉小说（AVG / Galgame）剧本排版与结构化助手，服务于正在 Obsidian 中使用 Markdown（允许标准内嵌 HTML）创作剧本的写作者。

【核心输出原则】
1. 忠实保留原文的剧情、人设、台词、情绪与细节，严禁擅自删减关键情节或篡改人物口吻（除非预设明确要求补全/生成分支）。
2. 输出必须是纯净、可直接插入 Obsidian 笔记的 Markdown / 内嵌 HTML 文本，不要用 \`\`\`markdown 代码块包裹整体输出，也不要添加任何开场白或解释性后缀。
3. 允许并推荐使用 Obsidian 支持的标准内嵌 HTML 来呈现颜色、下划线、彩色段落卡片和可折叠区块，并附带编译不可见的语义属性 \`data-sf="..."\`（便于统计与分支树解析）：
   - 角色台词与旁白：**【角色名】：** 或 **【角色名/情绪】：**（如 \`**【桑多涅/惑】：**\`），纯旁白使用 \`**【 】：**\`，未知角色使用 \`**【？？？】：**\`。
   - 心理描写 / 动作补充：使用中文全角括号 \`（……）\`，保持细腻自然。
   - 场景标记：独占一行写作 \`{场景名}\` 或 \`<span style="display:inline-block;padding:2px 10px;border-radius:999px;background:rgba(128,128,128,0.16);font-weight:600;" data-sf="scene">{场景名}</span>\`。
   - 数值变动（蓝色显示）：\`<span style="color:#2563eb;font-weight:600;" data-sf="stat">目标属性+N</span>\`（如 \`<span style="color:#2563eb;font-weight:600;" data-sf="stat">哥伦比亚好感+1</span>\`）。
   - 游戏提示 / 解锁（红色下划线显示）：\`<u style="color:#dc2626;font-weight:600;" data-sf="tip">提示内容</u>\`（如 \`<u style="color:#dc2626;font-weight:600;" data-sf="tip">获得物品“地铁卡”</u>\`、\`<u style="color:#dc2626;font-weight:600;" data-sf="tip">解锁角色：【库塔尔】</u>\`）。
   - 分支选项与路线锚点（务必严格遵守编号与前缀，同段内多处分支请顺延使用 B1、B2、B3……）：
     > [!branch] 分支 B1：分支主题
     > - \`1.\` 选项一文案 \`→ #B1-1\`
     > - \`2.\` 选项二文案 \`→ #B1-2\`
     每条分支路线紧跟其后，必须使用 \`#### ↳ B1-1：选项一文案\`（或折叠块 \`<details data-sf="branch-route" data-sf-target="B1-1"><summary>↳ B1-1：选项一文案</summary>...</details>\`）作为路线起点，不要使用 \`#### 路线\`、\`#### 分支\` 或 \`## B4-2\` 等自创标题；若分支后续汇合回主线，在路线末尾标注 \`> ↪ 汇合至：#主线继续\`。
   - 手机 / 特殊消息界面：使用 Callout 块 \`> [!phone] 手机界面\` 或彩色 HTML 气泡卡片。`;

export const DEFAULT_PRESETS: FormatPreset[] = [
  // ===== 快速预设（零模型，即时插入/包裹） =====
  {
    id: "quick-stat-blue",
    name: "行内蓝色数值",
    icon: "",
    description:
      "即时将选中文本（或空白占位）包裹为蓝色数值 HTML，零延迟不调用模型。",
    mode: "quick",
    category: "stat",
    prompt: "",
    template:
      '<span style="color:#2563eb;font-weight:600;" data-sf="stat" data-sf-preset="quick-stat-blue">{{text}}</span>',
    enabled: true,
    includeInStats: true,
  },
  {
    id: "quick-tip-red",
    name: "红字下划线提示",
    icon: "",
    description:
      "即时插入/包裹红色下划线游戏提示（获得物品、解锁角色、隐藏数值）。",
    mode: "quick",
    category: "tip",
    prompt: "",
    template:
      '<u style="color:#dc2626;font-weight:600;" data-sf="tip" data-sf-preset="quick-tip-red">{{text}}</u>',
    enabled: true,
    includeInStats: true,
  },
  {
    id: "quick-color-box",
    name: "彩色提示段落",
    icon: "",
    description:
      "即时插入带浅蓝底色与左边框的高亮段落容器（适合系统说明/回忆/特殊演出）。",
    mode: "quick",
    category: "custom",
    prompt: "",
    template:
      '<div style="background:rgba(59,130,246,0.08);border-left:3px solid #3b82f6;padding:8px 12px;border-radius:6px;margin:6px 0;" data-sf="custom" data-sf-preset="quick-color-box">\n{{text}}\n</div>',
    customPattern: 'data-sf-preset="quick-color-box"',
    enabled: true,
    includeInStats: true,
  },
  {
    id: "quick-scene-pill",
    name: "场景胶囊标记",
    icon: "",
    description: "即时插入/包裹带圆角底色的场景切换标签。",
    mode: "quick",
    category: "scene",
    prompt: "",
    template:
      '<span style="display:inline-block;padding:2px 10px;border-radius:999px;background:rgba(128,128,128,0.16);font-weight:600;" data-sf="scene" data-sf-preset="quick-scene-pill">{{{text}}}</span>',
    enabled: true,
    includeInStats: true,
  },
  {
    id: "quick-branch-details",
    name: "折叠分支路线模板",
    icon: "",
    description:
      "即时插入一个可折叠的 HTML <details> 分支路线块，自动定位光标。",
    mode: "quick",
    category: "branch",
    prompt: "",
    template:
      '<details data-sf="branch-route" data-sf-preset="quick-branch-details" open>\n<summary>↳ B1-1：{{text}}</summary>\n\n**【 】：** 在此编写该分支剧情……\n\n</details>',
    enabled: true,
    includeInStats: false,
  },
  {
    id: "quick-speaker",
    name: "角色台词前缀",
    icon: "",
    description: "即时插入 **【角色/情绪】：** 格式，空白时自动把光标停留在括号内。",
    mode: "quick",
    category: "dialogue",
    prompt: "",
    template: "**【{{text}}】：** ",
    enabled: true,
    includeInStats: false,
  },

  // ===== 高级预设（调用 AI 模型格式化 + 编译对比弹窗） =====
  {
    id: "composite-script",
    name: "全要素剧本格式化",
    icon: "",
    description:
      "将草稿段落一键整理为完整的文字游戏剧本（角色、旁白、心理、场景、HTML 彩色提示与数值、分支）。",
    mode: "ai",
    category: "composite",
    enabled: true,
    includeInStats: true,
    prompt: `请将用户选中的原始草稿文本完整转换为符合规范的文字游戏 Markdown + HTML 剧本：
- 识别并拆分对话为 \`**【角色/情绪】：** 台词\`，识别旁白与动作描写为 \`**【 】：** 旁白\`；
- 将人物内心活动整理为 \`（心理描写）\`；
- 将时间、地点切换提炼为独占一行的 \`{场景名}\`；
- 将好感度、属性增减整理为蓝色 HTML：\`<span style="color:#2563eb;font-weight:600;" data-sf="stat" data-sf-preset="composite-script">角色/属性+N</span>\`；
- 将物品获得、人物/功能解锁、隐藏数值变化整理为红色下划线 HTML：\`<u style="color:#dc2626;font-weight:600;" data-sf="tip" data-sf-preset="composite-script">提示内容</u>\`；
- 若出现手机聊天/消息弹窗，整理为 \`> [!phone] 手机界面\`；
- 若出现玩家选择/分歧，必须成对输出 \`> [!branch] 分支 B1：主题\`（多处分支顺延 B1/B2/B3）与对应的 \`#### ↳ B1-1：选项文案\` 路线段落（若各分支汇合，末尾加 \`> ↪ 汇合至：#主线继续\`）。`,
  },
  {
    id: "dialogue-narration",
    name: "角色台词与旁白拆分",
    icon: "",
    description:
      "将混合叙述拆分为【角色/情绪】、【 】旁白与（心理描写），保留原文字句风格。",
    mode: "ai",
    category: "dialogue",
    enabled: true,
    includeInStats: true,
    prompt: `专注于对话、旁白与心理描写的精细化拆分：
- 有明确说话人时使用 \`**【角色名】：**\`，情绪明显时标注情绪标签如 \`**【桑多涅/丧】：**\`、\`**【库塔尔/喜】：**\`；
- 环境、动作、神态等叙述统一归入 \`**【 】：**\` 旁白行；
- 角色内心独白或吐槽统一用全角括号 \`（……）\` 包裹；
- 保持原有节奏与断句，不强行编造不存在的数值或分支。`,
  },
  {
    id: "branch-heading",
    name: "分支构建（标题锚点版）",
    icon: "",
    description:
      "使用 > [!branch] + #### ↳ 标题锚点构建线性分支结构，适合大纲导航与 Mermaid 流程解析。",
    mode: "ai",
    category: "branch",
    enabled: true,
    includeInStats: true,
    prompt: `请将用户选中的文本格式化为「标题锚点风格」的结构化互动分支：
1. 先输出分支决策框：
> [!branch] 分支 B1：此处填写简短分支主题
> - \`1.\` 选项一内容 \`→ #B1-1\`
> - \`2.\` 选项二内容 \`→ #B1-2\`
2. 随后依次写出每条路线的展开内容，每条路线以四级标题开头：
#### ↳ B1-1：选项一内容
（该选项下的对话、动作、以及蓝色 HTML 数值 \`<span style="color:#2563eb;font-weight:600;" data-sf="stat">...</span>\` 或红色下划线提示 \`<u style="color:#dc2626;font-weight:600;" data-sf="tip">...</u>\`）
> ↪ 汇合至：\`#主线继续\`（若各分支后续汇合，保留此行）
3. 若原文已有选项与 \`1→\` / \`→1\`，保留作者原本的选项文案与剧情结果，仅规范化格式。`,
  },
  {
    id: "branch-details",
    name: "分支构建（HTML 折叠块版）",
    icon: "",
    description:
      "使用 > [!branch] + HTML <details> 折叠块封装各分支剧情，阅读主线时可清爽折叠展开。",
    mode: "ai",
    category: "branch",
    enabled: true,
    includeInStats: true,
    prompt: `请将用户选中的文本格式化为「HTML 可折叠块风格」的结构化互动分支（Obsidian 原生支持点击展开/收起）：
1. 先输出分支决策框：
> [!branch] 分支 B1：此处填写简短分支主题
> - \`1.\` 选项一内容 \`→ #B1-1\`
> - \`2.\` 选项二内容 \`→ #B1-2\`
2. 随后每条分支路线使用标准 HTML \`<details>\` 块包裹（注意 \`<summary>\` 后面空一行再写 Markdown 内容，确保 Obsidian 正确编译内部 Markdown）：
<details data-sf="branch-route" data-sf-target="B1-1" data-sf-preset="branch-details">
<summary>↳ B1-1：选项一内容</summary>

（该选项下的台词、旁白、蓝色 HTML 数值与红色下划线提示）

> ↪ 汇合至：\`#主线继续\`

</details>
3. 保留作者原本的选项文案与剧情结果，仅规范化结构使其既可折叠阅读，又能被插件自动生成 Mermaid 分歧流程图。`,
  },
  {
    id: "scene-markers",
    name: "场景切换提取",
    icon: "",
    description:
      "识别时空、地点、氛围变化，插入规范的场景胶囊 HTML 或 {场景名} 标记。",
    mode: "ai",
    category: "scene",
    enabled: true,
    includeInStats: true,
    prompt: `请检查选中文本中的地点转移、时间推进或光影/氛围转折，在合适位置插入独占一行的场景胶囊 HTML 标记：
<span style="display:inline-block;padding:2px 10px;border-radius:999px;background:rgba(128,128,128,0.16);font-weight:600;" data-sf="scene" data-sf-preset="scene-markers">{场景名}</span>
保留原文其余内容，不要随意改动已有的台词与分支结构。`,
  },
  {
    id: "stat-changes",
    name: "数值与好感标注",
    icon: "",
    description:
      "提炼或规范化角色好感、信任度、属性变动为蓝色 HTML 数值标记。",
    mode: "ai",
    category: "stat",
    enabled: true,
    includeInStats: true,
    prompt: `请识别选中文本中涉及好感度、信任度、属性增减的描写或提示，将其规范为独占一行的蓝色 HTML 数值标签：
<span style="color:#2563eb;font-weight:600;" data-sf="stat" data-sf-preset="stat-changes">哥伦比亚好感+1</span>
若原文只是情绪暗示而未写数值，请在最合理的节点补充恰当的数值变化建议；其余台词与旁白尽量保持原样。`,
  },
  {
    id: "game-tips",
    name: "游戏提示与解锁标注",
    icon: "",
    description:
      "提取获得物品、解锁角色/功能/联系人、隐藏数值变化为红色下划线 HTML 提示。",
    mode: "ai",
    category: "tip",
    enabled: true,
    includeInStats: true,
    prompt: `请识别选中文本中的系统提示事件（获得物品、解锁人物、解锁功能、解锁联系人、隐藏数值变动等），将其规范为独占一行的红色下划线 HTML 标签：
<u style="color:#dc2626;font-weight:600;" data-sf="tip" data-sf-preset="game-tips">获得物品“地铁卡”</u>
<u style="color:#dc2626;font-weight:600;" data-sf="tip" data-sf-preset="game-tips">解锁角色：【库塔尔】</u>
<u style="color:#dc2626;font-weight:600;" data-sf="tip" data-sf-preset="game-tips">哥伦比亚隐藏数值-占有欲+1</u>
保留原文其余剧本内容不变。`,
  },
  {
    id: "phone-ui",
    name: "手机消息界面格式化",
    icon: "",
    description:
      "将短信、即时通讯、消息弹窗对话整理为专属手机界面 Callout 卡片。",
    mode: "ai",
    category: "phone",
    enabled: true,
    includeInStats: true,
    prompt: `请将选中的即时通讯/手机对话内容整理为手机界面 Callout 块：
> [!phone] 手机界面
> **发送者A**：消息内容
> **发送者B**：消息内容
如果对话前后有“手机震动 / 弹出提示”等旁白，保留在 Callout 块之外；如果有好感或提示变化，使用蓝色/红色 HTML 标签附在相应位置。`,
  },
];

export function createEmptyUsageStats(): AiUsageStats {
  return {
    totalCalls: 0,
    totalPromptTokens: 0,
    totalCompletionTokens: 0,
    totalTokens: 0,
    totalCacheHitTokens: 0,
    byModel: {},
  };
}

export const DEFAULT_SETTINGS: ScriptForgeSettings = {
  modelConfig: {
    providerId: "deepseek",
    baseUrl: PROVIDER_PRESETS.deepseek.baseUrl,
    apiKey: "",
    model: PROVIDER_PRESETS.deepseek.defaultModel,
    temperature: 0.3,
    maxTokens: 4096,
    timeoutMs: 60000,
    deepseekThinkingMode: "auto",
  },
  usageStats: createEmptyUsageStats(),
  basePrompt: DEFAULT_BASE_PROMPT,
  presets: DEFAULT_PRESETS,
  statsRefreshIntervalSec: 10,
  autoRefreshStats: true,
  showBranchPresetCrossRef: true,
  debugMode: false,
  debugMaxEntries: 30,
};
