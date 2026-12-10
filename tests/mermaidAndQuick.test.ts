import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PRESETS } from "../src/defaults.ts";
import {
  BRANCH_MAP_END,
  BRANCH_MAP_START,
  generateBranchMermaid,
  upsertBranchMapInDocument,
} from "../src/services/mermaidGenerator.ts";
import {
  appendMermaidToDocumentEnd,
  buildSingleImagePdf,
} from "../src/utils/diagramExport.ts";
import { parseDocumentStats } from "../src/services/scriptParser.ts";
import {
  applyQuickTemplate,
  offsetToEditorPosition,
} from "../src/utils/quickTemplate.ts";

test("applyQuickTemplate handles selection wrapping, dollar signs, and blank cursor positioning", () => {
  // Wrapping selected text with literal $& preserved safely
  const wrapped = applyQuickTemplate(
    '<span style="color:#2563eb;">{{text}}</span>',
    "好感$&+1"
  );
  assert.equal(
    wrapped.inserted,
    '<span style="color:#2563eb;">好感$&+1</span>'
  );
  assert.equal(wrapped.cursorOffset, wrapped.inserted.length);

  // Scene pill with triple braces {{{text}}}
  const sceneWrapped = applyQuickTemplate(
    '<span data-sf="scene">{{{text}}}</span>',
    "卧室"
  );
  assert.equal(sceneWrapped.inserted, '<span data-sf="scene">{卧室}</span>');

  // Blank insertion places cursor at {{text}} offset
  const blank = applyQuickTemplate(
    '<u style="color:#dc2626;">{{text}}</u>',
    ""
  );
  assert.equal(blank.inserted, '<u style="color:#dc2626;"></u>');
  assert.equal(blank.cursorOffset, '<u style="color:#dc2626;">'.length);

  // Multi-line offset conversion
  const multiBlank = applyQuickTemplate("<div class=\"box\">\n{{text}}\n</div>", "");
  const pos = offsetToEditorPosition(
    { line: 10, ch: 4 },
    multiBlank.inserted,
    multiBlank.cursorOffset
  );
  assert.deepEqual(pos, { line: 11, ch: 0 });
});

test("generateBranchMermaid sanitizes labels and builds valid nested flowchart", () => {
  const md = `> [!branch] 分支 B1："夜半来电" [关键]
> - \`1.\` 接听 "笨蛋" \`→ #B1-1\`
> - \`2.\` 挂断 \`→ #B1-2\`

<details data-sf="branch-route" data-sf-target="B1-1">
<summary>↳ B1-1：接听电话</summary>

**【桑多涅】：** 喂？
<span style="color:#2563eb;" data-sf="stat">哥伦比亚好感+1</span>

> [!branch] 分支 B1a：怎么说
> - \`1.\` 实话实说 \`→ #B1a-1\`

#### ↳ B1a-1：实话实说
**【桑多涅】：** 没什么。

> ↪ 汇合至：\`#主线继续\`

</details>
`;

  const report = parseDocumentStats(md, "t.md", "t", DEFAULT_PRESETS);
  const mermaid = generateBranchMermaid(report.branchTrees, true);

  assert.ok(mermaid.startsWith("flowchart TD"));
  assert.ok(!mermaid.includes('""'));
  assert.ok(mermaid.includes("分支 B1：”夜半来电” 关键"));
  assert.ok(mermaid.includes("数值: 哥伦比亚好感+1"));
  assert.ok(mermaid.includes("↪ 主线继续"));
  assert.ok(mermaid.includes("(待补全路线)"));
});

test("upsertBranchMapInDocument inserts after frontmatter+H1 and updates in place", () => {
  const doc = `---
title: 序
---
# 序 朔月

正文第一行。`;

  const first = upsertBranchMapInDocument(doc, "flowchart TD\n  A-->B");
  assert.equal(first.action, "inserted");
  assert.ok(first.content.includes(BRANCH_MAP_START));
  assert.ok(first.content.includes(BRANCH_MAP_END));
  assert.ok(first.content.indexOf("# 序 朔月") < first.content.indexOf(BRANCH_MAP_START));

  const second = upsertBranchMapInDocument(
    first.content,
    "flowchart TD\n  C-->D"
  );
  assert.equal(second.action, "updated");
  assert.ok(second.content.includes("C-->D"));
  assert.ok(!second.content.includes("A-->B"));
  assert.equal(
    second.content.split(BRANCH_MAP_START).length - 1,
    1
  );
});

test("appendMermaidToDocumentEnd appends static mermaid block without auto-refresh markers", () => {
  const doc = "# 第一章\n\n正文内容。";
  const appended = appendMermaidToDocumentEnd(doc, "flowchart TD\n  B1-->R1");
  assert.ok(appended.startsWith("# 第一章\n\n正文内容。\n\n```mermaid\nflowchart TD"));
  assert.ok(!appended.includes(BRANCH_MAP_START));
  assert.ok(!appended.includes(BRANCH_MAP_END));
});

test("buildSingleImagePdf generates valid single-page PDF with DCTDecode JPEG stream", () => {
  const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
  const pdfBytes = buildSingleImagePdf(fakeJpeg, 1200, 800);
  const text = new TextDecoder().decode(pdfBytes);
  assert.ok(text.startsWith("%PDF-1.4"));
  assert.ok(text.includes("/Subtype /Image /Width 1200 /Height 800"));
  assert.ok(text.includes("/Filter /DCTDecode /Length 8"));
  assert.ok(text.trimEnd().endsWith("%%EOF"));
});
