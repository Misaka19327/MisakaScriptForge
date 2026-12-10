export type PresetCategory =
  | "composite"
  | "dialogue"
  | "scene"
  | "branch"
  | "stat"
  | "tip"
  | "phone"
  | "custom";

export type PresetMode = "quick" | "ai";

export interface FormatPreset {
  id: string;
  name: string;
  icon: string;
  description: string;
  /** "quick": zero-LLM instant template insertion/wrapping; "ai": LLM-powered formatting */
  mode: PresetMode;
  category: PresetCategory;
  /** Used when mode === "ai": system instruction appended to basePrompt */
  prompt: string;
  /** Used when mode === "quick": Markdown/HTML template with optional {{text}} placeholder */
  template?: string;
  /** Optional custom regex pattern (string without slashes) used when category is "custom" or to extend extraction */
  customPattern?: string;
  enabled: boolean;
  includeInStats: boolean;
}

export type ModelProviderPresetId =
  | "deepseek"
  | "openai"
  | "siliconflow"
  | "moonshot"
  | "openrouter"
  | "ollama"
  | "custom";

export interface ProviderPresetDefinition {
  id: ModelProviderPresetId;
  label: string;
  baseUrl: string;
  defaultModel: string;
  suggestedModels: string[];
  note: string;
}

export type DeepSeekThinkingMode = "auto" | "enabled" | "disabled";

export interface ModelConfig {
  providerId: ModelProviderPresetId;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
  deepseekThinkingMode?: DeepSeekThinkingMode;
}

export interface AiCallUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cacheHitTokens: number;
  reported: boolean;
}

export interface ModelUsageBucket {
  calls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cacheHitTokens: number;
}

export interface AiUsageStats {
  totalCalls: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  totalCacheHitTokens: number;
  lastCalledAt?: number;
  byModel: Record<string, ModelUsageBucket>;
}

export interface ScriptForgeSettings {
  modelConfig: ModelConfig;
  basePrompt: string;
  presets: FormatPreset[];
  statsRefreshIntervalSec: number;
  autoRefreshStats: boolean;
  showBranchPresetCrossRef: boolean;
  usageStats: AiUsageStats;
  debugMode: boolean;
  debugMaxEntries: number;
}

export interface DebugLogEntry {
  id: string;
  timestamp: number;
  action: "format" | "preset-gen" | "test";
  presetName?: string;
  providerId: ModelProviderPresetId;
  model: string;
  url: string;
  requestBody: Record<string, unknown>;
  rawResponseContent?: string;
  reasoningContent?: string;
  usage?: AiCallUsage;
  latencyMs: number;
  ok: boolean;
  error?: string;
}

export interface EditorPositionSnapshot {
  line: number;
  ch: number;
}

export interface SelectionSnapshot {
  text: string;
  from: EditorPositionSnapshot;
  to: EditorPositionSnapshot;
  filePath: string;
}

export interface ParsedPresetStatItem {
  label: string;
  detail?: string;
  line: number;
  value?: number;
}

export interface PresetStatsGroup {
  presetId: string;
  presetName: string;
  icon: string;
  mode: PresetMode;
  category: PresetCategory;
  count: number;
  summaryText: string;
  items: ParsedPresetStatItem[];
}

export interface StatOccurrence {
  line: number;
  raw: string;
  target: string;
  delta: number;
  branchPath?: string;
}

export interface BranchPathPresetSummary {
  charCount: number;
  dialogueCount: number;
  sceneNames: string[];
  statChanges: string[];
  statOccurrences: StatOccurrence[];
  gameTips: string[];
  customHits: string[];
}

export interface BranchOptionNode {
  indexLabel: string;
  text: string;
  targetId?: string;
  declarationLine: number;
  routeLine?: number;
  routeEndLine?: number;
  mergeTarget?: string;
  childBranches: BranchNode[];
  presetCrossRef: BranchPathPresetSummary;
}

export interface BranchNode {
  id: string;
  title: string;
  line: number;
  options: BranchOptionNode[];
}

export interface CharacterStat {
  name: string;
  count: number;
  emotions: Record<string, number>;
}

export interface StatAggregate {
  target: string;
  delta: number;
  count: number;
  occurrences: StatOccurrence[];
}

export interface DocumentStatsReport {
  filePath: string;
  fileTitle: string;
  updatedAt: number;
  totalChars: number;
  dialogueCount: number;
  narrationCount: number;
  thoughtCount: number;
  sceneCount: number;
  tipCount: number;
  statChangeCount: number;
  branchCount: number;
  branchOptionCount: number;
  characterCounts: CharacterStat[];
  statAggregates: StatAggregate[];
  presetGroups: PresetStatsGroup[];
  branchTrees: BranchNode[];
}

export interface GeneratedPresetDraft {
  name: string;
  icon: string;
  description: string;
  mode: PresetMode;
  category: PresetCategory;
  prompt: string;
  template?: string;
  customPattern?: string;
}
