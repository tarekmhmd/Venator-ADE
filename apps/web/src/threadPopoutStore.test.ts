import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  closeAllThreadPopouts,
  closeThreadPopout,
  type ThreadPopout,
  useThreadPopoutStore,
} from "./threadPopoutStore";

// Simulated lifecycle check. Each pop-out is a fake window handle; the real Electron window path is
// covered by DesktopWindow.test.ts and is not exercised here. Closing a pop-out only updates the
// store and closes its own window. It never calls the server or the desktop bridge, so the threads'
// agents and background commands, which run on the server, keep running.

function makeRef(threadId: string): ScopedThreadRef {
  return { environmentId: "env-test", threadId } as unknown as ScopedThreadRef;
}

function makePopout(threadId: string): ThreadPopout {
  const threadRef = makeRef(threadId);
  const window = { close: vi.fn(), document: { hasFocus: () => false } } as unknown as Window;
  return {
    key: scopedThreadKey(threadRef),
    name: `t3-thread-popout:${threadId}`,
    threadRef,
    window,
    chat: {} as HTMLElement,
    popups: {} as HTMLElement,
    stopMirroringStyles: vi.fn(),
  };
}

describe("thread pop-out windows", () => {
  beforeEach(() => {
    useThreadPopoutStore.setState({ popouts: [] });
  });

  it("closing one pop-out leaves the other open and closes only its own window", () => {
    const first = makePopout("thread-a");
    const second = makePopout("thread-b");
    useThreadPopoutStore.setState({ popouts: [first, second] });

    closeThreadPopout(first.threadRef);

    const remaining = useThreadPopoutStore.getState().popouts;
    expect(remaining).toEqual([second]);
    expect(first.window.close).toHaveBeenCalledTimes(1);
    expect(first.stopMirroringStyles).toHaveBeenCalledTimes(1);
    expect(second.window.close).not.toHaveBeenCalled();
    expect(second.stopMirroringStyles).not.toHaveBeenCalled();
  });

  it("closing a thread that has no pop-out is a no-op", () => {
    const only = makePopout("thread-a");
    useThreadPopoutStore.setState({ popouts: [only] });

    closeThreadPopout(makeRef("thread-missing"));

    expect(useThreadPopoutStore.getState().popouts).toEqual([only]);
    expect(only.window.close).not.toHaveBeenCalled();
  });

  it("closing every pop-out closes each window exactly once", () => {
    const first = makePopout("thread-a");
    const second = makePopout("thread-b");
    useThreadPopoutStore.setState({ popouts: [first, second] });

    closeAllThreadPopouts();

    expect(useThreadPopoutStore.getState().popouts).toEqual([]);
    expect(first.window.close).toHaveBeenCalledTimes(1);
    expect(second.window.close).toHaveBeenCalledTimes(1);
  });
});
