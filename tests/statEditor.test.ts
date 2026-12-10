import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PRESETS } from "../src/defaults.ts";
import { parseDocumentStats } from "../src/services/scriptParser.ts";
import {
  insertStatIntoBranchRoute,
  updateStatDeltaInLine,
} from "../src/services/statEditor.ts";

test("updateStatDeltaInLine updates HTML, badge, and natural stat lines in place", () => {
  const htmlLine =
    '<span style="color:#2563eb;font-weight:600;" data-sf="stat">哥伦比亚好感+1</span>';
  assert.equal(
    updateStatDeltaInLine(htmlLine, "哥伦比亚好感", 2),
    '<span style="color:#2563eb;font-weight:600;" data-sf="stat">哥伦比亚好感+2</span>'
  );
  assert.equal(
    updateStatDeltaInLine(htmlLine, "哥伦比亚好感", -1),
    '<span style="color:#2563eb;font-weight:600;" data-sf="stat">哥伦比亚好感-1</span>'
  );

  const badgeLine = "`[数值] 库塔尔好感+2 “信任”+1`";
  assert.equal(
    updateStatDeltaInLine(badgeLine, "库塔尔好感", 3),
    "`[数值] 库塔尔好感+3 “信任”+1`"
  );
  assert.equal(
    updateStatDeltaInLine(badgeLine, "信任", 2),
    "`[数值] 库塔尔好感+2 “信任”+2`"
  );
});

test("insertStatIntoBranchRoute places HTML stat tag before </details> or merge line", () => {
  const doc = `> [!branch] 分支 B1：选择
> - \`1.\` 选项一 \`→ #B1-1\`

<details data-sf="branch-route" data-sf-target="B1-1">
<summary>↳ B1-1：选项一</summary>

**【桑多涅】：** 试试看。

> ↪ 汇合至：\`#主线\`

</details>`;

  const next = insertStatIntoBranchRoute(doc, 3, 10, "哥伦比亚好感", 1);
  const lines = next.split("\n");
  const statIdx = lines.findIndex((l) => l.includes("哥伦比亚好感+1"));
  const mergeIdx = lines.findIndex((l) => l.includes("↪ 汇合"));
  assert.ok(statIdx > 3);
  assert.ok(statIdx < mergeIdx);

  const report = parseDocumentStats(next, "t.md", "t", DEFAULT_PRESETS);
  assert.equal(report.statAggregates[0].occurrences.length, 1);
  assert.ok(report.statAggregates[0].occurrences[0].branchPath?.includes("B1"));
});
