import { App, Notice, PluginSettingTab, Setting, setIcon } from "obsidian";
import {
  createEmptyUsageStats,
  DEFAULT_BASE_PROMPT,
  DEFAULT_PRESETS,
  PROVIDER_PRESETS,
} from "../defaults";
import type ScriptForgePlugin from "../main";
import {
  generatePresetFromDescription,
  testModelConnection,
} from "../services/llmClient";
import {
  DeepSeekThinkingMode,
  FormatPreset,
  ModelProviderPresetId,
  PresetCategory,
  PresetMode,
} from "../types";
import { DebugLogsModal } from "./debugLogsModal";

const CATEGORY_OPTIONS: Record<PresetCategory, string> = {
  composite: "全要素剧本 (composite)",
  dialogue: "角色台词/旁白 (dialogue)",
  scene: "场景标记 (scene)",
  branch: "分支与路线 (branch)",
  stat: "数值变动 (stat)",
  tip: "游戏提示/解锁 (tip)",
  phone: "手机通讯界面 (phone)",
  custom: "自定义正则/HTML统计 (custom)",
};

export class ScriptForgeSettingTab extends PluginSettingTab {
  private plugin: ScriptForgePlugin;
  private expandedPresets = new Set<string>();
  private revealApiKey = false;
  private nlTargetMode: "auto" | PresetMode = "auto";
  private usageContainerEl: HTMLElement | null = null;

  constructor(app: App, plugin: ScriptForgePlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("sf-settings-root");

    containerEl.createEl("h2", { text: "MisakaScriptForge 文字游戏剧本工坊设置" });

    this.renderModelSection(containerEl);
    this.renderUsageSection(containerEl);
    this.renderStatsSection(containerEl);
    this.renderBasePromptSection(containerEl);
    this.renderPresetsSection(containerEl);
  }

  private renderModelSection(containerEl: HTMLElement): void {
    containerEl.createEl("h3", {
      text: "1. 模型连接配置（通用 OpenAI 格式）",
    });

    const mc = this.plugin.settings.modelConfig;
    const providerInfo =
      PROVIDER_PRESETS[mc.providerId] ?? PROVIDER_PRESETS.custom;

    new Setting(containerEl)
      .setName("服务商预设")
      .setDesc(providerInfo.note)
      .addDropdown((dropdown) => {
        (Object.keys(PROVIDER_PRESETS) as ModelProviderPresetId[]).forEach(
          (id) => {
            dropdown.addOption(id, PROVIDER_PRESETS[id].label);
          }
        );
        dropdown.setValue(mc.providerId).onChange(async (val) => {
          const nextId = val as ModelProviderPresetId;
          const preset = PROVIDER_PRESETS[nextId];
          mc.providerId = nextId;
          mc.baseUrl = preset.baseUrl;
          if (preset.defaultModel) {
            mc.model = preset.defaultModel;
          }
          await this.plugin.saveSettings();
          this.display();
        });
      });

    new Setting(containerEl)
      .setName("API Base URL")
      .setDesc(
        "OpenAI 兼容接口地址（DeepSeek 官方文档为 https://api.deepseek.com）。"
      )
      .addText((text) =>
        text
          .setPlaceholder("https://api.deepseek.com")
          .setValue(mc.baseUrl)
          .onChange(async (v) => {
            mc.baseUrl = v.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("API Key")
      .setDesc(
        "仅保存在本地 Obsidian 插件配置中（Ollama 等本地模型可留空）。"
      )
      .addText((text) => {
        text
          .setPlaceholder("sk-...")
          .setValue(mc.apiKey)
          .onChange(async (v) => {
            mc.apiKey = v.trim();
            await this.plugin.saveSettings();
          });
        text.inputEl.type = this.revealApiKey ? "text" : "password";
      })
      .addExtraButton((btn) =>
        btn
          .setIcon(this.revealApiKey ? "eye-off" : "eye")
          .setTooltip(this.revealApiKey ? "隐藏 API Key" : "显示 API Key")
          .onClick(() => {
            this.revealApiKey = !this.revealApiKey;
            this.display();
          })
      );

    new Setting(containerEl)
      .setName("模型名称 (Model)")
      .setDesc("可直接输入任意模型 ID，或点击下方推荐模型快速填入。")
      .addText((text) =>
        text
          .setPlaceholder("deepseek-flash")
          .setValue(mc.model)
          .onChange(async (v) => {
            mc.model = v.trim();
            await this.plugin.saveSettings();
          })
      );

    if (providerInfo.suggestedModels.length > 0) {
      const chipRow = containerEl.createDiv({ cls: "sf-chip-row sf-mb-md" });
      chipRow.createSpan({ text: "推荐模型：", cls: "sf-chip-label" });
      for (const m of providerInfo.suggestedModels) {
        const chip = chipRow.createEl("button", {
          text: m,
          cls: `sf-example-chip ${mc.model === m ? "is-active" : ""}`,
        });
        chip.addEventListener("click", async () => {
          mc.model = m;
          await this.plugin.saveSettings();
          this.display();
        });
      }
      if (mc.providerId === "deepseek") {
        new Setting(containerEl)
          .setName("DeepSeek 思考模式 (Thinking)")
          .setDesc(
            "按 DeepSeek 官方文档：开启思考模式时会自动忽略 temperature；剧本格式化默认推荐跟随模型或关闭以提升速度。"
          )
          .addDropdown((d) => {
            d.addOption("auto", "跟随模型默认 (auto)");
            d.addOption("disabled", "关闭思考（更快更省 Token）");
            d.addOption("enabled", "开启思考（复杂推理）");
            d.setValue(mc.deepseekThinkingMode ?? "auto").onChange(async (v) => {
              mc.deepseekThinkingMode = v as DeepSeekThinkingMode;
              await this.plugin.saveSettings();
            });
          });

        const docLinkRow = containerEl.createDiv({ cls: "sf-chip-row sf-mb-md" });
        docLinkRow.createSpan({ text: "官方文档：", cls: "sf-chip-label" });
        const link = docLinkRow.createEl("a", {
          text: "https://api-docs.deepseek.com/zh-cn/",
          href: "https://api-docs.deepseek.com/zh-cn/",
        });
        link.setAttr("target", "_blank");
        link.setAttr("rel", "noopener noreferrer");
      }
    }

    new Setting(containerEl)
      .setName("Temperature（随机性）")
      .setDesc(
        `当前值：${mc.temperature}（剧本格式化建议 0.1 ~ 0.4 以保证格式稳定）`
      )
      .addSlider((slider) =>
        slider
          .setLimits(0, 1.2, 0.05)
          .setValue(mc.temperature)
          .setDynamicTooltip()
          .onChange(async (v) => {
            mc.temperature = v;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Max Tokens（最大输出长度）")
      .addText((text) =>
        text
          .setPlaceholder("4096")
          .setValue(String(mc.maxTokens))
          .onChange(async (v) => {
            const parsed = Number(v);
            if (!Number.isNaN(parsed) && parsed >= 256) {
              mc.maxTokens = Math.round(parsed);
              await this.plugin.saveSettings();
            }
          })
      );

    new Setting(containerEl)
      .setName("请求超时（秒）")
      .addText((text) =>
        text
          .setPlaceholder("60")
          .setValue(String(Math.round(mc.timeoutMs / 1000)))
          .onChange(async (v) => {
            const parsed = Number(v);
            if (!Number.isNaN(parsed) && parsed >= 5) {
              mc.timeoutMs = Math.round(parsed * 1000);
              await this.plugin.saveSettings();
            }
          })
      );

    const testStatusEl = containerEl.createDiv({ cls: "sf-test-status" });
    new Setting(containerEl)
      .setName("连接测试")
      .setDesc("发送一条极简测试消息验证 Base URL、API Key 与模型是否可用。")
      .addButton((btn) =>
        btn
          .setButtonText("测试模型连接")
          .setCta()
          .onClick(async () => {
            btn.setDisabled(true);
            btn.setButtonText("测试中...");
            testStatusEl.setText("正在连接模型接口...");
            testStatusEl.className = "sf-test-status";
            const res = await testModelConnection(
              mc,
              async (usage, model) => {
                await this.plugin.recordAiUsage(usage, model);
                this.refreshUsageCard();
              },
              (entry) => {
                void this.plugin.recordDebugLog(entry);
              }
            );
            btn.setDisabled(false);
            btn.setButtonText("测试模型连接");
            if (res.ok) {
              testStatusEl.addClass("is-ok");
              const tokenHint = res.usage?.reported
                ? `，消耗 ${res.usage.totalTokens} tokens`
                : "";
              testStatusEl.setText(
                `${res.message}（耗时 ${res.latencyMs}ms${tokenHint}，回复：${res.replyPreview}）`
              );
            } else {
              testStatusEl.addClass("is-err");
              testStatusEl.setText(`连接失败：${res.message}`);
            }
          })
      );
  }

  private renderUsageSection(containerEl: HTMLElement): void {
    containerEl.createEl("h3", { text: "2. AI 调用、Token 用量与 Debug 日志" });
    this.usageContainerEl = containerEl.createDiv({ cls: "sf-usage-card" });
    this.refreshUsageCard();

    new Setting(containerEl)
      .setName("启用 Debug 模式（收集每次模型输入输出）")
      .setDesc(
        "开启后，每次调用模型会将完整 Prompt、选区原文与模型原始返回写入插件目录下的 debug-logs.json（仅保留最近 30 条）。"
      )
      .addToggle((tg) =>
        tg.setValue(this.plugin.settings.debugMode).onChange(async (v) => {
          this.plugin.settings.debugMode = v;
          await this.plugin.saveSettings();
        })
      )
      .addButton((btn) =>
        btn.setButtonText("查看 / 导出日志").onClick(() => {
          new DebugLogsModal({
            app: this.app,
            loadLogs: () => this.plugin.loadDebugLogs(),
            clearLogs: () => this.plugin.clearDebugLogs(),
          }).open();
        })
      );
  }

  private refreshUsageCard(): void {
    if (!this.usageContainerEl) return;
    const wrap = this.usageContainerEl;
    wrap.empty();

    const stats = this.plugin.settings.usageStats ?? createEmptyUsageStats();

    const kpiStrip = wrap.createDiv({ cls: "sf-kpi-strip" });
    const kpis = [
      { label: "总调用次数", value: stats.totalCalls.toLocaleString() },
      { label: "总 Token", value: stats.totalTokens.toLocaleString() },
      { label: "输入 Token", value: stats.totalPromptTokens.toLocaleString() },
      { label: "输出 Token", value: stats.totalCompletionTokens.toLocaleString() },
    ];
    for (const k of kpis) {
      const col = kpiStrip.createDiv({ cls: "sf-kpi-col" });
      col.createDiv({ text: k.value, cls: "sf-kpi-val" });
      col.createDiv({ text: k.label, cls: "sf-kpi-lbl" });
    }

    const metaParts: string[] = [];
    if (stats.totalCacheHitTokens > 0) {
      metaParts.push(
        `缓存命中 ${stats.totalCacheHitTokens.toLocaleString()} tokens`
      );
    }
    metaParts.push(
      stats.lastCalledAt
        ? `最近调用：${new Date(stats.lastCalledAt).toLocaleString()}`
        : "尚无 AI 调用记录（快速模板预设不计入）"
    );

    const metaRow = wrap.createDiv({ cls: "sf-usage-meta-row" });
    metaRow.createSpan({ text: metaParts.join(" · "), cls: "sf-usage-meta" });

    const resetBtn = metaRow.createEl("button", {
      text: "清零统计",
      cls: "sf-mini-link-btn",
    });
    resetBtn.disabled = stats.totalCalls === 0 && stats.totalTokens === 0;
    resetBtn.addEventListener("click", async () => {
      await this.plugin.resetAiUsage();
      this.refreshUsageCard();
      new Notice("已清零 AI 调用与 Token 统计");
    });

    const modelEntries = Object.entries(stats.byModel ?? {}).sort(
      (a, b) => b[1].totalTokens - a[1].totalTokens
    );
    if (modelEntries.length > 0) {
      const modelsBox = wrap.createDiv({ cls: "sf-usage-models" });
      for (const [modelName, bucket] of modelEntries) {
        const row = modelsBox.createDiv({ cls: "sf-usage-model-row" });
        row.createSpan({ text: modelName, cls: "sf-usage-model-name" });
        const cacheStr =
          bucket.cacheHitTokens > 0
            ? ` · 缓存 ${bucket.cacheHitTokens.toLocaleString()}`
            : "";
        row.createSpan({
          text: `${bucket.calls} 次 · ${bucket.totalTokens.toLocaleString()} tokens（入 ${bucket.promptTokens.toLocaleString()} / 出 ${bucket.completionTokens.toLocaleString()}${cacheStr}）`,
          cls: "sf-usage-model-val",
        });
      }
    }
  }

  private renderStatsSection(containerEl: HTMLElement): void {
    containerEl.createEl("h3", { text: "3. 统计与分支树刷新设置" });

    new Setting(containerEl)
      .setName("启用定时自动刷新统计")
      .setDesc("侧边栏「统计与分支树」面板将按指定周期自动解析当前笔记。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.autoRefreshStats)
          .onChange(async (v) => {
            this.plugin.settings.autoRefreshStats = v;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("自动刷新周期（秒）")
      .setDesc("推荐 5 ~ 30 秒，最低 3 秒。")
      .addText((text) =>
        text
          .setPlaceholder("10")
          .setValue(String(this.plugin.settings.statsRefreshIntervalSec))
          .onChange(async (v) => {
            const n = Number(v);
            if (!Number.isNaN(n) && n >= 3) {
              this.plugin.settings.statsRefreshIntervalSec = Math.round(n);
              await this.plugin.saveSettings();
            }
          })
      );

    new Setting(containerEl)
      .setName("在分支树与 Mermaid 图中展示预设聚合徽章")
      .setDesc(
        "开启后，每条分支路线节点下会自动聚合该路线触发的数值变动、解锁提示、场景与台词统计。"
      )
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.showBranchPresetCrossRef)
          .onChange(async (v) => {
            this.plugin.settings.showBranchPresetCrossRef = v;
            await this.plugin.saveSettings();
          })
      );
  }

  private renderBasePromptSection(containerEl: HTMLElement): void {
    containerEl.createEl("h3", { text: "4. 基础提示词 (Base System Prompt)" });

    new Setting(containerEl)
      .setName("全局基础提示词")
      .setDesc(
        "每次调用高级 AI 预设时都会与具体预设提示词拼接后一并发送给模型，用于统一 Markdown / 内嵌 HTML 语法规范。"
      )
      .addButton((btn) =>
        btn.setButtonText("恢复默认基础提示词").onClick(async () => {
          this.plugin.settings.basePrompt = DEFAULT_BASE_PROMPT;
          await this.plugin.saveSettings();
          new Notice("已恢复默认基础提示词");
          this.display();
        })
      );

    const baseTextarea = containerEl.createEl("textarea", {
      cls: "sf-base-prompt-textarea",
    });
    baseTextarea.rows = 10;
    baseTextarea.value = this.plugin.settings.basePrompt;
    baseTextarea.addEventListener("change", async () => {
      this.plugin.settings.basePrompt = baseTextarea.value;
      await this.plugin.saveSettings();
      new Notice("基础提示词已保存");
    });
  }

  private renderPresetsSection(containerEl: HTMLElement): void {
    containerEl.createEl("h3", {
      text: "5. 格式化预设管理（快速模板 & 高级 AI）",
    });

    // Natural Language Quick Creator inline box
    const nlCard = containerEl.createDiv({ cls: "sf-settings-nl-card" });
    nlCard.createEl("h4", { text: "通过自然文本快速创建预设" });
    nlCard.createEl("p", {
      text: "输入一段描述（如“紫色斜体心声卡片快速模板”或“线索推理环节 AI 整理”），自动生成快速模板或高级 AI 预设并加入下方列表。",
      cls: "sf-muted-desc",
    });

    const nlModeRow = nlCard.createDiv({ cls: "sf-chip-row" });
    nlModeRow.createSpan({ text: "创建模式：", cls: "sf-chip-label" });
    const modeSelect = nlModeRow.createEl("select");
    modeSelect.createEl("option", { value: "auto", text: "自动判断" });
    modeSelect.createEl("option", {
      value: "quick",
      text: "快速模板预设（零模型）",
    });
    modeSelect.createEl("option", {
      value: "ai",
      text: "高级 AI 预设（模型）",
    });
    modeSelect.value = this.nlTargetMode;
    modeSelect.addEventListener("change", () => {
      this.nlTargetMode = modeSelect.value as "auto" | PresetMode;
    });

    const nlRow = nlCard.createDiv({ cls: "sf-nl-input-row" });
    const nlInput = nlRow.createEl("textarea", {
      cls: "sf-natural-desc-textarea",
      attr: {
        placeholder:
          "例如：创建一个快速预设，用绿色圆角底色标签标记关键伏笔，并带 data-sf-preset 统计……",
        rows: "2",
      },
    });
    const nlBtn = nlRow.createEl("button", {
      text: "AI 生成并添加",
      cls: "mod-cta",
    });
    nlBtn.addEventListener("click", async () => {
      const desc = nlInput.value.trim();
      if (!desc) {
        new Notice("请先输入自然语言描述");
        return;
      }
      nlBtn.disabled = true;
      nlBtn.setText("生成中...");
      try {
        const draft = await generatePresetFromDescription(
          this.plugin.settings.modelConfig,
          desc,
          this.nlTargetMode,
          async (usage, model) => {
            await this.plugin.recordAiUsage(usage, model);
            this.refreshUsageCard();
          },
          (entry) => {
            void this.plugin.recordDebugLog(entry);
          }
        );
        const presetId = `preset-${Date.now()}`;
        let tpl = draft.mode === "quick" ? draft.template : undefined;
        if (tpl && /data-sf-preset\s*=\s*["'][^"']+["']/.test(tpl)) {
          tpl = tpl.replace(
            /data-sf-preset\s*=\s*["'][^"']+["']/,
            `data-sf-preset="${presetId}"`
          );
        }
        const created: FormatPreset = {
          id: presetId,
          name: draft.name,
          icon: draft.icon,
          description: draft.description,
          mode: draft.mode,
          category: draft.category,
          prompt: draft.mode === "ai" ? draft.prompt : "",
          template: tpl,
          customPattern: draft.customPattern,
          enabled: true,
          includeInStats: true,
        };
        this.plugin.settings.presets.push(created);
        this.expandedPresets.add(created.id);
        await this.plugin.saveSettings();
        new Notice(`已通过自然语言创建预设「${created.name}」`);
        this.display();
      } catch (err) {
        new Notice(
          `创建失败：${err instanceof Error ? err.message : String(err)}`
        );
      } finally {
        nlBtn.disabled = false;
        nlBtn.setText("AI 生成并添加");
      }
    });

    // Toolbar for presets list
    const listToolbar = containerEl.createDiv({ cls: "sf-presets-toolbar" });
    const addQuickBtn = listToolbar.createEl("button", {
      text: "+ 新增快速模板预设",
      cls: "mod-cta",
    });
    addQuickBtn.addEventListener("click", async () => {
      const id = `quick-${Date.now()}`;
      const newPreset: FormatPreset = {
        id,
        name: "新快速 HTML 预设",
        icon: "",
        description: "零模型即时包裹选中文本或插入空白模板",
        mode: "quick",
        category: "custom",
        prompt: "",
        template: `<span style="color:#7c3aed;font-weight:600;" data-sf="custom" data-sf-preset="${id}">{{text}}</span>`,
        enabled: true,
        includeInStats: true,
      };
      this.plugin.settings.presets.push(newPreset);
      this.expandedPresets.add(newPreset.id);
      await this.plugin.saveSettings();
      this.display();
    });

    const addAiBtn = listToolbar.createEl("button", {
      text: "+ 新增高级 AI 预设",
      cls: "sf-btn-secondary",
    });
    addAiBtn.addEventListener("click", async () => {
      const newPreset: FormatPreset = {
        id: `ai-${Date.now()}`,
        name: "新高级 AI 预设",
        icon: "",
        description: "调用大模型处理选中的剧本片段",
        mode: "ai",
        category: "custom",
        prompt: "请将选中的文本格式化为……",
        customPattern: "",
        enabled: true,
        includeInStats: true,
      };
      this.plugin.settings.presets.push(newPreset);
      this.expandedPresets.add(newPreset.id);
      await this.plugin.saveSettings();
      this.display();
    });

    const resetBtn = listToolbar.createEl("button", {
      text: "恢复默认预设列表",
      cls: "sf-btn-secondary",
    });
    resetBtn.addEventListener("click", async () => {
      this.plugin.settings.presets = DEFAULT_PRESETS.map((p) => ({ ...p }));
      await this.plugin.saveSettings();
      new Notice("已恢复默认预设列表");
      this.display();
    });

    // Presets items
    const presetsWrap = containerEl.createDiv({
      cls: "sf-settings-presets-list",
    });
    this.plugin.settings.presets.forEach((preset, idx) => {
      const isExpanded = this.expandedPresets.has(preset.id);
      const card = presetsWrap.createDiv({ cls: "sf-settings-preset-card" });

      const head = card.createDiv({ cls: "sf-settings-preset-head" });
      const titleArea = head.createDiv({ cls: "sf-settings-preset-title" });
      const chevronEl = titleArea.createSpan({ cls: "sf-settings-chevron" });
      setIcon(chevronEl, isExpanded ? "chevron-down" : "chevron-right");
      titleArea.createSpan({
        text: [preset.icon.trim(), preset.name].filter(Boolean).join(" "),
      });
      titleArea.createSpan({
        text: preset.mode === "quick" ? "快速" : "AI",
        cls: `sf-mode-badge ${preset.mode === "quick" ? "is-quick" : "is-ai"}`,
      });
      titleArea.createSpan({
        text: preset.category,
        cls: "sf-category-pill",
      });

      const controls = head.createDiv({ cls: "sf-settings-preset-controls" });
      const enableLabel = controls.createEl("label", { cls: "sf-inline-toggle" });
      const enableCb = enableLabel.createEl("input", { type: "checkbox" });
      enableCb.checked = preset.enabled;
      enableLabel.createSpan({ text: "启用" });
      enableCb.addEventListener("click", (e) => e.stopPropagation());
      enableCb.addEventListener("change", async () => {
        preset.enabled = enableCb.checked;
        await this.plugin.saveSettings();
      });

      const upBtn = controls.createEl("button", {
        cls: "clickable-icon sf-icon-action",
        attr: { "aria-label": "上移", title: "上移" },
      });
      setIcon(upBtn, "arrow-up");
      upBtn.disabled = idx === 0;
      upBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        if (idx === 0) return;
        const arr = this.plugin.settings.presets;
        [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
        await this.plugin.saveSettings();
        this.display();
      });

      const downBtn = controls.createEl("button", {
        cls: "clickable-icon sf-icon-action",
        attr: { "aria-label": "下移", title: "下移" },
      });
      setIcon(downBtn, "arrow-down");
      downBtn.disabled = idx === this.plugin.settings.presets.length - 1;
      downBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const arr = this.plugin.settings.presets;
        if (idx >= arr.length - 1) return;
        [arr[idx + 1], arr[idx]] = [arr[idx], arr[idx + 1]];
        await this.plugin.saveSettings();
        this.display();
      });

      const delBtn = controls.createEl("button", {
        cls: "clickable-icon sf-icon-action sf-icon-danger",
        attr: { "aria-label": "删除预设", title: "删除预设" },
      });
      setIcon(delBtn, "trash-2");
      delBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        this.plugin.settings.presets.splice(idx, 1);
        this.expandedPresets.delete(preset.id);
        await this.plugin.saveSettings();
        this.display();
      });

      head.addEventListener("click", () => {
        if (isExpanded) {
          this.expandedPresets.delete(preset.id);
        } else {
          this.expandedPresets.add(preset.id);
        }
        this.display();
      });

      if (isExpanded) {
        const body = card.createDiv({ cls: "sf-settings-preset-body" });

        new Setting(body)
          .setName("预设模式")
          .setDesc("快速模式零延迟即时插入/包裹；AI 模式调用模型改写。")
          .addDropdown((d) => {
            d.addOption("quick", "快速模板预设 (quick)");
            d.addOption("ai", "高级 AI 预设 (ai)");
            d.setValue(preset.mode).onChange(async (v) => {
              preset.mode = v as PresetMode;
              if (preset.mode === "quick" && !preset.template) {
                preset.template = `<span style="color:#2563eb;font-weight:600;" data-sf="custom" data-sf-preset="${preset.id}">{{text}}</span>`;
              }
              await this.plugin.saveSettings();
              this.display();
            });
          });

        new Setting(body).setName("名称").addText((t) =>
          t.setValue(preset.name).onChange(async (v) => {
            preset.name = v.trim() || "未命名预设";
            await this.plugin.saveSettings();
          })
        );

        new Setting(body).setName("图标前缀（可选）").addText((t) =>
          t.setValue(preset.icon).onChange(async (v) => {
            preset.icon = v.trim();
            await this.plugin.saveSettings();
          })
        );

        new Setting(body)
          .setName("统计关联类型")
          .setDesc("决定该预设产出的内容如何被统计面板和分支树识别。")
          .addDropdown((d) => {
            (Object.keys(CATEGORY_OPTIONS) as PresetCategory[]).forEach((k) => {
              d.addOption(k, CATEGORY_OPTIONS[k]);
            });
            d.setValue(preset.category).onChange(async (v) => {
              preset.category = v as PresetCategory;
              await this.plugin.saveSettings();
              this.display();
            });
          });

        new Setting(body).setName("预设简介").addText((t) =>
          t.setValue(preset.description).onChange(async (v) => {
            preset.description = v;
            await this.plugin.saveSettings();
          })
        );

        new Setting(body)
          .setName("纳入统计面板")
          .addToggle((tg) =>
            tg.setValue(preset.includeInStats).onChange(async (v) => {
              preset.includeInStats = v;
              await this.plugin.saveSettings();
            })
          );

        if (preset.mode === "quick") {
          new Setting(body)
            .setName("快速插入模板 (Markdown / HTML)")
            .setDesc(
              `用 {{text}} 表示选区内容或空白插入时的光标停留位置；附加 data-sf-preset="${preset.id}" 可在编译后完全隐形且精准统计本预设命中数。`
            )
            .addTextArea((ta) => {
              ta.setValue(preset.template ?? "").onChange(async (v) => {
                preset.template = v;
                await this.plugin.saveSettings();
              });
              ta.inputEl.rows = 4;
              ta.inputEl.addClass("sf-full-width-textarea");
            });
        } else {
          new Setting(body)
            .setName("预设提示词 (Preset Prompt)")
            .setDesc("与基础提示词组合发送给模型。")
            .addTextArea((ta) => {
              ta.setValue(preset.prompt).onChange(async (v) => {
                preset.prompt = v;
                await this.plugin.saveSettings();
              });
              ta.inputEl.rows = 6;
              ta.inputEl.addClass("sf-full-width-textarea");
            });
        }

        new Setting(body)
          .setName("自定义统计正则（可选）")
          .setDesc(
            "当统计关联类型为 custom 时，除自动识别 data-sf-preset 属性外，还可补充自定义正则（不含首尾斜杠）。"
          )
          .addText((t) =>
            t
              .setPlaceholder('例如：data-sf-preset="quick-color-box"')
              .setValue(preset.customPattern ?? "")
              .onChange(async (v) => {
                preset.customPattern = v.trim() || undefined;
                await this.plugin.saveSettings();
              })
          );
      }
    });
  }
}
