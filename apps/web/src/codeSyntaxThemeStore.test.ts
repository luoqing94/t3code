import { beforeEach, describe, expect, it } from "vite-plus/test";

import {
  BUILTIN_CODE_SYNTAX_PRESETS,
  getEffectiveCodeSyntax,
  isImportedPresetMissingAppearance,
  MAX_CODE_SYNTAX_IMPORT_BYTES,
  normalizeHexColor,
  useCodeSyntaxThemeStore,
} from "./codeSyntaxThemeStore";
import { subscribeToThemeSyntax } from "./themePalette";

const SAMPLE_VSCODE_DARK_THEME = JSON.stringify({
  name: "My Custom Cursor Theme",
  type: "dark",
  colors: {
    "editor.background": "#181818",
    "editor.foreground": "#d6d6dd",
  },
  tokenColors: [
    { scope: "comment", settings: { foreground: "#7a828e", fontStyle: "italic" } },
    { scope: "keyword", settings: { foreground: "#83d6c5" } },
    { scope: "string", settings: { foreground: "#e394dc" } },
    { scope: "markup.heading", settings: { foreground: "#87c3ff", fontStyle: "bold" } },
    { scope: "markup.inline.raw", settings: { foreground: "#94c1fa" } },
  ],
});

describe("codeSyntaxThemeStore", () => {
  beforeEach(() => {
    useCodeSyntaxThemeStore.setState({
      presetId: "default",
      importedPresets: [],
      customOverrides: { light: {}, dark: {} },
    });
  });

  it("normalizes 3-digit and 6-digit hex colors and rejects invalid values", () => {
    expect(normalizeHexColor("#ABC")).toBe("#aabbcc");
    expect(normalizeHexColor("  #83D6C5 ")).toBe("#83d6c5");
    expect(normalizeHexColor("rgb(0,0,0)")).toBeNull();
    expect(normalizeHexColor("#12345")).toBeNull();
  });

  it("returns undefined in default mode with no overrides", () => {
    expect(getEffectiveCodeSyntax("dark")).toBeUndefined();
    expect(getEffectiveCodeSyntax("light")).toBeUndefined();
  });

  it("provides complete dark and light replace palettes with stable references for built-in presets", () => {
    for (const preset of BUILTIN_CODE_SYNTAX_PRESETS) {
      if (preset.id === "default") continue;
      useCodeSyntaxThemeStore.getState().setPresetId(preset.id);
      const darkFirst = getEffectiveCodeSyntax("dark");
      const darkSecond = getEffectiveCodeSyntax("dark");
      const light = getEffectiveCodeSyntax("light");

      expect(darkFirst?.mode).toBe("replace");
      expect(darkFirst).toBe(darkSecond);
      expect(darkFirst?.syntax.title?.color).toMatch(/^#[0-9a-f]{6}$/);
      expect(darkFirst?.syntax["text.literal"]?.color).toMatch(/^#[0-9a-f]{6}$/);
      expect(light?.mode).toBe("replace");
      expect(light?.syntax.title?.color).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("returns merge mode when customizing tokens on default preset", () => {
    let notifications = 0;
    const unsubscribe = subscribeToThemeSyntax(() => {
      notifications += 1;
    });
    try {
      useCodeSyntaxThemeStore.getState().setCustomTokenColor("dark", "title", "#87C3FF");
      const dark = getEffectiveCodeSyntax("dark");
      expect(dark).toEqual({
        mode: "merge",
        syntax: { title: { color: "#87c3ff" } },
      });
      expect(getEffectiveCodeSyntax("light")).toBeUndefined();
      expect(notifications).toBe(1);

      useCodeSyntaxThemeStore.getState().resetCustomTokenColor("dark", "title");
      expect(getEffectiveCodeSyntax("dark")).toBeUndefined();
      expect(notifications).toBe(2);
    } finally {
      unsubscribe();
    }
  });

  it("overlays custom token colors on top of a built-in preset without losing font styles", () => {
    useCodeSyntaxThemeStore.getState().setPresetId("cursor");
    useCodeSyntaxThemeStore.getState().setCustomTokenColor("dark", "title", "#aaccff");

    const dark = getEffectiveCodeSyntax("dark");
    expect(dark?.mode).toBe("replace");
    expect(dark?.syntax.title).toEqual({ color: "#aaccff", font_weight: 700 });
    expect(dark?.syntax.keyword?.color).toBe("#83d6c5");

    useCodeSyntaxThemeStore.getState().resetCustomColorsForAppearance("dark");
    expect(getEffectiveCodeSyntax("dark")?.syntax.title?.color).toBe("#87c3ff");
  });

  it("imports a VS Code theme JSON for syntax colors only, reports missing appearance, and deletes cleanly", () => {
    const result = useCodeSyntaxThemeStore
      .getState()
      .importPresetFromSource(SAMPLE_VSCODE_DARK_THEME);
    expect(result.ok).toBe(true);
    expect(result.preset?.label).toBe("My Custom Cursor Theme");

    const state = useCodeSyntaxThemeStore.getState();
    expect(state.presetId).toBe(result.preset?.id);
    expect(isImportedPresetMissingAppearance(state, "dark")).toBe(false);
    expect(isImportedPresetMissingAppearance(state, "light")).toBe(true);

    const dark = getEffectiveCodeSyntax("dark");
    expect(dark?.mode).toBe("replace");
    expect(dark?.syntax.title?.color).toBe("#87c3ff");
    expect(dark?.syntax["text.literal"]?.color).toBe("#94c1fa");
    expect(getEffectiveCodeSyntax("light")).toBeUndefined();

    useCodeSyntaxThemeStore.getState().deleteImportedPreset(result.preset!.id);
    expect(useCodeSyntaxThemeStore.getState().presetId).toBe("default");
    expect(useCodeSyntaxThemeStore.getState().importedPresets).toHaveLength(0);
  });

  it("rejects oversized files and themes without syntax colors", () => {
    const oversized = " ".repeat(MAX_CODE_SYNTAX_IMPORT_BYTES + 1);
    expect(useCodeSyntaxThemeStore.getState().importPresetFromSource(oversized).ok).toBe(false);

    const noSyntax = JSON.stringify({
      name: "No Syntax",
      type: "dark",
      colors: { "editor.background": "#111111" },
    });
    expect(useCodeSyntaxThemeStore.getState().importPresetFromSource(noSyntax).ok).toBe(false);
  });

  it("resets preset and overrides with resetAll while preserving imported presets", () => {
    const imported = useCodeSyntaxThemeStore
      .getState()
      .importPresetFromSource(SAMPLE_VSCODE_DARK_THEME);
    useCodeSyntaxThemeStore.getState().setCustomTokenColor("dark", "string", "#112233");
    useCodeSyntaxThemeStore.getState().resetAll();

    const state = useCodeSyntaxThemeStore.getState();
    expect(state.presetId).toBe("default");
    expect(state.customOverrides).toEqual({ light: {}, dark: {} });
    expect(state.importedPresets.some((p) => p.id === imported.preset?.id)).toBe(true);
  });
});
