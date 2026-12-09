import { App, Component, MarkdownRenderer, Modal, Notice } from "obsidian";
import { FormatPreset } from "../types";

export interface FormatModalOptions {
  app: App;
  filePath: string;
  preset: FormatPreset;
  originalText: string;
  formattedText: string;
  onRegenerate?: (extraInstruction?: string) => Promise<string>;
  onConfirm: (finalText: string) => void;
}

export class FormatResultModal extends Modal {
  private opts: FormatModalOptions;
  private editedText: string;
  private initialFormattedText: string;
  private leftRenderComp: Component | null = null;
  private rightRenderComp: Component | null = null;
  private leftPreviewEl!: HTMLElement;
  private rightPreviewEl!: HTMLElement;
  private editorTextarea!: HTMLTextAreaElement;
  private statsLineEl!: HTMLElement;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private showRawBefore = false;
  private viewMode: "split" | "preview-only" | "edit-only" = "split";

  constructor(options: FormatModalOptions) {
    super(options.app);
    this.opts = options;
    this.editedText = options.formattedText;
    this.initialFormattedText = options.formattedText;
  }

  onOpen(): void {
    const { contentEl, modalEl } = this;
    modalEl.addClass("sf-format-modal");
    contentEl.empty();

    // Header
    const header = contentEl.createDiv({ cls: "sf-modal-header" });
    const titleWrap = header.createDiv({ cls: "sf-modal-title-wrap" });
    const presetLabel = [this.opts.preset.icon.trim(), this.opts.preset.name]
      .filter(Boolean)
      .join(" ");
    titleWrap.createEl("h2", {
      text: `格式化对比与微调 — ${presetLabel}`,
    });
    this.statsLineEl = titleWrap.createDiv({ cls: "sf-modal-subtitle" });
    this.updateStatsLine();

    // Mode Toolbar
    const toolbar = contentEl.createDiv({ cls: "sf-modal-toolbar" });
    const modeGroup = toolbar.createDiv({ cls: "sf-segmented-group" });
    const btnSplit = modeGroup.createEl("button", {
      text: "编译对比 + 源码编辑",
      cls: "sf-seg-btn is-active",
    });
    const btnPreview = modeGroup.createEl("button", {
      text: "仅看左右编译对比",
      cls: "sf-seg-btn",
    });
    const btnEdit = modeGroup.createEl("button", {
      text: "专注编辑格式化文本",
      cls: "sf-seg-btn",
    });

    const rightTools = toolbar.createDiv({ cls: "sf-modal-toolbar-actions" });

    if (this.opts.onRegenerate) {
      const regenInput = rightTools.createEl("input", {
        type: "text",
        placeholder: "补充微调要求后重新生成（可选）",
        cls: "sf-regen-input",
      });
      const regenBtn = rightTools.createEl("button", {
        text: "重新生成",
        cls: "sf-btn-secondary",
      });
      regenBtn.addEventListener("click", async () => {
        if (!this.opts.onRegenerate) return;
        regenBtn.disabled = true;
        regenBtn.setText("生成中...");
        try {
          const next = await this.opts.onRegenerate(regenInput.value.trim() || undefined);
          this.initialFormattedText = next;
          this.editedText = next;
          this.editorTextarea.value = next;
          this.updateStatsLine();
          await this.renderRightPreview();
          new Notice("已重新生成格式化结果");
        } catch (err) {
          new Notice(
            `重新生成失败：${err instanceof Error ? err.message : String(err)}`
          );
        } finally {
          regenBtn.disabled = false;
          regenBtn.setText("重新生成");
        }
      });
    }

    // Main split comparison container
    const compareGrid = contentEl.createDiv({ cls: "sf-compare-grid" });

    // Left Column: Before (Compiled Markdown)
    const leftCol = compareGrid.createDiv({ cls: "sf-compare-col" });
    const leftHead = leftCol.createDiv({ cls: "sf-col-header" });
    leftHead.createSpan({ text: "格式化前（已编译视图）", cls: "sf-col-title" });
    const toggleRawBtn = leftHead.createEl("button", {
      text: "查看原文",
      cls: "sf-mini-link-btn",
    });
    this.leftPreviewEl = leftCol.createDiv({
      cls: "sf-markdown-preview markdown-rendered",
    });

    // Right Column: After (Compiled Markdown, live-updated)
    const rightCol = compareGrid.createDiv({ cls: "sf-compare-col" });
    const rightHead = rightCol.createDiv({ cls: "sf-col-header" });
    rightHead.createSpan({
      text: "格式化后（已编译视图 · 实时同步）",
      cls: "sf-col-title sf-col-title-accent",
    });
    const copyBtn = rightHead.createEl("button", {
      text: "复制 MD",
      cls: "sf-mini-link-btn",
    });
    copyBtn.addEventListener("click", async () => {
      await navigator.clipboard.writeText(this.editedText);
      new Notice("已复制格式化后的 Markdown 文本");
    });

    this.rightPreviewEl = rightCol.createDiv({
      cls: "sf-markdown-preview markdown-rendered",
    });

    // Bottom Editor Section: Directly edit formatted Markdown
    const editorSection = contentEl.createDiv({ cls: "sf-editor-section" });
    const editorHead = editorSection.createDiv({ cls: "sf-col-header" });
    editorHead.createSpan({
      text: "编辑格式化后的 Markdown 文本（修改后上方右侧编译视图实时更新）",
      cls: "sf-col-title",
    });
    const resetDraftBtn = editorHead.createEl("button", {
      text: "恢复 AI 初稿",
      cls: "sf-mini-link-btn",
    });

    this.editorTextarea = editorSection.createEl("textarea", {
      cls: "sf-markdown-editor-textarea",
    });
    this.editorTextarea.value = this.editedText;

    resetDraftBtn.addEventListener("click", () => {
      this.editedText = this.initialFormattedText;
      this.editorTextarea.value = this.editedText;
      this.updateStatsLine();
      void this.renderRightPreview();
    });

    this.editorTextarea.addEventListener("input", () => {
      this.editedText = this.editorTextarea.value;
      this.updateStatsLine();
      if (this.debounceTimer) clearTimeout(this.debounceTimer);
      this.debounceTimer = setTimeout(() => {
        void this.renderRightPreview();
      }, 180);
    });

    toggleRawBtn.addEventListener("click", () => {
      this.showRawBefore = !this.showRawBefore;
      toggleRawBtn.setText(this.showRawBefore ? "切换编译视图" : "查看原文");
      void this.renderLeftPreview();
    });

    const applyMode = (mode: "split" | "preview-only" | "edit-only") => {
      this.viewMode = mode;
      [btnSplit, btnPreview, btnEdit].forEach((b) => b.removeClass("is-active"));
      if (mode === "split") {
        btnSplit.addClass("is-active");
        compareGrid.show();
        editorSection.show();
        compareGrid.removeClass("is-tall");
        editorSection.removeClass("is-tall");
      } else if (mode === "preview-only") {
        btnPreview.addClass("is-active");
        compareGrid.show();
        compareGrid.addClass("is-tall");
        editorSection.hide();
      } else {
        btnEdit.addClass("is-active");
        compareGrid.hide();
        editorSection.show();
        editorSection.addClass("is-tall");
      }
    };

    btnSplit.addEventListener("click", () => applyMode("split"));
    btnPreview.addEventListener("click", () => applyMode("preview-only"));
    btnEdit.addEventListener("click", () => applyMode("edit-only"));

    // Footer buttons
    const footer = contentEl.createDiv({ cls: "sf-modal-footer" });
    const cancelBtn = footer.createEl("button", {
      text: "取消",
      cls: "sf-btn-secondary",
    });
    cancelBtn.addEventListener("click", () => this.close());

    const confirmBtn = footer.createEl("button", {
      text: "确认替换原文",
      cls: "mod-cta sf-btn-primary",
    });
    confirmBtn.addEventListener("click", () => {
      this.opts.onConfirm(this.editedText);
      this.close();
    });

    void this.renderLeftPreview();
    void this.renderRightPreview();
  }

  private updateStatsLine(): void {
    const beforeChars = this.opts.originalText.replace(/\s+/g, "").length;
    const afterChars = this.editedText.replace(/\s+/g, "").length;
    const beforeLines = this.opts.originalText.split(/\r?\n/).length;
    const afterLines = this.editedText.split(/\r?\n/).length;
    this.statsLineEl.setText(
      `原文 ${beforeChars} 字 (${beforeLines} 行) → 格式化后 ${afterChars} 字 (${afterLines} 行)`
    );
  }

  private async renderLeftPreview(): Promise<void> {
    if (this.leftRenderComp) {
      this.leftRenderComp.unload();
    }
    this.leftPreviewEl.empty();
    if (this.showRawBefore) {
      this.leftPreviewEl.createEl("pre", {
        text: this.opts.originalText,
        cls: "sf-raw-pre",
      });
      return;
    }
    this.leftRenderComp = new Component();
    this.leftRenderComp.load();
    await MarkdownRenderer.render(
      this.app,
      this.opts.originalText,
      this.leftPreviewEl,
      this.opts.filePath,
      this.leftRenderComp
    );
  }

  private async renderRightPreview(): Promise<void> {
    if (this.rightRenderComp) {
      this.rightRenderComp.unload();
    }
    this.rightPreviewEl.empty();
    this.rightRenderComp = new Component();
    this.rightRenderComp.load();
    await MarkdownRenderer.render(
      this.app,
      this.editedText,
      this.rightPreviewEl,
      this.opts.filePath,
      this.rightRenderComp
    );
  }

  onClose(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.leftRenderComp) {
      this.leftRenderComp.unload();
      this.leftRenderComp = null;
    }
    if (this.rightRenderComp) {
      this.rightRenderComp.unload();
      this.rightRenderComp = null;
    }
    this.contentEl.empty();
  }
}
