import { useGT, useLocale, useMessages } from "gt-react";
import { GaugeIcon } from "lucide-react";

import { formatContextWindowTokens } from "../../lib/contextWindow";
import { cn } from "~/lib/utils";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { formatContextWindowCompactionMessage } from "./compaction.logic";
import { ComposerControl } from "./ComposerControl";
import type { ContextPillDisplay } from "./contextCacheMetrics";

export function ComposerContextPill({ display }: { readonly display: ContextPillDisplay | null }) {
  const gt = useGT();
  const locale = useLocale();
  const m = useMessages();

  if (display === null) return null;

  const { usedTokens, maxTokens, remainingTokens, usedPercentage, autoCompactThreshold } = display;
  const roundedUsed =
    usedPercentage !== null ? Math.round(Math.max(0, Math.min(100, usedPercentage))) : null;
  const usedLabel = usedTokens !== null ? formatContextWindowTokens(usedTokens) : null;
  const maxLabel = maxTokens !== null ? formatContextWindowTokens(maxTokens) : null;
  const pillText =
    usedLabel !== null && maxLabel !== null
      ? `${usedLabel} / ${maxLabel}`
      : (usedLabel ?? maxLabel ?? "");

  if (!pillText) return null;

  const toneClassName =
    roundedUsed === null
      ? "text-muted-foreground"
      : roundedUsed >= 90
        ? "text-error"
        : roundedUsed >= 80
          ? "text-warning"
          : "text-muted-foreground";

  const barFillClassName =
    roundedUsed === null
      ? "bg-foreground/30"
      : roundedUsed >= 90
        ? "bg-error"
        : roundedUsed >= 80
          ? "bg-warning"
          : "bg-foreground/60";

  const tickPercent =
    maxTokens !== null &&
    autoCompactThreshold !== null &&
    autoCompactThreshold > 0 &&
    autoCompactThreshold < maxTokens
      ? (autoCompactThreshold / maxTokens) * 100
      : null;

  return (
    <Popover>
      <PopoverTrigger
        render={
          <ComposerControl
            size="xs"
            data-testid="composer-context-pill"
            aria-label={
              roundedUsed !== null
                ? gt`Context window: ${{ used: roundedUsed }}% used`
                : gt`Context window: ${{ value: pillText }}`
            }
            className={cn(
              "tabular-nums data-popup-open:bg-accent data-popup-open:text-foreground",
              toneClassName,
            )}
          />
        }
      >
        <GaugeIcon aria-hidden="true" className="size-3.5 shrink-0 opacity-75" />
        <span className="hidden @[480px]/composer-footer:inline">{pillText}</span>
        <span className="@[480px]/composer-footer:hidden">
          {roundedUsed !== null ? `${roundedUsed}%` : (usedLabel ?? maxLabel)}
        </span>
      </PopoverTrigger>
      <PopoverPopup side="top" align="start" width="sm" padding="compact">
        <div className="flex flex-col gap-2.5 text-xs tabular-nums">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-foreground">{gt`Context window`}</span>
            {roundedUsed !== null ? (
              <span className={cn("font-medium", toneClassName)}>{roundedUsed}%</span>
            ) : null}
          </div>

          {roundedUsed !== null ? (
            <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className={cn(
                  "h-full rounded-full transition-[width] duration-200",
                  barFillClassName,
                )}
                style={{ width: `${roundedUsed}%` }}
              />
              {tickPercent !== null ? (
                <div
                  aria-hidden="true"
                  className="absolute inset-y-0 w-0.5 bg-foreground/50"
                  style={{ left: `${tickPercent}%` }}
                />
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-col gap-1 text-muted-foreground">
            {usedTokens !== null ? (
              <div className="flex items-center justify-between gap-3">
                <span>{gt`Used`}</span>
                <span className="text-foreground">
                  {gt`${{ count: usedTokens.toLocaleString(locale) }} tokens`}
                </span>
              </div>
            ) : null}
            {maxTokens !== null ? (
              <div className="flex items-center justify-between gap-3">
                <span>{gt`Context limit`}</span>
                <span className="text-foreground">
                  {gt`${{ count: maxTokens.toLocaleString(locale) }} tokens`}
                </span>
              </div>
            ) : null}
            {remainingTokens !== null ? (
              <div className="flex items-center justify-between gap-3">
                <span>{gt`Remaining`}</span>
                <span className="text-foreground">
                  {gt`${{ count: remainingTokens.toLocaleString(locale) }} tokens`}
                </span>
              </div>
            ) : null}
            {autoCompactThreshold !== null && autoCompactThreshold > 0 ? (
              <div className="pt-1 text-2xs text-muted-foreground/90">
                {formatContextWindowCompactionMessage(autoCompactThreshold, m)}
              </div>
            ) : null}
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  );
}
