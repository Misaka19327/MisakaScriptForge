function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function formatSignedDelta(delta: number): string {
  const n = Math.round(delta * 100) / 100;
  return n >= 0 ? `+${n}` : `${n}`;
}

/**
 * Updates the numeric delta for `target` on a single Markdown/HTML line in place,
 * preserving surrounding HTML tags (`<span data-sf="stat">...</span>`), backticks,
 * and any other stat pairs on the same line.
 */
export function updateStatDeltaInLine(
  lineText: string,
  target: string,
  newDelta: number
): string | null {
  const cleanTarget = target.trim();
  if (!cleanTarget) return null;

  const escaped = escapeRegExp(cleanTarget);
  const re = new RegExp(`(${escaped}[“”"']?\\s*)([+-]\\d+(?:\\.\\d+)?)`);
  const match = lineText.match(re);
  if (!match) return null;

  const signed = formatSignedDelta(newDelta);
  return lineText.replace(re, `$1${signed}`);
}

/**
 * Inserts a standardized blue HTML stat tag into a branch route slice `[routeLine, routeEndLine]`,
 * placing it cleanly before `</details>` or `> ↪ 汇合` if present.
 */
export function insertStatIntoBranchRoute(
  docContent: string,
  routeLine: number,
  routeEndLine: number,
  target: string,
  delta: number
): string {
  const cleanTarget = target.trim();
  if (!cleanTarget) return docContent;

  const lines = docContent.split(/\r?\n/);
  const safeStart = Math.max(0, Math.min(routeLine, lines.length - 1));
  const safeEnd = Math.max(safeStart, Math.min(routeEndLine, lines.length - 1));

  let insertBeforeIdx = safeEnd + 1;

  for (let i = safeStart; i <= safeEnd; i++) {
    const trimmed = lines[i].trim();
    if (/^<\/details>/i.test(trimmed) || /^(?:>\s*)?↪\s*汇合/.test(trimmed)) {
      insertBeforeIdx = i;
      break;
    }
  }

  // Trim trailing blank lines inside route when inserting at end
  if (insertBeforeIdx === safeEnd + 1) {
    while (insertBeforeIdx > safeStart + 1 && lines[insertBeforeIdx - 1].trim() === "") {
      insertBeforeIdx--;
    }
  }

  const statTag = `<span style="color:#2563eb;font-weight:600;" data-sf="stat">${cleanTarget}${formatSignedDelta(delta)}</span>`;
  lines.splice(insertBeforeIdx, 0, statTag);
  return lines.join("\n");
}
