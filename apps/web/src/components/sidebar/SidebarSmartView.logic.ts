import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type {
  SidebarRowItemId,
  SidebarRowLayout,
  SidebarRowToken,
} from "@t3tools/client-runtime/thread-row-layout";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";

/** "default" keeps the stock sidebar; the others replace its list with grouped sections. */
export type SidebarSmartViewMode = "default" | "topic" | "status" | "host" | "project";

export const SIDEBAR_SMART_VIEW_MODES: readonly SidebarSmartViewMode[] = [
  "default",
  "topic",
  "status",
  "host",
  "project",
];

export type SidebarSmartSection = "pinned" | "active" | "working" | "snoozed" | "settled";

export interface SidebarSmartThread {
  readonly thread: EnvironmentThreadShell;
  readonly key: string;
  readonly section: SidebarSmartSection;
}

export interface SidebarSmartFilters {
  /** Only threads updated in the last 24 hours. */
  readonly recent: boolean;
  /** Only threads with at least one open pull request. */
  readonly openPullRequest: boolean;
  /** Only threads on this provider instance; null lists every provider. */
  readonly providerInstanceId: string | null;
}

export const NO_SMART_FILTERS: SidebarSmartFilters = {
  recent: false,
  openPullRequest: false,
  providerInstanceId: null,
};

export function hasActiveSmartFilters(filters: SidebarSmartFilters): boolean {
  return filters.recent || filters.openPullRequest || filters.providerInstanceId !== null;
}

export type SidebarStatusBucket =
  | "needs-you"
  | "running"
  | "failed"
  | "done"
  | "snoozed"
  | "settled";

const SIDEBAR_STATUS_BUCKETS: readonly SidebarStatusBucket[] = [
  "needs-you",
  "running",
  "failed",
  "done",
  "snoozed",
  "settled",
];

export interface SidebarSmartSubgroup {
  readonly id: string;
  readonly label: string;
  readonly threads: readonly SidebarSmartThread[];
}

export interface SidebarSmartGroup {
  readonly id: string;
  readonly label: string;
  /** Set for status groups, so the header can color itself. */
  readonly bucket?: SidebarStatusBucket;
  readonly threads: readonly SidebarSmartThread[];
  /** Topic subgroups, for views that nest topics under another grouping. */
  readonly subgroups: readonly SidebarSmartSubgroup[] | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
export const UNGROUPED_TOPIC_ID = "__ungrouped__";

/** A linked pull request that is open, or one not yet synced, so it may still be. */
function hasOpenPullRequest(thread: EnvironmentThreadShell): boolean {
  return (
    thread.pullRequests.some((link) => link.snapshot === null || link.snapshot.state === "open") ||
    (thread.pullRequests.length === 0 &&
      (thread.linkedPullRequest != null || thread.branchPullRequest != null))
  );
}

export function applySmartFilters(
  threads: readonly SidebarSmartThread[],
  filters: SidebarSmartFilters,
  nowMs: number,
): readonly SidebarSmartThread[] {
  if (!hasActiveSmartFilters(filters)) return threads;
  return threads.filter(({ thread }) => {
    if (filters.recent) {
      const updated = Date.parse(thread.updatedAt);
      if (Number.isNaN(updated) || nowMs - updated > DAY_MS) return false;
    }
    if (filters.openPullRequest && !hasOpenPullRequest(thread)) return false;
    if (
      filters.providerInstanceId !== null &&
      thread.providerInstanceId !== filters.providerInstanceId
    ) {
      return false;
    }
    return true;
  });
}

export function resolveStatusBucket(entry: SidebarSmartThread): SidebarStatusBucket {
  if (entry.section === "settled") return "settled";
  if (entry.section === "snoozed") return "snoozed";
  const status = resolveThreadListRowStatus(entry.thread);
  switch (status) {
    case "approval":
    case "input":
    case "request":
      return "needs-you";
    case "failed":
    case "limited":
      return "failed";
    case "working":
    case "preparing":
    case "waiting":
    case "connecting":
    case "reconnecting":
      return "running";
    default:
      return "done";
  }
}

/** Threads that want the user: a question, an approval, a failure, or a result they haven't opened. */
export function needsAttention(entry: SidebarSmartThread): boolean {
  if (entry.section === "settled" || entry.section === "snoozed") return false;
  const bucket = resolveStatusBucket(entry);
  if (bucket === "needs-you" || bucket === "failed") return true;
  return bucket === "done" && hasUnseenCompletion(entry.thread);
}

function newestFirst(a: SidebarSmartThread, b: SidebarSmartThread): number {
  return b.thread.updatedAt.localeCompare(a.thread.updatedAt);
}

function topicOf(thread: EnvironmentThreadShell): { id: string; name: string | null } {
  const group = thread.group;
  return group ? { id: group.id, name: group.name } : { id: UNGROUPED_TOPIC_ID, name: null };
}

interface Bucket {
  id: string;
  label: string;
  bucket?: SidebarStatusBucket;
  threads: SidebarSmartThread[];
}

/** Groups by key in first-seen order, with each group's threads newest first. */
function bucketize(
  threads: readonly SidebarSmartThread[],
  keyOf: (entry: SidebarSmartThread) => { id: string; label: string },
): Bucket[] {
  const byId = new Map<string, Bucket>();
  for (const entry of [...threads].sort(newestFirst)) {
    const { id, label } = keyOf(entry);
    let bucket = byId.get(id);
    if (!bucket) {
      bucket = { id, label, threads: [] };
      byId.set(id, bucket);
    }
    bucket.threads.push(entry);
  }
  return [...byId.values()];
}

/** Topic groups first by latest activity, and loose threads last. */
function orderTopics(buckets: Bucket[]): Bucket[] {
  return buckets.sort((a, b) => {
    if (a.id === UNGROUPED_TOPIC_ID) return 1;
    if (b.id === UNGROUPED_TOPIC_ID) return -1;
    return newestFirst(a.threads[0]!, b.threads[0]!);
  });
}

function topicSubgroups(
  threads: readonly SidebarSmartThread[],
  ungroupedLabel: string,
): SidebarSmartSubgroup[] {
  return orderTopics(
    bucketize(threads, ({ thread }) => {
      const topic = topicOf(thread);
      return { id: topic.id, label: topic.name ?? ungroupedLabel };
    }),
  ).map(({ id, label, threads: members }) => ({ id, label, threads: members }));
}

export interface SidebarSmartLabels {
  readonly ungrouped: string;
  readonly unknownHost: string;
  readonly unknownProject: string;
  readonly status: Readonly<Record<SidebarStatusBucket, string>>;
}

export function buildSmartGroups(input: {
  readonly mode: Exclude<SidebarSmartViewMode, "default">;
  readonly threads: readonly SidebarSmartThread[];
  readonly hostLabel: (thread: EnvironmentThreadShell) => string | null;
  readonly projectLabel: (thread: EnvironmentThreadShell) => string | null;
  readonly labels: SidebarSmartLabels;
}): readonly SidebarSmartGroup[] {
  const { mode, threads, labels } = input;
  switch (mode) {
    case "topic":
      return topicSubgroups(threads, labels.ungrouped).map((subgroup) => ({
        ...subgroup,
        subgroups: null,
      }));
    case "status": {
      const byBucket = new Map<SidebarStatusBucket, SidebarSmartThread[]>();
      for (const entry of threads) {
        const bucket = resolveStatusBucket(entry);
        byBucket.set(bucket, [...(byBucket.get(bucket) ?? []), entry]);
      }
      return SIDEBAR_STATUS_BUCKETS.flatMap((bucket) => {
        const members = byBucket.get(bucket);
        if (!members || members.length === 0) return [];
        return [
          {
            id: `status:${bucket}`,
            label: labels.status[bucket],
            bucket,
            threads: [...members].sort(newestFirst),
            subgroups: topicSubgroups(members, labels.ungrouped),
          },
        ];
      });
    }
    case "host":
    case "project": {
      const labelOf = mode === "host" ? input.hostLabel : input.projectLabel;
      const fallback = mode === "host" ? labels.unknownHost : labels.unknownProject;
      const buckets = bucketize(threads, ({ thread }) => {
        const label = labelOf(thread) ?? fallback;
        return { id: `${mode}:${label}`, label };
      }).sort((a, b) => a.label.localeCompare(b.label));
      return buckets.map(({ id, label, threads: members }) => ({
        id,
        label,
        threads: members,
        subgroups: topicSubgroups(members, labels.ungrouped),
      }));
    }
  }
}

const SMART_ROW_HEADER_IDS = new Set<SidebarRowItemId>(["projectIcon", "projectName"]);
const SMART_ROW_TITLE_IDS = new Set<SidebarRowItemId>(["title", "time"]);

function smartRowToken(
  tokens: ReadonlyArray<SidebarRowToken>,
  id: SidebarRowItemId,
): SidebarRowToken {
  return tokens.find((token) => token.id === id) ?? { id, form: null, key: id };
}

/**
 * Smart views list threads from many projects, so each card leads with its project:
 * project, then title with status and time, then host, PRs, issues and agent.
 */
export function smartViewRowLayout(layout: SidebarRowLayout): SidebarRowLayout {
  const all = [...layout.top, ...layout.middle, ...layout.bottom, ...layout.hidden];
  const visible = [...layout.top, ...layout.middle, ...layout.bottom];
  const details = visible.filter(
    (token) =>
      token.id !== "spacer" &&
      !SMART_ROW_HEADER_IDS.has(token.id) &&
      !SMART_ROW_TITLE_IDS.has(token.id),
  );
  const agentsAt = details.findIndex((token) => token.id === "agents");
  const bottom =
    agentsAt === -1
      ? details
      : [...details.slice(0, agentsAt), smartRowToken(all, "spacer"), ...details.slice(agentsAt)];
  return {
    top: [smartRowToken(all, "projectIcon"), smartRowToken(all, "projectName")],
    middle: [smartRowToken(all, "title"), smartRowToken(all, "time")],
    bottom,
    hidden: layout.hidden.filter(
      (token) => !SMART_ROW_HEADER_IDS.has(token.id) && !SMART_ROW_TITLE_IDS.has(token.id),
    ),
    keepLines: layout.keepLines,
  };
}
