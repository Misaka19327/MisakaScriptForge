import { App, Component, MarkdownRenderer, Modal, Notice, setIcon } from "obsidian";
import {
  buildSingleImagePdf,
  svgElementToJpegBytes,
  triggerBinaryDownload,
} from "../utils/diagramExport";

export interface MermaidPreviewModalOptions {
  app: App;
  filePath: string;
  fileTitle: string;
  mermaidCode: string;
  onAppendToDocumentEnd: (mermaidCode: string) => boolean;
}

export class MermaidPreviewModal extends Modal {
  private opts: MermaidPreviewModalOptions;
  private renderComp: Component | null = null;
  private viewportEl!: HTMLElement;
  private stageEl!: HTMLElement;
  private zoomLabelEl!: HTMLElement;

  private scale = 1;
  private panX = 0;
  private panY = 0;
  private isDragging = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragOriginPanX = 0;
  private dragOriginPanY = 0;
  private svgObserver: MutationObserver | null = null;

  constructor(options: MermaidPreviewModalOptions) {
    super(options.app);
    this.opts = options;
  }

  onOpen(): void {
    const { contentEl, modalEl } = this;
    modalEl.addClass("sf-mermaid-modal");
    contentEl.empty();

    const header = contentEl.createDiv({ cls: "sf-mermaid-modal-head" });
    header.createEl("h2", {
      text: `分支流程图 — ${this.opts.fileTitle}`,
    });

    const toolbar = contentEl.createDiv({ cls: "sf-mermaid-modal-toolbar" });

    // Zoom & Fit controls
    const zoomGroup = toolbar.createDiv({ cls: "sf-mermaid-zoom-group" });
    const zoomOutBtn = zoomGroup.createEl("button", {
      cls: "clickable-icon sf-icon-action",
      attr: { "aria-label": "缩小", title: "缩小" },
    });
    setIcon(zoomOutBtn, "zoom-out");
    this.zoomLabelEl = zoomGroup.createSpan({
      text: "100%",
      cls: "sf-mermaid-zoom-label",
    });
    const zoomInBtn = zoomGroup.createEl("button", {
      cls: "clickable-icon sf-icon-action",
      attr: { "aria-label": "放大", title: "放大" },
    });
    setIcon(zoomInBtn, "zoom-in");

    const fitBtn = zoomGroup.createEl("button", {
      text: "适应窗口",
      cls: "sf-mini-btn",
    });
    const oneToOneBtn = zoomGroup.createEl("button", {
      text: "100% 居中",
      cls: "sf-mini-btn",
    });
    zoomGroup.createSpan({
      text: "左键拖拽 · 滚轮缩放",
      cls: "sf-mermaid-pan-hint",
    });

    zoomOutBtn.addEventListener("click", () => this.zoomAroundCenter(this.scale * 0.8));
    zoomInBtn.addEventListener("click", () => this.zoomAroundCenter(this.scale * 1.25));
    fitBtn.addEventListener("click", () => this.fitToViewport());
    oneToOneBtn.addEventListener("click", () => this.centerAtScale(1));

    // Export & Append actions
    const actionsGroup = toolbar.createDiv({ cls: "sf-mermaid-modal-actions" });

    const exportPdfBtn = actionsGroup.createEl("button", {
      text: "导出 PDF",
      cls: "sf-mini-btn",
    });
    exportPdfBtn.addEventListener("click", () => void this.handleExportPdf());

    const exportJpgBtn = actionsGroup.createEl("button", {
      text: "导出 JPG",
      cls: "sf-mini-btn",
    });
    exportJpgBtn.addEventListener("click", () => void this.handleExportJpg());

    const exportMdBtn = actionsGroup.createEl("button", {
      text: "导出 Markdown",
      cls: "sf-mini-btn",
    });
    exportMdBtn.addEventListener("click", () => this.handleExportMarkdown());

    const appendBtn = actionsGroup.createEl("button", {
      text: "附加到当前文档末尾",
      cls: "mod-cta sf-mermaid-append-btn",
    });
    appendBtn.addEventListener("click", () => {
      const ok = this.opts.onAppendToDocumentEnd(this.opts.mermaidCode);
      if (ok) {
        new Notice("已将流程图附加到当前文档末尾（后续统计刷新不会覆盖此图）");
      }
    });

    // Pan & Zoom Viewport + Stage
    this.viewportEl = contentEl.createDiv({ cls: "sf-mermaid-modal-viewport" });
    this.stageEl = this.viewportEl.createDiv({
      cls: "sf-mermaid-modal-stage markdown-rendered",
    });

    this.bindPanAndZoom();

    this.svgObserver = new MutationObserver(() => {
      if (this.getRenderedSvg()) {
        this.svgObserver?.disconnect();
        this.svgObserver = null;
        requestAnimationFrame(() => this.fitToViewport());
      }
    });
    this.svgObserver.observe(this.stageEl, { childList: true, subtree: true });

    this.renderComp = new Component();
    this.renderComp.load();
    void MarkdownRenderer.render(
      this.app,
      `\`\`\`mermaid\n${this.opts.mermaidCode}\n\`\`\``,
      this.stageEl,
      this.opts.filePath,
      this.renderComp
    ).then(() => {
      requestAnimationFrame(() => {
        if (this.getRenderedSvg()) {
          this.fitToViewport();
        }
      });
    });
  }

  private bindPanAndZoom(): void {
    this.viewportEl.addEventListener("pointerdown", (e: PointerEvent) => {
      if (e.button !== 0) return;
      this.isDragging = true;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      this.dragOriginPanX = this.panX;
      this.dragOriginPanY = this.panY;
      this.viewportEl.addClass("is-dragging");
      this.viewportEl.setPointerCapture(e.pointerId);
    });

    this.viewportEl.addEventListener("pointermove", (e: PointerEvent) => {
      if (!this.isDragging) return;
      this.panX = this.dragOriginPanX + (e.clientX - this.dragStartX);
      this.panY = this.dragOriginPanY + (e.clientY - this.dragStartY);
      this.applyTransform();
    });

    const endDrag = (e: PointerEvent) => {
      if (!this.isDragging) return;
      this.isDragging = false;
      this.viewportEl.removeClass("is-dragging");
      if (this.viewportEl.hasPointerCapture(e.pointerId)) {
        this.viewportEl.releasePointerCapture(e.pointerId);
      }
    };

    this.viewportEl.addEventListener("pointerup", endDrag);
    this.viewportEl.addEventListener("pointercancel", endDrag);

    this.viewportEl.addEventListener(
      "wheel",
      (e: WheelEvent) => {
        e.preventDefault();
        const rect = this.viewportEl.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
        this.zoomAtPoint(this.scale * factor, mouseX, mouseY);
      },
      { passive: false }
    );
  }

  private applyTransform(): void {
    this.stageEl.style.transform = `translate(${this.panX}px, ${this.panY}px) scale(${this.scale})`;
    this.zoomLabelEl.setText(`${Math.round(this.scale * 100)}%`);
  }

  private zoomAtPoint(nextScale: number, anchorX: number, anchorY: number): void {
    const clamped = Math.max(0.15, Math.min(4.0, nextScale));
    const ratio = clamped / this.scale;
    this.panX = anchorX - (anchorX - this.panX) * ratio;
    this.panY = anchorY - (anchorY - this.panY) * ratio;
    this.scale = clamped;
    this.applyTransform();
  }

  private zoomAroundCenter(nextScale: number): void {
    const cx = this.viewportEl.clientWidth / 2;
    const cy = this.viewportEl.clientHeight / 2;
    this.zoomAtPoint(nextScale, cx, cy);
  }

  private measureNaturalSize(): { width: number; height: number } {
    const svg = this.getRenderedSvg();
    if (!svg) {
      return {
        width: this.stageEl.scrollWidth || 600,
        height: this.stageEl.scrollHeight || 400,
      };
    }
    const vb = svg.viewBox?.baseVal;
    const rect = svg.getBoundingClientRect();
    const width =
      (rect.width > 0 ? rect.width / this.scale : 0) ||
      vb?.width ||
      Number(svg.getAttribute("width")) ||
      600;
    const height =
      (rect.height > 0 ? rect.height / this.scale : 0) ||
      vb?.height ||
      Number(svg.getAttribute("height")) ||
      400;
    return { width, height };
  }

  private fitToViewport(): void {
    const vpW = this.viewportEl.clientWidth;
    const vpH = this.viewportEl.clientHeight;
    if (vpW <= 0 || vpH <= 0) return;

    const { width, height } = this.measureNaturalSize();
    const pad = 40;
    const fit = Math.min((vpW - pad) / width, (vpH - pad) / height, 1.25);
    this.scale = Math.max(0.2, fit);
    this.panX = (vpW - width * this.scale) / 2;
    this.panY = Math.max(16, (vpH - height * this.scale) / 2);
    this.applyTransform();
  }

  private centerAtScale(targetScale: number): void {
    const vpW = this.viewportEl.clientWidth;
    const vpH = this.viewportEl.clientHeight;
    const { width, height } = this.measureNaturalSize();
    this.scale = targetScale;
    this.panX = (vpW - width * this.scale) / 2;
    this.panY = Math.max(20, (vpH - height * this.scale) / 2);
    this.applyTransform();
  }

  private getRenderedSvg(): SVGSVGElement | null {
    return this.stageEl.querySelector("svg");
  }

  private safeFileBase(): string {
    return (
      this.opts.fileTitle.replace(/[\\/:*?"<>|]/g, "_").trim() || "branch-map"
    );
  }

  private handleExportMarkdown(): void {
    const md = `# ${this.opts.fileTitle} - 分支流程图\n\n\`\`\`mermaid\n${this.opts.mermaidCode}\n\`\`\`\n`;
    triggerBinaryDownload(
      md,
      `${this.safeFileBase()}-分支流程图.md`,
      "text/markdown;charset=utf-8"
    );
    new Notice("已导出 Markdown 流程图文件");
  }

  private async handleExportJpg(): Promise<void> {
    const svg = this.getRenderedSvg();
    if (!svg) {
      new Notice("流程图尚未渲染完成，请稍后再试。");
      return;
    }
    try {
      const { bytes } = await svgElementToJpegBytes(svg, 2);
      triggerBinaryDownload(
        bytes,
        `${this.safeFileBase()}-分支流程图.jpg`,
        "image/jpeg"
      );
      new Notice("已导出 JPG 流程图");
    } catch (err) {
      new Notice(
        `JPG 导出失败：${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  private async handleExportPdf(): Promise<void> {
    const svg = this.getRenderedSvg();
    if (!svg) {
      new Notice("流程图尚未渲染完成，请稍后再试。");
      return;
    }
    try {
      const { bytes, width, height } = await svgElementToJpegBytes(svg, 2);
      const pdfBytes = buildSingleImagePdf(bytes, width, height);
      triggerBinaryDownload(
        pdfBytes,
        `${this.safeFileBase()}-分支流程图.pdf`,
        "application/pdf"
      );
      new Notice("已导出 PDF 流程图");
    } catch (err) {
      new Notice(
        `PDF 导出失败：${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  onClose(): void {
    if (this.svgObserver) {
      this.svgObserver.disconnect();
      this.svgObserver = null;
    }
    if (this.renderComp) {
      this.renderComp.unload();
      this.renderComp = null;
    }
    this.contentEl.empty();
  }
}
