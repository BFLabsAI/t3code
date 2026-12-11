import { create } from "zustand";

import { subscribeLocalStorageKey } from "../../hooks/useLocalStorage";
import {
  ACTED_NUDGE,
  clampWeight,
  NO_FEEDBACK,
  nudgeWeights,
  pruneRecords,
  type T3qCard,
  type T3qDismissReason,
  type T3qFeedbackWeights,
  type T3qKind,
  type T3qRecord,
} from "./t3q.logic";

/**
 * T3Q state kept on this device: done, snoozed and dismissed cards, and the ranking nudges
 * dismissals leave. Answers go to the server through thread commands; this store never does.
 * A synced store would sit behind the same `commit` seam.
 */
const STORAGE_KEY = "t3code:home-t3q:v1";

interface PersistedT3q {
  readonly records: Readonly<Record<string, T3qRecord>>;
  readonly weights: T3qFeedbackWeights;
  readonly name: string | null;
}

const EMPTY: PersistedT3q = { records: {}, weights: NO_FEEDBACK, name: null };

function sanitizeWeights(value: unknown): T3qFeedbackWeights {
  if (!value || typeof value !== "object") return NO_FEEDBACK;
  const read = (table: unknown) =>
    Object.fromEntries(
      Object.entries(table && typeof table === "object" ? table : {}).flatMap(([key, weight]) =>
        typeof weight === "number" && Number.isFinite(weight) ? [[key, clampWeight(weight)]] : [],
      ),
    );
  const source = value as { project?: unknown; kind?: unknown };
  return { project: read(source.project), kind: read(source.kind) };
}

function readPersisted(): PersistedT3q {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as Partial<PersistedT3q> | null;
    if (!parsed || typeof parsed !== "object") return EMPTY;
    return {
      records: pruneRecords(
        parsed.records && typeof parsed.records === "object" ? parsed.records : {},
        Date.now(),
      ),
      weights: sanitizeWeights(parsed.weights),
      name: typeof parsed.name === "string" && parsed.name.trim() ? parsed.name.trim() : null,
    };
  } catch {
    return EMPTY;
  }
}

function writePersisted(state: PersistedT3q): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

/** A card answered from Home, shown as a receipt until the page is left. */
export interface T3qReceipt {
  readonly card: T3qCard;
  readonly answer: string;
  readonly at: string;
  readonly status: "sending" | "sent";
}

interface T3qState extends PersistedT3q {
  readonly receipts: Readonly<Record<string, T3qReceipt>>;
  readonly resolve: (card: T3qCard) => boolean;
  readonly snooze: (card: T3qCard, until: Date) => boolean;
  readonly dismiss: (card: T3qCard, reason: T3qDismissReason, note: string) => boolean;
  readonly undo: (cardId: string) => void;
  readonly setName: (name: string) => void;
  readonly beginReceipt: (card: T3qCard, answer: string) => void;
  readonly settleReceipt: (cardId: string, ok: boolean) => void;
  readonly clearReceipt: (cardId: string) => void;
}

export const useT3qStore = create<T3qState>()((set, get) => {
  /**
   * Optimistic: the card goes at once, and comes back if the write is refused.
   * Returns whether the change stuck.
   */
  const commit = (next: Partial<PersistedT3q>): boolean => {
    const previous = get();
    const merged: PersistedT3q = {
      records: next.records ?? previous.records,
      weights: next.weights ?? previous.weights,
      name: next.name === undefined ? previous.name : next.name,
    };
    set(merged);
    if (writePersisted(merged)) return true;
    set({ records: previous.records, weights: previous.weights, name: previous.name });
    return false;
  };
  const record = (
    card: T3qCard,
    entry: Omit<T3qRecord, "at" | "projectKey" | "kind">,
    nudge: number | T3qDismissReason | null,
  ) => {
    const { records, weights } = get();
    const target: { projectKey: string; kind: T3qKind } = {
      projectKey: card.projectKey,
      kind: card.kind,
    };
    return commit({
      records: {
        ...pruneRecords(records, Date.now()),
        [card.id]: { ...entry, at: new Date().toISOString(), ...target },
      },
      weights: nudge === null ? weights : nudgeWeights(weights, target, nudge),
    });
  };
  return {
    ...readPersisted(),
    receipts: {},
    resolve: (card) => record(card, { status: "resolved" }, ACTED_NUDGE),
    snooze: (card, until) => record(card, { status: "snoozed", until: until.toISOString() }, null),
    dismiss: (card, reason, note) =>
      record(
        card,
        {
          status: "dismissed",
          reason,
          ...(note.trim() ? { note: note.trim().slice(0, 500) } : {}),
        },
        reason,
      ),
    undo: (cardId) => {
      const { [cardId]: _removed, ...rest } = get().records;
      commit({ records: rest });
    },
    setName: (name) => {
      commit({ name: name.trim() ? name.trim().slice(0, 60) : null });
    },
    beginReceipt: (card, answer) =>
      set((state) => ({
        receipts: {
          ...state.receipts,
          [card.id]: { card, answer, at: new Date().toISOString(), status: "sending" },
        },
      })),
    settleReceipt: (cardId, ok) =>
      set((state) => {
        const receipt = state.receipts[cardId];
        if (!receipt) return state;
        if (!ok) {
          const { [cardId]: _dropped, ...rest } = state.receipts;
          return { receipts: rest };
        }
        return { receipts: { ...state.receipts, [cardId]: { ...receipt, status: "sent" } } };
      }),
    clearReceipt: (cardId) =>
      set((state) => {
        const { [cardId]: _dropped, ...rest } = state.receipts;
        return { receipts: rest };
      }),
  };
});

/** Acting on a card through its thread counts as useful feedback for its project and kind. */
export function noteCardActedOn(card: T3qCard): void {
  const { weights } = useT3qStore.getState();
  const next = nudgeWeights(weights, card, ACTED_NUDGE);
  useT3qStore.setState({ weights: next });
  const { records, name } = useT3qStore.getState();
  writePersisted({ records, weights: next, name });
}

if (typeof window !== "undefined") {
  const unsubscribe = subscribeLocalStorageKey(STORAGE_KEY, () => {
    useT3qStore.setState(readPersisted());
  });
  import.meta.hot?.dispose(unsubscribe);
}
