import {
  BranchNode,
  BranchOptionNode,
  BranchPathPresetSummary,
  CharacterStat,
  DocumentStatsReport,
  FormatPreset,
  ParsedPresetStatItem,
  PresetStatsGroup,
  StatAggregate,
  StatOccurrence,
} from "../types";
import { BRANCH_MAP_END, BRANCH_MAP_START } from "./mermaidGenerator";

interface ExtractedLineFacts {
  ignoredLines: Set<number>;
  scenes: Array<{ name: string; line: number }>;
  dialogues: Array<{
    speaker: string;
    emotion?: string;
    text: string;
    line: number;
  }>;
  narrations: Array<{ text: string; line: number }>;
  thoughts: Array<{ text: string; line: number }>;
  stats: Array<{ raw: string; target: string; delta: number; line: number }>;
  tips: Array<{ text: string; line: number }>;
  phones: Array<{ title: string; messageCount: number; line: number }>;
  presetTagHits: Map<string, Array<{ label: string; line: number }>>;
}

const DIALOGUE_LINE_RE =
  /^\s*(?:>\s*)?(?:\*\*|__)?【([^】]*)】(?:\*\*|__)?\s*[：:]\s*(.*)$/;
const SCENE_LINE_RE = /^\s*(?:#{1,6}\s*)?\{([^}\r\n]+)\}/;
const STAT_BADGE_RE = /`\[数值\]\s*([^`]+)`/g;
const TIP_BADGE_RE = /`\[提示\]\s*([^`]+)`/g;
const STAT_DELTA_PAIR_RE = /([^\s+\-，,;；“”"'][^+\-]*?)\s*([+-]\d+(?:\.\d+)?)/g;
const THOUGHT_RE = /（([^（）\r\n]{2,})）/g;

const NATURAL_TIP_RE =
  /^\s*(?:<u\b[^>]*>)?\s*((?:获得物品|解锁功能|解锁联系人|解锁人物|解锁角色|解锁成就|获得道具|触发事件|.*隐藏数值)[^<\r\n]*?)(?:<\/u>)?\s*$/;

const NATURAL_STAT_LINE_RE =
  /^\s*([\u4e00-\u9fa5A-Za-z0-9_“”"'\-]+(?:好感|信任|理智|san|SAN|生命|HP|MP|体力|属性|情绪|占有欲|默契|羁绊)[^\r\n]*[+-]\d+(?:\.\d+)?[^\r\n]*)\s*$/;

const INLINE_DATA_SF_RE =
  /<([a-zA-Z0-9]+)\b([^>]*\bdata-sf(?:-[a-z]+)?\s*=\s*["'][^"']+["'][^>]*)>([\s\S]*?)<\/\1>/gi;
const OPEN_PRESET_TAG_RE =
  /<([a-zA-Z0-9]+)\b([^>]*\bdata-sf-preset\s*=\s*["']([^"']+)["'][^>]*)>/i;

const BRANCH_CALLOUT_RE = /^\s*>\s*\[!branch\]\s*(.*)$/i;
const BRANCH_CALLOUT_OPTION_RE =
  /^\s*>\s*(?:[-*]\s*)?(?:`?(\d+)[.、\-\]]?`?|\[(\d+)\])\s*(.+?)(?:\s*`?→\s*#?([A-Za-z0-9_\u4e00-\u9fa5-]+)`?)?\s*$/;

const WORD_BRANCH_HEADER_RE = /[（(]分支选项\s*(\d+)[）)]/;
const WORD_OPTION_LINE_RE = /^\s*(\d+)\s*[.、\-]\s*(.+)$/;

const ROUTE_HEADING_RE =
  /^\s*#{2,6}\s*(?:(?:↳|路线|分支)\s*#?([A-Za-z]\d+(?:-\d+)?)|#([A-Za-z]\d+(?:-\d+)?)|([A-Za-z]\d+-\d+))\s*(?:[：:·\-—]\s*(.*))?$/;
const HEADING_ARROW_ROUTE_RE =
  /^\s*#{2,6}\s*(?:→\s*(\d+)\s*[-—–.：:]?\s*(.+)|(\d+)\s*→\s*(.+))$/;
const DETAILS_OPEN_RE = /^\s*<details\b([^>]*)>/i;
const DETAILS_CLOSE_RE = /^\s*<\/details>/i;
const SUMMARY_RE = /<summary\b[^>]*>([\s\S]*?)<\/summary>/i;
const ROUTE_SUMMARY_TITLE_RE =
  /^(?:↳\s*)?([A-Za-z0-9_\u4e00-\u9fa5-]+)\s*[：:]\s*(.*)$/;

const WORD_ROUTE_ARROW_RE =
  /^\s*(?:(\d+)\s*→|→\s*(\d+)?\s*[-—–.]?\s*)(.+)$/;
const MERGE_LINE_RE = /^\s*(?:>\s*)?↪\s*汇合(?:至)?[：:]?\s*(.*)$/;

function stripHtmlTags(text: string): string {
  return text.replace(/<[^>]+>/g, "");
}

function stripFormattingNoise(text: string): string {
  return stripHtmlTags(text)
    .replace(/`\[(?:数值|提示)\]\s*/g, "")
    .replace(/[`*_>#]/g, "")
    .trim();
}

function extractAttr(attrString: string, attrName: string): string | undefined {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*["']([^"']+)["']`, "i");
  const m = attrString.match(re);
  return m?.[1]?.trim();
}

function parseStatPairs(raw: string): Array<{ target: string; delta: number }> {
  const results: Array<{ target: string; delta: number }> = [];
  const cleaned = raw.trim();
  let match: RegExpExecArray | null;
  const re = new RegExp(STAT_DELTA_PAIR_RE.source, "g");
  while ((match = re.exec(cleaned)) !== null) {
    const target = match[1].trim().replace(/^[“"']|[”"']$/g, "");
    const delta = Number(match[2]);
    if (target && !Number.isNaN(delta)) {
      results.push({ target, delta });
    }
  }
  if (results.length === 0 && cleaned) {
    results.push({ target: cleaned, delta: 0 });
  }
  return results;
}

function addPresetTagHit(
  map: Map<string, Array<{ label: string; line: number }>>,
  presetId: string,
  label: string,
  line: number
): void {
  const list = map.get(presetId) ?? [];
  if (!list.some((x) => x.line === line && x.label === label)) {
    list.push({ label, line });
    map.set(presetId, list);
  }
}

function computeIgnoredBranchMapLines(lines: string[]): Set<number> {
  const ignored = new Set<number>();
  let inside = false;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed === BRANCH_MAP_START) {
      inside = true;
      ignored.add(i);
      continue;
    }
    if (inside) {
      ignored.add(i);
      if (trimmed === BRANCH_MAP_END) {
        inside = false;
      }
    }
  }
  return ignored;
}

function extractLineFacts(lines: string[]): ExtractedLineFacts {
  const ignoredLines = computeIgnoredBranchMapLines(lines);
  const facts: ExtractedLineFacts = {
    ignoredLines,
    scenes: [],
    dialogues: [],
    narrations: [],
    thoughts: [],
    stats: [],
    tips: [],
    phones: [],
    presetTagHits: new Map(),
  };

  let inPhoneCallout = false;
  let inWordPhone = false;
  let currentPhoneIdx = -1;

  for (let i = 0; i < lines.length; i++) {
    if (ignoredLines.has(i)) continue;

    const lineText = lines[i];
    const trimmed = lineText.trim();

    // Phone block detection
    if (/^\s*>\s*\[!phone\]\s*(.*)$/i.test(lineText)) {
      const m = lineText.match(/^\s*>\s*\[!phone\]\s*(.*)$/i);
      inPhoneCallout = true;
      facts.phones.push({
        title: m?.[1]?.trim() || "手机界面",
        messageCount: 0,
        line: i,
      });
      currentPhoneIdx = facts.phones.length - 1;
    } else if (inPhoneCallout) {
      if (trimmed.startsWith(">")) {
        const body = trimmed.replace(/^>\s?/, "").trim();
        if (body && currentPhoneIdx >= 0) {
          facts.phones[currentPhoneIdx].messageCount++;
        }
      } else {
        inPhoneCallout = false;
        currentPhoneIdx = -1;
      }
    }

    if (
      /^—+.*手机(?:界面|消息弹窗).*—+$/i.test(trimmed) &&
      !/结束|收起|手机收/.test(trimmed)
    ) {
      inWordPhone = true;
      facts.phones.push({
        title: trimmed.replace(/—+/g, "").trim() || "手机界面",
        messageCount: 0,
        line: i,
      });
      currentPhoneIdx = facts.phones.length - 1;
    } else if (inWordPhone) {
      if (/^—+.*(?:结束|收起|手机收).*—+$/i.test(trimmed)) {
        inWordPhone = false;
        currentPhoneIdx = -1;
      } else if (trimmed && currentPhoneIdx >= 0 && /[:：]/.test(trimmed)) {
        facts.phones[currentPhoneIdx].messageCount++;
      }
    }

    // Inline HTML with data-sf / data-sf-preset
    let htmlSceneMatched = false;
    let htmlStatMatched = false;
    let htmlTipMatched = false;
    const inlineRe = new RegExp(INLINE_DATA_SF_RE.source, "gi");
    let htmlMatch: RegExpExecArray | null;
    while ((htmlMatch = inlineRe.exec(lineText)) !== null) {
      const attrs = htmlMatch[2];
      const innerText = stripHtmlTags(htmlMatch[3]).trim();
      const sfType = extractAttr(attrs, "data-sf");
      const sfPreset = extractAttr(attrs, "data-sf-preset");

      if (sfPreset) {
        addPresetTagHit(
          facts.presetTagHits,
          sfPreset,
          innerText || `第 ${i + 1} 行`,
          i
        );
      }

      if (sfType === "scene") {
        const sceneClean = innerText.replace(/^\{|\}$/g, "").trim();
        if (sceneClean) {
          htmlSceneMatched = true;
          facts.scenes.push({ name: sceneClean, line: i });
        }
      } else if (sfType === "stat") {
        if (innerText) {
          htmlStatMatched = true;
          for (const pair of parseStatPairs(innerText)) {
            facts.stats.push({
              raw: innerText,
              target: pair.target,
              delta: pair.delta,
              line: i,
            });
          }
        }
      } else if (sfType === "tip") {
        if (innerText) {
          htmlTipMatched = true;
          facts.tips.push({ text: innerText, line: i });
        }
      }
    }

    // Multi-line/block HTML opening tag with data-sf-preset (e.g. <div ... data-sf-preset="..."> or <details ...>)
    const openPresetMatch = lineText.match(OPEN_PRESET_TAG_RE);
    if (openPresetMatch) {
      const tagName = openPresetMatch[1].toLowerCase();
      const presetId = openPresetMatch[3].trim();
      if (tagName !== "span" && tagName !== "u") {
        let previewLabel = "";
        for (let k = i + 1; k < Math.min(lines.length, i + 5); k++) {
          const candidate = stripFormattingNoise(lines[k]);
          if (candidate && !candidate.startsWith(`</${tagName}`)) {
            previewLabel = candidate.slice(0, 48);
            break;
          }
        }
        addPresetTagHit(
          facts.presetTagHits,
          presetId,
          previewLabel || `<${tagName}> 第 ${i + 1} 行`,
          i
        );
      }
    }

    // Scene extraction ({场景})
    if (!htmlSceneMatched) {
      const sceneMatch = lineText.match(SCENE_LINE_RE);
      if (sceneMatch) {
        const sceneName = sceneMatch[1].trim();
        if (sceneName) {
          facts.scenes.push({ name: sceneName, line: i });
        }
      }
    }

    // Dialogue & narration extraction
    const dlgMatch = lineText.match(DIALOGUE_LINE_RE);
    if (dlgMatch) {
      const roleRaw = dlgMatch[1].trim();
      const content = dlgMatch[2].trim();
      if (!roleRaw || roleRaw.length > 24 || /[。！？“”"，,]/.test(roleRaw)) {
        facts.narrations.push({ text: content || roleRaw, line: i });
      } else {
        const slashIdx = roleRaw.indexOf("/");
        const speaker =
          slashIdx >= 0 ? roleRaw.slice(0, slashIdx).trim() : roleRaw;
        const emotion =
          slashIdx >= 0 ? roleRaw.slice(slashIdx + 1).trim() : undefined;
        facts.dialogues.push({
          speaker: speaker || "未知角色",
          emotion: emotion || undefined,
          text: content,
          line: i,
        });
      }
    }

    // Inner thought extraction
    let thoughtMatch: RegExpExecArray | null;
    const thoughtRe = new RegExp(THOUGHT_RE.source, "g");
    while ((thoughtMatch = thoughtRe.exec(lineText)) !== null) {
      const inner = thoughtMatch[1].trim();
      if (!/^分支选项\s*\d+$/.test(inner) && !/^备注[：:]/.test(inner)) {
        facts.thoughts.push({ text: inner, line: i });
      }
    }

    // Structured stat badges `[数值] ...`
    let statBadgeMatched = false;
    if (!htmlStatMatched) {
      let statMatch: RegExpExecArray | null;
      const statBadgeRe = new RegExp(STAT_BADGE_RE.source, "g");
      while ((statMatch = statBadgeRe.exec(lineText)) !== null) {
        statBadgeMatched = true;
        const rawStat = statMatch[1].trim();
        for (const pair of parseStatPairs(rawStat)) {
          facts.stats.push({
            raw: rawStat,
            target: pair.target,
            delta: pair.delta,
            line: i,
          });
        }
      }
    }

    // Structured tip badges `[提示] ...`
    let tipBadgeMatched = false;
    if (!htmlTipMatched) {
      let tipMatch: RegExpExecArray | null;
      const tipBadgeRe = new RegExp(TIP_BADGE_RE.source, "g");
      while ((tipMatch = tipBadgeRe.exec(lineText)) !== null) {
        tipBadgeMatched = true;
        const rawTip = tipMatch[1].trim();
        if (rawTip) {
          facts.tips.push({ text: rawTip, line: i });
        }
      }
    }

    // Fallback natural Word-style tips & stats (avoiding double counting)
    if (!htmlTipMatched && !tipBadgeMatched) {
      const natTip = lineText.match(NATURAL_TIP_RE);
      if (natTip) {
        facts.tips.push({ text: natTip[1].trim(), line: i });
      }
    }
    if (!htmlStatMatched && !statBadgeMatched && !dlgMatch) {
      const natStat = lineText.match(NATURAL_STAT_LINE_RE);
      if (natStat && !/隐藏数值/.test(natStat[1])) {
        const rawStat = natStat[1].trim();
        for (const pair of parseStatPairs(rawStat)) {
          facts.stats.push({
            raw: rawStat,
            target: pair.target,
            delta: pair.delta,
            line: i,
          });
        }
      }
    }
  }

  return facts;
}

interface RawBranchDeclaration {
  id: string;
  title: string;
  line: number;
  endDeclLine: number;
  options: Array<{
    indexLabel: string;
    text: string;
    targetId?: string;
    declarationLine: number;
  }>;
}

interface RawRouteAnchor {
  targetId?: string;
  indexLabel?: string;
  titleText: string;
  line: number;
  explicitEndLine?: number;
}

function collectRawBranchesAndRoutes(
  lines: string[],
  ignoredLines: Set<number>
): {
  declarations: RawBranchDeclaration[];
  routes: RawRouteAnchor[];
  merges: Array<{ line: number; target: string }>;
} {
  const declarations: RawBranchDeclaration[] = [];
  const routes: RawRouteAnchor[] = [];
  const merges: Array<{ line: number; target: string }> = [];

  for (let i = 0; i < lines.length; i++) {
    if (ignoredLines.has(i)) continue;
    const line = lines[i];

    // 1. Structured callout branch: > [!branch] ...
    const calloutMatch = line.match(BRANCH_CALLOUT_RE);
    if (calloutMatch) {
      const headerText =
        calloutMatch[1].trim() || `分支 ${declarations.length + 1}`;
      const idMatch = headerText.match(
        /(?:分支\s*)?([A-Za-z]\d+|分支选项\s*\d+)/
      );
      const id = idMatch
        ? idMatch[1].replace(/\s+/g, "")
        : `B${declarations.length + 1}`;
      const options: RawBranchDeclaration["options"] = [];
      let j = i + 1;
      while (j < lines.length && lines[j].trim().startsWith(">")) {
        const optMatch = lines[j].match(BRANCH_CALLOUT_OPTION_RE);
        if (optMatch) {
          const idx = (
            optMatch[1] ||
            optMatch[2] ||
            String(options.length + 1)
          ).trim();
          const text = optMatch[3].trim().replace(/^[`「]|[」`]$/g, "");
          const targetId = optMatch[4]?.trim();
          options.push({
            indexLabel: idx,
            text,
            targetId,
            declarationLine: j,
          });
        }
        j++;
      }
      declarations.push({
        id,
        title: headerText,
        line: i,
        endDeclLine: j - 1,
        options,
      });
      i = j - 1;
      continue;
    }

    // 2. Word-style branch header: ...(分支选项 1)
    const wordHeaderMatch = line.match(WORD_BRANCH_HEADER_RE);
    if (wordHeaderMatch) {
      const branchNum = wordHeaderMatch[1];
      const options: RawBranchDeclaration["options"] = [];
      let j = i + 1;
      while (j < lines.length && j <= i + 12) {
        const nextLine = lines[j].trim();
        if (!nextLine) {
          if (options.length > 0) break;
          j++;
          continue;
        }
        if (WORD_ROUTE_ARROW_RE.test(nextLine)) {
          break;
        }
        const optMatch = nextLine.match(WORD_OPTION_LINE_RE);
        if (optMatch) {
          options.push({
            indexLabel: optMatch[1],
            text: optMatch[2].trim(),
            declarationLine: j,
          });
          j++;
        } else {
          break;
        }
      }
      if (options.length > 0) {
        declarations.push({
          id: `分支${branchNum}`,
          title: `分支选项 ${branchNum}`,
          line: i,
          endDeclLine: j - 1,
          options,
        });
        i = j - 1;
        continue;
      }
    }

    // 3. HTML <details data-sf="branch-route"> route container
    const detailsMatch = line.match(DETAILS_OPEN_RE);
    if (detailsMatch) {
      const attrs = detailsMatch[1];
      const sfAttr = extractAttr(attrs, "data-sf");
      let attrTarget = extractAttr(attrs, "data-sf-target");

      // Locate <summary> on same line or within next 3 lines
      let summaryText = "";
      for (let s = i; s <= Math.min(lines.length - 1, i + 3); s++) {
        const sm = lines[s].match(SUMMARY_RE);
        if (sm) {
          summaryText = stripHtmlTags(sm[1]).trim();
          break;
        }
      }

      if (sfAttr === "branch-route" || summaryText.startsWith("↳")) {
        // Find matching </details> accounting for nested <details>
        let depth = 1;
        let closeLine: number | undefined;
        for (let d = i + 1; d < lines.length; d++) {
          if (DETAILS_OPEN_RE.test(lines[d])) depth++;
          if (DETAILS_CLOSE_RE.test(lines[d])) {
            depth--;
            if (depth === 0) {
              closeLine = d;
              break;
            }
          }
        }

        const titleParse = summaryText.match(ROUTE_SUMMARY_TITLE_RE);
        const parsedTargetId = attrTarget || titleParse?.[1]?.trim();
        const titleText = titleParse?.[2]?.trim() || summaryText;
        const idxMatch = parsedTargetId?.match(/-(\d+)$/);

        routes.push({
          targetId: parsedTargetId,
          indexLabel: idxMatch?.[1],
          titleText,
          line: i,
          explicitEndLine: closeLine,
        });
        continue;
      }
    }

    // 4. Structured route heading: #### ↳ B1-1：..., #### 路线 B1-1：..., #### 分支 B2-1, #### #B1-2 · ..., ## B4-2
    const routeHeadingMatch = line.match(ROUTE_HEADING_RE);
    if (routeHeadingMatch) {
      const targetId = (
        routeHeadingMatch[1] ||
        routeHeadingMatch[2] ||
        routeHeadingMatch[3] ||
        ""
      ).trim();
      const idxMatch = targetId.match(/-(\d+)$/);
      routes.push({
        targetId,
        indexLabel: idxMatch?.[1],
        titleText: (routeHeadingMatch[4] || "").trim(),
        line: i,
      });
      continue;
    }

    // 4b. Heading arrow route: #### → 1-「...」 or #### 1→ ...
    const headingArrowMatch = line.match(HEADING_ARROW_ROUTE_RE);
    if (headingArrowMatch) {
      const idx = (headingArrowMatch[1] || headingArrowMatch[3] || "").trim();
      const titleText = (headingArrowMatch[2] || headingArrowMatch[4] || "").trim();
      routes.push({
        indexLabel: idx || undefined,
        titleText,
        line: i,
      });
      continue;
    }

    // 5. Word-style route arrow: 1→ ... or →1 ...
    const wordRouteMatch = line.match(WORD_ROUTE_ARROW_RE);
    if (wordRouteMatch) {
      const idx = wordRouteMatch[1] || wordRouteMatch[2];
      const rest = wordRouteMatch[3].trim();
      let resolvedIdx = idx;
      if (!resolvedIdx) {
        const quotedNum = rest.match(/^[“"「]?(\d+)\s*[-—–.]/);
        if (quotedNum) {
          resolvedIdx = quotedNum[1];
        }
      }
      if (resolvedIdx || rest.length > 0) {
        routes.push({
          indexLabel: resolvedIdx,
          titleText: rest,
          line: i,
        });
      }
      continue;
    }

    // 6. Merge marker
    const mergeMatch = line.match(MERGE_LINE_RE);
    if (mergeMatch) {
      merges.push({
        line: i,
        target: stripFormattingNoise(mergeMatch[1]) || "主线",
      });
    } else if (/^\s*→\s*$/.test(line)) {
      merges.push({ line: i, target: "主线继续" });
    }
  }

  return { declarations, routes, merges };
}

function summarizeRangeForPresets(
  lines: string[],
  startLine: number,
  endLine: number,
  facts: ExtractedLineFacts,
  customPresets: FormatPreset[]
): BranchPathPresetSummary {
  let charCount = 0;
  for (let l = startLine; l <= endLine && l < lines.length; l++) {
    if (facts.ignoredLines.has(l)) continue;
    charCount += stripFormattingNoise(lines[l]).length;
  }

  const sceneNames = Array.from(
    new Set(
      facts.scenes
        .filter((s) => s.line >= startLine && s.line <= endLine)
        .map((s) => s.name)
    )
  );
  const dialogueCount = facts.dialogues.filter(
    (d) => d.line >= startLine && d.line <= endLine
  ).length;
  const matchingStats = facts.stats.filter(
    (s) => s.line >= startLine && s.line <= endLine
  );
  const statChanges = matchingStats.map((s) => s.raw);
  const statOccurrences: StatOccurrence[] = matchingStats.map((s) => ({
    line: s.line,
    raw: s.raw,
    target: s.target,
    delta: s.delta,
  }));
  const gameTips = facts.tips
    .filter((t) => t.line >= startLine && t.line <= endLine)
    .map((t) => t.text);

  const customHits: string[] = [];
  for (const preset of customPresets) {
    const matchedLines = new Set<number>();
    const tagHits = facts.presetTagHits.get(preset.id) ?? [];
    for (const h of tagHits) {
      if (h.line >= startLine && h.line <= endLine) {
        matchedLines.add(h.line);
      }
    }
    if (preset.customPattern) {
      try {
        const re = new RegExp(preset.customPattern);
        for (let l = startLine; l <= endLine && l < lines.length; l++) {
          if (facts.ignoredLines.has(l)) continue;
          if (re.test(lines[l])) matchedLines.add(l);
        }
      } catch {
        // ignore invalid user regex
      }
    }
    if (matchedLines.size > 0) {
      customHits.push(
        preset.icon.trim()
          ? `${preset.icon.trim()} ${preset.name}×${matchedLines.size}`
          : `${preset.name}×${matchedLines.size}`
      );
    }
  }

  return {
    charCount,
    dialogueCount,
    sceneNames,
    statChanges,
    statOccurrences,
    gameTips,
    customHits,
  };
}

function buildBranchTree(
  lines: string[],
  facts: ExtractedLineFacts,
  presets: FormatPreset[]
): BranchNode[] {
  const { declarations, routes, merges } = collectRawBranchesAndRoutes(
    lines,
    facts.ignoredLines
  );
  if (declarations.length === 0) return [];

  const customPresets = presets.filter(
    (p) =>
      p.enabled &&
      p.includeInStats &&
      (p.category === "custom" || Boolean(p.customPattern))
  );

  const usedRouteLines = new Set<number>();

  interface ResolvedBranchData {
    decl: RawBranchDeclaration;
    options: Array<{
      indexLabel: string;
      text: string;
      targetId?: string;
      declarationLine: number;
      routeLine?: number;
      explicitEndLine?: number;
      routeEndLine?: number;
      mergeTarget?: string;
    }>;
  }

  const resolvedList: ResolvedBranchData[] = declarations.map(
    (decl, declIdx) => {
      const nextDecl =
        declIdx + 1 < declarations.length ? declarations[declIdx + 1] : null;
      const nextDeclLine = nextDecl ? nextDecl.line : lines.length;
      const nextIsSubBranch =
        nextDecl !== null &&
        nextDecl.id.length > decl.id.length &&
        nextDecl.id.toLowerCase().startsWith(decl.id.toLowerCase());

      const matchedOptions = decl.options.map((opt) => {
        let matchedRoute: RawRouteAnchor | undefined;

        const findRoute = (
          predicate: (r: RawRouteAnchor) => boolean
        ): RawRouteAnchor | undefined => {
          const beforeNext = routes.find(
            (r) =>
              !usedRouteLines.has(r.line) &&
              r.line > decl.endDeclLine &&
              r.line < nextDeclLine &&
              predicate(r)
          );
          if (beforeNext) return beforeNext;
          if (!nextIsSubBranch) return undefined;
          return routes.find(
            (r) =>
              !usedRouteLines.has(r.line) &&
              r.line > decl.endDeclLine &&
              predicate(r)
          );
        };

        if (opt.targetId) {
          matchedRoute = findRoute(
            (r) => r.targetId?.toLowerCase() === opt.targetId?.toLowerCase()
          );
        }

        if (!matchedRoute) {
          matchedRoute = findRoute((r) => r.indexLabel === opt.indexLabel);
        }

        if (!matchedRoute) {
          const snippet = opt.text
            .replace(/[「」“”"'.。！？!?\s]/g, "")
            .slice(0, 6);
          if (snippet.length >= 2) {
            matchedRoute = findRoute((r) =>
              r.titleText
                .replace(/[「」“”"'.。！？!?\s]/g, "")
                .includes(snippet)
            );
          }
        }

        if (matchedRoute) {
          usedRouteLines.add(matchedRoute.line);
        }

        return {
          indexLabel: opt.indexLabel,
          text: opt.text,
          targetId: opt.targetId || matchedRoute?.targetId,
          declarationLine: opt.declarationLine,
          routeLine: matchedRoute?.line,
          explicitEndLine: matchedRoute?.explicitEndLine,
          routeEndLine: undefined as number | undefined,
          mergeTarget: undefined as string | undefined,
        };
      });

      const routeLinesInDecl = matchedOptions
        .map((o) => o.routeLine)
        .filter((n): n is number => n !== undefined)
        .sort((a, b) => a - b);

      for (const opt of matchedOptions) {
        if (opt.routeLine === undefined) continue;
        const nextSiblingRoute = routeLinesInDecl.find(
          (l) => l > opt.routeLine!
        );
        let endLimit =
          opt.explicitEndLine !== undefined
            ? opt.explicitEndLine
            : nextSiblingRoute
            ? nextSiblingRoute - 1
            : lines.length - 1;

        const mergeAfter = merges.find(
          (m) => m.line > opt.routeLine! && m.line <= endLimit
        );
        if (mergeAfter) {
          opt.mergeTarget = mergeAfter.target;
          if (opt.explicitEndLine === undefined) {
            endLimit = mergeAfter.line;
          }
        } else if (opt.explicitEndLine === undefined && !nextSiblingRoute) {
          const declAfterRoute = declarations.find(
            (d) => d.line > opt.routeLine!
          );
          if (declAfterRoute) {
            const isSub =
              declAfterRoute.id.length > decl.id.length &&
              declAfterRoute.id.toLowerCase().startsWith(decl.id.toLowerCase());
            if (!isSub) {
              endLimit = Math.min(endLimit, declAfterRoute.line - 1);
            }
          }
        }

        opt.routeEndLine = Math.max(opt.routeLine, endLimit);
      }

      return { decl, options: matchedOptions };
    }
  );

  const nestedDeclIndices = new Set<number>();

  function buildNode(declIdx: number, visited: Set<number>): BranchNode {
    const resolved = resolvedList[declIdx];
    const nextVisited = new Set(visited);
    nextVisited.add(declIdx);

    const builtOptions: BranchOptionNode[] = resolved.options.map((opt) => {
      const childBranches: BranchNode[] = [];
      if (opt.routeLine !== undefined && opt.routeEndLine !== undefined) {
        for (let c = 0; c < resolvedList.length; c++) {
          if (nextVisited.has(c) || c === declIdx) continue;
          const childDecl = resolvedList[c].decl;
          if (
            childDecl.line > opt.routeLine &&
            childDecl.line <= opt.routeEndLine
          ) {
            nestedDeclIndices.add(c);
            childBranches.push(buildNode(c, nextVisited));
          }
        }
      }

      const presetCrossRef: BranchPathPresetSummary =
        opt.routeLine !== undefined && opt.routeEndLine !== undefined
          ? summarizeRangeForPresets(
              lines,
              opt.routeLine,
              opt.routeEndLine,
              facts,
              customPresets
            )
          : {
              charCount: 0,
              dialogueCount: 0,
              sceneNames: [],
              statChanges: [],
              statOccurrences: [],
              gameTips: [],
              customHits: [],
            };

      return {
        indexLabel: opt.indexLabel,
        text: opt.text,
        targetId: opt.targetId,
        declarationLine: opt.declarationLine,
        routeLine: opt.routeLine,
        routeEndLine: opt.routeEndLine,
        mergeTarget: opt.mergeTarget,
        childBranches,
        presetCrossRef,
      };
    });

    return {
      id: resolved.decl.id,
      title: resolved.decl.title,
      line: resolved.decl.line,
      options: builtOptions,
    };
  }

  const allBuilt = resolvedList.map((_, idx) => buildNode(idx, new Set()));
  return allBuilt.filter((_, idx) => !nestedDeclIndices.has(idx));
}

function buildPresetStatsGroup(
  preset: FormatPreset,
  lines: string[],
  facts: ExtractedLineFacts,
  branchTrees: BranchNode[]
): PresetStatsGroup {
  const items: ParsedPresetStatItem[] = [];
  let count = 0;
  let summaryText = "";

  const exactPresetHits = facts.presetTagHits.get(preset.id);

  // Quick presets with explicit data-sf-preset tracking or custom category prioritize exact attribution
  if (preset.mode === "quick" && preset.category !== "custom") {
    const hits = exactPresetHits ?? [];
    count = hits.length;
    for (const h of hits) {
      items.push({
        label: h.label,
        detail: `第 ${h.line + 1} 行`,
        line: h.line,
      });
    }
    summaryText =
      count > 0
        ? `精确标记命中 ${count} 处 (data-sf-preset)`
        : "暂无本快速预设标记";
    return {
      presetId: preset.id,
      presetName: preset.name,
      icon: preset.icon,
      mode: preset.mode,
      category: preset.category,
      count,
      summaryText,
      items,
    };
  }

  switch (preset.category) {
    case "dialogue": {
      count = facts.dialogues.length + facts.narrations.length;
      const charSet = new Set(facts.dialogues.map((d) => d.speaker));
      summaryText = `${charSet.size} 位角色 · ${facts.dialogues.length} 句台词 · ${facts.narrations.length} 段旁白 · ${facts.thoughts.length} 处心理`;
      const countsByChar = new Map<
        string,
        { count: number; firstLine: number }
      >();
      for (const d of facts.dialogues) {
        const cur = countsByChar.get(d.speaker);
        if (cur) {
          cur.count++;
        } else {
          countsByChar.set(d.speaker, { count: 1, firstLine: d.line });
        }
      }
      for (const [name, info] of countsByChar.entries()) {
        items.push({
          label: `【${name}】`,
          detail: `${info.count} 句`,
          line: info.firstLine,
          value: info.count,
        });
      }
      items.sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
      break;
    }
    case "scene": {
      count = facts.scenes.length;
      summaryText = `共 ${count} 个场景切换`;
      for (const s of facts.scenes) {
        items.push({
          label: `{${s.name}}`,
          detail: `第 ${s.line + 1} 行`,
          line: s.line,
        });
      }
      break;
    }
    case "stat": {
      count = facts.stats.length;
      const aggMap = new Map<string, { delta: number; firstLine: number }>();
      for (const st of facts.stats) {
        const cur = aggMap.get(st.target);
        if (cur) {
          cur.delta += st.delta;
        } else {
          aggMap.set(st.target, { delta: st.delta, firstLine: st.line });
        }
        items.push({
          label: st.raw,
          detail: `第 ${st.line + 1} 行`,
          line: st.line,
          value: st.delta,
        });
      }
      const aggSummary = Array.from(aggMap.entries())
        .slice(0, 3)
        .map(([k, v]) => `${k} ${v.delta >= 0 ? "+" : ""}${v.delta}`)
        .join(" / ");
      summaryText =
        count > 0 ? aggSummary || `共 ${count} 次变动` : "暂无数值变动";
      break;
    }
    case "tip": {
      count = facts.tips.length;
      summaryText = count > 0 ? `共 ${count} 条解锁/提示` : "暂无游戏提示";
      for (const t of facts.tips) {
        items.push({
          label: t.text,
          detail: `第 ${t.line + 1} 行`,
          line: t.line,
        });
      }
      break;
    }
    case "phone": {
      count = facts.phones.length;
      const totalMsgs = facts.phones.reduce((acc, p) => acc + p.messageCount, 0);
      summaryText =
        count > 0
          ? `${count} 段通讯 · 共 ${totalMsgs} 条消息`
          : "暂无手机界面";
      for (const p of facts.phones) {
        items.push({
          label: p.title,
          detail: `${p.messageCount} 条消息`,
          line: p.line,
        });
      }
      break;
    }
    case "branch": {
      const countTree = (
        nodes: BranchNode[]
      ): { branches: number; opts: number } => {
        let branches = 0;
        let opts = 0;
        for (const n of nodes) {
          branches++;
          opts += n.options.length;
          items.push({
            label: n.title,
            detail: `${n.options.length} 个选项`,
            line: n.line,
          });
          for (const o of n.options) {
            const sub = countTree(o.childBranches);
            branches += sub.branches;
            opts += sub.opts;
          }
        }
        return { branches, opts };
      };
      const totals = countTree(branchTrees);
      count = totals.branches;
      summaryText =
        count > 0
          ? `${totals.branches} 个分支点 · ${totals.opts} 条路线`
          : "暂无分支结构";
      break;
    }
    case "composite": {
      count =
        facts.dialogues.length +
        facts.narrations.length +
        facts.scenes.length +
        facts.stats.length +
        facts.tips.length;
      summaryText = `已识别 ${count} 处结构化剧本元素`;
      if (facts.scenes.length > 0) {
        items.push({
          label: "场景节点",
          detail: `${facts.scenes.length} 处`,
          line: facts.scenes[0].line,
        });
      }
      if (facts.dialogues.length > 0) {
        items.push({
          label: "角色台词",
          detail: `${facts.dialogues.length} 句`,
          line: facts.dialogues[0].line,
        });
      }
      if (facts.narrations.length > 0) {
        items.push({
          label: "旁白叙述",
          detail: `${facts.narrations.length} 段`,
          line: facts.narrations[0].line,
        });
      }
      if (facts.tips.length > 0) {
        items.push({
          label: "游戏提示",
          detail: `${facts.tips.length} 条`,
          line: facts.tips[0].line,
        });
      }
      if (facts.stats.length > 0) {
        items.push({
          label: "数值变化",
          detail: `${facts.stats.length} 次`,
          line: facts.stats[0].line,
        });
      }
      break;
    }
    case "custom": {
      const seenLines = new Set<number>();
      if (exactPresetHits) {
        for (const h of exactPresetHits) {
          seenLines.add(h.line);
          items.push({
            label: h.label,
            detail: `第 ${h.line + 1} 行`,
            line: h.line,
          });
        }
      }
      if (preset.customPattern) {
        try {
          const re = new RegExp(preset.customPattern);
          for (let i = 0; i < lines.length; i++) {
            if (facts.ignoredLines.has(i) || seenLines.has(i)) continue;
            const m = lines[i].match(re);
            if (m) {
              seenLines.add(i);
              items.push({
                label: stripFormattingNoise(m[1] || m[0]).slice(0, 50) || `第 ${i + 1} 行`,
                detail: `第 ${i + 1} 行`,
                line: i,
              });
            }
          }
        } catch {
          summaryText = "自定义正则无效";
          break;
        }
      }
      count = items.length;
      if (count > 0) {
        summaryText = `精准匹配 ${count} 处`;
      } else if (!preset.customPattern && !exactPresetHits?.length) {
        summaryText = "支持 data-sf-preset 属性或自定义正则统计";
      } else {
        summaryText = "暂无匹配条目";
      }
      break;
    }
  }

  return {
    presetId: preset.id,
    presetName: preset.name,
    icon: preset.icon,
    mode: preset.mode,
    category: preset.category,
    count,
    summaryText,
    items,
  };
}

export function parseDocumentStats(
  content: string,
  filePath: string,
  fileTitle: string,
  presets: FormatPreset[]
): DocumentStatsReport {
  const lines = content.split(/\r?\n/);
  const facts = extractLineFacts(lines);
  const branchTrees = buildBranchTree(lines, facts, presets);

  const charMap = new Map<string, CharacterStat>();
  for (const d of facts.dialogues) {
    let entry = charMap.get(d.speaker);
    if (!entry) {
      entry = { name: d.speaker, count: 0, emotions: {} };
      charMap.set(d.speaker, entry);
    }
    entry.count++;
    if (d.emotion) {
      entry.emotions[d.emotion] = (entry.emotions[d.emotion] ?? 0) + 1;
    }
  }
  const characterCounts = Array.from(charMap.values()).sort(
    (a, b) => b.count - a.count
  );

  const findBranchPathForLine = (
    nodes: BranchNode[],
    lineNum: number
  ): string | undefined => {
    for (const node of nodes) {
      for (const opt of node.options) {
        if (
          opt.routeLine !== undefined &&
          opt.routeEndLine !== undefined &&
          lineNum >= opt.routeLine &&
          lineNum <= opt.routeEndLine
        ) {
          const deeper = findBranchPathForLine(opt.childBranches, lineNum);
          if (deeper) return deeper;
          const shortOpt =
            opt.text.length > 14 ? opt.text.slice(0, 14) + "…" : opt.text;
          return `${node.id} · ${opt.indexLabel}. ${shortOpt}`;
        }
      }
    }
    return undefined;
  };

  const statMap = new Map<string, StatAggregate>();
  for (const s of facts.stats) {
    let entry = statMap.get(s.target);
    if (!entry) {
      entry = { target: s.target, delta: 0, count: 0, occurrences: [] };
      statMap.set(s.target, entry);
    }
    entry.delta += s.delta;
    entry.count++;
    entry.occurrences.push({
      line: s.line,
      raw: s.raw,
      target: s.target,
      delta: s.delta,
      branchPath: findBranchPathForLine(branchTrees, s.line) ?? "主线",
    });
  }
  const statAggregates = Array.from(statMap.values()).sort(
    (a, b) => b.count - a.count
  );

  const countBranches = (nodes: BranchNode[]): { b: number; o: number } => {
    let b = 0;
    let o = 0;
    for (const n of nodes) {
      b++;
      o += n.options.length;
      for (const opt of n.options) {
        const sub = countBranches(opt.childBranches);
        b += sub.b;
        o += sub.o;
      }
    }
    return { b, o };
  };
  const branchTotals = countBranches(branchTrees);

  const presetGroups = presets
    .filter((p) => p.enabled && p.includeInStats)
    .map((p) => buildPresetStatsGroup(p, lines, facts, branchTrees));

  let totalChars = 0;
  for (let i = 0; i < lines.length; i++) {
    if (facts.ignoredLines.has(i)) continue;
    totalChars += stripHtmlTags(lines[i]).replace(/\s+/g, "").length;
  }

  return {
    filePath,
    fileTitle,
    updatedAt: Date.now(),
    totalChars,
    dialogueCount: facts.dialogues.length,
    narrationCount: facts.narrations.length,
    thoughtCount: facts.thoughts.length,
    sceneCount: facts.scenes.length,
    tipCount: facts.tips.length,
    statChangeCount: facts.stats.length,
    branchCount: branchTotals.b,
    branchOptionCount: branchTotals.o,
    characterCounts,
    statAggregates,
    presetGroups,
    branchTrees,
  };
}
