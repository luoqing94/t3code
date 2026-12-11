import { useGT } from "gt-react";
import { DatabaseZapIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { formatContextWindowTokens } from "../../lib/contextWindow";
import { cn } from "~/lib/utils";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { ComposerControl } from "./ComposerControl";
import {
  cacheHitRateTone,
  type CacheHitRateTone,
  type ThreadCacheMetrics,
} from "./contextCacheMetrics";

const TONE_TEXT_CLASS: Record<CacheHitRateTone, string> = {
  neutral: "text-muted-foreground",
  high: "text-success",
  medium: "text-warning",
  low: "text-error",
};

const TONE_DOT_CLASS: Record<CacheHitRateTone, string> = {
  neutral: "bg-muted-foreground/50",
  high: "bg-success",
  medium: "bg-warning",
  low: "bg-error",
};

function formatRemainingCacheTime(expiresAtIso: string, nowMs: number): string | null {
  const expiresAtMs = Date.parse(expiresAtIso);
  if (!Number.isFinite(expiresAtMs)) return null;
  const remainingSec = Math.floor((expiresAtMs - nowMs) / 1000);
  if (remainingSec <= 0) return null;
  const minutes = Math.floor(remainingSec / 60);
  const seconds = remainingSec % 60;
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    const remMinutes = minutes % 60;
    return `${hours}h ${remMinutes}m`;
  }
  if (minutes > 0) {
    return `${minutes}m ${seconds}s`;
  }
  return `${seconds}s`;
}

const DEFAULT_VISIBLE_HISTORY = 5;
const HISTORY_PAGE_SIZE = 5;

export function ComposerCachePill({ metrics }: { readonly metrics: ThreadCacheMetrics }) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [visibleHistoryCount, setVisibleHistoryCount] = useState(DEFAULT_VISIBLE_HISTORY);

  const expiresAt = metrics.latest?.promptCacheExpiresAt ?? null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- ticks countdown timer every second while the cache popover is open
  useEffect(() => {
    if (!open || expiresAt === null) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [open, expiresAt]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setNowMs(Date.now());
    } else {
      setVisibleHistoryCount(DEFAULT_VISIBLE_HISTORY);
    }
    setOpen(nextOpen);
  };

  const visibleHistory = metrics.history.slice(0, visibleHistoryCount);
  const remainingHistoryCount = Math.max(0, metrics.history.length - visibleHistory.length);

  const latestHitPercentage = metrics.latest?.hitPercentage ?? 0;
  const tone = metrics.latest !== null ? cacheHitRateTone(latestHitPercentage) : "neutral";
  const remainingExpiry = expiresAt !== null ? formatRemainingCacheTime(expiresAt, nowMs) : null;

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <ComposerControl
            size="xs"
            data-testid="composer-cache-pill"
            aria-label={gt`Cache hit rate: ${{ percent: latestHitPercentage }}%`}
            className={cn(
              "tabular-nums data-popup-open:bg-accent data-popup-open:text-foreground",
              TONE_TEXT_CLASS[tone],
            )}
          />
        }
      >
        <DatabaseZapIcon aria-hidden="true" className="size-3.5 shrink-0 opacity-75" />
        <span className="hidden @[480px]/composer-footer:inline">
          {gt`Cache ${{ percent: latestHitPercentage }}%`}
        </span>
        <span className="@[480px]/composer-footer:hidden">{`${latestHitPercentage}%`}</span>
      </PopoverTrigger>
      <PopoverPopup side="top" align="start" width="sm" padding="compact">
        <div className="flex flex-col gap-2.5 text-xs tabular-nums">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-foreground">{gt`Cache hit rate`}</span>
            <span className={cn("font-medium", TONE_TEXT_CLASS[tone])}>{latestHitPercentage}%</span>
          </div>

          <div className="flex flex-col gap-1 text-muted-foreground">
            <div className="flex items-center justify-between gap-3">
              <span>{gt`Latest turn`}</span>
              <span className="text-foreground">
                {metrics.latest !== null
                  ? `${metrics.latest.hitPercentage}% (${formatContextWindowTokens(metrics.latest.cachedInputTokens)} / ${formatContextWindowTokens(metrics.latest.inputTokens)})`
                  : "0%"}
              </span>
            </div>
            {metrics.cumulative !== null ? (
              <div className="flex items-center justify-between gap-3">
                <span>{gt`Session total`}</span>
                <span className="text-foreground">
                  {`${metrics.cumulative.hitPercentage}% (${formatContextWindowTokens(metrics.cumulative.totalCachedInputTokens)} / ${formatContextWindowTokens(metrics.cumulative.totalInputTokens)})`}
                </span>
              </div>
            ) : null}
            {expiresAt !== null ? (
              <div className="flex items-center justify-between gap-3">
                <span>{gt`Cache TTL`}</span>
                <span className="text-foreground">
                  {remainingExpiry !== null
                    ? gt`Expires in ${{ duration: remainingExpiry }}`
                    : gt`Expired`}
                </span>
              </div>
            ) : null}
          </div>

          <div className="border-t border-border/60 pt-2">
            <div className="mb-1.5 text-2xs font-medium text-muted-foreground">
              {gt`Turn history`}
            </div>
            {metrics.history.length === 0 ? (
              <div className="py-1 text-muted-foreground/80">
                {gt`No cache usage recorded yet. Send a message to see hit rates.`}
              </div>
            ) : (
              <div
                data-testid="composer-cache-history-list"
                className="flex max-h-52 flex-col gap-1 overflow-y-auto pr-0.5"
              >
                {visibleHistory.map((entry) => {
                  const entryTone = cacheHitRateTone(entry.hitPercentage);
                  return (
                    <div
                      key={entry.providerTurnId}
                      className="flex items-center justify-between gap-2 rounded-sm px-1 py-0.5 hover:bg-muted/50"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="w-7 text-muted-foreground">#{entry.turnIndex}</span>
                        <span
                          aria-hidden="true"
                          className={cn(
                            "size-1.5 shrink-0 rounded-full",
                            TONE_DOT_CLASS[entryTone],
                          )}
                        />
                        <span className={cn("font-medium", TONE_TEXT_CLASS[entryTone])}>
                          {entry.hitPercentage}%
                        </span>
                      </div>
                      <span className="text-muted-foreground">
                        {`${formatContextWindowTokens(entry.cachedInputTokens)} / ${formatContextWindowTokens(entry.inputTokens)}`}
                      </span>
                    </div>
                  );
                })}
                {remainingHistoryCount > 0 ? (
                  <button
                    type="button"
                    data-testid="composer-cache-history-show-more"
                    onClick={() => setVisibleHistoryCount((count) => count + HISTORY_PAGE_SIZE)}
                    className="mt-1 w-full cursor-pointer rounded-sm py-1 text-center text-2xs text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                  >
                    {gt`Show more (${{ count: remainingHistoryCount }})`}
                  </button>
                ) : null}
              </div>
            )}
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  );
}
