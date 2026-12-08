import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type {
  OrchestrationV2ProviderTurn,
  ProviderThreadId,
  ProviderTurnId,
} from "@t3tools/contracts";

export type CacheHitRateTone = "neutral" | "low" | "medium" | "high";

export interface TurnCacheMetric {
  readonly turnIndex: number;
  readonly providerTurnId: ProviderTurnId;
  readonly inputTokens: number;
  readonly cachedInputTokens: number;
  readonly hitRate: number;
  readonly hitPercentage: number;
  readonly promptCacheExpiresAt: string | null;
  readonly updatedAt: string;
}

export interface CumulativeCacheMetric {
  readonly totalInputTokens: number;
  readonly totalCachedInputTokens: number;
  readonly hitRate: number;
  readonly hitPercentage: number;
  readonly turnCount: number;
}

export interface ThreadCacheMetrics {
  readonly latest: TurnCacheMetric | null;
  readonly cumulative: CumulativeCacheMetric | null;
  /** Reverse chronological (newest first) list of turns with valid cache usage. */
  readonly history: ReadonlyArray<TurnCacheMetric>;
  /** Direct 1-to-1 lookup from ProviderTurnId to its TurnCacheMetric. */
  readonly byProviderTurnId: ReadonlyMap<ProviderTurnId, TurnCacheMetric>;
}

export interface ContextPillDisplay {
  readonly usedTokens: number | null;
  readonly maxTokens: number | null;
  readonly remainingTokens: number | null;
  readonly usedPercentage: number | null;
  readonly autoCompactThreshold: number | null;
  readonly maxTokensFromOption: boolean;
}

function clampHitRate(cachedInputTokens: number, inputTokens: number): number {
  if (inputTokens <= 0) return 0;
  return Math.min(1, Math.max(0, cachedInputTokens / inputTokens));
}

export function cacheHitRateTone(hitPercentage: number | null): CacheHitRateTone {
  if (hitPercentage === null) return "neutral";
  if (hitPercentage >= 80) return "high";
  if (hitPercentage >= 50) return "medium";
  return "low";
}

/**
 * Parses a context window option label like "200K", "300k", "1M", "1.5m" into a token count.
 * Pure UI helper for reading existing model option labels without mutating backend state.
 */
export function parseContextWindowOptionTokens(label: string | null | undefined): number | null {
  if (!label) return null;
  const trimmed = label.trim();
  const match = /^(\d+(?:\.\d+)?)\s*([km])(?:\b|[\s/]|$)/i.exec(trimmed);
  if (!match) return null;
  const numeric = Number(match[1]);
  const unit = match[2]?.toLowerCase();
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  if (unit === "m") return Math.round(numeric * 1_000_000);
  if (unit === "k") return Math.round(numeric * 1_000);
  return null;
}

/**
 * Derives read-only UI display state for the Composer Context Pill from the existing
 * ContextWindowSnapshot and optional model contextWindow option label.
 */
export function resolveContextPillDisplay(
  contextWindow: ContextWindowSnapshot | null,
  contextWindowOptionLabel?: string | null,
): ContextPillDisplay | null {
  const optionMaxTokens = parseContextWindowOptionTokens(contextWindowOptionLabel);
  const liveMaxTokens =
    contextWindow?.maxTokens != null && contextWindow.maxTokens > 0
      ? contextWindow.maxTokens
      : null;
  const maxTokens = liveMaxTokens ?? optionMaxTokens;
  const usedTokens =
    contextWindow != null && Number.isFinite(contextWindow.usedTokens)
      ? Math.max(0, contextWindow.usedTokens)
      : null;

  if (usedTokens === null && maxTokens === null) {
    return null;
  }

  const usedPercentage =
    usedTokens !== null && maxTokens !== null && maxTokens > 0
      ? Math.min(100, (usedTokens / maxTokens) * 100)
      : null;
  const remainingTokens =
    usedTokens !== null && maxTokens !== null
      ? Math.max(0, Math.round(maxTokens - usedTokens))
      : null;

  return {
    usedTokens,
    maxTokens,
    remainingTokens,
    usedPercentage,
    autoCompactThreshold: contextWindow?.autoCompactThreshold ?? null,
    maxTokensFromOption: liveMaxTokens === null && optionMaxTokens !== null,
  };
}

function extractTurnCacheCounts(
  turn: Pick<OrchestrationV2ProviderTurn, "tokenUsage" | "turnTokenUsage">,
): { readonly inputTokens: number; readonly cachedInputTokens: number } | null {
  const fromTokenUsage = turn.tokenUsage;
  if (
    fromTokenUsage !== undefined &&
    typeof fromTokenUsage.inputTokens === "number" &&
    typeof fromTokenUsage.cachedInputTokens === "number" &&
    Number.isFinite(fromTokenUsage.inputTokens) &&
    Number.isFinite(fromTokenUsage.cachedInputTokens) &&
    fromTokenUsage.inputTokens > 0
  ) {
    return {
      inputTokens: fromTokenUsage.inputTokens,
      cachedInputTokens: fromTokenUsage.cachedInputTokens,
    };
  }

  const fromTurnTokenUsage = turn.turnTokenUsage;
  if (
    fromTurnTokenUsage !== undefined &&
    typeof fromTurnTokenUsage.inputTokens === "number" &&
    typeof fromTurnTokenUsage.cachedInputTokens === "number" &&
    Number.isFinite(fromTurnTokenUsage.inputTokens) &&
    Number.isFinite(fromTurnTokenUsage.cachedInputTokens) &&
    fromTurnTokenUsage.inputTokens > 0
  ) {
    return {
      inputTokens: fromTurnTokenUsage.inputTokens,
      cachedInputTokens: fromTurnTokenUsage.cachedInputTokens,
    };
  }

  return null;
}

/**
 * Pure read-only derivation of cache hit metrics from existing OrchestrationV2ProviderTurn entries.
 */
export function deriveTurnCacheMetrics(
  providerTurns: ReadonlyArray<
    Pick<OrchestrationV2ProviderTurn, "id" | "providerThreadId" | "tokenUsage" | "turnTokenUsage">
  >,
  activeProviderThreadId: ProviderThreadId | null | undefined,
): ThreadCacheMetrics {
  const chronological: Array<TurnCacheMetric> = [];
  const byProviderTurnId = new Map<ProviderTurnId, TurnCacheMetric>();
  let totalInputTokens = 0;
  let totalCachedInputTokens = 0;

  for (const turn of providerTurns) {
    const counts = extractTurnCacheCounts(turn);
    if (counts === null) continue;
    const { inputTokens, cachedInputTokens } = counts;

    const hitRate = clampHitRate(cachedInputTokens, inputTokens);
    const hitPercentage = Math.round(hitRate * 100);
    const isActiveProviderThread =
      activeProviderThreadId == null || turn.providerThreadId === activeProviderThreadId;

    const metric: TurnCacheMetric = {
      turnIndex: isActiveProviderThread ? chronological.length + 1 : 0,
      providerTurnId: turn.id,
      inputTokens,
      cachedInputTokens,
      hitRate,
      hitPercentage,
      promptCacheExpiresAt: turn.tokenUsage?.promptCacheExpiresAt ?? null,
      updatedAt: turn.tokenUsage?.updatedAt ?? "",
    };

    byProviderTurnId.set(turn.id, metric);

    if (isActiveProviderThread) {
      chronological.push(metric);
      totalInputTokens += inputTokens;
      totalCachedInputTokens += Math.min(inputTokens, Math.max(0, cachedInputTokens));
    }
  }

  if (chronological.length === 0) {
    return {
      latest: null,
      cumulative: null,
      history: [],
      byProviderTurnId,
    };
  }

  const history = [...chronological].reverse();
  const latest = history[0] ?? null;
  const cumulativeHitRate = clampHitRate(totalCachedInputTokens, totalInputTokens);

  return {
    latest,
    cumulative: {
      totalInputTokens,
      totalCachedInputTokens,
      hitRate: cumulativeHitRate,
      hitPercentage: Math.round(cumulativeHitRate * 100),
      turnCount: chronological.length,
    },
    history,
    byProviderTurnId,
  };
}
