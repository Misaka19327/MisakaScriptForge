import { BranchNode, BranchOptionNode } from "../types";

export const BRANCH_MAP_START = "<!-- script-forge:branch-map:start -->";
export const BRANCH_MAP_END = "<!-- script-forge:branch-map:end -->";

function sanitizeMermaidLabel(raw: string, maxLen = 36): string {
  const cleaned = raw
    .replace(/\r?\n/g, " ")
    .replace(/"/g, "”")
    .replace(/[`<>[\](){}|;]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "未命名";
  if (cleaned.length <= maxLen) return cleaned;
  return cleaned.slice(0, maxLen - 1) + "…";
}

function buildOptionCrossRefLines(opt: BranchOptionNode): string[] {
  const parts: string[] = [];
  const ref = opt.presetCrossRef;
  if (ref.dialogueCount > 0 || ref.charCount > 0) {
    parts.push(`${ref.dialogueCount}句 · ${ref.charCount}字`);
  }
  if (ref.statChanges.length > 0) {
    parts.push(
      `数值: ${ref.statChanges
        .slice(0, 2)
        .map((s) => sanitizeMermaidLabel(s, 18))
        .join(" ")}`
    );
  }
  if (ref.gameTips.length > 0) {
    parts.push(`提示: ${sanitizeMermaidLabel(ref.gameTips[0], 18)}`);
  }
  if (ref.customHits.length > 0) {
    parts.push(sanitizeMermaidLabel(ref.customHits[0], 18));
  }
  return parts;
}

export function generateBranchMermaid(
  branchTrees: BranchNode[],
  includePresetBadges = true
): string {
  if (branchTrees.length === 0) {
    return [
      "flowchart TD",
      '  Empty["暂无分支节点，使用分支预设格式化后将自动生成分歧图"]',
    ].join("\n");
  }

  const lines: string[] = ["flowchart TD"];
  let seq = 0;
  const nextId = (prefix: string) => `${prefix}${++seq}`;

  const mergeNodes = new Map<string, string>();
  const getMergeNodeId = (target: string): string => {
    const key = sanitizeMermaidLabel(target, 28);
    const existing = mergeNodes.get(key);
    if (existing) return existing;
    const id = nextId("M");
    mergeNodes.set(key, id);
    lines.push(`  ${id}(("↪ ${key}"))`);
    lines.push(`  class ${id} mergeNode`);
    return id;
  };

  const emitBranch = (node: BranchNode, parentNodeId?: string, edgeLabel?: string) => {
    const bId = nextId("B");
    const bLabel = sanitizeMermaidLabel(node.title, 34);
    lines.push(`  ${bId}(["${bLabel}"])`);
    lines.push(`  class ${bId} branchNode`);

    if (parentNodeId) {
      if (edgeLabel) {
        lines.push(`  ${parentNodeId} -->|"${edgeLabel}"| ${bId}`);
      } else {
        lines.push(`  ${parentNodeId} --> ${bId}`);
      }
    }

    for (const opt of node.options) {
      const optShort = sanitizeMermaidLabel(opt.text, 24);
      const edgeText = `${opt.indexLabel}. ${optShort}`;

      if (opt.routeLine !== undefined) {
        const rId = nextId("R");
        const titlePrefix = opt.targetId
          ? `${sanitizeMermaidLabel(opt.targetId, 16)}：`
          : "";
        const headerLine = `↳ ${titlePrefix}${sanitizeMermaidLabel(opt.text, 26)}`;
        const badgeLines = includePresetBadges
          ? buildOptionCrossRefLines(opt)
          : [];
        const fullLabel =
          badgeLines.length > 0
            ? `${headerLine}<br/>${badgeLines.join("<br/>")}`
            : headerLine;

        lines.push(`  ${rId}["${fullLabel}"]`);
        lines.push(`  class ${rId} routeNode`);
        lines.push(`  ${bId} -->|"${edgeText}"| ${rId}`);

        if (opt.childBranches.length > 0) {
          for (const child of opt.childBranches) {
            emitBranch(child, rId);
          }
        }

        if (opt.mergeTarget) {
          const mId = getMergeNodeId(opt.mergeTarget);
          lines.push(`  ${rId} -.-> ${mId}`);
        }
      } else {
        const uId = nextId("U");
        lines.push(`  ${uId}["${opt.indexLabel}. ${optShort} (待补全路线)"]`);
        lines.push(`  class ${uId} missingNode`);
        lines.push(`  ${bId} -->|"${edgeText}"| ${uId}`);
      }
    }
  };

  for (let i = 0; i < branchTrees.length; i++) {
    emitBranch(branchTrees[i]);
  }

  lines.push(
    "  classDef branchNode fill:#ecfdf5,stroke:#10b981,color:#065f46,stroke-width:2px;",
    "  classDef routeNode fill:#eff6ff,stroke:#3b82f6,color:#1e3a8a,stroke-width:1.5px;",
    "  classDef mergeNode fill:#f5f3ff,stroke:#8b5cf6,color:#4c1d95,stroke-width:1.5px;",
    "  classDef missingNode fill:#f9fafb,stroke:#9ca3af,color:#4b5563,stroke-dasharray: 4 4;"
  );

  return lines.join("\n");
}

export function upsertBranchMapInDocument(
  docContent: string,
  mermaidCode: string,
  insertAtLine?: number
): { content: string; action: "updated" | "inserted" } {
  const block = [
    BRANCH_MAP_START,
    "```mermaid",
    mermaidCode.trim(),
    "```",
    BRANCH_MAP_END,
  ].join("\n");

  const startIdx = docContent.indexOf(BRANCH_MAP_START);
  const endIdx = docContent.indexOf(BRANCH_MAP_END);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const before = docContent.slice(0, startIdx);
    const after = docContent.slice(endIdx + BRANCH_MAP_END.length);
    return {
      content: `${before}${block}${after}`,
      action: "updated",
    };
  }

  const lines = docContent.split(/\r?\n/);
  let targetLine = insertAtLine;
  if (targetLine === undefined) {
    targetLine = 0;
    // Skip YAML frontmatter if present
    if (lines[0]?.trim() === "---") {
      for (let i = 1; i < lines.length; i++) {
        if (lines[i].trim() === "---") {
          targetLine = i + 1;
          break;
        }
      }
    }
    // Place right after first level-1 heading if near top
    if (lines[targetLine]?.trim().startsWith("# ")) {
      targetLine += 1;
    }
  }

  targetLine = Math.max(0, Math.min(targetLine, lines.length));
  const beforeLines = lines.slice(0, targetLine);
  const afterLines = lines.slice(targetLine);
  const middle = block.split("\n");

  const nextLines = [...beforeLines];
  if (nextLines.length > 0 && nextLines[nextLines.length - 1].trim() !== "") {
    nextLines.push("");
  }
  nextLines.push(...middle);
  if (afterLines.length > 0 && afterLines[0].trim() !== "") {
    nextLines.push("");
  }
  nextLines.push(...afterLines);

  return {
    content: nextLines.join("\n"),
    action: "inserted",
  };
}
