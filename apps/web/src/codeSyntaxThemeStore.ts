import type { ThemeSyntax } from "@t3tools/shared/themePalettes";
import { msg } from "gt-react";
import { create } from "zustand";

import { m } from "./i18n/messages";
import { notifyThemeSyntaxListeners, type ThemeAppearance } from "./themePalette";
import { parseThemeImport } from "./vscodeThemeImport";

const STORAGE_KEY = "t3code.codeSyntaxTheme";
const MAX_IMPORTED_PRESETS = 24;
export const MAX_CODE_SYNTAX_IMPORT_BYTES = 256 * 1024;

export type BuiltInCodeSyntaxPresetId =
  | "default"
  | "cursor"
  | "github"
  | "one-dark"
  | "tokyo-night"
  | "catppuccin";

export interface BuiltInCodeSyntaxPreset {
  readonly id: BuiltInCodeSyntaxPresetId;
  readonly label: string;
  readonly syntax?: Readonly<Record<ThemeAppearance, ThemeSyntax>>;
}

export interface ImportedCodeSyntaxPreset {
  readonly id: string;
  readonly label: string;
  readonly syntax: Partial<Record<ThemeAppearance, ThemeSyntax>>;
}

export type CustomizableSyntaxToken =
  | "foreground"
  | "title"
  | "text.literal"
  | "keyword"
  | "string"
  | "comment"
  | "function"
  | "type"
  | "number"
  | "property";

export const CUSTOMIZABLE_SYNTAX_TOKENS: ReadonlyArray<CustomizableSyntaxToken> = [
  "foreground",
  "title",
  "text.literal",
  "keyword",
  "string",
  "comment",
  "function",
  "type",
  "number",
  "property",
];

type SyntaxPaletteInput = Readonly<{
  foreground: string;
  comment: string;
  string: string;
  stringEscape: string;
  stringRegex: string;
  number: string;
  boolean: string;
  constant: string;
  keyword: string;
  keywordDeclaration?: string;
  keywordImport?: string;
  operator: string;
  function: string;
  type: string;
  variable: string;
  variableParameter: string;
  variableSpecial: string;
  property: string;
  punctuation: string;
  tag: string;
  attribute: string;
  namespace: string;
  title: string;
  emphasis: string;
  emphasisStrong: string;
  linkUri: string;
  textLiteral: string;
  diffPlus: string;
  diffMinus: string;
}>;

function buildSyntax(palette: SyntaxPaletteInput): ThemeSyntax {
  return {
    foreground: { color: palette.foreground },
    comment: { color: palette.comment, font_style: "italic" },
    string: { color: palette.string },
    "string.escape": { color: palette.stringEscape },
    "string.regex": { color: palette.stringRegex },
    number: { color: palette.number },
    boolean: { color: palette.boolean },
    constant: { color: palette.constant },
    keyword: { color: palette.keyword },
    "keyword.declaration": { color: palette.keywordDeclaration ?? palette.keyword },
    "keyword.import": { color: palette.keywordImport ?? palette.keyword },
    operator: { color: palette.operator },
    function: { color: palette.function },
    type: { color: palette.type },
    variable: { color: palette.variable },
    "variable.parameter": { color: palette.variableParameter },
    "variable.special": { color: palette.variableSpecial },
    property: { color: palette.property },
    punctuation: { color: palette.punctuation },
    tag: { color: palette.tag },
    attribute: { color: palette.attribute },
    namespace: { color: palette.namespace },
    title: { color: palette.title, font_weight: 700 },
    emphasis: { color: palette.emphasis, font_style: "italic" },
    "emphasis.strong": { color: palette.emphasisStrong, font_weight: 700 },
    link_uri: { color: palette.linkUri },
    "text.literal": { color: palette.textLiteral },
    "diff.plus": { color: palette.diffPlus },
    "diff.minus": { color: palette.diffMinus },
  };
}

export const BUILTIN_CODE_SYNTAX_PRESETS: ReadonlyArray<BuiltInCodeSyntaxPreset> = [
  {
    id: "default",
    label: msg("Default"),
  },
  {
    id: "cursor",
    label: msg("Cursor"),
    syntax: {
      dark: buildSyntax({
        foreground: "#d6d6dd",
        comment: "#7a828e",
        string: "#e394dc",
        stringEscape: "#ebc88d",
        stringRegex: "#83d6c5",
        number: "#ebc88d",
        boolean: "#82d2ce",
        constant: "#ebc88d",
        keyword: "#83d6c5",
        keywordDeclaration: "#83d6c5",
        keywordImport: "#83d6c5",
        operator: "#a9b1bd",
        function: "#efb080",
        type: "#87c3ff",
        variable: "#d6d6dd",
        variableParameter: "#d6d6dd",
        variableSpecial: "#c180ff",
        property: "#aa9bf5",
        punctuation: "#98a0ad",
        tag: "#87c3ff",
        attribute: "#aaa0fa",
        namespace: "#87c3ff",
        title: "#87c3ff",
        emphasis: "#e394dc",
        emphasisStrong: "#efb080",
        linkUri: "#82d2ce",
        textLiteral: "#94c1fa",
        diffPlus: "#7cc89c",
        diffMinus: "#e58888",
      }),
      light: buildSyntax({
        foreground: "#24292f",
        comment: "#636c76",
        string: "#9a348e",
        stringEscape: "#95501c",
        stringRegex: "#17695b",
        number: "#95501c",
        boolean: "#17695b",
        constant: "#95501c",
        keyword: "#17695b",
        operator: "#4d5562",
        function: "#9a5018",
        type: "#0f5cc0",
        variable: "#24292f",
        variableParameter: "#24292f",
        variableSpecial: "#6f42c1",
        property: "#5b48b8",
        punctuation: "#57606a",
        tag: "#0f5cc0",
        attribute: "#5b48b8",
        namespace: "#0f5cc0",
        title: "#0f5cc0",
        emphasis: "#9a348e",
        emphasisStrong: "#9a5018",
        linkUri: "#17695b",
        textLiteral: "#0f5cc0",
        diffPlus: "#1a7f37",
        diffMinus: "#cf222e",
      }),
    },
  },
  {
    id: "github",
    label: msg("GitHub"),
    syntax: {
      dark: buildSyntax({
        foreground: "#c9d1d9",
        comment: "#8b949e",
        string: "#a5d6ff",
        stringEscape: "#79c0ff",
        stringRegex: "#7ee787",
        number: "#79c0ff",
        boolean: "#79c0ff",
        constant: "#79c0ff",
        keyword: "#ff7b72",
        operator: "#c9d1d9",
        function: "#d2a8ff",
        type: "#ffa657",
        variable: "#c9d1d9",
        variableParameter: "#ffa657",
        variableSpecial: "#79c0ff",
        property: "#79c0ff",
        punctuation: "#8b949e",
        tag: "#7ee787",
        attribute: "#79c0ff",
        namespace: "#ffa657",
        title: "#79c0ff",
        emphasis: "#c9d1d9",
        emphasisStrong: "#e6edf3",
        linkUri: "#a5d6ff",
        textLiteral: "#a5d6ff",
        diffPlus: "#7ee787",
        diffMinus: "#ffa198",
      }),
      light: buildSyntax({
        foreground: "#1f2328",
        comment: "#59636e",
        string: "#0a3069",
        stringEscape: "#0550ae",
        stringRegex: "#116329",
        number: "#0550ae",
        boolean: "#0550ae",
        constant: "#0550ae",
        keyword: "#cf222e",
        operator: "#1f2328",
        function: "#8250df",
        type: "#953800",
        variable: "#1f2328",
        variableParameter: "#953800",
        variableSpecial: "#0550ae",
        property: "#0550ae",
        punctuation: "#59636e",
        tag: "#116329",
        attribute: "#0550ae",
        namespace: "#953800",
        title: "#0550ae",
        emphasis: "#1f2328",
        emphasisStrong: "#1f2328",
        linkUri: "#0a3069",
        textLiteral: "#0550ae",
        diffPlus: "#116329",
        diffMinus: "#a40e26",
      }),
    },
  },
  {
    id: "one-dark",
    label: msg("One Dark Pro"),
    syntax: {
      dark: buildSyntax({
        foreground: "#abb2bf",
        comment: "#7f848e",
        string: "#98c379",
        stringEscape: "#56b6c2",
        stringRegex: "#56b6c2",
        number: "#d19a66",
        boolean: "#d19a66",
        constant: "#d19a66",
        keyword: "#c678dd",
        operator: "#56b6c2",
        function: "#61afef",
        type: "#e5c07b",
        variable: "#abb2bf",
        variableParameter: "#d19a66",
        variableSpecial: "#e06c75",
        property: "#e06c75",
        punctuation: "#8f97a6",
        tag: "#e06c75",
        attribute: "#d19a66",
        namespace: "#e5c07b",
        title: "#61afef",
        emphasis: "#c678dd",
        emphasisStrong: "#d19a66",
        linkUri: "#56b6c2",
        textLiteral: "#98c379",
        diffPlus: "#98c379",
        diffMinus: "#e06c75",
      }),
      light: buildSyntax({
        foreground: "#383a42",
        comment: "#696c77",
        string: "#3d7a36",
        stringEscape: "#01708a",
        stringRegex: "#01708a",
        number: "#986801",
        boolean: "#986801",
        constant: "#986801",
        keyword: "#9b26a4",
        operator: "#01708a",
        function: "#2f64c8",
        type: "#a16207",
        variable: "#383a42",
        variableParameter: "#986801",
        variableSpecial: "#c43831",
        property: "#c43831",
        punctuation: "#5c606d",
        tag: "#c43831",
        attribute: "#986801",
        namespace: "#a16207",
        title: "#2f64c8",
        emphasis: "#9b26a4",
        emphasisStrong: "#986801",
        linkUri: "#01708a",
        textLiteral: "#3d7a36",
        diffPlus: "#3d7a36",
        diffMinus: "#c43831",
      }),
    },
  },
  {
    id: "tokyo-night",
    label: msg("Tokyo Night"),
    syntax: {
      dark: buildSyntax({
        foreground: "#c0caf5",
        comment: "#737aa2",
        string: "#9ece6a",
        stringEscape: "#89ddff",
        stringRegex: "#b4f9f8",
        number: "#ff9e64",
        boolean: "#ff9e64",
        constant: "#ff9e64",
        keyword: "#bb9af7",
        operator: "#89ddff",
        function: "#7aa2f7",
        type: "#2ac3de",
        variable: "#c0caf5",
        variableParameter: "#e0af68",
        variableSpecial: "#f7768e",
        property: "#73daca",
        punctuation: "#89ddff",
        tag: "#f7768e",
        attribute: "#bb9af7",
        namespace: "#7dcfff",
        title: "#7aa2f7",
        emphasis: "#bb9af7",
        emphasisStrong: "#e0af68",
        linkUri: "#73daca",
        textLiteral: "#7dcfff",
        diffPlus: "#9ece6a",
        diffMinus: "#f7768e",
      }),
      light: buildSyntax({
        foreground: "#343b58",
        comment: "#616885",
        string: "#485e30",
        stringEscape: "#006a83",
        stringRegex: "#006a83",
        number: "#965027",
        boolean: "#965027",
        constant: "#965027",
        keyword: "#7847bd",
        operator: "#006a83",
        function: "#2e5cb8",
        type: "#006a83",
        variable: "#343b58",
        variableParameter: "#8c6c3e",
        variableSpecial: "#b42e48",
        property: "#2b6e65",
        punctuation: "#4c5472",
        tag: "#b42e48",
        attribute: "#7847bd",
        namespace: "#166775",
        title: "#2e5cb8",
        emphasis: "#7847bd",
        emphasisStrong: "#8c6c3e",
        linkUri: "#2b6e65",
        textLiteral: "#166775",
        diffPlus: "#485e30",
        diffMinus: "#b42e48",
      }),
    },
  },
  {
    id: "catppuccin",
    label: msg("Catppuccin"),
    syntax: {
      dark: buildSyntax({
        foreground: "#cdd6f4",
        comment: "#7f849c",
        string: "#a6e3a1",
        stringEscape: "#f5c2e7",
        stringRegex: "#94e2d5",
        number: "#fab387",
        boolean: "#fab387",
        constant: "#fab387",
        keyword: "#cba6f7",
        operator: "#89dceb",
        function: "#89b4fa",
        type: "#f9e2af",
        variable: "#cdd6f4",
        variableParameter: "#eba0ac",
        variableSpecial: "#f38ba8",
        property: "#b4befe",
        punctuation: "#9399b2",
        tag: "#89b4fa",
        attribute: "#f9e2af",
        namespace: "#f9e2af",
        title: "#89b4fa",
        emphasis: "#f5c2e7",
        emphasisStrong: "#fab387",
        linkUri: "#94e2d5",
        textLiteral: "#94e2d5",
        diffPlus: "#a6e3a1",
        diffMinus: "#f38ba8",
      }),
      light: buildSyntax({
        foreground: "#4c4f69",
        comment: "#6c6f85",
        string: "#327a27",
        stringEscape: "#b63c8b",
        stringRegex: "#157a7e",
        number: "#b9500a",
        boolean: "#b9500a",
        constant: "#b9500a",
        keyword: "#7b35d6",
        operator: "#047692",
        function: "#1e5cd6",
        type: "#9f6609",
        variable: "#4c4f69",
        variableParameter: "#b5364c",
        variableSpecial: "#b91c40",
        property: "#4b5bd6",
        punctuation: "#5c5f77",
        tag: "#1e5cd6",
        attribute: "#9f6609",
        namespace: "#9f6609",
        title: "#1e5cd6",
        emphasis: "#b63c8b",
        emphasisStrong: "#b9500a",
        linkUri: "#157a7e",
        textLiteral: "#157a7e",
        diffPlus: "#327a27",
        diffMinus: "#b91c40",
      }),
    },
  },
];

const BUILTIN_PRESETS_BY_ID = new Map<string, BuiltInCodeSyntaxPreset>(
  BUILTIN_CODE_SYNTAX_PRESETS.map((preset) => [preset.id, preset]),
);

type CustomOverridesByAppearance = Readonly<
  Record<ThemeAppearance, Readonly<Record<string, string>>>
>;

interface PersistedCodeSyntaxState {
  readonly presetId: string;
  readonly importedPresets: ReadonlyArray<ImportedCodeSyntaxPreset>;
  readonly customOverrides: CustomOverridesByAppearance;
}

const EMPTY_OVERRIDES: CustomOverridesByAppearance = {
  light: {},
  dark: {},
};

const DEFAULT_PERSISTED_STATE: PersistedCodeSyntaxState = {
  presetId: "default",
  importedPresets: [],
  customOverrides: EMPTY_OVERRIDES,
};

export function normalizeHexColor(value: string): string | null {
  const trimmed = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    const [, r, g, b] = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(trimmed)!;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return null;
}

function sanitizeThemeSyntax(value: unknown): ThemeSyntax | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const result: Record<string, ThemeSyntax[string]> = {};
  for (const [token, rawStyle] of Object.entries(value as Record<string, unknown>)) {
    if (!token || !rawStyle || typeof rawStyle !== "object" || Array.isArray(rawStyle)) continue;
    const style = rawStyle as Record<string, unknown>;
    const color = typeof style.color === "string" ? normalizeHexColor(style.color) : null;
    const fontStyle =
      style.font_style === "italic" || style.font_style === "normal" ? style.font_style : undefined;
    const fontWeight =
      style.font_weight === 400 || style.font_weight === 700 ? style.font_weight : undefined;
    const next: ThemeSyntax[string] = {
      ...(color ? { color } : {}),
      ...(fontStyle ? { font_style: fontStyle } : {}),
      ...(fontWeight ? { font_weight: fontWeight } : {}),
    };
    if (Object.keys(next).length > 0) result[token] = next;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function sanitizeImportedPresets(value: unknown): ReadonlyArray<ImportedCodeSyntaxPreset> {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const presets: ImportedCodeSyntaxPreset[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    const id = typeof record.id === "string" ? record.id.trim() : "";
    const label = typeof record.label === "string" ? record.label.trim() : "";
    if (!id.startsWith("imported:") || !label || seen.has(id)) continue;
    const rawSyntax =
      record.syntax && typeof record.syntax === "object" && !Array.isArray(record.syntax)
        ? (record.syntax as Record<string, unknown>)
        : null;
    if (!rawSyntax) continue;
    const light = sanitizeThemeSyntax(rawSyntax.light);
    const dark = sanitizeThemeSyntax(rawSyntax.dark);
    if (!light && !dark) continue;
    seen.add(id);
    presets.push({
      id,
      label,
      syntax: {
        ...(light ? { light } : {}),
        ...(dark ? { dark } : {}),
      },
    });
    if (presets.length >= MAX_IMPORTED_PRESETS) break;
  }
  return presets;
}

function sanitizeOverridesForMode(value: unknown): Readonly<Record<string, string>> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const allowed = new Set<string>(CUSTOMIZABLE_SYNTAX_TOKENS);
  const result: Record<string, string> = {};
  for (const [token, rawColor] of Object.entries(value as Record<string, unknown>)) {
    if (!allowed.has(token) || typeof rawColor !== "string") continue;
    const color = normalizeHexColor(rawColor);
    if (color) result[token] = color;
  }
  return result;
}

function readStorage(): PersistedCodeSyntaxState {
  if (typeof window === "undefined") return DEFAULT_PERSISTED_STATE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PERSISTED_STATE;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return DEFAULT_PERSISTED_STATE;
    }
    const record = parsed as Record<string, unknown>;
    const importedPresets = sanitizeImportedPresets(record.importedPresets);
    const rawPresetId = typeof record.presetId === "string" ? record.presetId : "default";
    const presetExists =
      BUILTIN_PRESETS_BY_ID.has(rawPresetId) ||
      importedPresets.some((preset) => preset.id === rawPresetId);
    const presetId = presetExists ? rawPresetId : "default";
    const rawOverrides =
      record.customOverrides &&
      typeof record.customOverrides === "object" &&
      !Array.isArray(record.customOverrides)
        ? (record.customOverrides as Record<string, unknown>)
        : {};
    const customOverrides: CustomOverridesByAppearance = {
      light: sanitizeOverridesForMode(rawOverrides.light),
      dark: sanitizeOverridesForMode(rawOverrides.dark),
    };
    return { presetId, importedPresets, customOverrides };
  } catch {
    return DEFAULT_PERSISTED_STATE;
  }
}

function writeStorage(state: PersistedCodeSyntaxState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

function toPersistedState(state: PersistedCodeSyntaxState): PersistedCodeSyntaxState {
  return {
    presetId: state.presetId,
    importedPresets: state.importedPresets,
    customOverrides: state.customOverrides,
  };
}

function slugifyPresetId(label: string): string {
  const base = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return base || "custom";
}

function makeUniqueImportedId(
  label: string,
  existing: ReadonlyArray<ImportedCodeSyntaxPreset>,
): string {
  const existingIds = new Set(existing.map((preset) => preset.id));
  const base = `imported:${slugifyPresetId(label)}`;
  if (!existingIds.has(base)) return base;
  let suffix = 2;
  while (existingIds.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

export interface ImportCodeSyntaxResult {
  readonly ok: boolean;
  readonly preset?: ImportedCodeSyntaxPreset;
  readonly error?: string;
}

export interface CodeSyntaxThemeStoreState extends PersistedCodeSyntaxState {
  setPresetId: (presetId: string) => void;
  importPresetFromSource: (source: string, fallbackName?: string) => ImportCodeSyntaxResult;
  deleteImportedPreset: (presetId: string) => void;
  setCustomTokenColor: (
    appearance: ThemeAppearance,
    token: CustomizableSyntaxToken,
    color: string,
  ) => void;
  resetCustomTokenColor: (appearance: ThemeAppearance, token: CustomizableSyntaxToken) => void;
  resetCustomColorsForAppearance: (appearance: ThemeAppearance) => void;
  resetAll: () => void;
}

const initialState = readStorage();

export const useCodeSyntaxThemeStore = create<CodeSyntaxThemeStoreState>((set, get) => ({
  ...initialState,
  setPresetId: (presetId) => {
    const state = get();
    const valid =
      BUILTIN_PRESETS_BY_ID.has(presetId) ||
      state.importedPresets.some((preset) => preset.id === presetId);
    const nextPresetId = valid ? presetId : "default";
    if (nextPresetId === state.presetId) return;
    const next = toPersistedState({ ...state, presetId: nextPresetId });
    set(next);
    writeStorage(next);
    notifyThemeSyntaxListeners();
  },
  importPresetFromSource: (source, fallbackName) => {
    if (new TextEncoder().encode(source).byteLength > MAX_CODE_SYNTAX_IMPORT_BYTES) {
      return { ok: false, error: m(msg("File exceeds the 256 KB theme size limit.")) };
    }
    let parsed: ReturnType<typeof parseThemeImport>;
    try {
      parsed = parseThemeImport(source);
    } catch (cause) {
      return {
        ok: false,
        error: cause instanceof Error ? cause.message : m(msg("Could not parse theme file.")),
      };
    }
    const light = sanitizeThemeSyntax(parsed.syntax?.light);
    const dark = sanitizeThemeSyntax(parsed.syntax?.dark);
    if (!light && !dark) {
      return {
        ok: false,
        error: m(msg("This theme file does not include syntax highlight colors.")),
      };
    }
    const state = get();
    const label =
      parsed.label.trim() || fallbackName?.replace(/\.jsonc?$/i, "").trim() || m(msg("Imported"));
    const id = makeUniqueImportedId(label, state.importedPresets);
    const preset: ImportedCodeSyntaxPreset = {
      id,
      label,
      syntax: {
        ...(light ? { light } : {}),
        ...(dark ? { dark } : {}),
      },
    };
    const importedPresets = [preset, ...state.importedPresets].slice(0, MAX_IMPORTED_PRESETS);
    const next = toPersistedState({
      ...state,
      presetId: preset.id,
      importedPresets,
    });
    set(next);
    writeStorage(next);
    notifyThemeSyntaxListeners();
    return { ok: true, preset };
  },
  deleteImportedPreset: (presetId) => {
    const state = get();
    const importedPresets = state.importedPresets.filter((preset) => preset.id !== presetId);
    if (importedPresets.length === state.importedPresets.length) return;
    const next = toPersistedState({
      ...state,
      presetId: state.presetId === presetId ? "default" : state.presetId,
      importedPresets,
    });
    set(next);
    writeStorage(next);
    notifyThemeSyntaxListeners();
  },
  setCustomTokenColor: (appearance, token, color) => {
    const normalized = normalizeHexColor(color);
    if (!normalized) return;
    const state = get();
    if (state.customOverrides[appearance][token] === normalized) return;
    const next = toPersistedState({
      ...state,
      customOverrides: {
        ...state.customOverrides,
        [appearance]: {
          ...state.customOverrides[appearance],
          [token]: normalized,
        },
      },
    });
    set(next);
    writeStorage(next);
    notifyThemeSyntaxListeners();
  },
  resetCustomTokenColor: (appearance, token) => {
    const state = get();
    if (!(token in state.customOverrides[appearance])) return;
    const { [token]: _removed, ...rest } = state.customOverrides[appearance];
    const next = toPersistedState({
      ...state,
      customOverrides: {
        ...state.customOverrides,
        [appearance]: rest,
      },
    });
    set(next);
    writeStorage(next);
    notifyThemeSyntaxListeners();
  },
  resetCustomColorsForAppearance: (appearance) => {
    const state = get();
    if (Object.keys(state.customOverrides[appearance]).length === 0) return;
    const next = toPersistedState({
      ...state,
      customOverrides: {
        ...state.customOverrides,
        [appearance]: {},
      },
    });
    set(next);
    writeStorage(next);
    notifyThemeSyntaxListeners();
  },
  resetAll: () => {
    const state = get();
    const hasCustom =
      state.presetId !== "default" ||
      Object.keys(state.customOverrides.light).length > 0 ||
      Object.keys(state.customOverrides.dark).length > 0;
    if (!hasCustom) return;
    const next = toPersistedState({
      ...state,
      presetId: "default",
      customOverrides: EMPTY_OVERRIDES,
    });
    set(next);
    writeStorage(next);
    notifyThemeSyntaxListeners();
  },
}));

export function getPresetBaseSyntax(
  state: Pick<PersistedCodeSyntaxState, "presetId" | "importedPresets">,
  appearance: ThemeAppearance,
): ThemeSyntax | undefined {
  const builtin = BUILTIN_PRESETS_BY_ID.get(state.presetId);
  if (builtin) return builtin.syntax?.[appearance];
  const imported = state.importedPresets.find((preset) => preset.id === state.presetId);
  return imported?.syntax[appearance];
}

export function isImportedPresetMissingAppearance(
  state: Pick<PersistedCodeSyntaxState, "presetId" | "importedPresets">,
  appearance: ThemeAppearance,
): boolean {
  const imported = state.importedPresets.find((preset) => preset.id === state.presetId);
  if (!imported) return false;
  return imported.syntax[appearance] === undefined;
}

export interface EffectiveCodeSyntax {
  readonly syntax: ThemeSyntax;
  readonly mode: "replace" | "merge";
}

function applyOverridesToSyntax(
  base: ThemeSyntax | undefined,
  overrides: Readonly<Record<string, string>>,
): ThemeSyntax {
  const merged: Record<string, ThemeSyntax[string]> = base ? { ...base } : {};
  for (const [token, color] of Object.entries(overrides)) {
    merged[token] = {
      ...merged[token],
      color,
    };
  }
  return merged;
}

// Memoized by store state reference so `resolveDiffThemeName`'s WeakMap hits in O(1).
let cachedStoreState: CodeSyntaxThemeStoreState | undefined;
let cachedEffective: Partial<Record<ThemeAppearance, EffectiveCodeSyntax | undefined>> = {};

export function getEffectiveCodeSyntax(
  appearance: ThemeAppearance,
): EffectiveCodeSyntax | undefined {
  const state = useCodeSyntaxThemeStore.getState();
  if (state !== cachedStoreState) {
    cachedStoreState = state;
    cachedEffective = {};
  }
  if (appearance in cachedEffective) {
    return cachedEffective[appearance];
  }
  const presetSyntax = getPresetBaseSyntax(state, appearance);
  const overrides = state.customOverrides[appearance];
  const hasOverrides = Object.keys(overrides).length > 0;

  let result: EffectiveCodeSyntax | undefined;
  if (presetSyntax) {
    result = {
      mode: "replace",
      syntax: hasOverrides ? applyOverridesToSyntax(presetSyntax, overrides) : presetSyntax,
    };
  } else if (hasOverrides) {
    result = {
      mode: "merge",
      syntax: applyOverridesToSyntax(undefined, overrides),
    };
  } else {
    result = undefined;
  }

  cachedEffective[appearance] = result;
  return result;
}
