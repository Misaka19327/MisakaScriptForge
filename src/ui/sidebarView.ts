import {
  Component,
  EditorPosition,
  ItemView,
  MarkdownRenderer,
  MarkdownView,
  Notice,
  WorkspaceLeaf,
  setIcon,
} from "obsidian";
import type ScriptForgePlugin from "../main";
import { formatTextWithPreset } from "../services/llmClient";
import {
  generateBranchMermaid,
} from "../services/mermaidGenerator";
import { parseDocumentStats } from "../services/scriptParser";
import {
  insertStatIntoBranchRoute,
  updateStatDeltaInLine,
} from "../services/statEditor";
import { appendMermaidToDocumentEnd } from "../utils/diagramExport";
import {
  BranchNode,
  DocumentStatsReport,
  FormatPreset,
  PresetCategory,
  SelectionSnapshot,
  StatOccurrence,
} from "../types";
import { FormatResultModal } from "./formatModal";
import { MermaidPreviewModal } from "./mermaidModal";
import { QuickPresetModal } from "./quickPresetModal";

export const VIEW_TYPE_SCRIPT_FORGE = "misaka-script-forge-sidebar-view";

const CATEGORY_BADGE_MAP: Record<PresetCategory, string> = {
  composite: "综合",
  dialogue: "对话",
  scene: "场景",
  branch: "分支",
  stat: "数值",
  tip: "提示",
  phone: "手机",
  custom: "自定义",
};

function comparePos(a: EditorPosition, b: EditorPosition): number {
  if (a.line !== b.line) return a.line - b.line;
  return a.ch - b.ch;
}

export class ScriptForgeSidebarView extends ItemView {
  private plugin: ScriptForgePlugin;
  private activeTab: "format" | "stats" = "format";
  private branchViewMode: "tree" | "mermaid" = "tree";
  private selectedPresetId: string;
  private extraInstruction = "";
  private isFormatting = false;
  private autoRefreshPaused = false;
  private showZeroPresetStats = false;
  private refreshTimer: ReturnType<typeof setInterval> | null = null;
  private latestReport: DocumentStatsReport | null = null;
  private expandedGroups = new Set<string>();
  private collapsedBranches = new Set<string>();
  private expandedStatTarget: string | null = null;
  private addingStatForRouteKey: string | null = null;
  private mermaidRenderComp: Component | null = null;

  private topBarEl!: HTMLElement;
  private scrollBodyEl!: HTMLElement;
  private bottomDockEl!: HTMLElement;

  constructor(leaf: WorkspaceLeaf, plugin: ScriptForgePlugin) {
    super(leaf);
    this.plugin = plugin;
    this.selectedPresetId =
      plugin.settings.presets.find((p) => p.enabled && p.mode === "ai")?.id ??
      plugin.settings.presets.find((p) => p.enabled)?.id ??
      "";
  }

  getViewType(): string {
    return VIEW_TYPE_SCRIPT_FORGE;
  }

  getDisplayText(): string {
    return "MisakaScriptForge 剧本工坊";
  }

  getIcon(): string {
    return "sparkles";
  }

  async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("sf-sidebar-root");

    this.topBarEl = this.contentEl.createDiv({ cls: "sf-topbar" });
    this.scrollBodyEl = this.contentEl.createDiv({ cls: "sf-scroll-body" });
    this.bottomDockEl = this.contentEl.createDiv({ cls: "sf-bottom-dock" });

    this.renderTopBar();
    this.refreshStatsNow();
    this.renderContent();
    this.resetAutoRefreshTimer();
  }

  async onClose(): Promise<void> {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
    this.unloadMermaidComp();
    this.contentEl.empty();
  }

  private unloadMermaidComp(): void {
    if (this.mermaidRenderComp) {
      this.mermaidRenderComp.unload();
      this.mermaidRenderComp = null;
    }
  }

  public onSettingsUpdated(): void {
    const aiPresets = this.plugin.settings.presets.filter(
      (p) => p.enabled && p.mode === "ai"
    );
    if (
      aiPresets.length > 0 &&
      !aiPresets.some((p) => p.id === this.selectedPresetId)
    ) {
      this.selectedPresetId = aiPresets[0].id;
    }
    this.resetAutoRefreshTimer();
    this.refreshStatsNow();
    this.renderContent();
  }

  public onSelectionUpdated(): void {
    if (this.activeTab === "format") {
      this.renderContent();
    }
  }

  public onActiveFileChanged(): void {
    this.refreshStatsNow();
    this.renderContent();
  }

  public resetAutoRefreshTimer(): void {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
    if (!this.plugin.settings.autoRefreshStats || this.autoRefreshPaused) {
      return;
    }
    const intervalSec = Math.max(
      3,
      this.plugin.settings.statsRefreshIntervalSec || 10
    );
    this.refreshTimer = setInterval(() => {
      this.refreshStatsNow();
      if (this.activeTab === "stats") {
        this.renderContent();
      }
    }, intervalSec * 1000);
  }

  public refreshStatsNow(): void {
    const mdView = this.plugin.getActiveOrLastMarkdownView();
    if (!mdView || !mdView.file) {
      this.latestReport = null;
      return;
    }
    const content = mdView.editor.getValue();
    this.latestReport = parseDocumentStats(
      content,
      mdView.file.path,
      mdView.file.basename,
      this.plugin.settings.presets
    );
  }

  private renderTopBar(): void {
    this.topBarEl.empty();

    const pillGroup = this.topBarEl.createDiv({ cls: "sf-seg-pill" });
    const formatBtn = pillGroup.createEl("button", {
      text: "格式化",
      cls: `sf-seg-pill-btn ${this.activeTab === "format" ? "is-active" : ""}`,
    });
    const statsBtn = pillGroup.createEl("button", {
      text: "统计",
      cls: `sf-seg-pill-btn ${this.activeTab === "stats" ? "is-active" : ""}`,
    });

    formatBtn.addEventListener("click", () => {
      if (this.activeTab === "format") return;
      this.activeTab = "format";
      this.renderTopBar();
      this.renderContent();
    });
    statsBtn.addEventListener("click", () => {
      if (this.activeTab === "stats") return;
      this.activeTab = "stats";
      this.refreshStatsNow();
      this.renderTopBar();
      this.renderContent();
    });

    const actions = this.topBarEl.createDiv({ cls: "sf-topbar-actions" });

    const newPresetBtn = actions.createEl("button", {
      cls: "clickable-icon sf-icon-action",
      attr: { "aria-label": "自然语言新建预设", title: "自然语言新建预设" },
    });
    setIcon(newPresetBtn, "plus");
    newPresetBtn.addEventListener("click", () => {
      new QuickPresetModal({
        app: this.app,
        modelConfig: this.plugin.settings.modelConfig,
        onUsage: (usage, model) => {
          void this.plugin.recordAiUsage(usage, model);
        },
        onDebugLog: (entry) => {
          void this.plugin.recordDebugLog(entry);
        },
        onSavePreset: async (preset) => {
          this.plugin.settings.presets.push(preset);
          if (preset.mode === "ai") {
            this.selectedPresetId = preset.id;
          }
          await this.plugin.saveSettings();
        },
      }).open();
    });

    const settingsBtn = actions.createEl("button", {
      cls: "clickable-icon sf-icon-action",
      attr: { "aria-label": "打开插件设置", title: "打开插件设置" },
    });
    setIcon(settingsBtn, "settings");
    settingsBtn.addEventListener("click", () => {
      this.plugin.openSettingsTab();
    });
  }

  private renderContent(): void {
    if (!this.scrollBodyEl || !this.bottomDockEl) return;
    const prevScrollTop = this.scrollBodyEl.scrollTop;
    this.unloadMermaidComp();
    this.scrollBodyEl.empty();
    this.bottomDockEl.empty();

    if (this.activeTab === "format") {
      this.bottomDockEl.show();
      this.renderFormatTab();
      this.renderFormatDock();
    } else {
      this.bottomDockEl.hide();
      this.renderStatsTab();
    }

    this.scrollBodyEl.scrollTop = prevScrollTop;
  }

  private renderFormatTab(): void {
    const selection = this.plugin.getLatestSelection();

    // 1. Quiet selection status strip
    const selStrip = this.scrollBodyEl.createDiv({
      cls: `sf-sel-strip ${selection?.text.trim() ? "has-selection" : ""}`,
    });
    const selMain = selStrip.createDiv({ cls: "sf-sel-main" });

    if (selection && selection.text.trim()) {
      const charLen = selection.text.replace(/\s+/g, "").length;
      const startLine = Math.min(selection.from.line, selection.to.line) + 1;
      const endLine = Math.max(selection.from.line, selection.to.line) + 1;
      const singleLine = selection.text.replace(/\s+/g, " ").trim();

      selMain.createDiv({
        text: `第 ${startLine}–${endLine} 行 · ${charLen} 字`,
        cls: "sf-sel-meta",
      });
      selMain.createDiv({
        text: singleLine,
        cls: "sf-sel-preview",
        attr: { title: selection.text },
      });
    } else {
      selMain.createDiv({
        text: "未选中文本 · 快速插入可直接生效",
        cls: "sf-sel-empty",
      });
    }

    const refreshSelBtn = selStrip.createEl("button", {
      cls: "clickable-icon sf-icon-action",
      attr: { "aria-label": "刷新选区", title: "刷新选区" },
    });
    setIcon(refreshSelBtn, "refresh-cw");
    refreshSelBtn.addEventListener("click", () => {
      this.plugin.captureSelectionFromMarkdown();
      this.renderContent();
    });

    // 2. Quick Presets (Compact Pill Chips)
    const quickPresets = this.plugin.settings.presets.filter(
      (p) => p.enabled && p.mode === "quick"
    );
    const quickSection = this.scrollBodyEl.createDiv({ cls: "sf-section" });
    const quickHead = quickSection.createDiv({ cls: "sf-section-head" });
    quickHead.createSpan({ text: "快速插入", cls: "sf-section-title" });
    quickHead.createSpan({ text: "即时包裹或插空", cls: "sf-section-hint" });

    if (quickPresets.length > 0) {
      const chipFlow = quickSection.createDiv({ cls: "sf-chip-flow" });
      for (const qp of quickPresets) {
        const chip = chipFlow.createEl("button", {
          cls: "sf-chip-btn",
          attr: { title: qp.description || qp.name },
        });
        chip.createSpan({ cls: `sf-dot sf-dot-${qp.category}` });
        chip.createSpan({ text: qp.name, cls: "sf-chip-text" });
        chip.addEventListener("click", () => {
          this.plugin.applyQuickPresetToEditor(qp);
        });
      }
    } else {
      quickSection.createDiv({
        text: "暂无启用的快速预设",
        cls: "sf-quiet-empty",
      });
    }

    // 3. AI Presets (Flat Borderless List with Progressive Disclosure)
    const aiPresets = this.plugin.settings.presets.filter(
      (p) => p.enabled && p.mode === "ai"
    );
    const aiSection = this.scrollBodyEl.createDiv({
      cls: "sf-section sf-section-divider",
    });
    const aiHead = aiSection.createDiv({ cls: "sf-section-head" });
    aiHead.createSpan({ text: "AI 预设", cls: "sf-section-title" });
    aiHead.createSpan({ text: "选中后双击或点底部执行", cls: "sf-section-hint" });

    if (aiPresets.length === 0) {
      aiSection.createDiv({
        text: "暂无启用的 AI 预设，可点右上角设置启用或新建。",
        cls: "sf-quiet-empty",
      });
    } else {
      const listEl = aiSection.createDiv({ cls: "sf-flat-list" });
      for (const preset of aiPresets) {
        const isSelected = preset.id === this.selectedPresetId;
        const row = listEl.createDiv({
          cls: `sf-ai-row ${isSelected ? "is-selected" : ""}`,
          attr: { title: preset.description },
        });

        const rowTop = row.createDiv({ cls: "sf-ai-row-top" });
        rowTop.createSpan({ text: preset.name, cls: "sf-ai-row-name" });
        rowTop.createSpan({
          text: CATEGORY_BADGE_MAP[preset.category] ?? preset.category,
          cls: "sf-ai-row-cat",
        });

        if (isSelected && preset.description) {
          row.createDiv({
            text: preset.description,
            cls: "sf-ai-row-desc",
          });
        }

        row.addEventListener("click", () => {
          if (this.selectedPresetId === preset.id) return;
          this.selectedPresetId = preset.id;
          this.renderContent();
        });

        row.addEventListener("dblclick", () => {
          this.selectedPresetId = preset.id;
          void this.executeFormat(preset);
        });
      }
    }
  }

  private renderFormatDock(): void {
    const aiPresets = this.plugin.settings.presets.filter(
      (p) => p.enabled && p.mode === "ai"
    );
    const activePreset = aiPresets.find((p) => p.id === this.selectedPresetId);

    const extraInput = this.bottomDockEl.createEl("input", {
      type: "text",
      placeholder: "补充要求（可选，如：语气更冷淡）",
      cls: "sf-dock-input",
    });
    extraInput.value = this.extraInstruction;
    extraInput.addEventListener("input", () => {
      this.extraInstruction = extraInput.value;
    });
    extraInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && activePreset && !this.isFormatting) {
        void this.executeFormat(activePreset);
      }
    });

    const runBtn = this.bottomDockEl.createEl("button", {
      text: this.isFormatting
        ? "模型处理中..."
        : activePreset
        ? `执行「${activePreset.name}」`
        : "请先选择 AI 预设",
      cls: "mod-cta sf-dock-cta",
    });
    runBtn.disabled = this.isFormatting || !activePreset;
    runBtn.addEventListener("click", () => {
      if (activePreset) {
        void this.executeFormat(activePreset);
      }
    });

    const modelName =
      this.plugin.settings.modelConfig.model || "未配置模型";
    const providerId = this.plugin.settings.modelConfig.providerId;
    this.bottomDockEl.createDiv({
      text: `${providerId} · ${modelName}`,
      cls: "sf-dock-caption",
    });
  }

  private async executeFormat(preset: FormatPreset): Promise<void> {
    if (preset.mode === "quick") {
      this.plugin.applyQuickPresetToEditor(preset);
      return;
    }

    this.plugin.captureSelectionFromMarkdown();
    const snapshot = this.plugin.getLatestSelection();
    if (!snapshot || !snapshot.text.trim()) {
      new Notice("请先在 Markdown 编辑器中选中一段需要 AI 格式化的文字。");
      return;
    }

    this.isFormatting = true;
    this.renderContent();

    const onUsage = (usage: Parameters<ScriptForgePlugin["recordAiUsage"]>[0], model: string) => {
      void this.plugin.recordAiUsage(usage, model);
    };
    const onDebugLog = (entry: Parameters<ScriptForgePlugin["recordDebugLog"]>[0]) => {
      void this.plugin.recordDebugLog(entry);
    };

    try {
      const formatted = await formatTextWithPreset(
        this.plugin.settings.modelConfig,
        this.plugin.settings.basePrompt,
        preset,
        snapshot.text,
        this.extraInstruction.trim() || undefined,
        onUsage,
        onDebugLog
      );

      this.isFormatting = false;
      this.renderContent();

      new FormatResultModal({
        app: this.app,
        filePath: snapshot.filePath,
        preset,
        originalText: snapshot.text,
        formattedText: formatted,
        onRegenerate: async (overrideExtra) => {
          return formatTextWithPreset(
            this.plugin.settings.modelConfig,
            this.plugin.settings.basePrompt,
            preset,
            snapshot.text,
            overrideExtra ?? (this.extraInstruction.trim() || undefined),
            onUsage,
            onDebugLog
          );
        },
        onConfirm: (finalText) => {
          this.replaceSelectionInEditor(snapshot, finalText);
        },
      }).open();
    } catch (err) {
      this.isFormatting = false;
      this.renderContent();
      new Notice(
        `格式化失败：${err instanceof Error ? err.message : String(err)}`,
        6000
      );
    }
  }

  private replaceSelectionInEditor(
    snapshot: SelectionSnapshot,
    finalText: string
  ): void {
    const mdView = this.plugin.findMarkdownViewByPath(snapshot.filePath);
    if (!mdView) {
      new Notice("未找到目标笔记编辑器，请确认笔记仍处于打开状态。");
      return;
    }
    const editor = mdView.editor;
    const isOrdered = comparePos(snapshot.from, snapshot.to) <= 0;
    const from = isOrdered ? snapshot.from : snapshot.to;
    const to = isOrdered ? snapshot.to : snapshot.from;

    const currentSlice = editor.getRange(from, to);
    if (currentSlice !== snapshot.text) {
      new Notice("检测到原文选区已变化，将按最新位置检查后替换。");
    }

    editor.replaceRange(finalText, from, to);
    this.plugin.clearSelectionSnapshot();
    this.refreshStatsNow();
    this.renderContent();
    new Notice("已完成剧本格式化替换！");
  }

  private renderStatsTab(): void {
    const report = this.latestReport;
    if (!report) {
      this.scrollBodyEl.createDiv({
        text: "打开任意 Markdown 剧本笔记即可查看实时统计与分支结构。",
        cls: "sf-quiet-empty",
      });
      return;
    }

    // 1. Quiet Header Row
    const headerRow = this.scrollBodyEl.createDiv({ cls: "sf-stats-header" });
    headerRow.createDiv({
      text: report.fileTitle,
      cls: "sf-stats-filename",
      attr: { title: report.filePath },
    });

    const controls = headerRow.createDiv({ cls: "sf-stats-controls" });
    const timeStr = new Date(report.updatedAt).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
    controls.createSpan({
      text: this.autoRefreshPaused ? `已暂停 · ${timeStr}` : timeStr,
      cls: "sf-stats-time",
    });

    const toggleBtn = controls.createEl("button", {
      cls: "clickable-icon sf-icon-action",
      attr: {
        "aria-label": this.autoRefreshPaused ? "恢复自动刷新" : "暂停自动刷新",
        title: this.autoRefreshPaused ? "恢复自动刷新" : "暂停自动刷新",
      },
    });
    setIcon(toggleBtn, this.autoRefreshPaused ? "play" : "pause");
    toggleBtn.addEventListener("click", () => {
      this.autoRefreshPaused = !this.autoRefreshPaused;
      this.resetAutoRefreshTimer();
      this.renderContent();
    });

    const refreshBtn = controls.createEl("button", {
      cls: "clickable-icon sf-icon-action",
      attr: { "aria-label": "立即刷新统计", title: "立即刷新统计" },
    });
    setIcon(refreshBtn, "refresh-cw");
    refreshBtn.addEventListener("click", () => {
      this.refreshStatsNow();
      this.renderContent();
    });

    // 2. Clean 4-column KPI Strip + Secondary inline caption
    const kpiStrip = this.scrollBodyEl.createDiv({ cls: "sf-kpi-strip" });
    const primaryKpis = [
      { label: "字数", value: report.totalChars },
      { label: "台词", value: report.dialogueCount },
      { label: "场景", value: report.sceneCount },
      { label: "分支", value: report.branchCount },
    ];
    for (const k of primaryKpis) {
      const col = kpiStrip.createDiv({ cls: "sf-kpi-col" });
      col.createDiv({ text: String(k.value), cls: "sf-kpi-val" });
      col.createDiv({ text: k.label, cls: "sf-kpi-lbl" });
    }

    this.scrollBodyEl.createDiv({
      text: `旁白 ${report.narrationCount} · 心理 ${report.thoughtCount} · 提示 ${report.tipCount} · 数值 ${report.statChangeCount}`,
      cls: "sf-kpi-subline",
    });

    // 3. Branch Structure (Outline Tree or Mermaid Flowchart)
    const branchSection = this.scrollBodyEl.createDiv({
      cls: "sf-section sf-section-divider",
    });
    const branchHead = branchSection.createDiv({ cls: "sf-section-head" });
    branchHead.createSpan({
      text: `分支结构 (${report.branchCount})`,
      cls: "sf-section-title",
    });

    const switchGroup = branchHead.createDiv({ cls: "sf-seg-pill sf-seg-mini" });
    const treeBtn = switchGroup.createEl("button", {
      text: "列表",
      cls: `sf-seg-pill-btn ${this.branchViewMode === "tree" ? "is-active" : ""}`,
    });
    const mermaidBtn = switchGroup.createEl("button", {
      text: "流程图",
      cls: `sf-seg-pill-btn ${this.branchViewMode === "mermaid" ? "is-active" : ""}`,
    });
    treeBtn.addEventListener("click", () => {
      if (this.branchViewMode === "tree") return;
      this.branchViewMode = "tree";
      this.renderContent();
    });
    mermaidBtn.addEventListener("click", () => {
      if (this.branchViewMode === "mermaid") return;
      this.branchViewMode = "mermaid";
      this.renderContent();
    });

    if (report.branchTrees.length === 0) {
      branchSection.createDiv({
        text: "暂无分支，可用「分支构建」AI 预设生成。",
        cls: "sf-quiet-empty",
      });
    } else if (this.branchViewMode === "tree") {
      const treeRoot = branchSection.createDiv({ cls: "sf-outline-tree" });
      report.branchTrees.forEach((node, idx) => {
        this.renderBranchNode(
          treeRoot,
          node,
          report.filePath,
          0,
          new Map(),
          idx + 1,
          idx === report.branchTrees.length - 1
        );
      });
    } else {
      const mermaidCode = generateBranchMermaid(
        report.branchTrees,
        this.plugin.settings.showBranchPresetCrossRef
      );

      const openLargeModal = () => {
        new MermaidPreviewModal({
          app: this.app,
          filePath: report.filePath,
          fileTitle: report.fileTitle,
          mermaidCode,
          onAppendToDocumentEnd: (code) => {
            const mdView = this.plugin.findMarkdownViewByPath(report.filePath);
            if (!mdView) {
              new Notice("未找到目标笔记编辑器。");
              return false;
            }
            const editor = mdView.editor;
            editor.setValue(appendMermaidToDocumentEnd(editor.getValue(), code));
            return true;
          },
        }).open();
      };

      const mermaidToolbar = branchSection.createDiv({
        cls: "sf-mermaid-bar",
      });
      const expandBtn = mermaidToolbar.createEl("button", {
        cls: "sf-mini-btn",
      });
      setIcon(expandBtn.createSpan({ cls: "sf-mini-btn-ico" }), "maximize-2");
      expandBtn.createSpan({ text: "大图/导出" });
      expandBtn.addEventListener("click", openLargeModal);

      const copyBtn = mermaidToolbar.createEl("button", {
        cls: "sf-mini-btn",
      });
      setIcon(copyBtn.createSpan({ cls: "sf-mini-btn-ico" }), "copy");
      copyBtn.createSpan({ text: "复制" });
      copyBtn.addEventListener("click", async () => {
        await navigator.clipboard.writeText(
          `\`\`\`mermaid\n${mermaidCode}\n\`\`\``
        );
        new Notice("已复制 Mermaid 代码");
      });

      const mermaidBox = branchSection.createDiv({
        cls: "sf-mermaid-box sf-mermaid-clickable markdown-rendered",
        attr: { title: "点击打开大图弹窗（支持导出 PDF / JPG / Markdown 或附加到文档末尾）" },
      });
      mermaidBox.addEventListener("click", openLargeModal);
      this.mermaidRenderComp = new Component();
      this.mermaidRenderComp.load();
      void MarkdownRenderer.render(
        this.app,
        `\`\`\`mermaid\n${mermaidCode}\n\`\`\``,
        mermaidBox,
        report.filePath,
        this.mermaidRenderComp
      );
    }

    // 4. Preset Stats (Flat Rows, zero-count tucked cleanly)
    const presetSection = this.scrollBodyEl.createDiv({
      cls: "sf-section sf-section-divider",
    });
    const presetHead = presetSection.createDiv({ cls: "sf-section-head" });
    presetHead.createSpan({ text: "预设统计", cls: "sf-section-title" });

    const nonZeroGroups = report.presetGroups.filter((g) => g.count > 0);
    const zeroGroups = report.presetGroups.filter((g) => g.count === 0);
    const visibleGroups = this.showZeroPresetStats
      ? report.presetGroups
      : nonZeroGroups;

    if (visibleGroups.length === 0 && zeroGroups.length > 0) {
      presetSection.createDiv({
        text: "当前笔记尚未命中预设元素",
        cls: "sf-quiet-empty",
      });
    } else {
      const groupList = presetSection.createDiv({ cls: "sf-flat-list" });
      for (const group of visibleGroups) {
        const isExpanded = this.expandedGroups.has(group.presetId);
        const rowWrap = groupList.createDiv({ cls: "sf-stat-group-wrap" });
        const row = rowWrap.createDiv({
          cls: `sf-stat-group-row ${group.items.length > 0 ? "is-clickable" : ""}`,
          attr: { title: group.summaryText },
        });

        const left = row.createDiv({ cls: "sf-stat-group-left" });
        left.createSpan({ cls: `sf-dot sf-dot-${group.category}` });
        left.createSpan({ text: group.presetName, cls: "sf-stat-group-name" });
        left.createSpan({
          text: group.mode === "quick" ? "快速" : "AI",
          cls: "sf-quiet-tag",
        });

        row.createSpan({
          text: String(group.count),
          cls: `sf-stat-group-count ${group.count > 0 ? "has-val" : ""}`,
        });

        if (group.items.length > 0) {
          row.addEventListener("click", () => {
            if (isExpanded) {
              this.expandedGroups.delete(group.presetId);
            } else {
              this.expandedGroups.add(group.presetId);
            }
            this.renderContent();
          });
        }

        if (isExpanded && group.items.length > 0) {
          const itemsEl = rowWrap.createDiv({ cls: "sf-stat-sublist" });
          for (const item of group.items.slice(0, 50)) {
            const subRow = itemsEl.createDiv({ cls: "sf-stat-subrow" });
            subRow.createSpan({ text: item.label, cls: "sf-stat-sublbl" });
            if (item.detail) {
              subRow.createSpan({ text: item.detail, cls: "sf-stat-subdtl" });
            }
            subRow.addEventListener("click", () => {
              this.jumpToLine(report.filePath, item.line);
            });
          }
        }
      }
    }

    if (zeroGroups.length > 0) {
      const toggleZeroBtn = presetSection.createEl("button", {
        text: this.showZeroPresetStats
          ? "隐藏零命中预设"
          : `显示其余 ${zeroGroups.length} 项未命中预设`,
        cls: "sf-quiet-link-btn",
      });
      toggleZeroBtn.addEventListener("click", () => {
        this.showZeroPresetStats = !this.showZeroPresetStats;
        this.renderContent();
      });
    }

    // 5. Stat Deltas & Character Dialogue Share
    if (report.statAggregates.length > 0 || report.characterCounts.length > 0) {
      const detailSection = this.scrollBodyEl.createDiv({
        cls: "sf-section sf-section-divider",
      });
      detailSection.createDiv({
        text: "数值与角色戏份",
        cls: "sf-section-title",
      });

      if (report.statAggregates.length > 0) {
        const deltaRow = detailSection.createDiv({ cls: "sf-delta-flow" });
        for (const st of report.statAggregates) {
          const sign = st.delta > 0 ? "+" : "";
          const isOpen = this.expandedStatTarget === st.target;
          const pill = deltaRow.createEl("button", {
            text: `${st.target} ${sign}${st.delta}`,
            cls: `sf-delta-pill sf-delta-pill-btn ${isOpen ? "is-active" : ""}`,
            attr: { title: "点击查看/跳转所有变动位置" },
          });
          pill.addEventListener("click", () => {
            this.expandedStatTarget = isOpen ? null : st.target;
            this.renderContent();
          });
        }

        const activeStat = report.statAggregates.find(
          (s) => s.target === this.expandedStatTarget
        );
        if (activeStat && activeStat.occurrences.length > 0) {
          const occList = detailSection.createDiv({ cls: "sf-delta-occ-list" });
          for (const occ of activeStat.occurrences) {
            const occRow = occList.createDiv({ cls: "sf-stat-subrow" });
            const sign = occ.delta >= 0 ? "+" : "";
            occRow.createSpan({
              text: `${occ.branchPath ?? "主线"} · ${sign}${occ.delta}`,
              cls: "sf-stat-sublbl",
            });
            occRow.createSpan({
              text: `L${occ.line + 1}`,
              cls: "sf-stat-subdtl",
            });
            occRow.addEventListener("click", () => {
              this.jumpToLine(report.filePath, occ.line);
            });
          }
        }
      }

      if (report.characterCounts.length > 0) {
        const maxCount = Math.max(
          1,
          ...report.characterCounts.map((c) => c.count)
        );
        const charList = detailSection.createDiv({ cls: "sf-char-list" });
        for (const ch of report.characterCounts.slice(0, 10)) {
          const row = charList.createDiv({ cls: "sf-char-item" });
          const topLine = row.createDiv({ cls: "sf-char-top" });
          topLine.createSpan({
            text: ch.name,
            cls: "sf-char-name",
            attr: { title: ch.name },
          });
          const topEmotions = Object.entries(ch.emotions)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 2)
            .map(([e, c]) => `${e}×${c}`)
            .join(" ");
          topLine.createSpan({
            text: topEmotions ? `${topEmotions} · ${ch.count}` : String(ch.count),
            cls: "sf-char-count",
          });
          const track = row.createDiv({ cls: "sf-char-bar-track" });
          const fill = track.createDiv({ cls: "sf-char-bar-fill" });
          fill.style.width = `${Math.round((ch.count / maxCount) * 100)}%`;
        }
      }
    }
  }

  private renderBranchNode(
    container: HTMLElement,
    node: BranchNode,
    filePath: string,
    depth: number,
    inheritedStats: Map<string, number> = new Map(),
    topIndex?: number,
    isLastTop?: boolean
  ): void {
    const nodeKey = `${node.id}:${node.line}`;
    const isCollapsed = this.collapsedBranches.has(nodeKey);

    const nodeEl = container.createDiv({
      cls: `sf-outline-node sf-outline-depth-${Math.min(depth, 3)} ${
        depth === 0 && !isLastTop ? "has-next-spine" : ""
      }`,
    });
    const header = nodeEl.createDiv({ cls: "sf-outline-head" });

    if (depth === 0 && topIndex !== undefined) {
      header.createSpan({
        text: String(topIndex),
        cls: "sf-outline-seq-dot",
      });
    }

    const toggle = header.createSpan({ cls: "sf-outline-chevron" });
    setIcon(toggle, isCollapsed ? "chevron-right" : "chevron-down");
    toggle.addEventListener("click", (e) => {
      e.stopPropagation();
      if (isCollapsed) {
        this.collapsedBranches.delete(nodeKey);
      } else {
        this.collapsedBranches.add(nodeKey);
      }
      this.renderContent();
    });

    const titleEl = header.createSpan({
      text: node.title,
      cls: "sf-outline-title",
    });
    titleEl.addEventListener("click", () => {
      this.jumpToLine(filePath, node.line);
    });

    header.createSpan({
      text: `L${node.line + 1}`,
      cls: "sf-outline-line",
    });

    if (isCollapsed) return;

    const existingTargets =
      this.latestReport?.statAggregates.map((s) => s.target) ?? [];

    const optionsWrap = nodeEl.createDiv({ cls: "sf-outline-children" });
    for (const opt of node.options) {
      const optEl = optionsWrap.createDiv({ cls: "sf-outline-opt" });
      const optRow = optEl.createDiv({ cls: "sf-outline-opt-row" });

      optRow.createSpan({
        text: `${opt.indexLabel}.`,
        cls: "sf-outline-opt-idx",
      });
      const optLabel = optRow.createSpan({
        text: opt.text,
        cls: "sf-outline-opt-text",
      });
      optLabel.addEventListener("click", () => {
        this.jumpToLine(
          filePath,
          opt.routeLine !== undefined ? opt.routeLine : opt.declarationLine
        );
      });

      if (opt.routeLine !== undefined) {
        const jumpTarget = optRow.createSpan({
          text: opt.targetId ? `#${opt.targetId}` : `L${opt.routeLine + 1}`,
          cls: "sf-outline-route-tag",
        });
        jumpTarget.addEventListener("click", () => {
          this.jumpToLine(filePath, opt.routeLine!);
        });
      } else {
        optRow.createSpan({
          text: "待补全",
          cls: "sf-outline-missing-tag",
        });
      }

      if (opt.mergeTarget) {
        optRow.createSpan({
          text: `↪ ${opt.mergeTarget}`,
          cls: "sf-outline-merge-tag",
        });
      }

      if (
        this.plugin.settings.showBranchPresetCrossRef &&
        opt.routeLine !== undefined
      ) {
        const ref = opt.presetCrossRef;
        const metaParts: string[] = [`${ref.charCount}字`];
        if (ref.dialogueCount > 0) metaParts.push(`${ref.dialogueCount}句`);
        for (const tp of ref.gameTips.slice(0, 1)) metaParts.push(tp);
        for (const ch of ref.customHits.slice(0, 1)) metaParts.push(ch);

        const metaRow = optEl.createDiv({ cls: "sf-outline-opt-meta-row" });
        metaRow.createSpan({
          text: metaParts.join(" · "),
          cls: "sf-outline-opt-meta-txt",
        });

        const routeKey = `${nodeKey}:${opt.indexLabel}:${opt.routeLine}`;
        const addBtn = metaRow.createEl("button", {
          text: "+ 数值",
          cls: "sf-branch-add-stat-btn",
          attr: { title: "在此分支路线内快速添加数值变动" },
        });
        addBtn.addEventListener("click", () => {
          this.addingStatForRouteKey =
            this.addingStatForRouteKey === routeKey ? null : routeKey;
          this.renderContent();
        });

        // Interactive stat occurrence chips inside this branch route
        if (ref.statOccurrences.length > 0) {
          const statList = optEl.createDiv({ cls: "sf-branch-stat-row" });
          for (const occ of ref.statOccurrences) {
            const chip = statList.createDiv({ cls: "sf-branch-stat-chip" });
            const sign = occ.delta >= 0 ? "+" : "";
            const jumpLbl = chip.createSpan({
              text: `${occ.target} ${sign}${occ.delta}`,
              cls: "sf-branch-stat-lbl",
              attr: { title: `点击跳转到第 ${occ.line + 1} 行` },
            });
            jumpLbl.addEventListener("click", () => {
              this.jumpToLine(filePath, occ.line);
            });

            const minusBtn = chip.createEl("button", {
              text: "-",
              cls: "sf-step-btn",
              attr: { title: "数值 -1" },
            });
            minusBtn.addEventListener("click", (e) => {
              e.stopPropagation();
              this.adjustStatInEditor(filePath, occ, -1);
            });

            const plusBtn = chip.createEl("button", {
              text: "+",
              cls: "sf-step-btn",
              attr: { title: "数值 +1" },
            });
            plusBtn.addEventListener("click", (e) => {
              e.stopPropagation();
              this.adjustStatInEditor(filePath, occ, +1);
            });
          }
        }

        // Cumulative stats preview when nested inside parent branch(es)
        if (depth > 0 && (inheritedStats.size > 0 || ref.statOccurrences.length > 0)) {
          const combined = new Map(inheritedStats);
          for (const occ of ref.statOccurrences) {
            combined.set(occ.target, (combined.get(occ.target) ?? 0) + occ.delta);
          }
          if (combined.size > 0) {
            const cumStr = Array.from(combined.entries())
              .map(([k, v]) => `${k}${v >= 0 ? "+" : ""}${v}`)
              .join(" · ");
            optEl.createDiv({
              text: `累计: ${cumStr}`,
              cls: "sf-branch-cum-meta",
            });
          }
        }

        // Inline add-stat form
        if (this.addingStatForRouteKey === routeKey) {
          const form = optEl.createDiv({ cls: "sf-add-stat-form" });
          const dlId = `sf-stat-targets-${Date.now()}`;
          const datalist = form.createEl("datalist", { attr: { id: dlId } });
          for (const t of existingTargets) {
            datalist.createEl("option", { value: t });
          }
          const targetInput = form.createEl("input", {
            type: "text",
            placeholder: "属性名（如：哥伦比亚好感）",
            cls: "sf-add-stat-target",
            attr: { list: dlId },
          });
          if (existingTargets.length > 0) {
            targetInput.value = existingTargets[0];
          }
          const deltaInput = form.createEl("input", {
            type: "number",
            value: "1",
            cls: "sf-add-stat-delta",
          });
          const okBtn = form.createEl("button", {
            text: "添加",
            cls: "mod-cta sf-add-stat-ok",
          });
          okBtn.addEventListener("click", () => {
            const targetName = targetInput.value.trim();
            const val = Number(deltaInput.value);
            if (!targetName || Number.isNaN(val)) {
              new Notice("请填写有效的属性名称和数值");
              return;
            }
            this.insertStatInEditor(
              filePath,
              opt.routeLine!,
              opt.routeEndLine ?? opt.routeLine!,
              targetName,
              val
            );
          });
        }
      }

      if (opt.childBranches.length > 0) {
        const nextInherited = new Map(inheritedStats);
        for (const occ of opt.presetCrossRef.statOccurrences) {
          nextInherited.set(
            occ.target,
            (nextInherited.get(occ.target) ?? 0) + occ.delta
          );
        }
        const subWrap = optEl.createDiv({ cls: "sf-outline-sub" });
        for (const child of opt.childBranches) {
          this.renderBranchNode(
            subWrap,
            child,
            filePath,
            depth + 1,
            nextInherited
          );
        }
      }
    }
  }

  private adjustStatInEditor(
    filePath: string,
    occ: StatOccurrence,
    deltaOffset: number
  ): void {
    const mdView = this.plugin.findMarkdownViewByPath(filePath);
    if (!mdView) {
      new Notice("未找到目标笔记编辑器。");
      return;
    }
    const editor = mdView.editor;
    const lineText = editor.getLine(occ.line);
    const updated = updateStatDeltaInLine(
      lineText,
      occ.target,
      occ.delta + deltaOffset
    );
    if (!updated) {
      new Notice("该行数值格式已变化，请先刷新统计后重试。");
      return;
    }
    editor.setLine(occ.line, updated);
    this.refreshStatsNow();
    this.renderContent();
  }

  private insertStatInEditor(
    filePath: string,
    routeLine: number,
    routeEndLine: number,
    target: string,
    delta: number
  ): void {
    const mdView = this.plugin.findMarkdownViewByPath(filePath);
    if (!mdView) {
      new Notice("未找到目标笔记编辑器。");
      return;
    }
    const editor = mdView.editor;
    const nextDoc = insertStatIntoBranchRoute(
      editor.getValue(),
      routeLine,
      routeEndLine,
      target,
      delta
    );
    editor.setValue(nextDoc);
    this.addingStatForRouteKey = null;
    this.refreshStatsNow();
    this.renderContent();
    new Notice(`已在分支路线插入数值：${target}${delta >= 0 ? "+" : ""}${delta}`);
  }

  private jumpToLine(filePath: string, line: number): void {
    const mdView = this.plugin.findMarkdownViewByPath(filePath);
    if (!mdView) return;
    this.app.workspace.setActiveLeaf(mdView.leaf, { focus: true });
    const pos = { line, ch: 0 };
    mdView.editor.setCursor(pos);
    mdView.editor.scrollIntoView({ from: pos, to: pos }, true);
  }
}
