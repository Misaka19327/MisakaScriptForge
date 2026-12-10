import { EditorPosition, MarkdownView, Notice, Plugin, WorkspaceLeaf } from "obsidian";
import {
  createEmptyUsageStats,
  DEFAULT_PRESETS,
  DEFAULT_SETTINGS,
} from "./defaults";
import { accumulateUsageStats } from "./services/llmHelpers";
import {
  AiCallUsage,
  DebugLogEntry,
  FormatPreset,
  ScriptForgeSettings,
  SelectionSnapshot,
} from "./types";
import { QuickPresetModal } from "./ui/quickPresetModal";
import { ScriptForgeSettingTab } from "./ui/settingsTab";
import {
  ScriptForgeSidebarView,
  VIEW_TYPE_SCRIPT_FORGE,
} from "./ui/sidebarView";
import { scriptForgePostProcessor } from "./utils/postProcessor";
import {
  applyQuickTemplate,
  offsetToEditorPosition,
} from "./utils/quickTemplate";

function comparePos(a: EditorPosition, b: EditorPosition): number {
  if (a.line !== b.line) return a.line - b.line;
  return a.ch - b.ch;
}

export default class ScriptForgePlugin extends Plugin {
  settings: ScriptForgeSettings = DEFAULT_SETTINGS;
  private lastMarkdownView: MarkdownView | null = null;
  private latestSelection: SelectionSnapshot | null = null;
  private selectionDebounce: ReturnType<typeof setTimeout> | null = null;

  async onload(): Promise<void> {
    await this.loadSettings();

    this.registerView(
      VIEW_TYPE_SCRIPT_FORGE,
      (leaf: WorkspaceLeaf) => new ScriptForgeSidebarView(leaf, this)
    );

    this.registerMarkdownPostProcessor(scriptForgePostProcessor);

    this.addRibbonIcon("sparkles", "打开 MisakaScriptForge 剧本工坊", () => {
      void this.activateSidebarView();
    });

    this.addCommand({
      id: "open-misaka-script-forge-sidebar",
      name: "打开 MisakaScriptForge 剧本工坊侧边栏",
      callback: () => {
        void this.activateSidebarView();
      },
    });

    this.addCommand({
      id: "quick-create-preset-nl",
      name: "通过自然语言快速创建预设",
      callback: () => {
        new QuickPresetModal({
          app: this.app,
          modelConfig: this.settings.modelConfig,
          onUsage: (usage, model) => {
            void this.recordAiUsage(usage, model);
          },
          onDebugLog: (entry) => {
            void this.recordDebugLog(entry);
          },
          onSavePreset: async (preset) => {
            this.settings.presets.push(preset);
            await this.saveSettings();
          },
        }).open();
      },
    });

    this.addCommand({
      id: "refresh-misaka-script-forge-stats",
      name: "刷新剧本统计与分支树",
      callback: () => {
        this.forEachSidebarView((v) => {
          v.refreshStatsNow();
          v.onActiveFileChanged();
        });
      },
    });

    this.addSettingTab(new ScriptForgeSettingTab(this.app, this));

    // Track active MarkdownView & selection reliably even when focus moves to sidebar
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        const view = leaf?.view;
        if (view instanceof MarkdownView) {
          const prevPath = this.lastMarkdownView?.file?.path;
          const nextPath = view.file?.path;
          this.lastMarkdownView = view;
          if (prevPath !== nextPath) {
            this.latestSelection = null;
            this.captureSelectionFromMarkdown();
            this.forEachSidebarView((v) => v.onActiveFileChanged());
          } else {
            this.captureSelectionFromMarkdown();
          }
        }
      })
    );

    this.registerEvent(
      this.app.workspace.on("file-open", () => {
        const activeMd = this.app.workspace.getActiveViewOfType(MarkdownView);
        if (activeMd) {
          this.lastMarkdownView = activeMd;
          this.forEachSidebarView((v) => v.onActiveFileChanged());
        }
      })
    );

    const scheduleSelectionCapture = () => {
      if (this.selectionDebounce) clearTimeout(this.selectionDebounce);
      this.selectionDebounce = setTimeout(() => {
        const activeMd = this.app.workspace.getActiveViewOfType(MarkdownView);
        if (activeMd) {
          this.lastMarkdownView = activeMd;
          this.captureSelectionFromMarkdown(true);
        }
      }, 120);
    };

    this.registerDomEvent(document, "selectionchange", scheduleSelectionCapture);
    this.registerDomEvent(document, "mouseup", scheduleSelectionCapture);
    this.registerDomEvent(document, "keyup", scheduleSelectionCapture);

    this.app.workspace.onLayoutReady(() => {
      const activeMd = this.app.workspace.getActiveViewOfType(MarkdownView);
      if (activeMd) {
        this.lastMarkdownView = activeMd;
        this.captureSelectionFromMarkdown();
      }
    });
  }

  onunload(): void {
    if (this.selectionDebounce) {
      clearTimeout(this.selectionDebounce);
      this.selectionDebounce = null;
    }
  }

  async loadSettings(): Promise<void> {
    const data = (await this.loadData()) as Partial<ScriptForgeSettings> | null;
    const loadedPresets =
      Array.isArray(data?.presets) && data.presets.length > 0
        ? data.presets.map((p) => ({
            ...p,
            mode: p.mode === "quick" || p.mode === "ai" ? p.mode : "ai",
          }))
        : DEFAULT_PRESETS.map((p) => ({ ...p }));

    const emptyUsage = createEmptyUsageStats();
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...(data ?? {}),
      modelConfig: {
        ...DEFAULT_SETTINGS.modelConfig,
        ...(data?.modelConfig ?? {}),
      },
      presets: loadedPresets,
      usageStats: {
        ...emptyUsage,
        ...(data?.usageStats ?? {}),
        byModel: {
          ...(data?.usageStats?.byModel ?? {}),
        },
      },
    };
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    this.forEachSidebarView((v) => v.onSettingsUpdated());
  }

  public async recordAiUsage(usage: AiCallUsage, model: string): Promise<void> {
    this.settings.usageStats = accumulateUsageStats(
      this.settings.usageStats ?? createEmptyUsageStats(),
      model,
      usage
    );
    await this.saveData(this.settings);
  }

  public async resetAiUsage(): Promise<void> {
    this.settings.usageStats = createEmptyUsageStats();
    await this.saveData(this.settings);
  }

  private getDebugLogPath(): string {
    const dir =
      this.manifest.dir ||
      `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
    return `${dir}/debug-logs.json`;
  }

  public async loadDebugLogs(): Promise<DebugLogEntry[]> {
    const path = this.getDebugLogPath();
    try {
      const adapter = this.app.vault.adapter;
      if (!(await adapter.exists(path))) {
        return [];
      }
      const raw = await adapter.read(path);
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as DebugLogEntry[]) : [];
    } catch {
      return [];
    }
  }

  public async recordDebugLog(entry: DebugLogEntry): Promise<void> {
    if (!this.settings.debugMode) return;
    const maxEntries = Math.max(5, this.settings.debugMaxEntries || 30);
    const logs = await this.loadDebugLogs();
    const updated = [entry, ...logs].slice(0, maxEntries);
    await this.app.vault.adapter.write(
      this.getDebugLogPath(),
      JSON.stringify(updated, null, 2)
    );
  }

  public async clearDebugLogs(): Promise<void> {
    const path = this.getDebugLogPath();
    const adapter = this.app.vault.adapter;
    if (await adapter.exists(path)) {
      await adapter.remove(path);
    }
  }

  async activateSidebarView(): Promise<void> {
    const { workspace } = this.app;
    let leaf: WorkspaceLeaf | null =
      workspace.getLeavesOfType(VIEW_TYPE_SCRIPT_FORGE)[0] ?? null;

    if (!leaf) {
      leaf = workspace.getRightLeaf(false);
      if (leaf) {
        await leaf.setViewState({
          type: VIEW_TYPE_SCRIPT_FORGE,
          active: true,
        });
      }
    }

    if (leaf) {
      workspace.revealLeaf(leaf);
    }
  }

  public getActiveOrLastMarkdownView(): MarkdownView | null {
    const active = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (active) {
      this.lastMarkdownView = active;
      return active;
    }
    if (this.lastMarkdownView && this.lastMarkdownView.file) {
      const stillOpen = this.app.workspace
        .getLeavesOfType("markdown")
        .some((l) => l.view === this.lastMarkdownView);
      if (stillOpen) {
        return this.lastMarkdownView;
      }
    }
    const firstMd = this.app.workspace.getLeavesOfType("markdown")[0]?.view;
    return firstMd instanceof MarkdownView ? firstMd : null;
  }

  public findMarkdownViewByPath(filePath: string): MarkdownView | null {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      if (leaf.view instanceof MarkdownView && leaf.view.file?.path === filePath) {
        return leaf.view;
      }
    }
    return this.getActiveOrLastMarkdownView();
  }

  public captureSelectionFromMarkdown(clearWhenEmptyInActiveMd = false): void {
    const mdView = this.getActiveOrLastMarkdownView();
    if (!mdView || !mdView.file) return;

    const editor = mdView.editor;
    if (editor.somethingSelected()) {
      const text = editor.getSelection();
      if (text.trim()) {
        this.latestSelection = {
          text,
          from: editor.getCursor("from"),
          to: editor.getCursor("to"),
          filePath: mdView.file.path,
        };
        this.forEachSidebarView((v) => v.onSelectionUpdated());
      }
    } else if (clearWhenEmptyInActiveMd) {
      const activeMd = this.app.workspace.getActiveViewOfType(MarkdownView);
      if (activeMd === mdView && this.latestSelection) {
        this.latestSelection = null;
        this.forEachSidebarView((v) => v.onSelectionUpdated());
      }
    }
  }

  public getLatestSelection(): SelectionSnapshot | null {
    return this.latestSelection;
  }

  public clearSelectionSnapshot(): void {
    this.latestSelection = null;
  }

  /**
   * Executes a zero-LLM quick preset: wraps current selection if present,
   * or inserts a blank template at the cursor and positions the caret inside {{text}}.
   */
  public applyQuickPresetToEditor(preset: FormatPreset): boolean {
    const template = preset.template ?? "";
    if (!template) {
      new Notice(`快速预设「${preset.name}」的模板为空，请先在设置中编辑。`);
      return false;
    }

    this.captureSelectionFromMarkdown();
    const snapshot = this.latestSelection;
    const mdView = snapshot
      ? this.findMarkdownViewByPath(snapshot.filePath)
      : this.getActiveOrLastMarkdownView();

    if (!mdView) {
      new Notice("请先打开一个 Markdown 剧本笔记。");
      return false;
    }

    const editor = mdView.editor;
    if (snapshot && snapshot.text.length > 0) {
      const isOrdered = comparePos(snapshot.from, snapshot.to) <= 0;
      const from = isOrdered ? snapshot.from : snapshot.to;
      const to = isOrdered ? snapshot.to : snapshot.from;
      const { inserted, cursorOffset } = applyQuickTemplate(
        template,
        snapshot.text
      );
      editor.replaceRange(inserted, from, to);
      const nextPos = offsetToEditorPosition(from, inserted, cursorOffset);
      this.app.workspace.setActiveLeaf(mdView.leaf, { focus: true });
      editor.setCursor(nextPos);
      this.latestSelection = null;
      new Notice(`已应用快速预设「${preset.name}」`);
    } else {
      const cursor = editor.getCursor();
      const { inserted, cursorOffset } = applyQuickTemplate(template, "");
      editor.replaceRange(inserted, cursor);
      const nextPos = offsetToEditorPosition(cursor, inserted, cursorOffset);
      this.app.workspace.setActiveLeaf(mdView.leaf, { focus: true });
      editor.setCursor(nextPos);
      new Notice(`已插入空白模板「${preset.name}」`);
    }

    this.forEachSidebarView((v) => {
      v.refreshStatsNow();
      v.onSelectionUpdated();
    });
    return true;
  }

  public openSettingsTab(): void {
    const appWithSetting = this.app as unknown as {
      setting?: { open: () => void; openTabById: (id: string) => void };
    };
    appWithSetting.setting?.open();
    appWithSetting.setting?.openTabById(this.manifest.id);
  }

  private forEachSidebarView(fn: (view: ScriptForgeSidebarView) => void): void {
    for (const leaf of this.app.workspace.getLeavesOfType(
      VIEW_TYPE_SCRIPT_FORGE
    )) {
      if (leaf.view instanceof ScriptForgeSidebarView) {
        fn(leaf.view);
      }
    }
  }
}
