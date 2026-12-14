import { getResolvedOrResolveTheme } from "@pierre/diffs";
import { preloadPatchFile } from "@pierre/diffs/ssr";
import { msg, useGT, useMessages, type Msg } from "gt-react";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  RotateCcwIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react";
import { type ChangeEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";

import {
  BUILTIN_CODE_SYNTAX_PRESETS,
  CUSTOMIZABLE_SYNTAX_TOKENS,
  getPresetBaseSyntax,
  isImportedPresetMissingAppearance,
  MAX_CODE_SYNTAX_IMPORT_BYTES,
  useCodeSyntaxThemeStore,
  type CustomizableSyntaxToken,
} from "../../codeSyntaxThemeStore";
import { useRenderedAppearance } from "../../hooks/useTheme";
import { DIFF_THEME_NAMES, useDiffThemeName } from "../../lib/diffRendering";
import { formatBytes } from "../../lib/formatBytes";
import { PREFERRED_HIGHLIGHTER } from "../../lib/syntaxHighlighting";
import {
  getAppliedThemeSyntax,
  subscribeToThemeSyntax,
  type ThemeAppearance,
} from "../../themePalette";
import { Alert } from "../ui/alert";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Skeleton } from "../ui/skeleton";
import { SettingResetButton, SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { ThemeColorPicker } from "./ThemeColorPicker";

const SYNTAX_TOKEN_LABELS: Record<CustomizableSyntaxToken, string | Msg> = {
  foreground: msg("Code text"),
  title: msg("Markdown headings"),
  "text.literal": msg("Inline code"),
  keyword: msg("Keywords"),
  string: msg("Strings"),
  comment: msg("Comments"),
  function: msg("Functions"),
  type: msg("Types"),
  number: msg("Numbers"),
  property: msg("Properties"),
};

const SYNTAX_PREVIEW_PATCH = [
  "diff --git a/README.md b/README.md",
  "--- a/README.md",
  "+++ b/README.md",
  "@@ -1,3 +1,4 @@",
  " # Code Syntax Preview",
  " ",
  "-Use `pierre-dark` for source code.",
  "+Use `Cursor` or `GitHub` syntax colors for **comfortable** reading.",
  "+// 中文源码预览：默认回退黑体/雅黑",
  "diff --git a/src/theme.ts b/src/theme.ts",
  "--- a/src/theme.ts",
  "+++ b/src/theme.ts",
  "@@ -1,4 +1,5 @@",
  " export function formatTheme(name: string, count = 42): string {",
  "   // Eye-friendly syntax colors",
  "-  return name.toUpperCase();",
  "+  return `${name} (${count})`;",
  " }",
  "",
].join("\n");

const SYNTAX_PREVIEW_THEME_BRIDGE = `
  :host {
    color: var(--code-foreground);
    background-color: var(--code-background);
    --diffs-fg: var(--code-foreground);
    --diffs-bg: var(--code-background);
    --diffs-light-bg: var(--code-background);
    --diffs-dark-bg: var(--code-background);
  }
  [data-diffs-header] {
    background-color: var(--code-background);
    color: var(--code-foreground);
  }
`;

function StaticPreviewHtml({ html }: { html: string }) {
  const attachHtml = (host: HTMLDivElement | null) => {
    if (host === null) return;
    const shadow = host.shadowRoot ?? host.attachShadow({ mode: "open" });
    shadow.innerHTML = html;
    const bridge = document.createElement("style");
    bridge.textContent = SYNTAX_PREVIEW_THEME_BRIDGE;
    shadow.append(bridge);
  };
  return <div ref={attachHtml} />;
}

function CodeSyntaxLivePreview({ appearance }: { appearance: ThemeAppearance }) {
  const diffThemeName = useDiffThemeName(appearance);
  const [htmlByFile, setHtmlByFile] = useState<readonly string[] | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- renders async syntax-highlighted preview HTML without keeping temporary custom themes alive in a global atom family
  useEffect(() => {
    let cancelled = false;
    void preloadPatchFile({
      patch: SYNTAX_PREVIEW_PATCH,
      options: {
        diffStyle: "unified",
        theme: diffThemeName,
        preferredHighlighter: PREFERRED_HIGHLIGHTER,
      },
    })
      .then((results) => {
        if (!cancelled) {
          setHtmlByFile(results.map((result) => result.prerenderedHTML));
        }
      })
      .catch(() => {
        // Keep previous preview visible on transient errors.
      });
    return () => {
      cancelled = true;
    };
  }, [diffThemeName]);

  if (htmlByFile === null) {
    return <Skeleton shape="card" className="h-36" />;
  }
  return (
    <div className="space-y-2 overflow-hidden rounded-lg border border-border/70">
      {htmlByFile.map((html) => (
        <StaticPreviewHtml key={html} html={html} />
      ))}
    </div>
  );
}

function SyntaxTokenColorRow({
  label,
  value,
  isOverridden,
  onChange,
  onReset,
}: {
  label: string;
  value: string;
  isOverridden: boolean;
  onChange: (color: string) => void;
  onReset: () => void;
}) {
  const gt = useGT();

  return (
    <div className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-background/60 px-2.5 py-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <ThemeColorPicker label={label} value={value} onChange={onChange} />
        <div className="min-w-0">
          <div className="truncate text-xs font-medium text-foreground">{label}</div>
          <div className="font-mono text-2xs text-muted-foreground">{value}</div>
        </div>
      </div>
      {isOverridden ? (
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={gt`Reset ${{ label }} color`}
          title={gt`Reset ${{ label }} color`}
          onClick={onReset}
        >
          <RotateCcwIcon className="size-3.5" />
        </Button>
      ) : null}
    </div>
  );
}

export function CodeSyntaxThemeSection() {
  const gt = useGT();
  const m = useMessages();
  const searchableSetting = useSearchableSetting();
  const resolvedTheme = useRenderedAppearance();
  const appliedThemeSyntax = useSyncExternalStore(subscribeToThemeSyntax, () =>
    getAppliedThemeSyntax(resolvedTheme),
  );

  const presetId = useCodeSyntaxThemeStore((state) => state.presetId);
  const importedPresets = useCodeSyntaxThemeStore((state) => state.importedPresets);
  const customOverrides = useCodeSyntaxThemeStore((state) => state.customOverrides);
  const setPresetId = useCodeSyntaxThemeStore((state) => state.setPresetId);
  const importPresetFromSource = useCodeSyntaxThemeStore((state) => state.importPresetFromSource);
  const deleteImportedPreset = useCodeSyntaxThemeStore((state) => state.deleteImportedPreset);
  const setCustomTokenColor = useCodeSyntaxThemeStore((state) => state.setCustomTokenColor);
  const resetCustomTokenColor = useCodeSyntaxThemeStore((state) => state.resetCustomTokenColor);
  const resetCustomColorsForAppearance = useCodeSyntaxThemeStore(
    (state) => state.resetCustomColorsForAppearance,
  );
  const resetAll = useCodeSyntaxThemeStore((state) => state.resetAll);

  const [isCustomizeOpen, setIsCustomizeOpen] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [baseFallbackColors, setBaseFallbackColors] = useState<Readonly<Record<string, string>>>(
    {},
  );
  const [draftColors, setDraftColors] = useState<Readonly<Record<string, string>>>({});
  const pendingTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const pendingValuesRef = useRef<
    Map<string, { appearance: ThemeAppearance; token: CustomizableSyntaxToken; color: string }>
  >(new Map());
  const fileInputRef = useRef<HTMLInputElement>(null);

  const cancelPendingDrafts = () => {
    for (const timer of pendingTimersRef.current.values()) clearTimeout(timer);
    pendingTimersRef.current.clear();
    pendingValuesRef.current.clear();
    setDraftColors({});
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- flushes any pending debounced syntax color edits when the settings panel unmounts
  useEffect(() => {
    const timers = pendingTimersRef.current;
    const values = pendingValuesRef.current;
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      for (const entry of values.values()) {
        setCustomTokenColor(entry.appearance, entry.token, entry.color);
      }
      values.clear();
    };
  }, [setCustomTokenColor]);

  const scheduleTokenColorChange = (
    appearance: ThemeAppearance,
    token: CustomizableSyntaxToken,
    color: string,
  ) => {
    const key = `${appearance}:${token}`;
    setDraftColors((prev) => ({ ...prev, [key]: color }));
    pendingValuesRef.current.set(key, { appearance, token, color });
    const existing = pendingTimersRef.current.get(key);
    if (existing !== undefined) clearTimeout(existing);
    const timer = setTimeout(() => {
      pendingTimersRef.current.delete(key);
      const pending = pendingValuesRef.current.get(key);
      pendingValuesRef.current.delete(key);
      if (pending) {
        setCustomTokenColor(pending.appearance, pending.token, pending.color);
      }
      setDraftColors((prev) => {
        if (!(key in prev)) return prev;
        const { [key]: _removed, ...rest } = prev;
        return rest;
      });
    }, 150);
    pendingTimersRef.current.set(key, timer);
  };

  const handleResetSingleToken = (appearance: ThemeAppearance, token: CustomizableSyntaxToken) => {
    const key = `${appearance}:${token}`;
    const existing = pendingTimersRef.current.get(key);
    if (existing !== undefined) {
      clearTimeout(existing);
      pendingTimersRef.current.delete(key);
    }
    pendingValuesRef.current.delete(key);
    setDraftColors((prev) => {
      if (!(key in prev)) return prev;
      const { [key]: _removed, ...rest } = prev;
      return rest;
    });
    resetCustomTokenColor(appearance, token);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads Pierre's resolved syntax palette on demand when the customize panel is opened
  useEffect(() => {
    if (!isCustomizeOpen) return;
    let cancelled = false;
    void Promise.resolve(getResolvedOrResolveTheme(DIFF_THEME_NAMES[resolvedTheme], "highlights"))
      .then((theme) => {
        if (cancelled || !theme.zed) return;
        const colors: Record<string, string> = {};
        const editorFg = theme.zed.style["editor.foreground"];
        if (typeof editorFg === "string") colors.foreground = editorFg;
        for (const [token, style] of Object.entries(theme.zed.style.syntax ?? {})) {
          if (typeof style === "string") {
            colors[token] = style;
          } else if (style && typeof style.color === "string") {
            colors[token] = style.color;
          }
        }
        setBaseFallbackColors(colors);
      })
      .catch(() => {
        // Fallback hexes below handle any load error.
      });
    return () => {
      cancelled = true;
    };
  }, [isCustomizeOpen, resolvedTheme]);

  const activeImportedPreset = importedPresets.find((preset) => preset.id === presetId);
  const missingCurrentAppearance = isImportedPresetMissingAppearance(
    { presetId, importedPresets },
    resolvedTheme,
  );

  const currentOverrides = customOverrides[resolvedTheme];
  const currentOverrideCount = Object.keys(currentOverrides).length;
  const hasAnyCustomization =
    presetId !== "default" ||
    Object.keys(customOverrides.light).length > 0 ||
    Object.keys(customOverrides.dark).length > 0;

  const activeBuiltinPreset = BUILTIN_CODE_SYNTAX_PRESETS.find((preset) => preset.id === presetId);
  const activePresetLabel =
    presetId === "default"
      ? gt`Default (follow theme)`
      : activeBuiltinPreset
        ? m(activeBuiltinPreset.label)
        : (activeImportedPreset?.label ?? gt`Default (follow theme)`);

  const presetBaseSyntax =
    getPresetBaseSyntax({ presetId, importedPresets }, resolvedTheme) ?? appliedThemeSyntax;

  const defaultHexFallback = resolvedTheme === "dark" ? "#d6d6dd" : "#24292f";

  const resolveDisplayedTokenColor = (token: CustomizableSyntaxToken): string => {
    const draftKey = `${resolvedTheme}:${token}`;
    return (
      draftColors[draftKey] ??
      currentOverrides[token] ??
      presetBaseSyntax?.[token]?.color ??
      baseFallbackColors[token] ??
      defaultHexFallback
    );
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (file.size > MAX_CODE_SYNTAX_IMPORT_BYTES) {
      setImportError(
        gt`That file is ${{ size: formatBytes(file.size) }}. Theme files are limited to ${{ limit: formatBytes(MAX_CODE_SYNTAX_IMPORT_BYTES) }}.`,
      );
      return;
    }
    try {
      const source = await file.text();
      const result = importPresetFromSource(source, file.name);
      if (!result.ok) {
        setImportError(result.error ?? gt`Could not import syntax colors from this file.`);
        return;
      }
      setImportError(null);
    } catch {
      setImportError(gt`Could not read the selected file.`);
    }
  };

  return (
    <div {...searchableSetting("code-syntax-theme")} className="space-y-3">
      <SettingsRow
        title={gt`Code syntax theme`}
        description={gt`Choose syntax highlight colors for code, source previews, and diffs without changing the interface theme.`}
        resetAction={
          hasAnyCustomization ? (
            <SettingResetButton
              ariaLabel={gt`Reset code syntax theme to default`}
              onClick={() => {
                cancelPendingDrafts();
                setImportError(null);
                resetAll();
              }}
            />
          ) : null
        }
        control={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={presetId}
              onValueChange={(value) => {
                if (typeof value === "string") {
                  setImportError(null);
                  setPresetId(value);
                }
              }}
            >
              <SelectTrigger className="w-44" aria-label={gt`Code syntax theme`}>
                <SelectValue>{activePresetLabel}</SelectValue>
              </SelectTrigger>
              <SelectPopup align="end">
                {BUILTIN_CODE_SYNTAX_PRESETS.map((preset) => (
                  <SelectItem key={preset.id} value={preset.id}>
                    {preset.id === "default" ? gt`Default (follow theme)` : m(preset.label)}
                  </SelectItem>
                ))}
                {importedPresets.map((preset) => (
                  <SelectItem key={preset.id} value={preset.id}>
                    {preset.label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.jsonc,application/json"
              className="hidden"
              onChange={(event) => {
                void handleImportFile(event);
              }}
            />
            <Button size="sm" variant="outline" onClick={() => fileInputRef.current?.click()}>
              <UploadIcon className="size-3.5" />
              {gt`Import`}
            </Button>
            {activeImportedPreset ? (
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={gt`Delete imported syntax theme`}
                title={gt`Delete imported syntax theme`}
                onClick={() => {
                  setImportError(null);
                  deleteImportedPreset(activeImportedPreset.id);
                }}
              >
                <Trash2Icon className="size-3.5" />
              </Button>
            ) : null}
          </div>
        }
      />

      {importError ? <Alert variant="error">{importError}</Alert> : null}

      {missingCurrentAppearance ? (
        <p className="text-xs text-muted-foreground">
          {resolvedTheme === "dark"
            ? gt`This imported preset only includes light mode syntax colors. Dark mode falls back to default.`
            : gt`This imported preset only includes dark mode syntax colors. Light mode falls back to default.`}
        </p>
      ) : null}

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            aria-expanded={isCustomizeOpen}
            onClick={() => setIsCustomizeOpen((open) => !open)}
          >
            {isCustomizeOpen ? (
              <ChevronDownIcon className="size-3.5" />
            ) : (
              <ChevronRightIcon className="size-3.5" />
            )}
            {gt`Customize colors`}
            {currentOverrideCount > 0 ? (
              <span className="rounded-full bg-muted px-1.5 py-0.5 text-3xs font-medium text-foreground">
                {currentOverrideCount}
              </span>
            ) : null}
          </button>
          {isCustomizeOpen && currentOverrideCount > 0 ? (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                cancelPendingDrafts();
                resetCustomColorsForAppearance(resolvedTheme);
              }}
            >
              <RotateCcwIcon className="size-3" />
              {resolvedTheme === "dark" ? gt`Reset dark overrides` : gt`Reset light overrides`}
            </Button>
          ) : null}
        </div>

        {isCustomizeOpen ? (
          <div className="space-y-3 rounded-lg border border-border/70 bg-muted/20 p-3">
            <p className="text-xs text-muted-foreground">
              {resolvedTheme === "dark"
                ? gt`Editing dark mode syntax colors. Changes apply immediately to source previews, diffs, and code blocks.`
                : gt`Editing light mode syntax colors. Changes apply immediately to source previews, diffs, and code blocks.`}
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {CUSTOMIZABLE_SYNTAX_TOKENS.map((token) => (
                <SyntaxTokenColorRow
                  key={`${resolvedTheme}:${token}`}
                  label={m(SYNTAX_TOKEN_LABELS[token])}
                  value={resolveDisplayedTokenColor(token)}
                  isOverridden={token in currentOverrides}
                  onChange={(color) => scheduleTokenColorChange(resolvedTheme, token, color)}
                  onReset={() => handleResetSingleToken(resolvedTheme, token)}
                />
              ))}
            </div>
          </div>
        ) : null}

        <CodeSyntaxLivePreview appearance={resolvedTheme} />
      </div>
    </div>
  );
}
