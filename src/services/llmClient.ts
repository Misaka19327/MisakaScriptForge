import { requestUrl, RequestUrlResponse } from "obsidian";
import {
  AiCallUsage,
  DebugLogEntry,
  FormatPreset,
  GeneratedPresetDraft,
  ModelConfig,
} from "../types";
import {
  buildChatCompletionsUrl,
  extractUsageFromResponse,
  parseGeneratedPresetJson,
  stripOuterMarkdownFence,
} from "./llmHelpers";

export {
  buildChatCompletionsUrl,
  extractUsageFromResponse,
  parseGeneratedPresetJson,
  stripOuterMarkdownFence,
};

export type UsageCallback = (usage: AiCallUsage, model: string) => void;
export type DebugLogCallback = (entry: DebugLogEntry) => void;

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  message: string;
  replyPreview?: string;
  usage?: AiCallUsage;
}

function validateModelConfig(config: ModelConfig): void {
  if (!config.baseUrl.trim()) {
    throw new Error("请先在设置中配置模型的 Base URL。");
  }
  if (!config.model.trim()) {
    throw new Error("请先在设置中配置模型名称（例如 deepseek-chat）。");
  }
  const isLocal =
    config.baseUrl.includes("localhost") ||
    config.baseUrl.includes("127.0.0.1");
  if (!isLocal && !config.apiKey.trim()) {
    throw new Error("请先在设置中填写 API Key（本地模型除外）。");
  }
}

function extractAssistantContent(data: unknown): {
  content: string;
  reasoningContent?: string;
} {
  if (!data || typeof data !== "object") {
    throw new Error("模型返回了空响应体。");
  }
  const obj = data as {
    error?: { message?: string };
    choices?: Array<{
      message?: { content?: string; reasoning_content?: string };
      text?: string;
    }>;
  };
  if (obj.error?.message) {
    throw new Error(`模型接口报错：${obj.error.message}`);
  }
  const choice = obj.choices?.[0];
  const content = choice?.message?.content ?? choice?.text ?? "";
  const reasoningContent = choice?.message?.reasoning_content;
  if (!content.trim()) {
    throw new Error("模型返回内容为空，请检查模型名称或提示词。");
  }
  return { content, reasoningContent };
}

async function callOpenAICompatible(
  config: ModelConfig,
  messages: ChatMessage[],
  options?: {
    maxTokens?: number;
    temperature?: number;
    action?: DebugLogEntry["action"];
    presetName?: string;
    onDebugLog?: DebugLogCallback;
  }
): Promise<{ content: string; usage: AiCallUsage }> {
  const startTime = Date.now();
  validateModelConfig(config);
  const url = buildChatCompletionsUrl(config.baseUrl);

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (config.apiKey.trim()) {
    headers["Authorization"] = `Bearer ${config.apiKey.trim()}`;
  }

  const body: Record<string, unknown> = {
    model: config.model.trim(),
    messages,
    max_tokens: options?.maxTokens ?? config.maxTokens ?? 4096,
  };

  const thinkingMode =
    config.providerId === "deepseek"
      ? config.deepseekThinkingMode ?? "auto"
      : "auto";

  if (thinkingMode === "enabled") {
    body.thinking = { type: "enabled" };
  } else if (thinkingMode === "disabled") {
    body.thinking = { type: "disabled" };
  }

  // Per DeepSeek docs, thinking mode and reasoner models do not accept temperature
  const omitTemp =
    thinkingMode === "enabled" || config.model.includes("reasoner");
  if (!omitTemp) {
    body.temperature = options?.temperature ?? config.temperature ?? 0.3;
  }

  const emitDebug = (partial: Partial<DebugLogEntry>) => {
    if (!options?.onDebugLog) return;
    options.onDebugLog({
      id: `dbg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      action: options.action ?? "format",
      presetName: options.presetName,
      providerId: config.providerId,
      model: config.model.trim(),
      url,
      requestBody: body,
      latencyMs: Date.now() - startTime,
      ok: true,
      ...partial,
    });
  };

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  const timeoutMs = Math.max(5000, config.timeoutMs || 60000);

  const requestPromise = requestUrl({
    url,
    method: "POST",
    headers,
    body: JSON.stringify(body),
    throw: false,
  });

  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutHandle = setTimeout(() => {
      reject(new Error(`请求超时（>${Math.round(timeoutMs / 1000)}s），请检查网络或适当增大超时时间。`));
    }, timeoutMs);
  });

  let response: RequestUrlResponse;
  try {
    response = await Promise.race([requestPromise, timeoutPromise]);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    emitDebug({ ok: false, error: msg });
    throw err;
  } finally {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
    }
  }

  if (response.status < 200 || response.status >= 300) {
    let errDetail = response.text || `HTTP ${response.status}`;
    try {
      const parsed = response.json as { error?: { message?: string } };
      if (parsed?.error?.message) {
        errDetail = parsed.error.message;
      }
    } catch {
      // keep raw text
    }
    const errMsg = `接口调用失败 (${response.status})：${errDetail}`;
    emitDebug({ ok: false, error: errMsg, rawResponseContent: response.text });
    throw new Error(errMsg);
  }

  try {
    const { content, reasoningContent } = extractAssistantContent(response.json);
    const usage = extractUsageFromResponse(response.json);
    emitDebug({
      ok: true,
      rawResponseContent: content,
      reasoningContent,
      usage,
    });
    return { content, usage };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    emitDebug({ ok: false, error: msg, rawResponseContent: response.text });
    throw err;
  }
}

export async function formatTextWithPreset(
  config: ModelConfig,
  basePrompt: string,
  preset: FormatPreset,
  selectedText: string,
  extraInstruction?: string,
  onUsage?: UsageCallback,
  onDebugLog?: DebugLogCallback
): Promise<string> {
  const systemParts = [
    basePrompt.trim(),
    `\n【当前选定预设：${preset.name}（类型：${preset.category}）】\n${preset.prompt.trim()}`,
  ];

  const userParts = ["请按上述规范格式化以下选中文本：\n\n<<<TEXT>>>\n" + selectedText + "\n<<<END>>>"];
  if (extraInstruction && extraInstruction.trim()) {
    userParts.push(`\n补充要求：${extraInstruction.trim()}`);
  }

  const { content, usage } = await callOpenAICompatible(
    config,
    [
      { role: "system", content: systemParts.join("\n") },
      { role: "user", content: userParts.join("\n") },
    ],
    { action: "format", presetName: preset.name, onDebugLog }
  );

  onUsage?.(usage, config.model.trim());
  return stripOuterMarkdownFence(content);
}

export async function generatePresetFromDescription(
  config: ModelConfig,
  naturalDescription: string,
  targetMode: "auto" | "quick" | "ai" = "auto",
  onUsage?: UsageCallback,
  onDebugLog?: DebugLogCallback
): Promise<GeneratedPresetDraft> {
  const modeHint =
    targetMode === "quick"
      ? "用户明确要求创建【quick 快速模板预设】（无需调用模型即可即时包裹/插入，必须提供 template，prompt 留空）。"
      : targetMode === "ai"
      ? "用户明确要求创建【ai 高级预设】（需要大模型理解语义后改写，必须提供 prompt，template 留空）。"
      : "若需求只是固定颜色、边框段落、标签包裹等简单格式，请设 mode 为 \"quick\" 并提供 template；若需要模型理解剧情拆分/改写，请设 mode 为 \"ai\" 并提供 prompt。";

  const systemPrompt = `你是一个 Obsidian 文字游戏剧本插件（MisakaScriptForge）的预设架构师。
插件支持两种模式（mode）：
1. "quick"（快速模板预设）：零模型即时插入/包裹，使用 Markdown 或 Obsidian 允许的 HTML 写法，并用 \`{{text}}\` 作为选区/光标占位符。推荐使用隐形语义属性 \`data-sf="..."\`（或 \`data-sf-preset="预设英文slug"\`）便于统计面板精准识别，例如：
   - 行内蓝色文字：\`<span style="color:#2563eb;font-weight:600;" data-sf="stat">{{text}}</span>\`
   - 彩色段落框：\`<div style="background:rgba(245,158,11,0.1);border-left:3px solid #f59e0b;padding:8px 12px;" data-sf="custom" data-sf-preset="amber-note">\\n{{text}}\\n</div>\`
2. "ai"（高级 AI 预设）：调用模型处理选中文本，输出规范 Markdown / 内嵌 HTML。

插件包含以下统计分类（category）：
- "composite": 全要素剧本格式化
- "dialogue": 角色台词、旁白与心理描写
- "scene": 场景标记
- "branch": 分支选项与路线结构
- "stat": 数值变动
- "tip": 游戏提示/解锁
- "phone": 手机/通讯界面
- "custom": 自定义样式或元素（可附带 customPattern 正则或 data-sf-preset 统计）

${modeHint}

请根据用户的自然语言需求，返回一个严格的 JSON 对象（不要有多余解释），字段如下：
{
  "name": "简短预设名称（4-10字）",
  "icon": "",
  "description": "一句话说明该预设的用途与输出特征",
  "mode": "quick 或 ai",
  "category": "上述8个category之一",
  "template": "当 mode 为 quick 时填写，支持 Markdown 与内嵌 HTML，用 {{text}} 表示选中内容或空白光标位置；ai 模式留空",
  "prompt": "当 mode 为 ai 时填写，给大模型执行格式化时使用的详细系统提示词；quick 模式留空",
  "customPattern": "可选，若 category 为 custom 且需要额外正则匹配，提供 JavaScript 正则表达式字符串（不含首尾斜杠）；否则留空"
}`;

  const { content, usage } = await callOpenAICompatible(
    config,
    [
      { role: "system", content: systemPrompt },
      {
        role: "user",
        content: `请根据以下描述创建一个格式化预设：\n${naturalDescription.trim()}`,
      },
    ],
    { temperature: 0.2, maxTokens: 1500, action: "preset-gen", onDebugLog }
  );

  onUsage?.(usage, config.model.trim());
  return parseGeneratedPresetJson(content);
}

export async function testModelConnection(
  config: ModelConfig,
  onUsage?: UsageCallback,
  onDebugLog?: DebugLogCallback
): Promise<ConnectionTestResult> {
  const start = Date.now();
  try {
    const { content, usage } = await callOpenAICompatible(
      config,
      [{ role: "user", content: "请仅回复：OK" }],
      { maxTokens: 16, temperature: 0, action: "test", onDebugLog }
    );
    onUsage?.(usage, config.model.trim());
    return {
      ok: true,
      latencyMs: Date.now() - start,
      message: "连接成功",
      replyPreview: content.trim().slice(0, 60),
      usage,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}
