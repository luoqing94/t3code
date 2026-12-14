import type { ScmLineSelectionRange, ScmLineSelectionSide } from "@t3tools/contracts";

interface ResolvedDomLine {
  readonly line: number;
  readonly side: ScmLineSelectionSide;
}

function closestElement(node: Node | null): Element | null {
  if (!node) return null;
  if (node instanceof Element) return node;
  return node.parentElement;
}

function resolveLineInfoFromNode(node: Node | null): ResolvedDomLine | null {
  const el = closestElement(node);
  if (!el) return null;
  const lineEl = el.closest("[data-line], [data-column-number]");
  if (!lineEl) return null;

  const rawLine = lineEl.getAttribute("data-line") ?? lineEl.getAttribute("data-column-number");
  if (!rawLine) return null;
  const parsedLine = Number.parseInt(rawLine, 10);
  if (!Number.isFinite(parsedLine) || parsedLine < 1) return null;

  const lineType = lineEl.getAttribute("data-line-type");
  let side: ScmLineSelectionSide;
  if (lineType === "change-deletion") {
    side = "deletions";
  } else if (lineType === "change-addition") {
    side = "additions";
  } else if (lineEl.closest("[data-deletions]") !== null) {
    side = "deletions";
  } else {
    side = "additions";
  }

  return { line: parsedLine, side };
}

function collectShadowRoots(container: HTMLElement): ShadowRoot[] {
  const roots: ShadowRoot[] = [];
  const visit = (root: ParentNode) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    let current = walker.nextNode();
    while (current) {
      if (current instanceof HTMLElement && current.shadowRoot) {
        roots.push(current.shadowRoot);
        visit(current.shadowRoot);
      }
      current = walker.nextNode();
    }
  };
  if (container.shadowRoot) {
    roots.push(container.shadowRoot);
    visit(container.shadowRoot);
  }
  visit(container);
  return roots;
}

interface SelectionEndpoints {
  readonly startNode: Node;
  readonly endNode: Node;
  readonly endOffset: number;
  readonly selectedText: string;
}

function findPreviousLineNode(node: Node): Node | null {
  const lineEl = closestElement(node)?.closest("[data-line], [data-column-number]");
  if (!lineEl) return null;
  let prev = lineEl.previousElementSibling;
  while (prev) {
    if (prev.matches("[data-line], [data-column-number]")) {
      return prev;
    }
    const nested = prev.querySelectorAll("[data-line], [data-column-number]");
    if (nested.length > 0) return nested[nested.length - 1]!;
    prev = prev.previousElementSibling;
  }
  return null;
}

function readSelectionEndpoints(container: HTMLElement): SelectionEndpoints | null {
  const shadowRoots = collectShadowRoots(container);

  // 1. Prefer ShadowRoot.getSelection() on Chromium where available.
  for (const root of shadowRoots) {
    const shadowWithSelection = root as ShadowRoot & {
      getSelection?: () => Selection | null;
    };
    if (typeof shadowWithSelection.getSelection === "function") {
      const sel = shadowWithSelection.getSelection();
      if (sel && !sel.isCollapsed && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        const text = sel.toString();
        if (text.length > 0) {
          return {
            startNode: range.startContainer,
            endNode: range.endContainer,
            endOffset: range.endOffset,
            selectedText: text,
          };
        }
      }
    }
  }

  const winSel = window.getSelection();
  if (!winSel || winSel.isCollapsed) return null;

  // 2. Standard getComposedRanges({ shadowRoots }) supported by modern Chrome, Safari, and Firefox.
  const selWithComposed = winSel as Selection & {
    getComposedRanges?: (options?: { shadowRoots?: ShadowRoot[] }) => StaticRange[];
  };
  if (typeof selWithComposed.getComposedRanges === "function") {
    try {
      const ranges = selWithComposed.getComposedRanges({ shadowRoots });
      const first = ranges[0];
      if (first && !first.collapsed) {
        return {
          startNode: first.startContainer,
          endNode: first.endContainer,
          endOffset: first.endOffset,
          selectedText: winSel.toString(),
        };
      }
    } catch {
      // Fall through to standard range endpoints.
    }
  }

  if (winSel.rangeCount > 0) {
    const range = winSel.getRangeAt(0);
    if (!container.contains(range.startContainer) && !container.contains(range.endContainer)) {
      return null;
    }
    return {
      startNode: range.startContainer,
      endNode: range.endContainer,
      endOffset: range.endOffset,
      selectedText: winSel.toString(),
    };
  }

  return null;
}

/**
 * Resolves the user's freehand text selection inside a `@pierre/diffs` container
 * (including across Shadow DOM boundaries) into a line selection range.
 */
export function resolveDomTextLineSelection(container: HTMLElement | null): {
  readonly range: ScmLineSelectionRange;
  readonly text: string;
} | null {
  if (!container) return null;
  const endpoints = readSelectionEndpoints(container);
  if (!endpoints) return null;

  const startInfo = resolveLineInfoFromNode(endpoints.startNode);
  let endInfo = resolveLineInfoFromNode(endpoints.endNode);
  if (!startInfo || !endInfo) return null;

  // When triple-clicking or dragging to the exact start of the next line, browsers place
  // endContainer at offset 0 of the following line without selecting any characters on it.
  if (
    endpoints.endOffset === 0 &&
    (startInfo.line !== endInfo.line || startInfo.side !== endInfo.side)
  ) {
    const prevLineNode = findPreviousLineNode(endpoints.endNode);
    const prevInfo = resolveLineInfoFromNode(prevLineNode);
    if (prevInfo) {
      endInfo = prevInfo;
    }
  }

  if (startInfo.side === endInfo.side) {
    const lo = Math.min(startInfo.line, endInfo.line);
    const hi = Math.max(startInfo.line, endInfo.line);
    return {
      range: {
        start: lo,
        end: hi,
        side: startInfo.side,
        endSide: endInfo.side,
      },
      text: endpoints.selectedText,
    };
  }

  return {
    range: {
      start: startInfo.line,
      end: endInfo.line,
      side: startInfo.side,
      endSide: endInfo.side,
    },
    text: endpoints.selectedText,
  };
}
