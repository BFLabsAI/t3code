import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import * as DateTime from "effect/DateTime";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";

/**
 * T3Q: the decision queue behind the Home page. Every card is something the user can act on.
 * Identity and ranking are plain code so a card never moves or duplicates because of wording.
 */
export type T3qKind = "approval" | "question" | "ask" | "failed" | "result";

/** What a missed ask wants from the user. "other" never makes a card on its own. */
export type T3qActionKind =
  | "approve"
  | "decide"
  | "review"
  | "sign_in"
  | "provide_info"
  | "send_draft"
  | "other";

export type T3qDismissReason = "already_handled" | "stale" | "not_relevant" | "wrong_context";

export const T3Q_DISMISS_REASONS: readonly T3qDismissReason[] = [
  "already_handled",
  "stale",
  "not_relevant",
  "wrong_context",
];

export interface T3qCard {
  /** Stable identity: kind, thread and the request, run or links it points at. Never wording. */
  readonly id: string;
  readonly kind: T3qKind;
  readonly threadKey: string;
  readonly thread: EnvironmentThreadShell;
  readonly projectKey: string;
  /** When the thing the card is about happened, for the time label and age. */
  readonly at: string;
  /** The live request this card answers, for approvals and questions. */
  readonly requestId: string | null;
  /** The latest message or error, already trimmed for a card. */
  readonly excerpt: string | null;
  readonly actionKind: T3qActionKind | null;
  readonly draftReady: boolean;
  readonly signals: {
    readonly security: boolean;
    readonly money: boolean;
    readonly urgent: boolean;
  };
  readonly score: number;
}

// ── Sweep: asks left in thread text that never became a formal request ──────────────────────

/** Fixed thresholds. A model scorer plugged in through `T3qAskScorer` uses the same ones. */
const T3Q_THRESHOLDS = {
  /** An unsent draft for the user to send. */
  unsentDraft: 0.65,
  /** The same, when the draft text itself is in the message. */
  unsentDraftKnown: 0.45,
  /** An action only the user can take; also needs a specific action kind. */
  actionForMe: 0.55,
  /** An ask the user already answered later in the thread is kept only at or above this. */
  withLaterReplies: 0.45,
} as const;

export interface T3qAskScore {
  readonly actionForMe: number;
  readonly actionKind: T3qActionKind;
  readonly unsentDraft: number;
  readonly draftKnown: boolean;
}

export interface T3qAskInput {
  readonly text: string;
  /** The user wrote in the thread after this message. */
  readonly hasLaterReplies: boolean;
}

/**
 * The seam for model scoring. v1 ships `heuristicAskScorer`; a model-backed scorer returns the
 * same shape and goes through the same thresholds in `acceptAsk`.
 */
export type T3qAskScorer = (input: T3qAskInput) => T3qAskScore;

const ASK_PATTERNS: ReadonlyArray<{
  readonly kind: T3qActionKind;
  readonly re: RegExp;
  readonly score: number;
}> = [
  {
    kind: "sign_in",
    re: /\b(sign in|signing in|log in|login|re-?authenticate|authorize|re-?connect|2fa|one-time code)\b/i,
    score: 0.7,
  },
  {
    kind: "approve",
    re: /\b(ok to|okay to|approve|go ahead|shall i|can i proceed|should i proceed|green light|confirm (that|this|before))\b/i,
    score: 0.7,
  },
  {
    kind: "decide",
    re: /\b(should i|do you want|would you like|which (one|option|approach)|do you prefer|would you prefer|or should|let me know (which|if|whether))\b/i,
    score: 0.65,
  },
  {
    kind: "provide_info",
    re: /\b(can you (send|share|provide|tell|paste|give)|i need (you|your)|please (send|share|provide|paste))\b/i,
    score: 0.62,
  },
  {
    kind: "review",
    re: /\b(please review|take a look|ready (for|to) review|review the|have a look|ready to try)\b/i,
    score: 0.58,
  },
];

const DRAFT_RE =
  /\b(here'?s (a|the|your) (draft|message|reply|email|post)|draft (below|reply|message|email)|ready to send)\b/i;

/** Rule-based scorer: phrases that hand the next step to the user, and a closing question. */
export const heuristicAskScorer: T3qAskScorer = ({ text }) => {
  const tail = text.slice(-1200);
  let actionKind: T3qActionKind = "other";
  let actionForMe = 0;
  for (const pattern of ASK_PATTERNS) {
    if (pattern.re.test(tail) && pattern.score > actionForMe) {
      actionKind = pattern.kind;
      actionForMe = pattern.score;
    }
  }
  if (/\?\s*$/.test(tail.trim())) actionForMe = Math.min(1, Math.max(actionForMe, 0.5) + 0.15);
  const draftKnown = /```|^>\s/m.test(tail);
  const unsentDraft = DRAFT_RE.test(tail) ? 0.7 : 0;
  if (unsentDraft > 0 && actionKind === "other") actionKind = "send_draft";
  return { actionForMe, actionKind, unsentDraft, draftKnown };
};

/** Whether a scored message becomes a card, by the fixed thresholds. */
export function acceptAsk(score: T3qAskScore, hasLaterReplies: boolean): boolean {
  const best = Math.max(score.actionForMe, score.unsentDraft);
  if (hasLaterReplies)
    return best >= T3Q_THRESHOLDS.withLaterReplies && score.actionKind !== "other";
  const draftThreshold = score.draftKnown
    ? T3Q_THRESHOLDS.unsentDraftKnown
    : T3Q_THRESHOLDS.unsentDraft;
  if (score.unsentDraft >= draftThreshold) return true;
  return score.actionForMe >= T3Q_THRESHOLDS.actionForMe && score.actionKind !== "other";
}

// ── Identity ───────────────────────────────────────────────────────────────────────────────

function threadKeyOf(thread: Pick<EnvironmentThreadShell, "environmentId" | "id">): string {
  return `${thread.environmentId}:${thread.id}`;
}

/** The links a thread points at, sorted, so the same thread and links give the same id. */
function linkAnchor(thread: EnvironmentThreadShell): string {
  const urls = [
    ...thread.pullRequests.map((link) => link.url),
    ...(thread.issues ?? []).map((link) => link.url),
  ].toSorted();
  return urls.length === 0 ? "thread" : urls.join("|");
}

function t3qCardId(kind: T3qKind, thread: EnvironmentThreadShell, anchor: string): string {
  return `t3q:${kind}:${threadKeyOf(thread)}:${anchor}`;
}

// ── Ranking ────────────────────────────────────────────────────────────────────────────────

const KIND_BASE: Readonly<Record<T3qKind, number>> = {
  approval: 100,
  question: 90,
  ask: 70,
  failed: 60,
  result: 40,
};

const SECURITY_RE =
  /\b(token|secret|credential|password|api key|leak|exposed|vulnerab|cve-|permission|ssh key|revoke)\w*/i;
const MONEY_RE =
  /(\$\s?\d|€\s?\d|\b(billing|invoice|payment|pricing|plan upgrade|downgrade|subscription|refund|charge)\b)/i;
const URGENT_RE =
  /\b(urgent|asap|today|tonight|deadline|by (eod|end of day|monday|tuesday|wednesday|thursday|friday|tomorrow)|blocking|blocked|before (the )?(release|launch|deploy))\b/i;

export interface T3qFeedbackWeights {
  readonly project: Readonly<Record<string, number>>;
  readonly kind: Readonly<Partial<Record<T3qKind, number>>>;
}

export const NO_FEEDBACK: T3qFeedbackWeights = { project: {}, kind: {} };

/** Each weight stays in this range, and the feedback part of a score in ±FEEDBACK_SCORE_SPAN. */
export const FEEDBACK_WEIGHT_RANGE = { min: -1, max: 1 } as const;
const FEEDBACK_SCORE_SPAN = 15;

const REASON_NUDGE: Readonly<Record<T3qDismissReason, number>> = {
  already_handled: -0.05,
  stale: -0.2,
  not_relevant: -0.35,
  wrong_context: -0.25,
};
/** Acting on a card (answer or done) is a small vote that cards like it matter. */
export const ACTED_NUDGE = 0.1;

export function clampWeight(value: number): number {
  return Math.min(FEEDBACK_WEIGHT_RANGE.max, Math.max(FEEDBACK_WEIGHT_RANGE.min, value));
}

export function nudgeWeights(
  weights: T3qFeedbackWeights,
  target: { readonly projectKey: string; readonly kind: T3qKind },
  delta: number | T3qDismissReason,
): T3qFeedbackWeights {
  const amount = typeof delta === "number" ? delta : REASON_NUDGE[delta];
  return {
    project: {
      ...weights.project,
      [target.projectKey]: clampWeight((weights.project[target.projectKey] ?? 0) + amount),
    },
    kind: {
      ...weights.kind,
      [target.kind]: clampWeight((weights.kind[target.kind] ?? 0) + amount),
    },
  };
}

function scoreCard(
  card: Omit<T3qCard, "score">,
  weights: T3qFeedbackWeights,
  nowMs: number,
): number {
  let score = KIND_BASE[card.kind];
  if (card.kind === "approval" || card.kind === "question") {
    const request = card.thread.source.pendingRuntimeRequest;
    if (request?.blocking !== false) score += 10;
  }
  // Older items rise a little, up to a day.
  const ageMs = nowMs - Date.parse(card.at);
  if (Number.isFinite(ageMs) && ageMs > 0) score += Math.min(8, ageMs / (3 * 60 * 60 * 1000));
  if (card.signals.urgent) score += 8;
  if (card.signals.security) score += 12;
  if (card.signals.money) score += 8;
  if (card.draftReady) score += 5;
  if (card.thread.pinnedAt != null) score += 6;
  const feedback =
    ((weights.project[card.projectKey] ?? 0) + (weights.kind[card.kind] ?? 0)) *
    (FEEDBACK_SCORE_SPAN / 2);
  score += Math.max(-FEEDBACK_SCORE_SPAN, Math.min(FEEDBACK_SCORE_SPAN, feedback));
  return score;
}

// ── Derivation ─────────────────────────────────────────────────────────────────────────────

function excerptOf(text: string | null | undefined, max = 240): string | null {
  if (!text) return null;
  const flat = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#*_`>]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (flat.length === 0) return null;
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/** The latest message's text, when the agent wrote it and the user has not replied since. */
function latestAgentMessage(thread: EnvironmentThreadShell): {
  readonly text: string;
  readonly at: string;
  readonly hasLaterReplies: boolean;
} | null {
  const message = thread.source.latestVisibleMessage;
  if (message === null || message.role !== "assistant") return null;
  const at = DateTime.formatIso(message.updatedAt);
  const userAt = thread.latestUserAuthoredMessageAt ?? thread.latestUserMessageAt;
  const hasLaterReplies = userAt != null && Date.parse(userAt) > Date.parse(at);
  return { text: message.text, at, hasLaterReplies };
}

function dateOf(value: DateTime.Utc): string {
  return DateTime.formatIso(value);
}

export interface DeriveT3qInput {
  readonly threads: readonly EnvironmentThreadShell[];
  readonly weights: T3qFeedbackWeights;
  readonly nowMs: number;
  readonly scorer?: T3qAskScorer;
}

/** Threads that are open to the queue: not archived, deleted, settled or snoozed. */
function isQueueCandidate(thread: EnvironmentThreadShell, nowIso: string): boolean {
  if (thread.archivedAt !== null || thread.deletedAt !== null) return false;
  if (thread.settledOverride === "settled") return false;
  return !effectiveSnoozed(thread, { now: nowIso });
}

/** One card per thing to act on, ranked. Records (done, snoozed, dismissed) are applied later. */
export function deriveT3qCards(input: DeriveT3qInput): T3qCard[] {
  const { weights, nowMs } = input;
  const scorer = input.scorer ?? heuristicAskScorer;
  const nowIso = new Date(nowMs).toISOString();
  const cards: T3qCard[] = [];

  for (const thread of input.threads) {
    if (!isQueueCandidate(thread, nowIso)) continue;
    const projectKey = `${thread.environmentId}:${thread.projectId}`;
    const request = thread.source.pendingRuntimeRequest;
    const latest = latestAgentMessage(thread);
    const base = {
      threadKey: threadKeyOf(thread),
      thread,
      projectKey,
      actionKind: null,
      draftReady: false,
    } as const;
    const signalsFor = (text: string) => ({
      security: SECURITY_RE.test(text),
      money: MONEY_RE.test(text),
      urgent: URGENT_RE.test(text),
    });
    const push = (card: Omit<T3qCard, "score">) => {
      cards.push({ ...card, score: scoreCard(card, weights, nowMs) });
    };

    // 1. Live requests: a permission prompt or a question the agent is waiting on. A subagent's
    // request has no request on this thread, so its card can only open the chat.
    const subagent = thread.pendingSubagentRequest ?? null;
    if (
      request !== null ||
      subagent !== null ||
      thread.hasPendingApprovals ||
      thread.hasPendingUserInput
    ) {
      const asksQuestion =
        request !== null
          ? request.kind === "user_input"
          : subagent === "user_input" || thread.hasPendingUserInput;
      const kind = asksQuestion ? "question" : "approval";
      push({
        ...base,
        id: t3qCardId(kind, thread, request?.id ?? "subagent"),
        kind,
        at:
          request !== null
            ? asksQuestion
              ? (thread.pendingUserInputAt ?? dateOf(request.createdAt))
              : dateOf(request.createdAt)
            : thread.updatedAt,
        requestId: request?.id ?? null,
        excerpt: null,
        signals: signalsFor(`${thread.title} ${latest?.text ?? ""}`),
      });
      continue;
    }

    if (isThreadWorking(thread)) continue;

    // 2. Failures the user has not looked at.
    const status = resolveThreadListRowStatus(thread);
    if (status === "failed" || status === "limited") {
      const error = thread.runtime?.lastError ?? null;
      push({
        ...base,
        id: t3qCardId("failed", thread, thread.latestRun?.runId ?? "runtime"),
        kind: "failed",
        at: thread.latestRun?.completedAt ?? thread.runtime?.updatedAt ?? thread.updatedAt,
        requestId: null,
        excerpt: excerptOf(error),
        signals: signalsFor(`${thread.title} ${error ?? ""}`),
      });
      continue;
    }

    // 3. The sweep: an ask the agent left in its last message. Later replies are read first.
    if (latest !== null) {
      const score = scorer({ text: latest.text, hasLaterReplies: latest.hasLaterReplies });
      if (acceptAsk(score, latest.hasLaterReplies) && !latest.hasLaterReplies) {
        push({
          ...base,
          id: t3qCardId("ask", thread, linkAnchor(thread)),
          kind: "ask",
          at: latest.at,
          requestId: null,
          excerpt: excerptOf(latest.text),
          actionKind: score.actionKind,
          draftReady: score.unsentDraft > 0,
          signals: signalsFor(`${thread.title} ${latest.text}`),
        });
        continue;
      }
    }

    // 4. A finished result the user has not opened.
    if (hasUnseenCompletion(thread) && thread.latestRun !== null) {
      push({
        ...base,
        id: t3qCardId("result", thread, thread.latestRun.runId),
        kind: "result",
        at: thread.latestRun.completedAt ?? thread.updatedAt,
        requestId: null,
        excerpt: excerptOf(latest?.text),
        signals: signalsFor(`${thread.title} ${latest?.text ?? ""}`),
      });
    }
  }

  return cards.toSorted((a, b) => b.score - a.score || b.at.localeCompare(a.at));
}

// ── Records: done, snoozed and dismissed cards ─────────────────────────────────────────────

export type T3qRecordStatus = "resolved" | "snoozed" | "dismissed";

export interface T3qRecord {
  readonly status: T3qRecordStatus;
  readonly at: string;
  /** Snoozed cards come back at this time. */
  readonly until?: string;
  readonly reason?: T3qDismissReason;
  readonly note?: string;
  readonly projectKey: string;
  readonly kind: T3qKind;
}

/** A done or dismissed card stays gone, and stops blocking a new card with its id after this. */
export const RESOLVED_BLOCK_MS = 7 * 24 * 60 * 60 * 1000;

export function recordHides(record: T3qRecord | undefined, nowMs: number): boolean {
  if (record === undefined) return false;
  if (record.status === "snoozed") {
    const until = Date.parse(record.until ?? "");
    return Number.isFinite(until) && until > nowMs;
  }
  const at = Date.parse(record.at);
  return Number.isFinite(at) && nowMs - at < RESOLVED_BLOCK_MS;
}

/** Drops records that no longer hide anything, so storage stays small. */
export function pruneRecords(
  records: Readonly<Record<string, T3qRecord>>,
  nowMs: number,
): Record<string, T3qRecord> {
  return Object.fromEntries(
    Object.entries(records).filter(([, record]) => recordHides(record, nowMs)),
  );
}

export function visibleCards(
  cards: readonly T3qCard[],
  records: Readonly<Record<string, T3qRecord>>,
  nowMs: number,
): T3qCard[] {
  return cards.filter((card) => !recordHides(records[card.id], nowMs));
}

// ── Active section ─────────────────────────────────────────────────────────────────────────

export interface T3qActiveProject {
  readonly projectKey: string;
  readonly running: number;
  readonly latestAt: string;
  readonly environmentId: string;
  /** The thread to open from the row: the running one, else the latest. */
  readonly thread: EnvironmentThreadShell;
}

const ACTIVE_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Projects with work running now or in the last day, most recent first. */
export function deriveActiveProjects(
  threads: readonly EnvironmentThreadShell[],
  nowMs: number,
  limit = 6,
): T3qActiveProject[] {
  const byProject = new Map<
    string,
    { running: EnvironmentThreadShell[]; latest: EnvironmentThreadShell }
  >();
  for (const thread of threads) {
    if (thread.archivedAt !== null || thread.deletedAt !== null) continue;
    const working = isThreadWorking(thread) && thread.runtime !== null;
    const updatedMs = Date.parse(thread.updatedAt);
    if (!working && !(nowMs - updatedMs < ACTIVE_WINDOW_MS)) continue;
    const key = `${thread.environmentId}:${thread.projectId}`;
    const entry = byProject.get(key) ?? { running: [], latest: thread };
    if (working) entry.running.push(thread);
    if (thread.updatedAt > entry.latest.updatedAt) entry.latest = thread;
    byProject.set(key, entry);
  }
  return [...byProject.entries()]
    .map(([projectKey, entry]) => {
      const lead = entry.running[0] ?? entry.latest;
      return {
        projectKey,
        running: entry.running.length,
        latestAt: entry.latest.updatedAt,
        environmentId: lead.environmentId,
        thread: lead,
      };
    })
    .toSorted((a, b) => b.running - a.running || b.latestAt.localeCompare(a.latestAt))
    .slice(0, limit);
}

// ── Greeting ───────────────────────────────────────────────────────────────────────────────

export type DayPart = "morning" | "afternoon" | "evening" | "night";

/** By the Mac's local clock: morning from 3am, evening 6 to 9pm, night 9pm to 3am. */
export function dayPartOf(hour: number): DayPart {
  if (hour >= 3 && hour < 12) return "morning";
  if (hour >= 12 && hour < 18) return "afternoon";
  if (hour >= 18 && hour < 21) return "evening";
  return "night";
}

/** Picks an index in [0, length) from a [0, 1) random value, avoiding the previous pick. */
export function pickIndex(length: number, random: number, previous: number | null): number {
  if (length <= 1) return 0;
  const index = Math.min(length - 1, Math.floor(random * length));
  return index === previous ? (index + 1) % length : index;
}
