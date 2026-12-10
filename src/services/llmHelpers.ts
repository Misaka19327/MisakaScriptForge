import {
  AiCallUsage,
  AiUsageStats,
  GeneratedPresetDraft,
  PresetCategory,
  PresetMode,
} from "../types";

function toCount(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

/** Parses the OpenAI-compatible `usage` object (incl. DeepSeek cache-hit fields). */
export function extractUsageFromResponse(data: unknown): AiCallUsage {
  const usage =
    data && typeof data === "object"
      ? (data as { usage?: Record<string, unknown> }).usage
      : undefined;
  if (!usage || typeof usage !== "object") {
    return {
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      cacheHitTokens: 0,
      reported: false,
    };
  }
  const promptTokens = toCount(usage.prompt_tokens);
  const completionTokens = toCount(usage.completion_tokens);
  const totalTokens = toCount(usage.total_tokens) || promptTokens + completionTokens;
  const details = usage.prompt_tokens_details as
    | { cached_tokens?: unknown }
    | undefined;
  const cacheHitTokens = toCount(
    usage.prompt_cache_hit_tokens ?? details?.cached_tokens
  );
  return { promptTokens, completionTokens, totalTokens, cacheHitTokens, reported: true };
}

/** Pure accumulator returning a new stats object. */
export function accumulateUsageStats(
  prev: AiUsageStats,
  model: string,
  usage: AiCallUsage,
  now: number = Date.now()
): AiUsageStats {
  const key = model.trim() || "unknown";
  const bucket = prev.byModel[key] ?? {
    calls: 0,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    cacheHitTokens: 0,
  };
  return {
    totalCalls: prev.totalCalls + 1,
    totalPromptTokens: prev.totalPromptTokens + usage.promptTokens,
    totalCompletionTokens: prev.totalCompletionTokens + usage.completionTokens,
    totalTokens: prev.totalTokens + usage.totalTokens,
    totalCacheHitTokens: prev.totalCacheHitTokens + usage.cacheHitTokens,
    lastCalledAt: now,
    byModel: {
      ...prev.byModel,
      [key]: {
        calls: bucket.calls + 1,
        promptTokens: bucket.promptTokens + usage.promptTokens,
        completionTokens: bucket.completionTokens + usage.completionTokens,
        totalTokens: bucket.totalTokens + usage.totalTokens,
        cacheHitTokens: bucket.cacheHitTokens + usage.cacheHitTokens,
      },
    },
  };
}

const VALID_CATEGORIES: PresetCategory[] = [
  "composite",
  "dialogue",
  "scene",
  "branch",
  "stat",
  "tip",
  "phone",
  "custom",
];

export function buildChatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  if (!trimmed) {
    throw new Error("模型 Base URL 不能为空。");
  }
  if (trimmed.endsWith("/chat/completions")) {
    return trimmed;
  }
  return `${trimmed}/chat/completions`;
}

export function stripOuterMarkdownFence(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:markdown|md)?\s*\r?\n([\s\S]*?)\r?\n```$/i);
  if (match) {
    return match[1].trim();
  }
  return trimmed;
}

export function parseGeneratedPresetJson(raw: string): GeneratedPresetDraft {
  let cleaned = raw.trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  } else {
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      cleaned = cleaned.slice(firstBrace, lastBrace + 1);
    }
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(cleaned) as Record<string, unknown>;
  } catch (err) {
    throw new Error(
      `模型返回的预设格式不是有效 JSON：${err instanceof Error ? err.message : String(err)}`
    );
  }

  const rawCategory = String(parsed.category ?? "custom").trim() as PresetCategory;
  const category: PresetCategory = VALID_CATEGORIES.includes(rawCategory)
    ? rawCategory
    : "custom";

  const name = String(parsed.name ?? "").trim();
  const prompt = String(parsed.prompt ?? "").trim();
  const template =
    typeof parsed.template === "string" && parsed.template.trim()
      ? parsed.template
      : undefined;

  const rawMode = String(parsed.mode ?? "").trim().toLowerCase();
  let mode: PresetMode;
  if (rawMode === "quick" || rawMode === "ai") {
    mode = rawMode;
  } else {
    mode = template && !prompt ? "quick" : "ai";
  }

  if (!name) {
    throw new Error("生成的预设缺少必要字段（name）。");
  }
  if (mode === "quick" && !template) {
    throw new Error("生成的快速预设缺少必要字段（template）。");
  }
  if (mode === "ai" && !prompt) {
    throw new Error("生成的高级预设缺少必要字段（prompt）。");
  }

  const icon = String(parsed.icon ?? "").trim();
  const description = String(
    parsed.description ?? "由自然语言自动创建的预设"
  ).trim();
  const customPattern =
    typeof parsed.customPattern === "string" && parsed.customPattern.trim()
      ? parsed.customPattern.trim()
      : undefined;

  return {
    name,
    icon,
    description,
    mode,
    category,
    prompt,
    template,
    customPattern,
  };
}
