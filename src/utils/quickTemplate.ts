import { EditorPositionSnapshot } from "../types";

export interface AppliedQuickTemplate {
  inserted: string;
  cursorOffset: number;
}

const PLACEHOLDER = "{{text}}";

/**
 * Applies a quick template to selectedText (or empty string when inserting a blank template).
 * Uses literal split/join so special `$` replacement patterns in user text are preserved safely.
 */
export function applyQuickTemplate(
  template: string,
  selectedText: string
): AppliedQuickTemplate {
  const firstIdx = template.indexOf(PLACEHOLDER);
  const inserted = template.split(PLACEHOLDER).join(selectedText);

  if (selectedText.length === 0 && firstIdx !== -1) {
    return { inserted, cursorOffset: firstIdx };
  }

  return { inserted, cursorOffset: inserted.length };
}

/**
 * Converts a character offset inside an inserted multi-line string into an Obsidian Editor position.
 */
export function offsetToEditorPosition(
  start: EditorPositionSnapshot,
  inserted: string,
  offset: number
): EditorPositionSnapshot {
  const clamped = Math.max(0, Math.min(offset, inserted.length));
  const slice = inserted.slice(0, clamped);
  const parts = slice.split("\n");
  if (parts.length === 1) {
    return {
      line: start.line,
      ch: start.ch + parts[0].length,
    };
  }
  return {
    line: start.line + parts.length - 1,
    ch: parts[parts.length - 1].length,
  };
}
