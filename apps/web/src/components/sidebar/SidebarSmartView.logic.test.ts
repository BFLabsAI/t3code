import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { describe, expect, it } from "vite-plus/test";
import {
  applySmartFilters,
  buildSmartGroups,
  needsAttention,
  NO_SMART_FILTERS,
  resolveStatusBucket,
  type SidebarSmartLabels,
  type SidebarSmartSection,
  type SidebarSmartThread,
  UNGROUPED_TOPIC_ID,
} from "./SidebarSmartView.logic";

const labels: SidebarSmartLabels = {
  ungrouped: "No topic",
  unknownHost: "Unknown host",
  unknownProject: "No project",
  status: {
    "needs-you": "Needs you",
    running: "Running",
    failed: "Failed",
    done: "Done",
    snoozed: "Snoozed",
    settled: "Settled",
  },
};

function entry(
  id: string,
  options: {
    section?: SidebarSmartSection;
    group?: { id: string; name: string };
    updatedAt?: string;
    env?: string;
    provider?: string;
    runtime?: Partial<NonNullable<EnvironmentThreadShell["runtime"]>> | null;
    hasPendingUserInput?: boolean;
    pullRequests?: EnvironmentThreadShell["pullRequests"];
  } = {},
): SidebarSmartThread {
  const thread = {
    id,
    environmentId: options.env ?? "env-local",
    projectId: "project-1",
    title: id,
    providerInstanceId: options.provider ?? "codex",
    updatedAt: options.updatedAt ?? "2026-12-10T10:00:00.000Z",
    group: options.group,
    runtime: options.runtime === undefined ? null : options.runtime,
    latestRun: null,
    lastVisitedAt: null,
    hasPendingApprovals: false,
    hasPendingUserInput: options.hasPendingUserInput ?? false,
    pendingSubagentRequest: null,
    pullRequests: options.pullRequests ?? [],
    linkedPullRequest: null,
    branchPullRequest: null,
  } as unknown as EnvironmentThreadShell;
  return { thread, key: `${thread.environmentId}:${id}`, section: options.section ?? "active" };
}

const topicA = { id: "topic-a", name: "Alpha" };
const topicB = { id: "topic-b", name: "Beta" };

describe("buildSmartGroups", () => {
  it("groups by topic, newest topic first, loose threads last", () => {
    const groups = buildSmartGroups({
      mode: "topic",
      threads: [
        entry("a1", { group: topicA, updatedAt: "2026-12-01T00:00:00.000Z" }),
        entry("loose", { updatedAt: "2026-12-09T00:00:00.000Z" }),
        entry("b1", { group: topicB, updatedAt: "2026-12-05T00:00:00.000Z" }),
        entry("a2", { group: topicA, updatedAt: "2026-12-03T00:00:00.000Z" }),
      ],
      hostLabel: () => null,
      projectLabel: () => null,
      labels,
    });
    expect(groups.map((group) => group.label)).toEqual(["Beta", "Alpha", "No topic"]);
    expect(groups[1]!.threads.map((member) => member.thread.id)).toEqual(["a2", "a1"]);
    expect(groups[2]!.id).toBe(UNGROUPED_TOPIC_ID);
  });

  it("orders status buckets and nests topics inside each", () => {
    const groups = buildSmartGroups({
      mode: "status",
      threads: [
        entry("done", { group: topicA }),
        entry("running", { group: topicA, runtime: { status: "running" } }),
        entry("asks", { hasPendingUserInput: true }),
        entry("old", { section: "settled" }),
      ],
      hostLabel: () => null,
      projectLabel: () => null,
      labels,
    });
    expect(groups.map((group) => group.bucket)).toEqual([
      "needs-you",
      "running",
      "done",
      "settled",
    ]);
    expect(groups[1]!.subgroups!.map((subgroup) => subgroup.label)).toEqual(["Alpha"]);
  });

  it("sections by host with topic subgroups", () => {
    const groups = buildSmartGroups({
      mode: "host",
      threads: [
        entry("vps-1", { env: "vps", group: topicA }),
        entry("mac-1", { env: "mac", group: topicA }),
        entry("mac-2", { env: "mac" }),
      ],
      hostLabel: (thread) => (thread.environmentId === "mac" ? "MacBook" : "VPS"),
      projectLabel: () => null,
      labels,
    });
    expect(groups.map((group) => group.label)).toEqual(["MacBook", "VPS"]);
    expect(groups[0]!.subgroups!.map((subgroup) => subgroup.label)).toEqual(["Alpha", "No topic"]);
  });
});

describe("filters and attention", () => {
  it("filters by recency, provider and open pull request", () => {
    const now = Date.parse("2026-12-10T12:00:00.000Z");
    const threads = [
      entry("recent", { updatedAt: "2026-12-10T08:00:00.000Z", provider: "claude" }),
      entry("stale", { updatedAt: "2026-12-01T08:00:00.000Z" }),
    ];
    expect(
      applySmartFilters(threads, { ...NO_SMART_FILTERS, recent: true }, now).map(
        (member) => member.thread.id,
      ),
    ).toEqual(["recent"]);
    expect(
      applySmartFilters(threads, { ...NO_SMART_FILTERS, providerInstanceId: "codex" }, now).map(
        (member) => member.thread.id,
      ),
    ).toEqual(["stale"]);
    expect(applySmartFilters(threads, { ...NO_SMART_FILTERS, openPullRequest: true }, now)).toEqual(
      [],
    );
  });

  it("flags questions and failures, not settled or busy threads", () => {
    expect(needsAttention(entry("asks", { hasPendingUserInput: true }))).toBe(true);
    expect(needsAttention(entry("broke", { runtime: { status: "failed" } }))).toBe(true);
    expect(needsAttention(entry("busy", { runtime: { status: "running" } }))).toBe(false);
    expect(needsAttention(entry("parked", { section: "settled", hasPendingUserInput: true }))).toBe(
      false,
    );
    expect(resolveStatusBucket(entry("nap", { section: "snoozed" }))).toBe("snoozed");
  });
});
