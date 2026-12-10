import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PRESETS } from "../src/defaults.ts";
import { generateBranchMermaid } from "../src/services/mermaidGenerator.ts";
import { parseDocumentStats } from "../src/services/scriptParser.ts";
import { FormatPreset } from "../src/types.ts";

test("parseDocumentStats extracts HTML data-sf / data-sf-preset, details routes, and ignores branch-map block", () => {
  const sample = `# 序 朔月

<!-- script-forge:branch-map:start -->
\`\`\`mermaid
flowchart TD
  B1(["分支 B1"])
\`\`\`
<!-- script-forge:branch-map:end -->

<span style="display:inline-block;" data-sf="scene" data-sf-preset="quick-scene-pill">{夜色}</span>
**【 】：** 霓虹碎成暖黄色的光点。
**【桑多涅/惑】：** （奇怪，今天月亮是不是大了点……）

<u style="color:#dc2626;font-weight:600;" data-sf="tip" data-sf-preset="quick-tip-red">解锁功能“手机”</u>
<div style="background:rgba(59,130,246,0.08);" data-sf="custom" data-sf-preset="quick-color-box">
系统说明：点击手机即可接通。
</div>

> [!branch] 分支 B1：是否查看手机
> - \`1.\` 看一下吧 \`→ #B1-1\`
> - \`2.\` 没必要 \`→ #B1-2\`

<details data-sf="branch-route" data-sf-target="B1-1" data-sf-preset="branch-details">
<summary>↳ B1-1：看一下吧</summary>

> [!phone] 手机界面
> **笨蛋**：你到家了吗？
> **别逼我骂人**：有话快说

<span style="color:#2563eb;font-weight:600;" data-sf="stat" data-sf-preset="quick-stat-blue">哥伦比亚好感+1</span>
<u style="color:#dc2626;font-weight:600;" data-sf="tip">解锁人物“哥伦比亚”</u>

> [!branch] 分支 B1a：如何回复
> - \`1.\` 明天再聊 \`→ #B1a-1\`
> - \`2.\` 现在回去 \`→ #B1a-2\`

#### ↳ B1a-1：明天再聊
**【桑多涅/疲】：** 我先睡了。

#### ↳ B1a-2：现在回去
**【桑多涅/常】：** 我马上收拾。

> ↪ 汇合至：\`#卧室休息\`

</details>

<details data-sf="branch-route" data-sf-target="B1-2" data-sf-preset="branch-details">
<summary>↳ B1-2：没必要</summary>

**【 】：** 她笑着拉上窗帘。
<span style="color:#2563eb;font-weight:600;" data-sf="stat">哥伦比亚好感-1</span>

</details>
`;

  const customPreset: FormatPreset = {
    id: "custom-clue",
    name: "线索标记",
    icon: "",
    description: "测试自定义正则",
    mode: "ai",
    category: "custom",
    prompt: "test",
    customPattern: "月亮",
    enabled: true,
    includeInStats: true,
  };

  const report = parseDocumentStats(
    sample,
    "story/序.md",
    "序",
    [...DEFAULT_PRESETS, customPreset]
  );

  assert.equal(report.sceneCount, 1);
  assert.equal(report.dialogueCount, 3);
  assert.equal(report.narrationCount, 2);
  assert.equal(report.thoughtCount, 1);
  assert.equal(report.tipCount, 2);
  assert.equal(report.statChangeCount, 2);
  assert.equal(report.branchCount, 2);
  assert.equal(report.branchOptionCount, 4);

  // Net stat aggregate: +1 + (-1) = 0
  assert.equal(report.statAggregates.length, 1);
  assert.equal(report.statAggregates[0].target, "哥伦比亚好感");
  assert.equal(report.statAggregates[0].delta, 0);

  // Branch tree should nest B1a inside B1 option 1 (whose <details> closes cleanly before B1-2)
  assert.equal(report.branchTrees.length, 1);
  const b1 = report.branchTrees[0];
  assert.equal(b1.options.length, 2);
  assert.equal(b1.options[0].childBranches.length, 1);
  assert.equal(b1.options[0].childBranches[0].options.length, 2);
  assert.ok(b1.options[0].presetCrossRef.statChanges.includes("哥伦比亚好感+1"));
  assert.ok(b1.options[0].presetCrossRef.gameTips.includes("解锁人物“哥伦比亚”"));

  // Exact data-sf-preset tracking for quick-stat-blue (1 hit) vs total stat-changes (2 hits)
  const quickStatGroup = report.presetGroups.find(
    (g) => g.presetId === "quick-stat-blue"
  );
  const aiStatGroup = report.presetGroups.find(
    (g) => g.presetId === "stat-changes"
  );
  assert.equal(quickStatGroup?.count, 1);
  assert.equal(aiStatGroup?.count, 2);

  // Quick color box block preset hit
  const colorBoxGroup = report.presetGroups.find(
    (g) => g.presetId === "quick-color-box"
  );
  assert.equal(colorBoxGroup?.count, 1);

  // Custom regex preset hit
  const customGroup = report.presetGroups.find((g) => g.presetId === "custom-clue");
  assert.equal(customGroup?.count, 1);
});

test("parseDocumentStats remains backward compatible with backtick badges and Word-style syntax", () => {
  const wordSample = `{卧室内部}
【 】：桑多涅猛地睁开眼睛。
【桑多涅/惊】：你、你谁？
\`[提示] 解锁角色：【库塔尔】\`
【桑多涅/惑】：（怎么空气里的压迫感不是假的……） (分支选项 2)
1. 「……那你说清楚，你为什么会在我床上？」
2. 「我不管你是神还是什么，你现在立刻从我家出去。」
3. 「算了，别乱动，我先找件衣服给你。」
1→ 「……那你说清楚，你为什么会在我床上？」
【库塔尔】：我不知道……
2→ 「我不管你是神还是什么，你现在立刻从我家出去。」
【库塔尔】：……好。
库塔尔好感+1
3→ 「算了，别乱动，我先找件衣服给你。」
【库塔尔】：谢谢你，我会穿的。
\`[数值] 库塔尔好感+2 “信任”+1\`
`;

  const report = parseDocumentStats(
    wordSample,
    "story/word.md",
    "word",
    DEFAULT_PRESETS
  );

  assert.equal(report.sceneCount, 1);
  assert.equal(report.tipCount, 1);
  assert.equal(report.branchCount, 1);
  assert.equal(report.branchOptionCount, 3);
  assert.equal(
    report.branchTrees[0].options[1].presetCrossRef.statChanges[0],
    "库塔尔好感+1"
  );
  assert.equal(
    report.branchTrees[0].options[2].presetCrossRef.dialogueCount,
    1
  );
});

test("parseDocumentStats resolves varied route headings (路线/分支/#B/→/bare ID) and connects sequential Mermaid spine", () => {
  const realDoc = `
> [!branch] 分支 B1：是否查看手机消息
> - \`1.\` 看一下吧 \`→ #B1-1\`
> - \`2.\` 没必要 \`→ #B1-2\`

#### 路线 B1-1：看一下吧
**【笨蛋】：** 你到家了吗？

> [!branch] 分支 B1：门外的人
> - \`2.\` 算了吧 \`→ #B1-2\`

#### #B1-2 · 算了吧
**【 】：** 她不想管了。

> [!branch] 分支 B2：桑多涅的回应
> - \`1.\` 「为什么在我床上？」 \`→ #B2-1\`
> - \`2.\` 「立刻出去。」 \`→ #B2-2\`

#### 分支 B2-1
**【库塔尔】：** 我不知道。

#### 分支 B2-2
**【库塔尔】：** ……好。

> [!branch] 分支 B3：要不要让哥伦比娅来
> - \`1.\` 「好，联系你。」 \`→ #B3-1\`
> - \`2.\` 「今天不行。」 \`→ #B3-2\`

#### → 1-「好，联系你。」
**【笨蛋】：** 我等你哦。

#### → 2-「今天不行。」
**【笨蛋】：** 好吧。

> [!branch] 分支 B4：去便利店
> - \`1.\` 「顺路去。」 \`→ #B4-1\`
> - \`2.\` 「算了。」 \`→ #B4-2\`

## B4-2
**【 】：** 直接回去。
`;

  const report = parseDocumentStats(realDoc, "序.md", "序", DEFAULT_PRESETS);
  assert.equal(report.branchTrees.length, 5);

  // Branch 1 option 1 should resolve to 路线 B1-1 (not steal #B1-2 from Branch 2)
  assert.ok(report.branchTrees[0].options[0].routeLine !== undefined);
  assert.equal(report.branchTrees[0].options[1].routeLine, undefined);

  // Branch 2 (#B1-2 · 算了吧) should resolve to its own route
  assert.ok(report.branchTrees[1].options[0].routeLine !== undefined);

  // Branch 3 (分支 B2-1 / B2-2) should resolve both
  assert.ok(report.branchTrees[2].options[0].routeLine !== undefined);
  assert.ok(report.branchTrees[2].options[1].routeLine !== undefined);

  // Branch 4 (→ 1- / → 2-) should resolve both
  assert.ok(report.branchTrees[3].options[0].routeLine !== undefined);
  assert.ok(report.branchTrees[3].options[1].routeLine !== undefined);

  // Branch 5 (## B4-2) should resolve option 2
  assert.ok(report.branchTrees[4].options[1].routeLine !== undefined);

  const mermaid = generateBranchMermaid(report.branchTrees, true);
  assert.ok(mermaid.includes("主线推进"));
});
