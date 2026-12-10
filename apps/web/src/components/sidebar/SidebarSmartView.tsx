import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { T, useGT } from "gt-react";
import {
  ArchiveIcon,
  BellRingIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  ClockIcon,
  FolderIcon,
  LayersIcon,
  ListIcon,
  ServerIcon,
  TagIcon,
  type LucideIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import {
  applySmartFilters,
  buildSmartGroups,
  hasActiveSmartFilters,
  needsAttention,
  type SidebarSmartFilters,
  type SidebarSmartGroup,
  type SidebarSmartLabels,
  type SidebarSmartThread,
  type SidebarSmartViewMode,
  type SidebarStatusBucket,
  SIDEBAR_SMART_VIEW_MODES,
  UNGROUPED_TOPIC_ID,
} from "./SidebarSmartView.logic";

const MODE_ICONS: Readonly<Record<SidebarSmartViewMode, LucideIcon>> = {
  default: ListIcon,
  topic: TagIcon,
  status: LayersIcon,
  host: ServerIcon,
  project: FolderIcon,
};

const BUCKET_TONES: Readonly<Record<SidebarStatusBucket, string>> = {
  "needs-you": "text-warning-foreground",
  running: "text-info-foreground",
  failed: "text-destructive-foreground",
  done: "text-success-foreground",
  snoozed: "text-sidebar-muted-foreground",
  settled: "text-sidebar-muted-foreground",
};

export interface SidebarSmartProviderOption {
  readonly id: string;
  readonly label: string;
}

export function SidebarSmartToolbar(props: {
  mode: SidebarSmartViewMode;
  onModeChange: (mode: SidebarSmartViewMode) => void;
  filters: SidebarSmartFilters;
  onFiltersChange: (filters: SidebarSmartFilters) => void;
  providers: readonly SidebarSmartProviderOption[];
}) {
  const gt = useGT();
  const modeLabels: Readonly<Record<SidebarSmartViewMode, string>> = {
    default: gt`Default`,
    topic: gt`Topic`,
    status: gt`Status`,
    host: gt`Host`,
    project: gt`Project`,
  };
  const { filters, onFiltersChange } = props;
  return (
    <div className="flex flex-col gap-1.5 px-1 pt-1 pb-0.5" data-sidebar-smart-toolbar>
      <div
        role="radiogroup"
        aria-label={gt`Sidebar view`}
        className="flex items-center gap-0.5 rounded-lg bg-sidebar-control-surface p-0.5"
      >
        {SIDEBAR_SMART_VIEW_MODES.map((mode) => {
          const Icon = MODE_ICONS[mode];
          const selected = props.mode === mode;
          return (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => props.onModeChange(mode)}
              className={cn(
                "flex h-6 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1 rounded-md px-1 text-2xs font-medium transition-colors",
                selected
                  ? "bg-sidebar-row-selected text-sidebar-foreground shadow-xs"
                  : "text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
              )}
            >
              <Icon className="size-3 shrink-0" />
              <span className="truncate">{modeLabels[mode]}</span>
            </button>
          );
        })}
      </div>
      <div
        className={cn("flex flex-wrap items-center gap-1", props.mode === "default" && "hidden")}
      >
        <FilterChip
          active={filters.recent}
          onClick={() => onFiltersChange({ ...filters, recent: !filters.recent })}
        >
          <ClockIcon className="size-3" />
          <T>24h</T>
        </FilterChip>
        <FilterChip
          active={filters.openPullRequest}
          onClick={() => onFiltersChange({ ...filters, openPullRequest: !filters.openPullRequest })}
        >
          <PullRequestGlyph.pullRequest className="size-3" />
          <T>Open PR</T>
        </FilterChip>
        {props.providers.length > 1
          ? props.providers.map((provider) => (
              <FilterChip
                key={provider.id}
                active={filters.providerInstanceId === provider.id}
                onClick={() =>
                  onFiltersChange({
                    ...filters,
                    providerInstanceId:
                      filters.providerInstanceId === provider.id ? null : provider.id,
                  })
                }
              >
                {provider.label}
              </FilterChip>
            ))
          : null}
        {hasActiveSmartFilters(filters) ? (
          <button
            type="button"
            className="cursor-pointer px-1 text-2xs text-sidebar-muted-foreground underline-offset-2 hover:underline"
            onClick={() =>
              onFiltersChange({ recent: false, openPullRequest: false, providerInstanceId: null })
            }
          >
            <T>Clear</T>
          </button>
        ) : null}
      </div>
    </div>
  );
}

function FilterChip(props: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={props.active}
      onClick={props.onClick}
      className={cn(
        "inline-flex h-5 cursor-pointer items-center gap-1 rounded-full border px-2 text-3xs font-medium transition-colors",
        props.active
          ? "border-primary/60 bg-primary/15 text-sidebar-foreground"
          : "border-sidebar-border text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
      )}
    >
      {props.children}
    </button>
  );
}

export interface SidebarSmartActions {
  readonly onSettle: (threads: readonly EnvironmentThreadShell[]) => void;
  readonly onSnooze: (threads: readonly EnvironmentThreadShell[]) => void;
  readonly onArchive: (threads: readonly EnvironmentThreadShell[]) => void;
}

/** Threads that want the user, above every view. */
export function SidebarNeedsMeInbox(props: {
  entries: readonly SidebarSmartThread[];
  renderRow: (entry: SidebarSmartThread) => ReactNode;
  actions: SidebarSmartActions;
}) {
  const [expanded, setExpanded] = useState(true);
  const attention = props.entries.filter(needsAttention);
  if (attention.length === 0) return null;
  return (
    <section
      data-sidebar-needs-me
      className="mx-1 mb-1 rounded-lg border border-warning/30 bg-warning/5"
    >
      <GroupHeader
        icon={BellRingIcon}
        label={<T>Needs me</T>}
        tone="text-warning-foreground"
        count={attention.length}
        expanded={expanded}
        onToggle={() => setExpanded((value) => !value)}
        threads={attention}
        actions={props.actions}
      />
      {expanded ? (
        <ul className="flex flex-col gap-px pb-1">{attention.map(props.renderRow)}</ul>
      ) : null}
    </section>
  );
}

export function SidebarSmartGroups(props: {
  mode: Exclude<SidebarSmartViewMode, "default">;
  entries: readonly SidebarSmartThread[];
  filters: SidebarSmartFilters;
  hostLabel: (thread: EnvironmentThreadShell) => string | null;
  projectLabel: (thread: EnvironmentThreadShell) => string | null;
  renderRow: (entry: SidebarSmartThread) => ReactNode;
  actions: SidebarSmartActions;
  nowMs: number;
}) {
  const gt = useGT();
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (id: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const labels: SidebarSmartLabels = {
    ungrouped: gt`No topic`,
    unknownHost: gt`Unknown host`,
    unknownProject: gt`No project`,
    status: {
      "needs-you": gt`Needs you`,
      running: gt`Running`,
      failed: gt`Failed`,
      done: gt`Done`,
      snoozed: gt`Snoozed`,
      settled: gt`Settled`,
    },
  };
  const filtered = applySmartFilters(props.entries, props.filters, props.nowMs);
  const groups = buildSmartGroups({
    mode: props.mode,
    threads: filtered,
    hostLabel: props.hostLabel,
    projectLabel: props.projectLabel,
    labels,
  });
  if (groups.length === 0) {
    return (
      <p role="status" className="px-2 py-6 text-center text-xs text-sidebar-muted-foreground">
        {hasActiveSmartFilters(props.filters) ? (
          <T>No threads match these filters</T>
        ) : (
          <T>No threads yet</T>
        )}
      </p>
    );
  }
  const groupIcon = MODE_ICONS[props.mode];
  return (
    <div className="flex flex-col gap-1.5 px-1" data-sidebar-smart-view={props.mode}>
      {groups.map((group) => (
        <SmartGroupCard
          key={group.id}
          group={group}
          icon={groupIcon}
          collapsed={collapsed}
          onToggle={toggle}
          renderRow={props.renderRow}
          actions={props.actions}
        />
      ))}
    </div>
  );
}

function SmartGroupCard(props: {
  group: SidebarSmartGroup;
  icon: LucideIcon;
  collapsed: ReadonlySet<string>;
  onToggle: (id: string) => void;
  renderRow: (entry: SidebarSmartThread) => ReactNode;
  actions: SidebarSmartActions;
}) {
  const { group } = props;
  const expanded = !props.collapsed.has(group.id);
  return (
    <section
      data-sidebar-smart-group={group.id}
      className="rounded-lg border border-sidebar-border/70 bg-sidebar-control-surface/40"
    >
      <GroupHeader
        icon={props.icon}
        label={group.label}
        tone={group.bucket ? BUCKET_TONES[group.bucket] : "text-sidebar-foreground"}
        count={group.threads.length}
        expanded={expanded}
        onToggle={() => props.onToggle(group.id)}
        threads={group.threads}
        actions={props.actions}
      />
      {expanded ? (
        group.subgroups &&
        !(group.subgroups.length === 1 && group.subgroups[0]!.id === UNGROUPED_TOPIC_ID) ? (
          <div className="flex flex-col gap-0.5 pb-1">
            {group.subgroups.map((subgroup) => {
              const subId = `${group.id}/${subgroup.id}`;
              const subExpanded = !props.collapsed.has(subId);
              return (
                <div key={subId} data-sidebar-smart-subgroup={subgroup.id} className="ps-2">
                  <GroupHeader
                    icon={TagIcon}
                    label={subgroup.label}
                    tone="text-sidebar-muted-foreground"
                    count={subgroup.threads.length}
                    expanded={subExpanded}
                    onToggle={() => props.onToggle(subId)}
                    threads={subgroup.threads}
                    actions={props.actions}
                    compact
                  />
                  {subExpanded ? (
                    <ul className="flex flex-col gap-px">
                      {subgroup.threads.map(props.renderRow)}
                    </ul>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : (
          <ul className="flex flex-col gap-px pb-1">{group.threads.map(props.renderRow)}</ul>
        )
      ) : null}
    </section>
  );
}

function GroupHeader(props: {
  icon: LucideIcon;
  label: ReactNode;
  tone: string;
  count: number;
  expanded: boolean;
  onToggle: () => void;
  threads: readonly SidebarSmartThread[];
  actions: SidebarSmartActions;
  compact?: boolean;
}) {
  const gt = useGT();
  const Icon = props.icon;
  const threads = props.threads.map((entry) => entry.thread);
  const open = props.threads.filter((entry) => entry.section !== "settled");
  const snoozable = props.threads.filter(
    (entry) => entry.section !== "settled" && entry.section !== "snoozed",
  );
  return (
    <div
      className={cn(
        "group/smart-header flex items-center gap-1.5 pe-1",
        props.compact ? "h-7 ps-1" : "h-8 ps-2",
      )}
    >
      <button
        type="button"
        aria-expanded={props.expanded}
        onClick={props.onToggle}
        className={cn(
          "flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left font-medium",
          props.compact ? "text-2xs" : "text-xs",
          props.tone,
        )}
      >
        <Icon className={cn("shrink-0", props.compact ? "size-3" : "size-3.5")} />
        <span className="min-w-0 truncate">{props.label}</span>
        <span className="text-2xs font-normal text-secondary-label tabular-nums">
          {props.count}
        </span>
      </button>
      <span className="flex items-center opacity-0 transition-opacity group-focus-within/smart-header:opacity-100 group-hover/smart-header:opacity-100">
        <Button
          size="icon-xs"
          variant="ghost-muted"
          disabled={snoozable.length === 0}
          aria-label={gt`Snooze all until tomorrow`}
          onClick={() => props.actions.onSnooze(snoozable.map((entry) => entry.thread))}
        >
          <ClockIcon />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost-muted"
          disabled={open.length === 0}
          aria-label={gt`Settle all`}
          onClick={() => props.actions.onSettle(open.map((entry) => entry.thread))}
        >
          <CircleCheckIcon />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label={gt`Archive all`}
          onClick={() => props.actions.onArchive(threads)}
        >
          <ArchiveIcon />
        </Button>
      </span>
      <ChevronDownIcon
        aria-hidden
        className={cn(
          "size-3 shrink-0 text-icon-muted transition-transform",
          !props.expanded && "-rotate-90",
        )}
      />
    </div>
  );
}
