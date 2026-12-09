import test from "node:test";
import assert from "node:assert/strict";
import {
  buildChatCompletionsUrl,
  parseGeneratedPresetJson,
  stripOuterMarkdownFence,
} from "../src/services/llmHelpers.ts";

test("buildChatCompletionsUrl normalizes DeepSeek and custom URLs", () => {
  assert.equal(
    buildChatCompletionsUrl("https://api.deepseek.com/v1"),
    "https://api.deepseek.com/v1/chat/completions"
  );
  assert.equal(
    buildChatCompletionsUrl("https://api.deepseek.com/v1/"),
    "https://api.deepseek.com/v1/chat/completions"
  );
  assert.equal(
    buildChatCompletionsUrl("https://api.example.com/v1/chat/completions"),
    "https://api.example.com/v1/chat/completions"
  );
});

test("stripOuterMarkdownFence unwraps markdown fences cleanly", () => {
  const wrapped = "```markdown\n**【桑多涅】：** 测试\n```";
  assert.equal(stripOuterMarkdownFence(wrapped), "**【桑多涅】：** 测试");
});

test("parseGeneratedPresetJson parses AI and quick presets accurately", () => {
  const aiRaw = `\`\`\`json
{
  "name": "战斗回合格式化",
  "icon": "",
  "description": "整理战斗回合与伤害数值",
  "mode": "ai",
  "category": "stat",
  "prompt": "把伤害标成蓝色数值",
  "customPattern": ""
}
\`\`\``;
  const aiParsed = parseGeneratedPresetJson(aiRaw);
  assert.equal(aiParsed.name, "战斗回合格式化");
  assert.equal(aiParsed.icon, "");
  assert.equal(aiParsed.mode, "ai");
  assert.equal(aiParsed.category, "stat");
  assert.equal(aiParsed.customPattern, undefined);

  const quickRaw = JSON.stringify({
    name: "紫色心声卡片",
    icon: "",
    description: "快速包裹一段紫色心声",
    mode: "quick",
    category: "custom",
    template:
      '<div style="color:#7c3aed;" data-sf="custom" data-sf-preset="purple-card">{{text}}</div>',
    prompt: "",
  });
  const quickParsed = parseGeneratedPresetJson(quickRaw);
  assert.equal(quickParsed.mode, "quick");
  assert.equal(quickParsed.category, "custom");
  assert.ok(quickParsed.template?.includes("{{text}}"));

  const fallback = parseGeneratedPresetJson(
    '{"name":"测试","category":"unknown_type","prompt":"p"}'
  );
  assert.equal(fallback.mode, "ai");
  assert.equal(fallback.icon, "");
  assert.equal(fallback.category, "custom");
});
