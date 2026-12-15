import { describe, expect, it } from "@effect/vitest";
import { parseClaudeCliVersion } from "./ClaudeProvider.ts";

describe("parseClaudeCliVersion", () => {
  it("extracts the bundled @anthropic-ai/claude-code version from wrapper CLI output like tclaude", () => {
    const tclaudeOutput = [
      "@tencent/tclaude 0.1.12",
      "  commit: 96bd45e8be",
      "  built:  2026-11-26T14:37:40Z",
      "@anthropic-ai/claude-code 2.1.331",
    ].join("\n");

    expect(parseClaudeCliVersion(tclaudeOutput)).toBe("2.1.331");
  });

  it("supports @, :, and v prefixes after @anthropic-ai/claude-code", () => {
    expect(parseClaudeCliVersion("wrapper 0.1.0\n@anthropic-ai/claude-code@v2.1.335")).toBe(
      "2.1.335",
    );
    expect(parseClaudeCliVersion("wrapper 0.1.0\n@anthropic-ai/claude-code: 2.1.301")).toBe(
      "2.1.301",
    );
  });

  it("falls back to generic semver parsing for native claude --version output", () => {
    expect(parseClaudeCliVersion("2.1.335 (Claude Code)\n")).toBe("2.1.335");
    expect(parseClaudeCliVersion("2.1.332\n")).toBe("2.1.332");
    expect(parseClaudeCliVersion("no version here")).toBeNull();
  });
});
