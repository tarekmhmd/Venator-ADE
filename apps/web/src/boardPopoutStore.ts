import type { BoardId, EnvironmentId } from "@t3tools/contracts";
import { create } from "zustand";

import { isElectron } from "./env";
import { readAppliedThemeCss, subscribeThemeCss } from "./themeCss";

export interface BoardPopoutRef {
  readonly environmentId: EnvironmentId;
  readonly boardId: BoardId;
}

export interface BoardPopout {
  readonly key: string;
  readonly name: string;
  readonly boardRef: BoardPopoutRef;
  readonly window: Window;
  readonly root: HTMLElement;
  readonly popups: HTMLElement;
  readonly stopMirroringStyles: () => void;
}

export const useBoardPopoutStore = create<{ readonly popouts: ReadonlyArray<BoardPopout> }>(() => ({
  popouts: [],
}));

export const boardPopoutsSupported = isElectron;

let openedBoardPopouts = 0;

function boardPopoutKey(ref: BoardPopoutRef): string {
  return `${ref.environmentId}:${ref.boardId}`;
}

function findBoardPopout(ref: BoardPopoutRef): BoardPopout | undefined {
  const key = boardPopoutKey(ref);
  return useBoardPopoutStore.getState().popouts.find((popout) => popout.key === key);
}

export function useBoardPopout(ref: BoardPopoutRef | null): BoardPopout | undefined {
  const key = ref === null ? null : boardPopoutKey(ref);
  return useBoardPopoutStore((state) => state.popouts.find((popout) => popout.key === key));
}

export function revealBoardPopout(ref: BoardPopoutRef): boolean {
  const popout = findBoardPopout(ref);
  if (popout) void window.desktopBridge?.revealThreadPopout(popout.name);
  return popout !== undefined;
}

function mirrorDocumentStyles(child: Document): () => void {
  const copies = new Map<Node, Node>();
  const syncHead = () => {
    const sources = document.head.querySelectorAll('style, link[rel="stylesheet"]');
    const live = new Set<Node>(sources);
    for (const [source, copy] of copies) {
      if (live.has(source)) continue;
      copy.parentNode?.removeChild(copy);
      copies.delete(source);
    }
    for (const source of sources) {
      const previous = copies.get(source);
      if (previous?.textContent === source.textContent) continue;
      const copy = child.importNode(source, true);
      if (previous) previous.parentNode?.replaceChild(copy, previous);
      else child.head.appendChild(copy);
      copies.set(source, copy);
    }
  };
  const syncRoot = () => {
    const source = document.documentElement;
    for (const name of child.documentElement.getAttributeNames()) {
      if (!source.hasAttribute(name)) child.documentElement.removeAttribute(name);
    }
    for (const name of source.getAttributeNames()) {
      child.documentElement.setAttribute(name, source.getAttribute(name) ?? "");
    }
  };
  syncHead();
  syncRoot();
  const view = child.defaultView;
  const themeCopy = view ? new view.CSSStyleSheet() : null;
  const syncThemeCss = () => themeCopy?.replaceSync(readAppliedThemeCss());
  if (themeCopy) child.adoptedStyleSheets = [themeCopy];
  syncThemeCss();
  const stopThemeCss = subscribeThemeCss(syncThemeCss);
  const headObserver = new MutationObserver(syncHead);
  headObserver.observe(document.head, { childList: true, subtree: true, characterData: true });
  const rootObserver = new MutationObserver(syncRoot);
  rootObserver.observe(document.documentElement, { attributes: true });
  return () => {
    headObserver.disconnect();
    rootObserver.disconnect();
    stopThemeCss();
  };
}

function makeNodesWithThisDocument(child: Document): void {
  Object.defineProperties(child, {
    createElement: { value: document.createElement.bind(document) },
    createElementNS: { value: document.createElementNS.bind(document) },
    createTextNode: { value: document.createTextNode.bind(document) },
    createComment: { value: document.createComment.bind(document) },
    createDocumentFragment: { value: document.createDocumentFragment.bind(document) },
  });
}

function createPopoutContainer(child: Document): HTMLElement {
  const container = document.createElement("div");
  child.body.appendChild(container);
  return container;
}

function stylesLoaded(child: Document): Promise<unknown> {
  const pending = [
    ...child.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'),
  ].filter((link) => link.sheet === null);
  return Promise.all(
    pending.map(
      (link) =>
        new Promise((resolve) => {
          link.addEventListener("load", resolve, { once: true });
          link.addEventListener("error", resolve, { once: true });
        }),
    ),
  );
}

const opening = new Set<string>();
const cancelPendingOpens = new Set<() => void>();

export async function openBoardPopout(ref: BoardPopoutRef): Promise<void> {
  if (!boardPopoutsSupported) return;
  if (revealBoardPopout(ref)) return;
  const key = boardPopoutKey(ref);
  if (opening.has(key)) return;
  opening.add(key);
  let cancelled = false;
  let pendingWindow: Window | null = null;
  const cancel = () => {
    cancelled = true;
    pendingWindow?.close();
  };
  cancelPendingOpens.add(cancel);
  try {
    openedBoardPopouts += 1;
    const name = `t3-board-popout:${openedBoardPopouts}`;
    await window.desktopBridge?.allowThreadPopout(name);
    if (cancelled) return;
    const child = window.open("about:blank", name, "popup");
    if (child === null) return;
    pendingWindow = child;
    makeNodesWithThisDocument(child.document);
    const stopMirroringStyles = mirrorDocumentStyles(child.document);
    const closed = new Promise<"closed">((resolve) => {
      child.addEventListener("pagehide", () => resolve("closed"), { once: true });
    });
    const loaded = await Promise.race([stylesLoaded(child.document), closed]);
    if (loaded === "closed" || cancelled || child.closed) {
      stopMirroringStyles();
      return;
    }
    const popout: BoardPopout = {
      key,
      name,
      boardRef: ref,
      window: child,
      root: createPopoutContainer(child.document),
      popups: createPopoutContainer(child.document),
      stopMirroringStyles,
    };
    child.addEventListener("pagehide", () => closeBoardPopout(ref));
    useBoardPopoutStore.setState((state) => ({ popouts: [...state.popouts, popout] }));
  } finally {
    opening.delete(key);
    cancelPendingOpens.delete(cancel);
  }
}

export function closeAllBoardPopouts(): void {
  for (const cancel of cancelPendingOpens) cancel();
  for (const popout of useBoardPopoutStore.getState().popouts) closeBoardPopout(popout.boardRef);
}

export function closeBoardPopout(ref: BoardPopoutRef): void {
  const popout = findBoardPopout(ref);
  if (!popout) return;
  useBoardPopoutStore.setState((state) => ({
    popouts: state.popouts.filter((entry) => entry !== popout),
  }));
  popout.stopMirroringStyles();
  popout.window.close();
}
