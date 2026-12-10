import { App, Modal, Notice } from "obsidian";
import { DebugLogEntry } from "../types";
import { triggerBinaryDownload } from "../utils/diagramExport";

export interface DebugLogsModalOptions {
  app: App;
  loadLogs: () => Promise<DebugLogEntry[]>;
  clearLogs: () => Promise<void>;
}

export class DebugLogsModal extends Modal {
  private opts: DebugLogsModalOptions;
  private logs: DebugLogEntry[] = [];
  private listEl!: HTMLElement;

  constructor(options: DebugLogsModalOptions) {
    super(options.app);
    this.opts = options;
  }

  async onOpen(): Promise<void> {
    const { contentEl, modalEl } = this;
    modalEl.addClass("sf-debug-modal");
    contentEl.empty();

    const head = contentEl.createDiv({ cls: "sf-debug-head" });
    head.createEl("h2", { text: "AI 调用 Debug 日志" });

    const actions = head.createDiv({ cls: "sf-debug-actions" });
    const copyAllBtn = actions.createEl("button", {
      text: "复制全部 JSON",
      cls: "sf-mini-btn",
    });
    const exportBtn = actions.createEl("button", {
      text: "导出 JSON",
      cls: "sf-mini-btn",
    });
    const clearBtn = actions.createEl("button", {
      text: "清空日志",
      cls: "sf-mini-btn sf-danger-text",
    });

    copyAllBtn.addEventListener("click", async () => {
      await navigator.clipboard.writeText(JSON.stringify(this.logs, null, 2));
      new Notice("已复制全部 Debug 日志 JSON");
    });

    exportBtn.addEventListener("click", () => {
      triggerBinaryDownload(
        JSON.stringify(this.logs, null, 2),
        `misaka-script-forge-debug-${Date.now()}.json`,
        "application/json;charset=utf-8"
      );
      new Notice("已导出 Debug 日志文件");
    });

    clearBtn.addEventListener("click", async () => {
      await this.opts.clearLogs();
      this.logs = [];
      this.renderList();
      new Notice("已清空 Debug 日志");
    });

    this.listEl = contentEl.createDiv({ cls: "sf-debug-list" });
    this.logs = await this.opts.loadLogs();
    this.renderList();
  }

  private renderList(): void {
    this.listEl.empty();
    if (this.logs.length === 0) {
      this.listEl.createDiv({
        text: "暂无 Debug 日志。请在设置中开启「Debug 模式」后再触发一次模型调用。",
        cls: "sf-quiet-empty",
      });
      return;
    }

    for (const entry of this.logs) {
      const item = this.listEl.createEl("details", { cls: "sf-debug-item" });
      const summary = item.createEl("summary", { cls: "sf-debug-summary" });

      const timeStr = new Date(entry.timestamp).toLocaleString();
      const actionLabel =
        entry.action === "format"
          ? `格式化(${entry.presetName ?? ""})`
          : entry.action === "preset-gen"
          ? "生成预设"
          : "连接测试";
      const statusBadge = summary.createSpan({
        text: entry.ok ? "成功" : "失败",
        cls: `sf-debug-status ${entry.ok ? "is-ok" : "is-err"}`,
      });
      void statusBadge;

      summary.createSpan({
        text: `${timeStr} · ${actionLabel} · ${entry.model} · ${entry.latencyMs}ms`,
        cls: "sf-debug-title",
      });
      if (entry.usage?.reported) {
        summary.createSpan({
          text: `${entry.usage.totalTokens} tokens`,
          cls: "sf-debug-tokens",
        });
      }

      const body = item.createDiv({ cls: "sf-debug-body" });
      const copyOneBtn = body.createEl("button", {
        text: "复制本条 JSON",
        cls: "sf-mini-link-btn",
      });
      copyOneBtn.addEventListener("click", async () => {
        await navigator.clipboard.writeText(JSON.stringify(entry, null, 2));
        new Notice("已复制本条 Debug 日志");
      });

      const messages = Array.isArray(entry.requestBody?.messages)
        ? (entry.requestBody.messages as Array<{ role: string; content: string }>)
        : [];
      for (const msg of messages) {
        body.createDiv({
          text: `输入 [${msg.role}]`,
          cls: "sf-debug-block-label",
        });
        body.createEl("pre", {
          text: msg.content,
          cls: "sf-debug-pre",
        });
      }

      if (entry.reasoningContent) {
        body.createDiv({
          text: "模型思考过程 (reasoning_content)",
          cls: "sf-debug-block-label",
        });
        body.createEl("pre", {
          text: entry.reasoningContent,
          cls: "sf-debug-pre",
        });
      }

      if (entry.rawResponseContent !== undefined) {
        body.createDiv({
          text: "模型原始输出 (rawContent)",
          cls: "sf-debug-block-label",
        });
        body.createEl("pre", {
          text: entry.rawResponseContent,
          cls: "sf-debug-pre",
        });
      }

      if (entry.error) {
        body.createDiv({
          text: "错误信息",
          cls: "sf-debug-block-label",
        });
        body.createEl("pre", {
          text: entry.error,
          cls: "sf-debug-pre is-err",
        });
      }
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
