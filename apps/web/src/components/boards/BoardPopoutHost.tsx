import { lazy, Suspense, useEffect } from "react";
import { createPortal } from "react-dom";

import { closeAllBoardPopouts, useBoardPopoutStore, type BoardPopout } from "~/boardPopoutStore";
import { OwnerWindowContext } from "~/lib/ownerWindow";
import { PortalContainerContext } from "../ui/portal-container";
import { SharedTooltipProvider } from "../ui/shared-tooltip";

const LazyBoardsWorkspace = lazy(() =>
  import("./BoardsPage").then((module) => ({ default: module.BoardsWorkspace })),
);

function BoardPopoutWindow({ popout }: { readonly popout: BoardPopout }) {
  return createPortal(
    <div className="flex h-dvh min-h-0 flex-col bg-background text-foreground">
      <OwnerWindowContext value={popout.window}>
        <PortalContainerContext value={popout.popups}>
          <SharedTooltipProvider>
            <Suspense fallback={null}>
              <LazyBoardsWorkspace
                initialEnvironmentId={popout.boardRef.environmentId}
                initialBoardId={popout.boardRef.boardId}
                isPopout
              />
            </Suspense>
          </SharedTooltipProvider>
        </PortalContainerContext>
      </OwnerWindowContext>
    </div>,
    popout.root,
  );
}

/** Draws each popped-out board into its own desktop window. */
export function BoardPopoutHost() {
  const popouts = useBoardPopoutStore((state) => state.popouts);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes native pop-out windows when a route without the app shell unmounts this host
  useEffect(() => closeAllBoardPopouts, []);
  return popouts.map((popout) => <BoardPopoutWindow key={popout.key} popout={popout} />);
}
