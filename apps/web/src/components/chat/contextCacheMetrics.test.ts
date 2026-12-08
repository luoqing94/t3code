import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { ProviderThreadId, ProviderTurnId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import {
  cacheHitRateTone,
  deriveTurnCacheMetrics,
  parseContextWindowOptionTokens,
  resolveContextPillDisplay,
} from "./contextCacheMetrics";

const ptId = (id: string) => id as ProviderThreadId;
const turnId = (id: string) => id as ProviderTurnId;

function makeSnapshot(overrides: Partial<ContextWindowSnapshot> = {}): ContextWindowSnapshot {
  return {
    usedTokens: 45_000,
    totalProcessedTokens: null,
    maxTokens: 200_000,
    remainingTokens: 155_000,
    usedPercentage: 22.5,
    remainingPercentage: 77.5,
    inputTokens: 42_000,
    cachedInputTokens: 38_000,
    outputTokens: 3_000,
    reasoningOutputTokens: 0,
    lastUsedTokens: null,
    lastInputTokens: null,
    lastCachedInputTokens: null,
    lastOutputTokens: null,
    lastReasoningOutputTokens: null,
    toolUses: null,
    durationMs: null,
    compactsAutomatically: true,
    autoCompactThreshold: 160_000,
    cost: null,
    updatedAt: "2026-12-07T10:00:00.000Z",
    ...overrides,
  };
}

describe("parseContextWindowOptionTokens", () => {
  it("parses K and M suffix labels", () => {
    expect(parseContextWindowOptionTokens("200K")).toBe(200_000);
    expect(parseContextWindowOptionTokens("300k")).toBe(300_000);
    expect(parseContextWindowOptionTokens("1M")).toBe(1_000_000);
    expect(parseContextWindowOptionTokens("1.5M context")).toBe(1_500_000);
    expect(parseContextWindowOptionTokens(null)).toBeNull();
    expect(parseContextWindowOptionTokens("Default")).toBeNull();
  });
});

describe("resolveContextPillDisplay", () => {
  it("returns null when neither snapshot nor option label is available", () => {
    expect(resolveContextPillDisplay(null, null)).toBeNull();
  });

  it("shows option maxTokens before any message is sent", () => {
    expect(resolveContextPillDisplay(null, "300K")).toEqual({
      usedTokens: null,
      maxTokens: 300_000,
      remainingTokens: null,
      usedPercentage: null,
      autoCompactThreshold: null,
      maxTokensFromOption: true,
    });
  });

  it("prefers live maxTokens from gateway over option label", () => {
    const result = resolveContextPillDisplay(makeSnapshot({ maxTokens: 200_000 }), "1M");
    expect(result?.maxTokens).toBe(200_000);
    expect(result?.maxTokensFromOption).toBe(false);
    expect(result?.usedTokens).toBe(45_000);
    expect(result?.remainingTokens).toBe(155_000);
  });

  it("falls back to option maxTokens when live snapshot has null maxTokens", () => {
    const result = resolveContextPillDisplay(
      makeSnapshot({
        usedTokens: 50_000,
        maxTokens: null,
        remainingTokens: null,
        usedPercentage: null,
      }),
      "200K",
    );
    expect(result?.maxTokens).toBe(200_000);
    expect(result?.maxTokensFromOption).toBe(true);
    expect(result?.usedPercentage).toBe(25);
    expect(result?.remainingTokens).toBe(150_000);
  });
});

describe("deriveTurnCacheMetrics", () => {
  it("returns empty metrics when there are no valid turns", () => {
    const metrics = deriveTurnCacheMetrics([], ptId("pt-1"));
    expect(metrics.latest).toBeNull();
    expect(metrics.cumulative).toBeNull();
    expect(metrics.history).toEqual([]);
    expect(metrics.byProviderTurnId.size).toBe(0);
  });

  it("computes latest, cumulative, reverse history, and clamps anomalous rates", () => {
    const metrics = deriveTurnCacheMetrics(
      [
        {
          id: turnId("t-1"),
          providerThreadId: ptId("pt-1"),
          tokenUsage: {
            usedTokens: 10_000,
            inputTokens: 10_000,
            cachedInputTokens: 0,
            updatedAt: "2026-12-07T10:00:00.000Z",
          },
        },
        {
          id: turnId("t-2"),
          providerThreadId: ptId("pt-1"),
          tokenUsage: {
            usedTokens: 20_000,
            inputTokens: 20_000,
            cachedInputTokens: 18_000,
            promptCacheExpiresAt: "2026-12-07T10:06:00.000Z",
            updatedAt: "2026-12-07T10:01:00.000Z",
          },
        },
        // Anomalous > 100% cached tokens should clamp cleanly to 100%
        {
          id: turnId("t-3"),
          providerThreadId: ptId("pt-1"),
          tokenUsage: {
            usedTokens: 10_000,
            inputTokens: 10_000,
            cachedInputTokens: 12_000,
            updatedAt: "2026-12-07T10:02:00.000Z",
          },
        },
      ],
      ptId("pt-1"),
    );

    expect(metrics.latest?.providerTurnId).toBe(turnId("t-3"));
    expect(metrics.latest?.hitPercentage).toBe(100);
    expect(metrics.history.map((item) => item.turnIndex)).toEqual([3, 2, 1]);
    // cumulative: (0 + 18_000 + 10_000) / (10_000 + 20_000 + 10_000) = 28_000 / 40_000 = 70%
    expect(metrics.cumulative?.hitPercentage).toBe(70);
    expect(metrics.cumulative?.turnCount).toBe(3);
    expect(metrics.byProviderTurnId.get(turnId("t-2"))?.hitPercentage).toBe(90);
  });

  it("isolates activeProviderThreadId for cumulative/history while preserving lookups for bubbles", () => {
    const metrics = deriveTurnCacheMetrics(
      [
        {
          id: turnId("t-old"),
          providerThreadId: ptId("pt-old"),
          tokenUsage: {
            usedTokens: 10_000,
            inputTokens: 10_000,
            cachedInputTokens: 9_000,
            updatedAt: "2026-12-07T10:00:00.000Z",
          },
        },
        {
          id: turnId("t-new"),
          providerThreadId: ptId("pt-new"),
          tokenUsage: {
            usedTokens: 10_000,
            inputTokens: 10_000,
            cachedInputTokens: 5_000,
            updatedAt: "2026-12-07T10:05:00.000Z",
          },
        },
      ],
      ptId("pt-new"),
    );

    expect(metrics.history).toHaveLength(1);
    expect(metrics.latest?.providerTurnId).toBe(turnId("t-new"));
    expect(metrics.cumulative?.hitPercentage).toBe(50);
    expect(metrics.byProviderTurnId.get(turnId("t-old"))?.hitPercentage).toBe(90);
  });

  it("falls back to turnTokenUsage when tokenUsage lacks cache fields (e.g. Cursor)", () => {
    const metrics = deriveTurnCacheMetrics(
      [
        {
          id: turnId("t-cursor-1"),
          providerThreadId: ptId("pt-cursor"),
          tokenUsage: {
            usedTokens: 68_000,
            maxTokens: 300_000,
            updatedAt: "2026-12-08T03:00:00.000Z",
          },
          turnTokenUsage: {
            usageScope: "main_agent",
            usageStatus: "complete",
            inputTokens: 67_000,
            cachedInputTokens: 62_000,
            outputTokens: 1_000,
            hasSubagents: false,
          },
        },
        {
          id: turnId("t-cursor-2"),
          providerThreadId: ptId("pt-cursor"),
          turnTokenUsage: {
            usageScope: "main_agent",
            usageStatus: "partial",
            inputTokens: 20_000,
            cachedInputTokens: 10_000,
            hasSubagents: false,
          },
        },
      ],
      ptId("pt-cursor"),
    );

    expect(metrics.history).toHaveLength(2);
    expect(metrics.latest?.providerTurnId).toBe(turnId("t-cursor-2"));
    expect(metrics.latest?.hitPercentage).toBe(50);
    expect(metrics.byProviderTurnId.get(turnId("t-cursor-1"))?.hitPercentage).toBe(93);
    // cumulative: (62_000 + 10_000) / (67_000 + 20_000) = 72_000 / 87_000 ≈ 83%
    expect(metrics.cumulative?.hitPercentage).toBe(83);
  });
});

describe("cacheHitRateTone", () => {
  it("maps percentages to tones", () => {
    expect(cacheHitRateTone(null)).toBe("neutral");
    expect(cacheHitRateTone(92)).toBe("high");
    expect(cacheHitRateTone(80)).toBe("high");
    expect(cacheHitRateTone(65)).toBe("medium");
    expect(cacheHitRateTone(50)).toBe("medium");
    expect(cacheHitRateTone(20)).toBe("low");
    expect(cacheHitRateTone(0)).toBe("low");
  });
});
