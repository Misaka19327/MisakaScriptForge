import { GeneratedPresetDraft, PresetCategory, PresetMode } from "../types";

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
