import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  acceptAsk,
  dayPartOf,
  deriveT3qCards,
  FEEDBACK_WEIGHT_RANGE,
  heuristicAskScorer,
  NO_FEEDBACK,
  nudgeWeights,
  recordHides,
  RESOLVED_BLOCK_MS,
  visibleCards,
  type T3qRecord,
} from "./t3q.logic";

const NOW = Date.parse("2026-12-11T12:00:00.000Z");

function shell(
  id: string,
  options: {
    request?: { id: string; kind: "user_input" | "command" };
    latestMessage?: { role: "assistant" | "user"; text: string; at?: string };
    latestUserMessageAt?: string | null;
    runtime?: Partial<NonNullable<EnvironmentThreadShell["runtime"]>> | null;
    latestRun?: Partial<NonNullable<EnvironmentThreadShell["latestRun"]>> | null;
    lastVisitedAt?: string | null;
    pullRequests?: Array<{ url: string }>;
  } = {},
): EnvironmentThreadShell {
  const request = options.request
    ? {
        id: options.request.id,
        kind: options.request.kind,
        createdAt: DateTime.makeUnsafe("2026-12-11T11:00:00.000Z"),
      }
    : null;
  const message = options.latestMessage
    ? {
        id: "m1",
        role: options.latestMessage.role,
        text: options.latestMessage.text,
        updatedAt: DateTime.makeUnsafe(options.latestMessage.at ?? "2026-12-11T11:30:00.000Z"),
      }
    : null;
  return {
    id,
    environmentId: "env-local",
    projectId: "project-1",
    title: id,
    updatedAt: "2026-12-11T11:30:00.000Z",
    archivedAt: null,
    deletedAt: null,
    settledOverride: null,
    snoozedUntil: null,
    snoozedAt: null,
    pinnedAt: null,
    runtime: options.runtime === undefined ? null : options.runtime,
    latestRun: options.latestRun === undefined ? null : options.latestRun,
    lastVisitedAt: options.lastVisitedAt ?? null,
    hasPendingApprovals: request !== null && request.kind !== "user_input",
    hasPendingUserInput: request?.kind === "user_input",
    pendingSubagentRequest: null,
    latestUserMessageAt: options.latestUserMessageAt ?? null,
    pullRequests: options.pullRequests ?? [],
    issues: [],
    interactionMode: "default",
    hasActionableProposedPlan: false,
    source: { pendingRuntimeRequest: request, latestVisibleMessage: message },
  } as unknown as EnvironmentThreadShell;
}

describe("deriveT3qCards", () => {
  it("makes approval and question cards from live requests, approvals first", () => {
    const cards = deriveT3qCards({
      threads: [
        shell("question", { request: { id: "r-q", kind: "user_input" } }),
        shell("approval", { request: { id: "r-a", kind: "command" } }),
      ],
      weights: NO_FEEDBACK,
      nowMs: NOW,
    });
    expect(cards.map((card) => [card.kind, card.requestId])).toEqual([
      ["approval", "r-a"],
      ["question", "r-q"],
    ]);
  });

  it("keeps a card's id when the agent rewrites its message", () => {
    const before = deriveT3qCards({
      threads: [
        shell("t", {
          latestMessage: { role: "assistant", text: "Should I merge the PR now?" },
          pullRequests: [{ url: "https://github.com/o/r/pull/1" }],
        }),
      ],
      weights: NO_FEEDBACK,
      nowMs: NOW,
    });
    const after = deriveT3qCards({
      threads: [
        shell("t", {
          latestMessage: { role: "assistant", text: "Do you want me to merge it, or wait for CI?" },
          pullRequests: [{ url: "https://github.com/o/r/pull/1" }],
        }),
      ],
      weights: NO_FEEDBACK,
      nowMs: NOW,
    });
    expect(before).toHaveLength(1);
    expect(after[0]?.id).toBe(before[0]?.id);
    expect(after[0]?.kind).toBe("ask");
  });

  it("drops an ask the user already replied to", () => {
    const cards = deriveT3qCards({
      threads: [
        shell("t", {
          latestMessage: {
            role: "assistant",
            text: "Should I deploy?",
            at: "2026-12-11T10:00:00.000Z",
          },
          latestUserMessageAt: "2026-12-11T10:05:00.000Z",
        }),
      ],
      weights: NO_FEEDBACK,
      nowMs: NOW,
    });
    expect(cards).toEqual([]);
  });

  it("makes a failure card for an unseen failed run", () => {
    const cards = deriveT3qCards({
      threads: [
        shell("broken", {
          runtime: { status: "failed", lastError: "Command exited with 1", activeRunId: null },
          latestRun: {
            runId: "run-1" as never,
            status: "failed",
            completedAt: "2026-12-11T11:00:00.000Z",
          },
        }),
      ],
      weights: NO_FEEDBACK,
      nowMs: NOW,
    });
    expect(cards.map((card) => [card.kind, card.excerpt])).toEqual([
      ["failed", "Command exited with 1"],
    ]);
  });
});

describe("asks", () => {
  it("needs a specific action kind, not just a question mark", () => {
    const vague = heuristicAskScorer({ text: "Anything else?", hasLaterReplies: false });
    expect(acceptAsk(vague, false)).toBe(false);
    const decide = heuristicAskScorer({
      text: "Which option do you prefer, A or B?",
      hasLaterReplies: false,
    });
    expect(decide.actionKind).toBe("decide");
    expect(acceptAsk(decide, false)).toBe(true);
  });

  it("uses the lower draft threshold when the draft text is known", () => {
    expect(
      acceptAsk(
        { actionForMe: 0, actionKind: "send_draft", unsentDraft: 0.5, draftKnown: true },
        false,
      ),
    ).toBe(true);
    expect(
      acceptAsk(
        { actionForMe: 0, actionKind: "send_draft", unsentDraft: 0.5, draftKnown: false },
        false,
      ),
    ).toBe(false);
  });
});

describe("records and feedback", () => {
  it("hides a resolved card for seven days, then lets it back", () => {
    const record: T3qRecord = {
      status: "resolved",
      at: new Date(NOW).toISOString(),
      projectKey: "p",
      kind: "ask",
    };
    expect(recordHides(record, NOW + RESOLVED_BLOCK_MS - 1)).toBe(true);
    expect(recordHides(record, NOW + RESOLVED_BLOCK_MS)).toBe(false);
  });

  it("brings a snoozed card back when its time comes", () => {
    const cards = deriveT3qCards({
      threads: [shell("t", { request: { id: "r", kind: "command" } })],
      weights: NO_FEEDBACK,
      nowMs: NOW,
    });
    const id = cards[0]!.id;
    const records = {
      [id]: {
        status: "snoozed",
        at: new Date(NOW).toISOString(),
        until: new Date(NOW + 1000).toISOString(),
        projectKey: "p",
        kind: "approval",
      } satisfies T3qRecord,
    };
    expect(visibleCards(cards, records, NOW)).toEqual([]);
    expect(visibleCards(cards, records, NOW + 1000)).toHaveLength(1);
  });

  it("keeps dismissal nudges within the fixed range", () => {
    let weights = NO_FEEDBACK;
    for (let index = 0; index < 20; index += 1) {
      weights = nudgeWeights(weights, { projectKey: "p", kind: "result" }, "not_relevant");
    }
    expect(weights.project.p).toBe(FEEDBACK_WEIGHT_RANGE.min);
    expect(weights.kind.result).toBe(FEEDBACK_WEIGHT_RANGE.min);
  });
});

describe("dayPartOf", () => {
  it("follows the local clock: morning from 3am, evening 6 to 9pm, night 9pm to 3am", () => {
    expect([2, 3, 4, 11, 12, 17, 18, 20, 21, 23, 0].map(dayPartOf)).toEqual([
      "night",
      "morning",
      "morning",
      "morning",
      "afternoon",
      "afternoon",
      "evening",
      "evening",
      "night",
      "night",
      "night",
    ]);
  });
});
