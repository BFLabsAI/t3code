import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import {
  derivePendingThreadRequests,
  type ThreadPendingApproval,
  type ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import type { ProviderApprovalDecision, RuntimeRequestId } from "@t3tools/contracts";
import { useRouter } from "@tanstack/react-router";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import {
  AlertTriangleIcon,
  ArrowUpRightIcon,
  BotIcon,
  BellIcon,
  CheckIcon,
  ChevronRightIcon,
  CircleCheckBigIcon,
  CircleSlashIcon,
  MessageCircleQuestionIcon,
  ReplyIcon,
  SendIcon,
  ShieldCheckIcon,
  TerminalIcon,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";

import { m } from "~/i18n/messages";
import { newMessageId } from "~/lib/utils";
import { useQuietThreadProjection } from "../../state/entities";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { buildThreadRouteParams } from "../../threadRoutes";
import { formatRelativeTimeLabel } from "../../timestampFormat";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { toastManager } from "../ui/toast";
import {
  T3Q_DISMISS_REASONS,
  type T3qActionKind,
  type T3qCard,
  type T3qDismissReason,
  type T3qKind,
} from "./t3q.logic";
import { noteCardActedOn, useT3qStore, type T3qReceipt } from "./t3qStore";

const KIND_ICONS: Readonly<Record<T3qKind, LucideIcon>> = {
  approval: ShieldCheckIcon,
  question: MessageCircleQuestionIcon,
  ask: BotIcon,
  failed: AlertTriangleIcon,
  result: CircleCheckBigIcon,
};

export function KindIcon({ kind, className }: { kind: T3qKind; className?: string }) {
  const Icon = KIND_ICONS[kind];
  return (
    <span
      className={`flex size-7 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-card ${className ?? ""}`}
    >
      <Icon
        className={
          kind === "failed"
            ? "size-3.5 text-destructive-foreground"
            : "size-3.5 text-(--home-accent)"
        }
      />
    </span>
  );
}

function useKindStatusLabel() {
  const gt = useGT();
  return (kind: T3qKind, actionKind: T3qActionKind | null): string => {
    switch (kind) {
      case "approval":
        return gt`needs your ok`;
      case "question":
        return gt`asked a question`;
      case "failed":
        return gt`run failed`;
      case "result":
        return gt`ready to review`;
      case "ask":
        switch (actionKind) {
          case "approve":
            return gt`waiting on your go-ahead`;
          case "decide":
            return gt`needs a decision`;
          case "review":
            return gt`ready to review`;
          case "sign_in":
            return gt`needs you to sign in`;
          case "provide_info":
            return gt`needs info from you`;
          case "send_draft":
            return gt`has a draft for you`;
          default:
            return gt`left you a question`;
        }
    }
  };
}

function tomorrowMorning(now: Date): Date {
  const next = new Date(now);
  next.setDate(next.getDate() + 1);
  next.setHours(9, 0, 0, 0);
  return next;
}

function nextMonday(now: Date): Date {
  const next = new Date(now);
  next.setDate(next.getDate() + ((8 - next.getDay()) % 7 || 7));
  next.setHours(9, 0, 0, 0);
  return next;
}

interface CardShellProps {
  readonly card: T3qCard;
  readonly projectLabel: string;
  readonly nowMs: number;
  readonly children: React.ReactNode;
  readonly actions?: boolean;
}

function CardShell({ card, projectLabel, nowMs, children, actions = true }: CardShellProps) {
  const gt = useGT();
  const resolve = useMessages();
  const statusLabel = useKindStatusLabel();
  const resolveCard = useT3qStore((state) => state.resolve);
  const snooze = useT3qStore((state) => state.snooze);
  const reportRefused = () =>
    toastManager.add({ type: "error", title: gt`Couldn’t save that change. The card is back.` });
  return (
    <article
      className="overflow-hidden rounded-xl border border-border bg-card text-card-foreground transition-shadow data-[flash=true]:ring-2 data-[flash=true]:ring-(--home-accent)"
      data-t3q-card={card.id}
    >
      <header className="flex items-center gap-3 border-b border-border/70 bg-muted/40 px-4 py-2.5">
        <KindIcon kind={card.kind} className="size-6 rounded-md" />
        <h3 className="min-w-0 flex-1 truncate font-medium text-sm">{card.thread.title}</h3>
        <span className="shrink-0 font-mono text-2xs text-muted-foreground tabular-nums">
          {formatRelativeTimeLabel(card.at, nowMs, resolve)}
        </span>
        {actions ? (
          <div className="flex shrink-0 items-center gap-0.5">
            <Menu>
              <MenuTrigger
                render={
                  <Button size="icon-xs" variant="ghost-muted" aria-label={gt`Snooze card`} />
                }
              >
                <BellIcon />
              </MenuTrigger>
              <MenuPopup align="end">
                {[
                  { label: gt`For an hour`, until: () => new Date(Date.now() + 60 * 60 * 1000) },
                  { label: gt`Until tomorrow morning`, until: () => tomorrowMorning(new Date()) },
                  { label: gt`Until next week`, until: () => nextMonday(new Date()) },
                ].map((option) => (
                  <MenuItem
                    key={option.label}
                    onClick={() => {
                      if (!snooze(card, option.until())) reportRefused();
                    }}
                  >
                    {option.label}
                  </MenuItem>
                ))}
              </MenuPopup>
            </Menu>
            <DismissMenu card={card} onRefused={reportRefused} />
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`Mark done`}
              onClick={() => {
                if (!resolveCard(card)) reportRefused();
              }}
            >
              <CheckIcon />
            </Button>
          </div>
        ) : null}
      </header>
      <div className="flex flex-col gap-3 px-4 py-3.5">
        <div className="flex min-w-0 items-center gap-1.5 text-sm">
          <span className="truncate font-medium">{projectLabel}</span>
          <ChevronRightIcon className="size-3 shrink-0 text-muted-foreground" />
          <span className="truncate text-muted-foreground">
            {statusLabel(card.kind, card.actionKind)}
          </span>
        </div>
        {children}
      </div>
    </article>
  );
}

function DismissMenu({ card, onRefused }: { card: T3qCard; onRefused: () => void }) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const dismissCard = useT3qStore((state) => state.dismiss);
  const dismiss = (reason: T3qDismissReason) => {
    setOpen(false);
    if (!dismissCard(card, reason, note)) onRefused();
  };
  const reasons: Readonly<Record<T3qDismissReason, { title: string; detail: string }>> = {
    already_handled: { title: gt`Already handled`, detail: gt`Replied or done elsewhere` },
    stale: { title: gt`Stale suggestion`, detail: gt`Outdated info` },
    not_relevant: { title: gt`Not relevant`, detail: gt`Stop surfacing this` },
    wrong_context: { title: gt`Wrong context`, detail: gt`Wrong project or wrong options` },
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button size="icon-xs" variant="ghost-muted" aria-label={gt`Dismiss card`} />}
      >
        <CircleSlashIcon />
      </PopoverTrigger>
      <PopoverPopup align="end" padding="compact" width="sm" aria-label={gt`Dismiss card`}>
        <p className="px-1 pb-1.5 text-2xs text-muted-foreground">
          <T>Dismiss · teaches the queue</T>
        </p>
        <div className="flex flex-col">
          {T3Q_DISMISS_REASONS.map((reason) => (
            <button
              key={reason}
              type="button"
              className="flex cursor-pointer flex-col items-start rounded-md px-2 py-1.5 text-start hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
              onClick={() => dismiss(reason)}
            >
              <span className="font-medium text-sm">{reasons[reason].title}</span>
              <span className="text-muted-foreground text-xs">{reasons[reason].detail}</span>
            </button>
          ))}
        </div>
        <form
          className="mt-1.5 border-t border-border/70 pt-2"
          onSubmit={(event) => {
            event.preventDefault();
            dismiss("already_handled");
          }}
        >
          <Input
            size="sm"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder={gt`Optional note (e.g. replied on Slack)`}
            aria-label={gt`Optional note`}
          />
        </form>
      </PopoverPopup>
    </Popover>
  );
}

function useOpenThread(card: T3qCard) {
  const router = useRouter();
  return () =>
    router.navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(card.thread.environmentId, card.thread.id)),
    });
}

function ReplyBox({
  placeholder,
  onSend,
  onCancel,
}: {
  placeholder: string;
  onSend: (text: string) => void;
  onCancel: () => void;
}) {
  const gt = useGT();
  const [text, setText] = useState("");
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim()) onSend(text.trim());
      }}
    >
      <Input
        autoFocus
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") onCancel();
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        className="flex-1"
      />
      <Button type="submit" size="sm" disabled={!text.trim()} aria-label={gt`Send`}>
        <SendIcon />
      </Button>
    </form>
  );
}

/** Sends a typed message into an idle thread, the way the chat composer would. */
function useSendThreadMessage(card: T3qCard) {
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  return async (text: string) => {
    const result = await startTurn({
      environmentId: card.thread.environmentId,
      input: {
        threadId: card.thread.id,
        message: { messageId: newMessageId(), role: "user", text, attachments: [] },
        runtimeMode: card.thread.runtimeMode,
        interactionMode: card.thread.interactionMode,
        dispatchMode: "auto",
      },
    });
    return result;
  };
}

/** Optimistic receipt: shown at once, removed with an error toast if the server refuses. */
function useSubmitWithReceipt(card: T3qCard) {
  const beginReceipt = useT3qStore((state) => state.beginReceipt);
  const settleReceipt = useT3qStore((state) => state.settleReceipt);
  return async (
    answer: string,
    send: () => Promise<AtomCommandResult<unknown, unknown> | undefined>,
  ) => {
    beginReceipt(card, answer);
    const result = await send();
    if (result === undefined) {
      settleReceipt(card.id, false);
      toastManager.add({
        type: "error",
        title: m(msg("This connection can’t answer for that thread.")),
      });
      return;
    }
    if (result._tag === "Failure") {
      settleReceipt(card.id, false);
      if (!isAtomCommandInterrupted(result)) {
        toastManager.add({
          type: "error",
          title: m(msg("The agent didn’t take that answer.")),
          description:
            thrownErrorMessage(squashAtomCommandFailure(result), m) ??
            m(msg("Open the chat to try again.")),
        });
      }
      return;
    }
    settleReceipt(card.id, true);
    noteCardActedOn(card);
  };
}

function ApprovalBody({ card, approval }: { card: T3qCard; approval: ThreadPendingApproval }) {
  const gt = useGT();
  const respond = useOrchestrationCommand(threadEnvironment.respondToApproval, {
    reportFailure: false,
  });
  const submit = useSubmitWithReceipt(card);
  const openThread = useOpenThread(card);
  const [replying, setReplying] = useState(false);
  const decisions = new Set<ProviderApprovalDecision>(
    approval.options?.map((option) => option.decision) ?? ["accept", "acceptForSession", "decline"],
  );
  const alwaysDecision: ProviderApprovalDecision | null = decisions.has("acceptAlways")
    ? "acceptAlways"
    : decisions.has("acceptForSession")
      ? "acceptForSession"
      : null;
  const live = approval.responseCapability === "live";
  const send = (label: string, decision: ProviderApprovalDecision, feedback?: string) =>
    void submit(label, () =>
      respond({
        environmentId: card.thread.environmentId,
        input: {
          threadId: card.thread.id,
          requestId: approval.requestId as RuntimeRequestId,
          decision,
          ...(feedback === undefined ? {} : { feedback }),
        },
      }),
    );
  const approveLabel = gt({ context: "button, approve a command" })`Approve`;
  const alwaysLabel = gt`Always allow`;
  const declineLabel = gt({ context: "button, decline a command" })`Decline`;
  return (
    <>
      <div className="rounded-lg border border-border/70 bg-background/60 p-3">
        <div className="mb-2 flex items-center gap-1.5 text-muted-foreground text-xs">
          <TerminalIcon className="size-3.5" />
          {approval.requestKind === "command" ? <T>Run command</T> : <T>Permission</T>}
        </div>
        {approval.detail ? (
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted/60 px-3 py-2 font-mono text-xs">
            {approval.detail}
          </pre>
        ) : null}
        {approval.reason ? (
          <p className="mt-2 text-muted-foreground text-xs">{approval.reason}</p>
        ) : null}
      </div>
      {replying ? (
        <ReplyBox
          placeholder={gt`Tell the agent what to do instead…`}
          onCancel={() => setReplying(false)}
          onSend={(text) => send(text, "decline", text)}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={!live} onClick={() => send(approveLabel, "accept")}>
            {approveLabel}
          </Button>
          {alwaysDecision ? (
            <Button
              size="sm"
              variant="outline"
              disabled={!live}
              onClick={() => send(alwaysLabel, alwaysDecision)}
            >
              {alwaysLabel}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="outline"
            disabled={!live}
            onClick={() => send(declineLabel, "decline")}
          >
            {declineLabel}
          </Button>
          {approval.supportsFeedback && live ? (
            <Button size="sm" variant="outline" onClick={() => setReplying(true)}>
              <ReplyIcon />
              <T>Reply</T>
            </Button>
          ) : null}
          <Button size="sm" variant="outline" onClick={() => void openThread()}>
            <T>Open chat</T>
          </Button>
        </div>
      )}
    </>
  );
}

function QuestionBody({ card, input }: { card: T3qCard; input: ThreadPendingUserInput }) {
  const gt = useGT();
  const respond = useOrchestrationCommand(threadEnvironment.respondToUserInput, {
    reportFailure: false,
  });
  const submit = useSubmitWithReceipt(card);
  const openThread = useOpenThread(card);
  const [typing, setTyping] = useState(false);
  const question = input.questions[0];
  // One single-choice question answers on the card; anything richer opens the chat.
  const quick =
    input.questions.length === 1 &&
    question !== undefined &&
    !question.multiSelect &&
    input.responseCapability === "live";
  const send = (label: string, value: string) => {
    if (!question) return;
    void submit(label, () =>
      respond({
        environmentId: card.thread.environmentId,
        input: {
          threadId: card.thread.id,
          requestId: input.requestId as RuntimeRequestId,
          answers: { [question.id]: value },
        },
      }),
    );
  };
  return (
    <>
      <div className="rounded-lg border border-border/70 bg-background/60 p-3">
        {input.questions.map((entry) => (
          <div key={entry.id} className="not-first:mt-2">
            <p className="text-muted-foreground text-xs">{entry.header}</p>
            <p className="mt-0.5 text-sm">{entry.question}</p>
          </div>
        ))}
      </div>
      {typing && quick ? (
        <ReplyBox
          placeholder={gt`Type your answer…`}
          onCancel={() => setTyping(false)}
          onSend={(text) => send(text, text)}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {quick && question
            ? question.options.map((option, index) => (
                <Button
                  key={option.value ?? option.label}
                  size="sm"
                  variant={index === 0 ? "default" : "outline"}
                  title={option.description}
                  onClick={() => send(option.label, option.value ?? option.label)}
                >
                  {option.label}
                </Button>
              ))
            : null}
          {quick && question?.allowCustomAnswer !== false ? (
            <Button size="sm" variant="outline" onClick={() => setTyping(true)}>
              <ReplyIcon />
              <T>Other…</T>
            </Button>
          ) : null}
          <Button size="sm" variant="outline" onClick={() => void openThread()}>
            {quick ? <T>Open chat</T> : <T>Answer in chat</T>}
          </Button>
        </div>
      )}
    </>
  );
}

function MessageBody({ card }: { card: T3qCard }) {
  const gt = useGT();
  const openThread = useOpenThread(card);
  const sendMessage = useSendThreadMessage(card);
  const submit = useSubmitWithReceipt(card);
  const [replying, setReplying] = useState(false);
  return (
    <>
      {card.excerpt ? (
        <p
          className={
            card.kind === "failed"
              ? "line-clamp-4 font-mono text-destructive-foreground text-xs"
              : "line-clamp-4 text-muted-foreground text-sm"
          }
        >
          {card.excerpt}
        </p>
      ) : null}
      {replying ? (
        <ReplyBox
          placeholder={gt`Reply to the agent…`}
          onCancel={() => setReplying(false)}
          onSend={(text) => void submit(text, () => sendMessage(text))}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {card.kind === "failed" ? (
            <Button
              size="sm"
              onClick={() => {
                const retry = gt`Please try again.`;
                void submit(retry, () => sendMessage(retry));
              }}
            >
              <T>Ask to retry</T>
            </Button>
          ) : null}
          <Button size="sm" variant="outline" onClick={() => setReplying(true)}>
            <ReplyIcon />
            <T>Reply</T>
          </Button>
          <Button
            size="sm"
            variant={card.kind === "failed" ? "outline" : "default"}
            onClick={() => void openThread()}
          >
            <T>Open chat</T>
          </Button>
        </div>
      )}
    </>
  );
}

function LiveRequestBody({ card }: { card: T3qCard }) {
  const projection = useQuietThreadProjection(
    scopeThreadRef(card.thread.environmentId, card.thread.id),
  );
  const openThread = useOpenThread(card);
  if (projection === null) {
    return (
      <p className="text-muted-foreground text-sm">
        <T>Loading the request…</T>
      </p>
    );
  }
  const pending = derivePendingThreadRequests(projection.projection);
  if (card.kind === "approval") {
    const approval = pending.approvals.find((entry) => entry.requestId === card.requestId);
    if (approval) return <ApprovalBody card={card} approval={approval} />;
  } else {
    const input = pending.userInputs.find((entry) => entry.requestId === card.requestId);
    if (input) return <QuestionBody card={card} input={input} />;
  }
  return (
    <div className="flex items-center gap-2">
      <p className="flex-1 text-muted-foreground text-sm">
        <T>This request is only answerable in the chat.</T>
      </p>
      <Button size="sm" variant="outline" onClick={() => void openThread()}>
        <T>Open chat</T>
      </Button>
    </div>
  );
}

export function HomeCard(props: { card: T3qCard; projectLabel: string; nowMs: number }) {
  const { card } = props;
  return (
    <CardShell {...props}>
      {card.kind === "approval" || card.kind === "question" ? (
        <LiveRequestBody card={card} />
      ) : (
        <MessageBody card={card} />
      )}
    </CardShell>
  );
}

export function HomeReceiptCard(props: {
  receipt: T3qReceipt;
  projectLabel: string;
  nowMs: number;
}) {
  const { receipt } = props;
  const openThread = useOpenThread(receipt.card);
  const resolve = useMessages();
  const clearReceipt = useT3qStore((state) => state.clearReceipt);
  const sent = receipt.status === "sent";
  return (
    <CardShell
      card={receipt.card}
      projectLabel={props.projectLabel}
      nowMs={props.nowMs}
      actions={false}
    >
      <div className="flex items-center gap-2 text-sm" aria-live="polite">
        {sent ? (
          <CheckIcon className="size-4 shrink-0 text-(--home-accent)" />
        ) : (
          <SendIcon className="size-4 shrink-0 animate-pulse text-muted-foreground" />
        )}
        <p className="min-w-0 flex-1 truncate">
          {sent ? (
            <T>
              Sent “<Var>{receipt.answer}</Var>” to <Var>{receipt.card.thread.title}</Var>
            </T>
          ) : (
            <T>
              Sending “<Var>{receipt.answer}</Var>”…
            </T>
          )}
          <span className="ms-2 font-mono text-2xs text-muted-foreground">
            {formatRelativeTimeLabel(receipt.at, props.nowMs, resolve)}
          </span>
        </p>
        <Button size="xs" variant="ghost" onClick={() => void openThread()}>
          <T>View</T>
          <ArrowUpRightIcon />
        </Button>
        {sent ? (
          <Button size="xs" variant="ghost-muted" onClick={() => clearReceipt(receipt.card.id)}>
            <T>Clear</T>
          </Button>
        ) : null}
      </div>
    </CardShell>
  );
}
