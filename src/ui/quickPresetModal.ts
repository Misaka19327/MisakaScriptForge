import { App, Modal, Notice, Setting } from "obsidian";
import {
  DebugLogCallback,
  generatePresetFromDescription,
  UsageCallback,
} from "../services/llmClient";
import {
  FormatPreset,
  GeneratedPresetDraft,
  ModelConfig,
  PresetCategory,
  PresetMode,
} from "../types";

const CATEGORY_LABELS: Record<PresetCategory, string> = {
  composite: "全要素剧本 (composite)",
  dialogue: "角色台词/旁白 (dialogue)",
  scene: "场景标记 (scene)",
  branch: "分支与路线 (branch)",
  stat: "数值变动 (stat)",
  tip: "游戏提示/解锁 (tip)",
  phone: "手机通讯界面 (phone)",
  custom: "自定义正则/HTML统计 (custom)",
};

export interface QuickPresetModalOptions {
  app: App;
  modelConfig: ModelConfig;
  onUsage?: UsageCallback;
  onDebugLog?: DebugLogCallback;
  onSavePreset: (preset: FormatPreset) => Promise<void>;
}

export class QuickPresetModal extends Modal {
  private opts: QuickPresetModalOptions;
  private targetMode: "auto" | PresetMode = "auto";
  private draft: GeneratedPresetDraft = {
    name: "",
    icon: "",
    description: "",
    mode: "quick",
    category: "custom",
    prompt: "",
    template:
      '<span style="color:#2563eb;font-weight:600;" data-sf="custom">{{text}}</span>',
    customPattern: "",
  };
  private formContainer!: HTMLElement;

  constructor(options: QuickPresetModalOptions) {
    super(options.app);
    this.opts = options;
  }

  onOpen(): void {
    const { contentEl, modalEl } = this;
    modalEl.addClass("sf-quick-preset-modal");
    contentEl.empty();

    contentEl.createEl("h2", { text: "通过自然语言快速创建预设" });
    contentEl.createEl("p", {
      text: "描述你想要的剧本格式（支持快速 HTML 模板与高级 AI 模型预设），模型会自动生成配置与统计标签，随后你可以继续微调保存。",
      cls: "sf-muted-desc",
    });

    new Setting(contentEl)
      .setName("生成目标类型")
      .setDesc("快速模板预设无需调用模型即可即时包裹/插入；高级 AI 预设由模型改写文本。")
      .addDropdown((d) => {
        d.addOption("auto", "自动判断（推荐）");
        d.addOption("quick", "快速模板预设（零模型即时插入）");
        d.addOption("ai", "高级 AI 预设（模型格式化）");
        d.setValue(this.targetMode).onChange((v) => {
          this.targetMode = v as "auto" | PresetMode;
        });
      });

    const examplesRow = contentEl.createDiv({ cls: "sf-chip-row" });
    examplesRow.createSpan({ text: "灵感示例：", cls: "sf-chip-label" });
    const examples = [
      "快速模板：把选中文字包裹成紫色加粗的心声/回忆段落卡片",
      "快速模板：行内橙色警告文字，带 data-sf-preset 统计",
      "高级 AI：把战斗过程格式化成回合标记、招式名、蓝色 HTML 伤害数值和红色异常状态提示",
    ];

    const descInput = contentEl.createEl("textarea", {
      cls: "sf-natural-desc-textarea",
      attr: {
        placeholder:
          "例如：快速模板，给我一个琥珀色左边框的高亮回忆段落容器；或者：高级预设，整理搜证线索……",
        rows: "3",
      },
    });

    for (const ex of examples) {
      const chip = examplesRow.createEl("button", {
        text: ex.slice(0, 18) + "…",
        cls: "sf-example-chip",
      });
      chip.addEventListener("click", () => {
        descInput.value = ex;
      });
    }

    const genRow = contentEl.createDiv({ cls: "sf-gen-action-row" });
    const generateBtn = genRow.createEl("button", {
      text: "AI 智能生成预设",
      cls: "mod-cta",
    });

    generateBtn.addEventListener("click", async () => {
      const text = descInput.value.trim();
      if (!text) {
        new Notice("请先输入自然语言描述");
        return;
      }
      generateBtn.disabled = true;
      generateBtn.setText("正在调用模型生成...");
      try {
        this.draft = await generatePresetFromDescription(
          this.opts.modelConfig,
          text,
          this.targetMode,
          this.opts.onUsage,
          this.opts.onDebugLog
        );
        this.renderDraftForm();
        new Notice("预设草稿已生成，请检查并保存");
      } catch (err) {
        new Notice(
          `生成失败：${err instanceof Error ? err.message : String(err)}`
        );
      } finally {
        generateBtn.disabled = false;
        generateBtn.setText("AI 智能生成预设");
      }
    });

    this.formContainer = contentEl.createDiv({ cls: "sf-draft-form-wrap" });
    this.renderDraftForm();

    const footer = contentEl.createDiv({ cls: "sf-modal-footer" });
    const cancelBtn = footer.createEl("button", {
      text: "取消",
      cls: "sf-btn-secondary",
    });
    cancelBtn.addEventListener("click", () => this.close());

    const saveBtn = footer.createEl("button", {
      text: "保存到预设列表",
      cls: "mod-cta",
    });
    saveBtn.addEventListener("click", async () => {
      if (!this.draft.name.trim()) {
        new Notice("预设名称不能为空");
        return;
      }
      if (this.draft.mode === "quick" && !(this.draft.template ?? "").trim()) {
        new Notice("快速预设的模板内容不能为空");
        return;
      }
      if (this.draft.mode === "ai" && !this.draft.prompt.trim()) {
        new Notice("高级 AI 预设的提示词不能为空");
        return;
      }

      const presetId = `preset-${Date.now()}`;
      let finalTemplate =
        this.draft.mode === "quick" ? this.draft.template : undefined;
      if (finalTemplate && /data-sf-preset\s*=\s*["'][^"']+["']/.test(finalTemplate)) {
        finalTemplate = finalTemplate.replace(
          /data-sf-preset\s*=\s*["'][^"']+["']/,
          `data-sf-preset="${presetId}"`
        );
      }

      const newPreset: FormatPreset = {
        id: presetId,
        name: this.draft.name.trim(),
        icon: this.draft.icon.trim(),
        description: this.draft.description.trim() || "自定义预设",
        mode: this.draft.mode,
        category: this.draft.category,
        prompt: this.draft.mode === "ai" ? this.draft.prompt.trim() : "",
        template: finalTemplate,
        customPattern: this.draft.customPattern?.trim() || undefined,
        enabled: true,
        includeInStats: true,
      };
      await this.opts.onSavePreset(newPreset);
      new Notice(`已添加预设「${newPreset.name}」`);
      this.close();
    });
  }

  private renderDraftForm(): void {
    this.formContainer.empty();
    this.formContainer.createEl("h4", { text: "预设配置预览与微调" });

    new Setting(this.formContainer)
      .setName("预设模式")
      .addDropdown((d) => {
        d.addOption("quick", "快速模板预设（零模型即时插入/包裹）");
        d.addOption("ai", "高级 AI 预设（调用模型格式化）");
        d.setValue(this.draft.mode).onChange((v) => {
          this.draft.mode = v as PresetMode;
          this.renderDraftForm();
        });
      });

    new Setting(this.formContainer)
      .setName("预设名称")
      .addText((t) =>
        t
          .setPlaceholder("例如：线索搜证格式化")
          .setValue(this.draft.name)
          .onChange((v) => {
            this.draft.name = v;
          })
      );

    new Setting(this.formContainer)
      .setName("图标前缀（可选）")
      .addText((t) =>
        t
          .setPlaceholder("可选，留空即可")
          .setValue(this.draft.icon)
          .onChange((v) => {
            this.draft.icon = v;
          })
      );

    new Setting(this.formContainer)
      .setName("统计关联类型")
      .setDesc("决定该预设在统计面板和分支树中的归类与解析方式。")
      .addDropdown((d) => {
        (Object.keys(CATEGORY_LABELS) as PresetCategory[]).forEach((k) => {
          d.addOption(k, CATEGORY_LABELS[k]);
        });
        d.setValue(this.draft.category).onChange((v) => {
          this.draft.category = v as PresetCategory;
        });
      });

    new Setting(this.formContainer)
      .setName("预设说明")
      .addText((t) =>
        t
          .setPlaceholder("简述用途")
          .setValue(this.draft.description)
          .onChange((v) => {
            this.draft.description = v;
          })
      );

    if (this.draft.mode === "quick") {
      new Setting(this.formContainer)
        .setName("快速模板内容 (Markdown / HTML)")
        .setDesc(
          "用 {{text}} 表示选中文字或空白光标位置，支持带颜色/边框 HTML 与隐形 data-sf 属性。"
        )
        .addTextArea((ta) => {
          ta.setValue(this.draft.template ?? "").onChange((v) => {
            this.draft.template = v;
          });
          ta.inputEl.rows = 4;
          ta.inputEl.addClass("sf-full-width-textarea");
        });
    } else {
      new Setting(this.formContainer)
        .setName("预设提示词 (Prompt)")
        .setDesc("格式化时将与“基础提示词”合并发送给模型。")
        .addTextArea((ta) => {
          ta.setValue(this.draft.prompt).onChange((v) => {
            this.draft.prompt = v;
          });
          ta.inputEl.rows = 5;
          ta.inputEl.addClass("sf-full-width-textarea");
        });
    }

    new Setting(this.formContainer)
      .setName("自定义统计正则（可选）")
      .setDesc("当类型为 custom 时，用于在 Markdown 中额外匹配统计行（data-sf-preset 会自动识别）。")
      .addText((t) =>
        t
          .setPlaceholder("例如：\\[线索\\]")
          .setValue(this.draft.customPattern ?? "")
          .onChange((v) => {
            this.draft.customPattern = v;
          })
      );
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
