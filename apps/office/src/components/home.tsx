"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import {
  BellOff,
  Building2,
  CalendarDays,
  ChevronRight,
  Megaphone,
  MessageCircle,
  ShieldAlert,
  Users,
} from "lucide-react";
import { useEvents } from "@/components/use-events";
import { dayHeading, endOf, timeRange } from "@/lib/event-time";
import { useApp, useNow } from "@/components/app-provider";
import { Avatar } from "@/components/avatar";
import { useOpenDirect } from "@/components/office-view";
import { onlineLabel, timeLabel, ttlLabel } from "@/lib/format";
import { withDuePlan } from "@/lib/plan";
import type { Person } from "@/lib/types";
import { useI18n } from "@/components/i18n-provider";

const noSubscribe = () => () => {};

/** Today's date in the viewer's timezone; rendered only in the browser to avoid a hydration mismatch. */
function Today() {
  const { dateLocale } = useI18n();
  const today = useSyncExternalStore(
    noSubscribe,
    () =>
      new Date().toLocaleDateString(dateLocale, { weekday: "long", day: "numeric", month: "long" }),
    () => "",
  );
  return <p className="eyebrow">{today || "\u00a0"}</p>;
}

export function Home() {
  const { t, locale } = useI18n();
  const { state, chatTitle, personById } = useApp();
  const { opening, openDirect } = useOpenDirect();
  const people = (state?.people ?? []).map((p) => withDuePlan(p));
  const inCount = people.filter((p) => p.presence === "in").length;
  const myPresence = people.find((p) => p.id === state?.me.id)?.presence;

  return (
    <main className="safe-top mx-auto w-full max-w-5xl px-4 pb-32 sm:px-6">
      <header className="pt-4 pb-5">
        <Today />
        <h1 className="mt-1 text-3xl font-semibold">
          {state ? t("Hi, {name}", { name: state.me.displayName.split(" ")[0]! }) : " "}
        </h1>
      </header>

      {state?.admin && (state.admin.securityAlerts > 0 || state.admin.loginsDisabled) ? (
        <Link
          href="/admin"
          className="rise mb-4 flex items-center gap-3 rounded-[1.6rem] border border-[color-mix(in_oklab,var(--danger)_35%,transparent)] bg-[color-mix(in_oklab,var(--danger)_10%,transparent)] px-4 py-3 text-sm"
        >
          <ShieldAlert size={18} className="shrink-0 text-[var(--danger)]" />
          <span className="min-w-0 flex-1">
            {state.admin.securityAlerts > 0 ? (
              <span className="block font-semibold">
                {state.admin.securityAlerts === 1
                  ? t("New security alert: failed sign-in attempts")
                  : t("{n} new security alerts: failed sign-in attempts", {
                      n: state.admin.securityAlerts,
                    })}
              </span>
            ) : null}
            {state.admin.loginsDisabled ? (
              <span className="block text-[var(--ink-2)]">
                {t("Sign-ins are disabled for everyone but you.")}
              </span>
            ) : null}
          </span>
          <span className="shrink-0 font-semibold">{t("Review")}</span>
        </Link>
      ) : null}

      {/* Phone: events, messages, people. Desktop: events + people left, messages right. */}
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] md:items-start">
        <div className="empty:hidden md:col-start-1 md:row-start-1">
          <UpNext meId={state?.me.id} />
        </div>

        <div className="order-last space-y-4 md:order-none md:col-start-1 md:row-start-2">
          <section
            aria-label={t("People")}
            className="glass rise rounded-[1.75rem] p-2"
            style={{ animationDelay: "60ms" }}
          >
            <h2 className="eyebrow px-3 pt-3 pb-2">{t("People")}</h2>
            <PeopleList
              people={people.filter((p) => p.id !== state?.me.id)}
              opening={opening}
              onOpen={openDirect}
            />
          </section>

          {/* In / Out of the office lives on its own page now. */}
          <Link
            href="/office"
            className="glass rise flex items-center gap-3 rounded-[1.6rem] px-4 py-3"
            style={{ animationDelay: "90ms" }}
          >
            <Building2 size={18} className="shrink-0 text-[var(--ink-2)]" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{t("Office status")}</span>
              <span className="block truncate text-[13px] text-[var(--ink-2)] tabular-nums">
                {state
                  ? `${t("{n} of {total} in", { n: inCount, total: state.people.length })} · ${
                      myPresence === "in" ? t("You’re in") : t("You’re out")
                    }`
                  : " "}
              </span>
            </span>
            <ChevronRight size={18} className="shrink-0 text-[var(--ink-3)]" />
          </Link>
        </div>

        <section
          className="glass rise self-start rounded-[1.75rem] p-2 md:col-start-2 md:row-span-2 md:row-start-1"
          style={{ animationDelay: "120ms" }}
        >
          <div className="flex items-baseline justify-between px-3 pt-3 pb-2">
            <h2 className="eyebrow">{t("Messages")}</h2>
            {state ? (
              <span className="text-xs text-[var(--ink-3)]">
                {t("Disappear after {time}", { time: ttlLabel(state.ttlHours, locale) })}
              </span>
            ) : null}
          </div>
          {state && state.chats.length === 0 ? (
            <p className="px-3 pb-4 text-sm text-[var(--ink-2)]">
              {t("No conversations yet. Tap someone under People to start one.")}
            </p>
          ) : null}
          <ul>
            {state?.chats.map((chat) => {
              const other =
                chat.kind === "direct"
                  ? personById(chat.memberIds.find((id) => id !== state.me.id) ?? "")
                  : undefined;
              const title = chatTitle(chat);
              return (
                <li key={chat.id}>
                  <Link href={`/c/${chat.id}`} className="row flex items-center gap-3 px-3 py-2.5">
                    {chat.kind === "group" ? (
                      <span className="avatar" style={{ width: 44, height: 44 }}>
                        {chat.announcement ? <Megaphone size={18} /> : <Users size={18} />}
                      </span>
                    ) : (
                      <Avatar name={title} online={other?.online === true} />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{title}</span>
                      <span className="block truncate text-[13px] text-[var(--ink-2)]">
                        {chat.kind === "group"
                          ? chat.announcement
                            ? t("Announcements")
                            : t("{n} members", { n: chat.memberIds.length })
                          : t("Private")}
                        {chat.lastMessageAt
                          ? ` · ${timeLabel(chat.lastMessageAt, undefined, locale)}`
                          : ""}
                      </span>
                    </span>
                    {chat.muted ? (
                      <BellOff
                        size={14}
                        className="shrink-0 text-[var(--ink-3)]"
                        aria-label={t("Muted")}
                      />
                    ) : null}
                    {chat.unread > 0 ? (
                      <span
                        className={
                          chat.muted
                            ? "min-w-6 rounded-full bg-[var(--field)] px-2 py-0.5 text-center text-xs font-semibold text-[var(--ink-2)] tabular-nums"
                            : "min-w-6 rounded-full bg-[var(--mine)] px-2 py-0.5 text-center text-xs font-semibold text-[var(--mine-ink)] tabular-nums"
                        }
                      >
                        {chat.unread}
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </main>
  );
}

/** Everyone else, online first, then by who was seen most recently. Tap to chat. */
function PeopleList({
  people,
  opening,
  onOpen,
}: {
  people: Person[];
  opening: string | null;
  onOpen: (userId: string) => void;
}) {
  const { t, locale } = useI18n();
  const seen = (p: Person) => (p.online ? Infinity : p.lastSeenAt ? Date.parse(p.lastSeenAt) : 0);
  const sorted = [...people].sort(
    (a, b) => seen(b) - seen(a) || a.displayName.localeCompare(b.displayName),
  );
  if (!sorted.length) return null;
  return (
    <ul>
      {sorted.map((person) => (
        <li key={person.id}>
          <button
            type="button"
            onClick={() => onOpen(person.id)}
            disabled={opening !== null}
            className="row flex w-full items-center gap-3 px-3 py-2.5 text-left"
          >
            <Avatar name={person.displayName} online={person.online === true} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{person.displayName}</span>
              <span className="block truncate text-[13px] text-[var(--ink-2)]">
                {onlineLabel(person.online, person.lastSeenAt, undefined, locale) ??
                  t("Tap to chat")}
              </span>
            </span>
            <MessageCircle
              size={18}
              className={opening === person.id ? "animate-pulse" : "text-[var(--ink-3)]"}
            />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The next few events you're invited to (and haven't declined). */
function UpNext({ meId }: { meId: string | undefined }) {
  const { t, locale } = useI18n();
  const { events } = useEvents(30_000);
  const now = useNow();
  const upcoming = (events ?? [])
    .filter(
      (e) =>
        endOf(new Date(e.startsAt), e.durationMinutes).getTime() >= now &&
        e.invites.find((i) => i.userId === meId)?.response !== "declined",
    )
    .slice(0, 3);
  if (!upcoming.length) return null;
  return (
    <section className="glass rise rounded-[1.75rem] p-2" style={{ animationDelay: "40ms" }}>
      <div className="flex items-baseline justify-between px-3 pt-3 pb-2">
        <h2 className="eyebrow">{t("Up next")}</h2>
        <Link
          href="/events"
          className="text-xs font-semibold text-[var(--ink-2)] hover:text-[var(--ink)]"
        >
          {t("All events")}
        </Link>
      </div>
      <ul>
        {upcoming.map((e) => {
          const start = new Date(e.startsAt);
          const pending = e.invites.find((i) => i.userId === meId)?.response === "pending";
          return (
            <li key={e.id}>
              <Link href="/events" className="row flex items-center gap-3 px-3 py-2.5">
                <span className="avatar" style={{ width: 44, height: 44 }}>
                  <CalendarDays size={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{e.title}</span>
                  <span className="block truncate text-[13px] text-[var(--ink-2)] tabular-nums">
                    {dayHeading(start, undefined, locale)} · {timeRange(start, e.durationMinutes)}
                  </span>
                </span>
                {pending ? (
                  <span className="rounded-full bg-[color-mix(in_oklab,var(--danger)_14%,transparent)] px-2 py-0.5 text-xs font-semibold text-[var(--danger)]">
                    {t("Reply")}
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
