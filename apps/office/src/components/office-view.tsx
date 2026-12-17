"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ChevronLeft, MessageCircle } from "lucide-react";
import { useApp } from "@/components/app-provider";
import { Avatar } from "@/components/avatar";
import { PresenceCard } from "@/components/presence-card";
import { onlineLabel, sinceLabel, timeLabel } from "@/lib/format";
import { personPlanLabel, withDuePlan } from "@/lib/plan";
import type { Person } from "@/lib/types";
import { ADMIN_USERNAME } from "@/lib/constants";
import { useI18n } from "@/components/i18n-provider";

/** Opens (or creates) the private chat with someone. */
export function useOpenDirect() {
  const router = useRouter();
  const [opening, setOpening] = useState<string | null>(null);
  async function openDirect(userId: string) {
    setOpening(userId);
    try {
      const response = await fetch("/api/conversations/direct", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userId }),
      });
      if (response.ok) router.push(`/c/${((await response.json()) as { id: string }).id}`);
    } finally {
      setOpening(null);
    }
  }
  return { opening, openDirect };
}

/**
 * In / Out of the office: your own status (with scheduled changes) and who is
 * in or out. Reached from Home; kept off it since few people keep it current.
 */
export function OfficeView() {
  const { t, locale } = useI18n();
  const { state } = useApp();
  const { opening, openDirect } = useOpenDirect();

  const people = (state?.people ?? []).map((p) => withDuePlan(p));
  const inPeople = people.filter((p) => p.presence === "in");
  const outPeople = people.filter((p) => p.presence === "out");
  const admin = people.find((p) => p.username === ADMIN_USERNAME);
  const adminPlan = admin ? personPlanLabel(admin, undefined, locale) : null;
  const showAdminBanner = admin && admin.id !== state?.me.id;

  return (
    <main className="safe-top mx-auto w-full max-w-3xl px-4 pb-32 sm:px-6">
      <header className="flex items-end justify-between gap-3 pt-4 pb-5">
        <div className="flex items-end gap-2">
          <Link
            href="/"
            aria-label={t("Back")}
            className="-ml-2 grid size-10 shrink-0 place-items-center rounded-full hover:bg-[var(--hairline)]"
          >
            <ChevronLeft size={22} />
          </Link>
          <div>
            <p className="eyebrow">{t("Office status")}</p>
            <h1 className="mt-1 text-3xl font-semibold">{t("Who’s in")}</h1>
          </div>
        </div>
        <p className="text-sm text-[var(--ink-2)] tabular-nums">
          {state ? t("{n} of {total} in", { n: inPeople.length, total: state.people.length }) : ""}
        </p>
      </header>

      {showAdminBanner ? (
        <div className="glass rise mb-4 flex items-center gap-3 rounded-[1.6rem] py-2 pr-4 pl-2">
          <Avatar name={admin.displayName} presence={admin.presence} size={34} />
          <p className="line-clamp-2 min-w-0 flex-1 text-sm leading-snug">
            <span className="font-semibold">{admin.displayName}</span>{" "}
            <span className="text-[var(--ink-2)]">
              {admin.presence === "in" ? t("is in the office") : t("is out")}
              {adminPlan
                ? ` · ${adminPlan.charAt(0).toLowerCase()}${adminPlan.slice(1)}`
                : admin.presenceUpdatedAt
                  ? ` · ${sinceLabel(admin.presenceUpdatedAt, undefined, locale)}`
                  : ""}
            </span>
          </p>
        </div>
      ) : null}

      <div className="space-y-4">
        <PresenceCard />
        <section className="glass rise rounded-[1.75rem] p-2" style={{ animationDelay: "60ms" }}>
          <PeopleGroup
            title={t("In the office")}
            tone="in"
            people={inPeople}
            meId={state?.me.id}
            opening={opening}
            onOpen={openDirect}
            empty={state ? t("Nobody's in right now.") : ""}
          />
          <div className="mx-3 my-1 h-px bg-[var(--hairline)]" />
          <PeopleGroup
            title={t("Out")}
            tone="out"
            people={outPeople}
            meId={state?.me.id}
            opening={opening}
            onOpen={openDirect}
            empty={state ? t("Everyone's in.") : ""}
          />
        </section>
      </div>
    </main>
  );
}

function PeopleGroup({
  title,
  tone,
  people,
  meId,
  opening,
  onOpen,
  empty,
}: {
  title: string;
  tone: "in" | "out";
  people: Person[];
  meId: string | undefined;
  opening: string | null;
  onOpen: (userId: string) => void;
  empty: string;
}) {
  const { t, locale } = useI18n();
  // You first, then by name.
  const sorted = [...people].sort((a, b) =>
    a.id === meId ? -1 : b.id === meId ? 1 : a.displayName.localeCompare(b.displayName),
  );
  return (
    <div>
      <h2 className="eyebrow flex items-center gap-2 px-3 pt-3 pb-2">
        <span className={`dot dot-${tone}`} style={{ width: 6, height: 6 }} />
        {title}
        <span className="tabular-nums">· {people.length}</span>
      </h2>
      {people.length === 0 && empty ? (
        <p className="px-3 pb-3 text-sm text-[var(--ink-2)]">{empty}</p>
      ) : null}
      <ul>
        {sorted.map((person) => {
          const isMe = person.id === meId;
          const office =
            personPlanLabel(person, undefined, locale) ??
            (person.presenceUpdatedAt
              ? t("Since {time}", { time: timeLabel(person.presenceUpdatedAt, undefined, locale) })
              : t("Not set yet"));
          // Your own line shows only the office status.
          const seen = isMe
            ? null
            : onlineLabel(person.online, person.lastSeenAt, undefined, locale);
          const detail = seen ? `${office} · ${seen}` : office;
          const content = (
            <>
              <Avatar
                name={person.displayName}
                presence={person.presence}
                online={!isMe && person.online === true}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">
                  {person.displayName}
                  {isMe ? (
                    <span className="font-normal text-[var(--ink-3)]"> · {t("You")}</span>
                  ) : null}
                </span>
                <span className="block truncate text-[13px] text-[var(--ink-2)]">{detail}</span>
              </span>
            </>
          );
          return (
            <li key={person.id}>
              {isMe ? (
                <div className="flex items-center gap-3 px-3 py-2.5">{content}</div>
              ) : (
                <button
                  type="button"
                  onClick={() => onOpen(person.id)}
                  disabled={opening !== null}
                  className="row flex w-full items-center gap-3 px-3 py-2.5 text-left"
                >
                  {content}
                  <MessageCircle
                    size={18}
                    className={opening === person.id ? "animate-pulse" : "text-[var(--ink-3)]"}
                  />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
