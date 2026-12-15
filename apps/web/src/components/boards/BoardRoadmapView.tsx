import type { Board, BoardColumn, BoardColumnId, BoardTask, BoardTaskId } from "@t3tools/contracts";
import { T, useGT, Var } from "gt-react";
import { AlertTriangleIcon, CalendarPlusIcon, PlusIcon } from "lucide-react";
import { useState } from "react";

import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { BoardPriorityBadge } from "./BoardPresenters";
import {
  computeRoadmapLayout,
  sortColumnsByOrder,
  type BoardReadinessEntry,
  type RoadmapZoom,
} from "./boards.logic";

export interface BoardRoadmapViewProps {
  readonly board: Board;
  readonly tasks: ReadonlyArray<BoardTask>;
  readonly readinessMap: ReadonlyMap<BoardTaskId, BoardReadinessEntry>;
  readonly selectedTaskId: BoardTaskId | null;
  readonly readOnly: boolean;
  readonly onSelectTask: (taskId: BoardTaskId) => void;
  readonly onScheduleTask: (taskId: BoardTaskId, startDate: string, dueDate: string) => void;
  readonly onOpenCreateTask: () => void;
}

function formatIsoDateOnly(ms: number): string {
  const date = new Date(ms);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function BoardRoadmapView({
  board,
  tasks,
  readinessMap,
  selectedTaskId,
  readOnly,
  onSelectTask,
  onScheduleTask,
  onOpenCreateTask,
}: BoardRoadmapViewProps) {
  const gt = useGT();
  const [zoom, setZoom] = useState<RoadmapZoom>("week");
  const [nowMs] = useState(() => Date.now());

  const orderedColumns = sortColumnsByOrder(board.columns);
  const columnById = new Map<BoardColumnId, BoardColumn>(
    orderedColumns.map((col) => [col.id, col]),
  );
  const layout = computeRoadmapLayout(tasks, zoom, nowMs);

  const scheduleFromToday = (taskId: BoardTaskId) => {
    const start = formatIsoDateOnly(nowMs);
    const due = formatIsoDateOnly(nowMs + 7 * 86_400_000);
    onScheduleTask(taskId, start, due);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <T>
            <Var>{layout.items.length}</Var> scheduled, <Var>{layout.unscheduled.length}</Var>{" "}
            unscheduled
          </T>
        </div>
        <div className="flex items-center gap-1" role="group" aria-label={gt`Timeline zoom`}>
          <Button
            size="xs"
            variant={zoom === "day" ? "secondary" : "ghost"}
            onClick={() => setZoom("day")}
          >
            <T>Days</T>
          </Button>
          <Button
            size="xs"
            variant={zoom === "week" ? "secondary" : "ghost"}
            onClick={() => setZoom("week")}
          >
            <T>Weeks</T>
          </Button>
          <Button
            size="xs"
            variant={zoom === "month" ? "secondary" : "ghost"}
            onClick={() => setZoom("month")}
          >
            <T>Months</T>
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border/70 bg-card">
        <div className="min-w-160">
          <div className="grid grid-cols-12 border-b border-border/60 bg-muted/30">
            <div className="col-span-4 border-r border-border/60 px-3 py-2 text-xs font-medium text-muted-foreground">
              <T>Task</T>
            </div>
            <div className="relative col-span-8 h-8">
              {layout.ticks.map((tick) => (
                <div
                  key={`${tick.label}-${tick.leftPct}`}
                  className="absolute top-0 bottom-0 border-l border-border/40 px-1.5 py-2 text-2xs text-muted-foreground"
                  style={{ left: `${tick.leftPct}%` }}
                >
                  <span className="whitespace-nowrap">{tick.label}</span>
                </div>
              ))}
              {layout.todayPct !== null ? (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-primary"
                  style={{ left: `${layout.todayPct}%` }}
                />
              ) : null}
            </div>
          </div>

          {layout.items.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
              <span>
                <T>No scheduled tasks yet. Add start or due dates to place tasks on the roadmap.</T>
              </span>
              {!readOnly ? (
                <Button size="xs" variant="outline" onClick={onOpenCreateTask}>
                  <PlusIcon className="size-3.5" />
                  <span>
                    <T>New task</T>
                  </span>
                </Button>
              ) : null}
            </div>
          ) : (
            <div className="divide-y divide-border/50">
              {layout.items.map((item) => {
                const column = columnById.get(item.task.columnId);
                const readiness = readinessMap.get(item.task.id);
                const isBlocked = readiness
                  ? !readiness.ready
                  : item.task.blockedByTaskIds.length > 0;
                const rangeText =
                  item.task.startDate && item.task.dueDate
                    ? `${item.task.startDate} to ${item.task.dueDate}`
                    : (item.task.startDate ?? item.task.dueDate ?? "");

                return (
                  <div
                    key={item.task.id}
                    className={
                      selectedTaskId === item.task.id
                        ? "grid grid-cols-12 items-center bg-accent/50"
                        : "grid grid-cols-12 items-center hover:bg-accent/30"
                    }
                  >
                    <div className="col-span-4 flex items-center gap-2 border-r border-border/50 px-3 py-2">
                      {column ? (
                        <span
                          className="size-2 shrink-0 rounded-full"
                          style={{ backgroundColor: column.color }}
                        />
                      ) : null}
                      <button
                        type="button"
                        onClick={() => onSelectTask(item.task.id)}
                        className="min-w-0 flex-1 truncate text-left text-sm font-medium text-foreground hover:text-primary hover:underline"
                      >
                        {item.task.title}
                      </button>
                      {isBlocked ? (
                        <Badge size="sm" variant="error">
                          <AlertTriangleIcon className="size-3" />
                        </Badge>
                      ) : null}
                    </div>
                    <div className="relative col-span-8 h-10">
                      {layout.ticks.map((tick) => (
                        <div
                          key={`${item.task.id}-tick-${tick.leftPct}`}
                          aria-hidden="true"
                          className="pointer-events-none absolute top-0 bottom-0 border-l border-border/25"
                          style={{ left: `${tick.leftPct}%` }}
                        />
                      ))}
                      {layout.todayPct !== null ? (
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-primary/60"
                          style={{ left: `${layout.todayPct}%` }}
                        />
                      ) : null}
                      <button
                        type="button"
                        onClick={() => onSelectTask(item.task.id)}
                        aria-label={`${item.task.title} (${rangeText})`}
                        className="absolute top-1.5 bottom-1.5 flex items-center overflow-hidden rounded-md px-2 text-xs font-medium text-primary-foreground shadow-xs transition-opacity hover:opacity-90"
                        style={{
                          left: `${item.leftPct}%`,
                          width: `${item.widthPct}%`,
                          backgroundColor: column?.color ?? "var(--primary)",
                        }}
                      >
                        <span className="truncate">{item.task.title}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {layout.unscheduled.length > 0 ? (
        <section className="rounded-xl border border-border/70 bg-card">
          <div className="flex items-center justify-between border-b border-border/60 bg-muted/30 px-3 py-2">
            <h3 className="text-xs font-semibold text-foreground">
              <T>Unscheduled tasks</T>
            </h3>
            <Badge size="sm" variant="secondary">
              {layout.unscheduled.length}
            </Badge>
          </div>
          <div className="divide-y divide-border/50">
            {layout.unscheduled.map((task) => {
              const column = columnById.get(task.columnId);
              return (
                <div
                  key={task.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {column ? (
                      <span
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: column.color }}
                      />
                    ) : null}
                    <button
                      type="button"
                      onClick={() => onSelectTask(task.id)}
                      className="truncate text-left text-sm text-foreground hover:text-primary hover:underline"
                    >
                      {task.title}
                    </button>
                    <BoardPriorityBadge priority={task.priority} />
                  </div>
                  {!readOnly ? (
                    <Button size="xs" variant="outline" onClick={() => scheduleFromToday(task.id)}>
                      <CalendarPlusIcon className="size-3.5" />
                      <span>
                        <T>Schedule 1 week</T>
                      </span>
                    </Button>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      ) : null}
    </div>
  );
}
