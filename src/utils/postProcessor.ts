import { MarkdownPostProcessorContext } from "obsidian";

/**
 * Enhances rendered Markdown (both in Reading View and inside MarkdownRenderer.render)
 * so that game-script markers match the visual conventions of the reference Word script:
 * - `[数值] ...` -> blue badge
 * - `[提示] ...` -> red underlined text
 * - {场景名} -> subtle scene pill
 * - 【角色/情绪】： -> highlighted speaker tag
 * - （心理描写） -> muted italic thought span
 */
export function scriptForgePostProcessor(
  el: HTMLElement,
  _ctx: MarkdownPostProcessorContext
): void {
  // 1. Style inline code badges `[数值]` and `[提示]`
  const codeEls = el.querySelectorAll("code");
  codeEls.forEach((code) => {
    const text = code.textContent?.trim() ?? "";
    if (text.startsWith("[数值]")) {
      code.classList.add("sf-stat-badge");
      code.textContent = text.replace(/^\[数值\]\s*/, "");
    } else if (text.startsWith("[提示]")) {
      code.classList.add("sf-game-tip");
      code.textContent = text.replace(/^\[提示\]\s*/, "");
    }
  });

  // 2. Style speaker strong tags **【角色】：** or **【 】：**
  const strongEls = el.querySelectorAll("strong");
  strongEls.forEach((strong) => {
    const text = strong.textContent?.trim() ?? "";
    if (/^【[^】]*】[：:]?$/.test(text)) {
      if (/^【\s*】[：:]?$/.test(text)) {
        strong.classList.add("sf-speaker-narration");
      } else {
        strong.classList.add("sf-speaker-character");
      }
    }
  });

  // 3. Style standalone {场景} paragraphs
  const paragraphs = el.querySelectorAll("p");
  paragraphs.forEach((p) => {
    const raw = p.textContent?.trim() ?? "";
    if (/^\{[^}\r\n]+\}$/.test(raw)) {
      p.classList.add("sf-scene-line");
    }
  });

  // 4. Style route headings #### ↳ ...
  const headings = el.querySelectorAll("h2, h3, h4, h5, h6");
  headings.forEach((h) => {
    const raw = h.textContent?.trim() ?? "";
    if (raw.startsWith("↳")) {
      h.classList.add("sf-branch-route-heading");
    }
  });

  // 5. Style merge blockquotes > ↪ 汇合...
  const blockquotes = el.querySelectorAll("blockquote");
  blockquotes.forEach((bq) => {
    if (bq.classList.contains("callout")) return;
    const raw = bq.textContent?.trim() ?? "";
    if (raw.startsWith("↪")) {
      bq.classList.add("sf-branch-merge");
    }
  });

  // 6. Highlight parenthetical thoughts （...） inside paragraphs/blockquotes
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const parentEl = node.parentElement;
    if (
      parentEl &&
      !parentEl.closest("code, pre, .sf-stat-badge, .sf-game-tip") &&
      node.textContent &&
      /（[^（）\r\n]{2,}）/.test(node.textContent)
    ) {
      textNodes.push(node as Text);
    }
  }

  for (const textNode of textNodes) {
    const value = textNode.textContent ?? "";
    const parts = value.split(/(（[^（）\r\n]{2,}）)/g);
    if (parts.length <= 1) continue;
    const frag = document.createDocumentFragment();
    for (const part of parts) {
      if (!part) continue;
      if (/^（[^（）\r\n]{2,}）$/.test(part)) {
        const span = document.createElement("span");
        span.className = "sf-thought-span";
        span.textContent = part;
        frag.appendChild(span);
      } else {
        frag.appendChild(document.createTextNode(part));
      }
    }
    textNode.parentNode?.replaceChild(frag, textNode);
  }
}
