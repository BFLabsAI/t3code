import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useRouter } from "@tanstack/react-router";
import { plural, part, T, useGT, useMessages, Var } from "gt-react";
import { ArrowUpIcon, ChevronDownIcon, ChevronUpIcon, FolderIcon, ServerIcon } from "lucide-react";
import { useState } from "react";

import { isElectron } from "../../env";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useProjects, useVisibleThreadShells } from "../../state/entities";
import { useEnvironmentIdentities } from "../../state/environments";
import { buildThreadRouteParams } from "../../threadRoutes";
import { formatRelativeTimeLabel } from "../../timestampFormat";
import { sortScopedProjectsForSidebar } from "../Sidebar.logic";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { SidebarInset } from "../ui/sidebar";
import { Textarea } from "../ui/textarea";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { HOME_COMPLIMENTS, HOME_QUOTES } from "./homeCopy";
import { HomeCard, HomeReceiptCard, KindIcon } from "./HomeCard";
import {
  dayPartOf,
  deriveActiveProjects,
  deriveT3qCards,
  pickIndex,
  visibleCards,
  type T3qCard,
} from "./t3q.logic";
import { useT3qStore, type T3qReceipt } from "./t3qStore";

/** Shown until the user sets their own name by clicking it. */
const DEFAULT_HOME_NAME = "Bruno";
const LIST_PREVIEW = 7;

// Per page load, so each visit to Home picks again but a re-render does not.
let lastQuote: number | null = null;
let lastCompliment: number | null = null;
function pickVisitCopy() {
  lastQuote = pickIndex(HOME_QUOTES.length, Math.random(), lastQuote);
  lastCompliment = pickIndex(HOME_COMPLIMENTS.length, Math.random(), lastCompliment);
  return { quote: lastQuote, compliment: lastCompliment };
}

function scrollToCard(id: string) {
  const element = document.querySelector<HTMLElement>(`[data-t3q-card="${CSS.escape(id)}"]`);
  if (!element) return;
  element.scrollIntoView({ behavior: "smooth", block: "center" });
  element.dataset.flash = "true";
  window.setTimeout(() => {
    delete element.dataset.flash;
  }, 1200);
}

function Greeting({ nowMs }: { nowMs: number }) {
  const gt = useGT();
  const name = useT3qStore((state) => state.name) ?? DEFAULT_HOME_NAME;
  const setName = useT3qStore((state) => state.setName);
  const [editing, setEditing] = useState(false);
  const dayPart = dayPartOf(new Date(nowMs).getHours());
  const greeting =
    dayPart === "morning"
      ? gt`Good morning,`
      : dayPart === "afternoon"
        ? gt`Good afternoon,`
        : dayPart === "evening"
          ? gt`Good evening,`
          : gt`Good night,`;
  return (
    <h1 className="font-light text-5xl leading-none tracking-tight sm:text-6xl">
      <span className="block">{greeting}</span>
      {editing ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const value = new FormData(event.currentTarget).get("name");
            setName(typeof value === "string" ? value : "");
            setEditing(false);
          }}
        >
          <input
            name="name"
            autoFocus
            defaultValue={name}
            aria-label={gt`Your name`}
            onBlur={(event) => event.currentTarget.form?.requestSubmit()}
            className="w-full bg-transparent text-muted-foreground outline-none"
          />
        </form>
      ) : (
        <button
          type="button"
          className="block cursor-text text-start text-muted-foreground"
          onClick={() => setEditing(true)}
        >
          {name}
        </button>
      )}
    </h1>
  );
}

function QueueList({ cards }: { cards: readonly T3qCard[] }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? cards : cards.slice(0, LIST_PREVIEW);
  return (
    <div className="flex flex-col gap-1">
      <ul className="flex flex-col">
        {shown.map((card) => (
          <li key={card.id}>
            <button
              type="button"
              onClick={() => scrollToCard(card.id)}
              className="group flex w-full cursor-pointer items-center gap-3 rounded-lg px-1.5 py-1.5 text-start hover:bg-accent/60"
            >
              <KindIcon kind={card.kind} />
              <span className="min-w-0 flex-1 truncate text-base">{card.thread.title}</span>
            </button>
          </li>
        ))}
      </ul>
      {cards.length > LIST_PREVIEW ? (
        <div>
          <Button size="xs-pill" variant="outline" onClick={() => setExpanded((value) => !value)}>
            {expanded ? <ChevronUpIcon /> : <ChevronDownIcon />}
            {expanded ? (
              <T>Show less</T>
            ) : (
              <T>
                Show all <Var>{cards.length}</Var>
              </T>
            )}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function ActiveSection({
  nowMs,
  projectLabel,
  hostLabel,
}: {
  nowMs: number;
  projectLabel: (key: string) => string;
  hostLabel: (environmentId: string) => string | null;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const router = useRouter();
  const threads = useVisibleThreadShells();
  const active = deriveActiveProjects(threads, nowMs);
  if (active.length === 0) return null;
  return (
    <section className="flex flex-col gap-1.5" aria-label={gt`Active`}>
      <h2 className="px-1.5 text-muted-foreground text-xs">
        <T>Active</T>
      </h2>
      <ul className="flex flex-col">
        {active.map((entry) => {
          const host = hostLabel(entry.environmentId);
          return (
            <li key={entry.projectKey}>
              <button
                type="button"
                className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-1.5 py-1.5 text-start hover:bg-accent/60"
                onClick={() =>
                  void router.navigate({
                    to: "/$environmentId/$threadId",
                    params: buildThreadRouteParams(
                      scopeThreadRef(entry.thread.environmentId, entry.thread.id),
                    ),
                  })
                }
              >
                <FolderIcon
                  className={
                    entry.running > 0
                      ? "size-4 shrink-0 text-(--home-accent)"
                      : "size-4 shrink-0 text-muted-foreground"
                  }
                />
                <span className="min-w-0 flex-1 truncate text-sm">
                  {projectLabel(entry.projectKey)}
                </span>
                <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground text-xs tabular-nums">
                  {entry.running > 0 ? (
                    <span className="text-(--home-accent)">
                      {gt`${{ count: entry.running }} running`}
                    </span>
                  ) : null}
                  {host ? (
                    <span className="flex items-center gap-1">
                      <ServerIcon className="size-3" />
                      <span className="max-w-24 truncate">{host}</span>
                    </span>
                  ) : null}
                  <span>{formatRelativeTimeLabel(entry.latestAt, nowMs, resolve)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function AskComposer() {
  const gt = useGT();
  const projects = useProjects();
  const threads = useVisibleThreadShells();
  const handleNewThread = useNewThreadHandler();
  const [prompt, setPrompt] = useState("");
  const [projectKey, setProjectKey] = useState<string | null>(null);
  const openProjects = sortScopedProjectsForSidebar(
    projects.filter((project) => project.archivedAt == null),
    threads,
    "updated_at",
  );
  const project =
    openProjects.find((entry) => `${entry.environmentId}:${entry.id}` === projectKey) ??
    openProjects[0] ??
    null;
  const submit = () => {
    if (!project || !prompt.trim()) return;
    void handleNewThread(scopeProjectRef(project.environmentId, project.id), {
      prompt: prompt.trim(),
    });
  };
  return (
    <form
      className="pointer-events-auto mx-auto w-full max-w-3xl rounded-2xl border border-border bg-popover p-2 shadow-lg/5"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Textarea
        unstyled
        rows={1}
        value={prompt}
        onChange={(event) => setPrompt(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            submit();
          }
        }}
        placeholder={gt`Ask anything…`}
        aria-label={gt`Ask anything`}
      />
      <div className="flex items-center gap-2">
        {openProjects.length > 0 ? (
          <Menu>
            <MenuTrigger render={<Button size="xs" variant="ghost-muted" />}>
              <FolderIcon />
              <span className="max-w-48 truncate">{project?.title}</span>
              <ChevronDownIcon />
            </MenuTrigger>
            <MenuPopup align="start" className="max-h-80">
              {openProjects.map((entry) => (
                <MenuItem
                  key={`${entry.environmentId}:${entry.id}`}
                  onClick={() => setProjectKey(`${entry.environmentId}:${entry.id}`)}
                >
                  {entry.title}
                </MenuItem>
              ))}
            </MenuPopup>
          </Menu>
        ) : null}
        <span className="flex-1" />
        <Button
          type="submit"
          size="icon-sm-pill"
          disabled={!project || !prompt.trim()}
          aria-label={gt`Start a new thread`}
        >
          <ArrowUpIcon />
        </Button>
      </div>
    </form>
  );
}

export function HomePage() {
  const gt = useGT();
  const resolve = useMessages();
  const nowMinute = useNowMinute();
  const nowMs = Date.parse(`${nowMinute}:00.000Z`);
  const threads = useVisibleThreadShells();
  const projects = useProjects();
  const environments = useEnvironmentIdentities();
  const records = useT3qStore((state) => state.records);
  const weights = useT3qStore((state) => state.weights);
  const receipts = useT3qStore((state) => state.receipts);
  const [visit] = useState(pickVisitCopy);

  const projectTitles = new Map<string, string>(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project.title]),
  );
  const hostLabels = new Map<string, string>(
    environments.map((environment) => [environment.environmentId, environment.label]),
  );
  const projectLabel = (key: string) => projectTitles.get(key) ?? gt`Project`;
  const hostLabel = (environmentId: string) =>
    hostLabels.size > 1 ? (hostLabels.get(environmentId) ?? null) : null;

  const cards = visibleCards(deriveT3qCards({ threads, weights, nowMs }), records, nowMs);
  const cardIds = new Set(cards.map((card) => card.id));
  type Column = { kind: "card"; card: T3qCard } | { kind: "receipt"; receipt: T3qReceipt };
  const column: Column[] = [
    ...cards.map((card): Column =>
      receipts[card.id] ? { kind: "receipt", receipt: receipts[card.id]! } : { kind: "card", card },
    ),
    ...Object.values(receipts)
      .filter((receipt) => !cardIds.has(receipt.card.id))
      .map((receipt): Column => ({ kind: "receipt", receipt })),
  ].toSorted((a, b) => {
    const score = (entry: Column) =>
      (entry.kind === "card" ? entry.card : entry.receipt.card).score;
    return score(b) - score(a);
  });
  const quote = HOME_QUOTES[visit.quote]!;
  const lead = cards.slice(0, 2).map((card) => card.thread.title);

  return (
    <SidebarInset
      role="main"
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none [--home-accent:#15803d] [--primary-foreground:#ffffff] [--primary:var(--home-accent)] dark:[--home-accent:#3ee68a] dark:[--primary-foreground:#04150c]"
    >
      <WorkspacePageHeader electron={isElectron}>
        <h1 className="font-medium text-sm">
          <T>Home</T>
        </h1>
      </WorkspacePageHeader>
      <div className="relative min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
        <div className="mx-auto grid w-full max-w-6xl gap-10 px-6 pt-10 pb-40 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:gap-14 lg:px-10 lg:pt-16">
          <div className="flex min-w-0 flex-col gap-8 lg:sticky lg:top-6 lg:self-start">
            <Greeting nowMs={nowMs} />
            <figure className="flex flex-col gap-1.5">
              <blockquote className="text-base italic leading-relaxed">
                “{resolve(quote.text)}”
                <figcaption className="mt-0.5 text-muted-foreground text-xs not-italic">
                  {quote.author}
                </figcaption>
              </blockquote>
              <p className="text-(--home-accent) text-sm">
                {resolve(HOME_COMPLIMENTS[visit.compliment]!)}
              </p>
            </figure>
            <div className="flex flex-col gap-1 text-base text-muted-foreground leading-relaxed">
              <p>
                <T>I checked your threads, PRs and machines.</T>
              </p>
              <p>
                {cards.length === 0
                  ? gt`Nothing is waiting on you. Start something new below.`
                  : gt`${plural(
                      { count: cards.length },
                      {
                        one: part`${{ count: cards.length }} thing is ready for your review.`,
                        other: part`${{ count: cards.length }} things are ready for your review.`,
                      },
                    )}`}
              </p>
              {lead.length > 0 ? (
                <p className="text-xs">
                  {lead.length === 1
                    ? gt`${{ first: lead[0]! }} needs you first.`
                    : gt`${{ first: lead[0]! }} and ${{ second: lead[1]! }} need you first.`}
                </p>
              ) : null}
            </div>
            {cards.length > 0 ? <QueueList cards={cards} /> : null}
            <ActiveSection nowMs={nowMs} projectLabel={projectLabel} hostLabel={hostLabel} />
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            {column.map((entry) =>
              entry.kind === "card" ? (
                <HomeCard
                  key={entry.card.id}
                  card={entry.card}
                  projectLabel={projectLabel(entry.card.projectKey)}
                  nowMs={nowMs}
                />
              ) : (
                <HomeReceiptCard
                  key={entry.receipt.card.id}
                  receipt={entry.receipt}
                  projectLabel={projectLabel(entry.receipt.card.projectKey)}
                  nowMs={nowMs}
                />
              ),
            )}
            {column.length === 0 ? (
              <div className="rounded-xl border border-border border-dashed px-6 py-10 text-center text-muted-foreground text-sm">
                <T>All clear. Cards show up here when an agent needs you.</T>
              </div>
            ) : null}
          </div>
        </div>
        <div className="pointer-events-none sticky bottom-0 bg-linear-to-t from-background via-background/90 to-transparent px-6 pt-8 pb-5">
          <AskComposer />
        </div>
      </div>
    </SidebarInset>
  );
}
