// THROWAWAY: three notification surfaces in a fixture of Cadence's sidebar shell.
// No loader, provider SDK, credentials, database, or real navigation/mutations.
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import {
  Bell,
  BookOpen,
  LayoutDashboard,
  MessageSquare,
  Users,
  X,
} from "lucide-react";
import { Dialog, Popover } from "radix-ui";
import { Button } from "~/components/ui/button";
import { z } from "zod";

const variants = ["A", "B", "C"] as const;
const names = { A: "Quick popover", B: "Side drawer", C: "Embedded inbox" };
const fixture = [
  {
    text: "Alex asked a question in Introduction.",
    context: "TypeScript Essentials · Introduction",
    target: "Lesson discussion",
    path: "/courses/typescript-essentials/lessons/intro (discussion)",
    role: "Instructor",
    time: "2 min ago",
  },
  {
    text: "Sam replied in your discussion in Introduction.",
    context: "TypeScript Essentials · Introduction",
    target: "Lesson discussion",
    path: "/courses/typescript-essentials/lessons/intro (discussion)",
    role: "Student",
    time: "15 min ago",
  },
  {
    text: "Alex submitted a Refund Request for TypeScript Essentials.",
    context: "Refund Request opened",
    target: "Refund Requests",
    path: "/admin/refunds",
    role: "Platform Admin",
    time: "1 hr ago",
  },
  {
    text: "Alex claimed a Seat for TypeScript Essentials.",
    context: "Team Licence · TypeScript Essentials",
    target: "Team",
    path: "/team",
    role: "Team Admin",
    time: "3 hr ago",
  },
  {
    text: "Your Refund Request for TypeScript Essentials was approved.",
    context: "Refund Request approved",
    target: "Request history",
    path: "/settings",
    role: "Student",
    time: "Yesterday",
  },
  {
    text: "Your Refund Request for React Patterns was declined.",
    context: "Refund Request declined",
    target: "Request history",
    path: "/settings",
    role: "Student",
    time: "Yesterday",
  },
];

export default function NotificationPrototype() {
  const [params, setParams] = useSearchParams();
  const variant = z.enum(variants).catch("B").parse(params.get("variant"));
  const [open, setOpen] = useState(false);
  const [smallScreen, setSmallScreen] = useState(false);
  const [state, setState] = useState("populated");
  const [role, setRole] = useState("All examples");
  const [read, setRead] = useState<number[]>([4, 5]);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [destination, setDestination] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const update = () => setSmallScreen(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const selected = fixture
    .map((item, id) => ({ ...item, id }))
    .filter((item) => role === "All examples" || item.role === role);
  const count =
    state === "empty"
      ? 0
      : selected.filter((item) => !read.includes(item.id)).length;
  const visible = selected.filter(
    (item) => !unreadOnly || !read.includes(item.id)
  );

  function cycle(step: number) {
    const next =
      variants[
        (variants.indexOf(variant) + step + variants.length) % variants.length
      ];
    setParams({ variant: next });
    setOpen(true);
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (
        event.target instanceof HTMLElement &&
        event.target.closest(
          "input,textarea,select,[contenteditable=true],[role=dialog]"
        )
      )
        return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        cycle(event.key === "ArrowRight" ? 1 : -1);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const bell = (
    <Button
      data-notification-trigger
      variant="outline"
      aria-label={`Notifications, ${count} unread`}
      onClick={(event) => {
        trigger.current = event.currentTarget;
        setOpen(!open);
      }}
    >
      <Bell className="size-4" /> Notifications{" "}
      <span className="rounded-full bg-primary px-2 text-primary-foreground">
        {state === "loading" || state === "error" ? "—" : count}
      </span>
    </Button>
  );
  const feed = (
    <>
      <div className="flex items-center justify-between border-b p-5">
        <h2 id="notification-heading" className="text-lg font-semibold">
          Notifications
        </h2>
        {variant !== "C" && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close notifications"
            onClick={() => setOpen(false)}
          >
            <X className="size-4" />
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3 text-sm">
        <div className="flex gap-2">
          <button
            className={
              !unreadOnly ? "font-bold underline" : "text-muted-foreground"
            }
            onClick={() => setUnreadOnly(false)}
          >
            All
          </button>
          <button
            className={
              unreadOnly ? "font-bold underline" : "text-muted-foreground"
            }
            onClick={() => setUnreadOnly(true)}
          >
            Unread
          </button>
        </div>
        <button
          className="text-primary disabled:opacity-40"
          disabled={count === 0 || state !== "populated"}
          onClick={() =>
            setRead([...new Set([...read, ...selected.map((item) => item.id)])])
          }
        >
          Mark all as read
        </button>
      </div>
      <div
        className="min-h-48 max-h-[55dvh] overflow-y-auto"
        aria-busy={state === "loading"}
      >
        {state === "loading" ? (
          <div role="status" className="space-y-4 p-6">
            <p>Loading notifications…</p>
            {[0, 1, 2].map((id) => (
              <div key={id} className="h-16 animate-pulse rounded bg-muted" />
            ))}
          </div>
        ) : state === "error" ? (
          <div role="alert" className="p-8 text-center">
            <p className="font-medium">Notifications couldn’t load</p>
            <p className="my-2 text-sm text-muted-foreground">
              Please try again.
            </p>
            <Button variant="outline" onClick={() => setState("populated")}>
              Retry
            </Button>
          </div>
        ) : state === "empty" || visible.length === 0 ? (
          <div role="status" className="p-10 text-center">
            <Bell className="mx-auto mb-4 size-8 text-muted-foreground" />
            <h3 className="font-semibold">
              {unreadOnly ? "You’re all caught up" : "No notifications yet"}
            </h3>
            <p className="mt-2 text-sm text-muted-foreground">
              {unreadOnly
                ? "Your read notifications are still in All."
                : "Replies and important updates will appear here."}
            </p>
          </div>
        ) : (
          <ul>
            {visible.map((item) => (
              <li
                key={item.id}
                className={`border-b p-5 ${read.includes(item.id) ? "" : "bg-primary/5"}`}
              >
                <div className="flex gap-3">
                  <span
                    className="mt-1 text-primary"
                    aria-label={read.includes(item.id) ? "Read" : "Unread"}
                  >
                    {read.includes(item.id) ? "○" : "●"}
                  </span>
                  <div className="min-w-0 flex-1">
                    <button
                      className={`text-left text-sm hover:underline ${read.includes(item.id) ? "" : "font-semibold"}`}
                      onClick={() => {
                        setDestination(`${item.target}: ${item.path}`);
                      }}
                    >
                      {item.text}
                    </button>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {item.context}
                    </p>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {item.time}
                    </p>
                    {!read.includes(item.id) && (
                      <button
                        className="mt-2 text-xs text-primary hover:underline"
                        onClick={() => setRead([...read, item.id])}
                      >
                        Mark as read
                      </button>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="p-3 text-center text-xs text-muted-foreground">
        Powered by Knock · illustrative feed
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="border-b bg-amber-50 px-5 py-2 text-xs text-amber-950">
        THROWAWAY DESIGN REVIEW · Mock data · Lifecycle behavior is provisional
        · No provider connection
      </div>
      <div className="flex min-h-[calc(100vh-32px)]">
        <aside className="hidden w-56 shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground md:flex">
          <div className="flex h-14 items-center border-b px-4 text-lg font-bold tracking-tight">
            Cadence
          </div>
          <nav aria-label="Sidebar context" className="space-y-1 p-3 text-sm">
            {[
              [BookOpen, "Browse Courses"],
              [LayoutDashboard, "Dashboard"],
              [MessageSquare, "Questions"],
              [Users, "Team"],
            ].map(([Icon, label]) => {
              if (typeof Icon === "string" || typeof label !== "string")
                return null;
              return (
                <div
                  key={label}
                  className={`flex items-center gap-3 rounded-md px-3 py-2 ${label === "Dashboard" ? "bg-sidebar-accent" : "text-sidebar-foreground/70"}`}
                >
                  <Icon className="size-4" />
                  {label}
                </div>
              );
            })}
          </nav>
          {variant !== "A" && <div className="px-3">{bell}</div>}
          <div className="mt-auto border-t p-5 text-sm">
            Jamie Morgan
            <p className="text-xs text-muted-foreground">Review fixture</p>
          </div>
        </aside>
        <main className="min-w-0 flex-1 pb-44">
          <header className="flex min-h-14 items-center justify-between gap-3 border-b px-5">
            <span className="text-sm text-muted-foreground">
              Home / Dashboard
            </span>
            <div className={variant === "A" ? "" : "md:hidden"}>
              {variant === "A" ? (
                <Popover.Root open={open} onOpenChange={setOpen}>
                  <Popover.Trigger asChild>{bell}</Popover.Trigger>
                  <Popover.Portal>
                    <Popover.Content
                      onInteractOutside={(event) => {
                        if (
                          event.target instanceof Element &&
                          event.target.closest("[data-prototype-controls]")
                        )
                          event.preventDefault();
                      }}
                      sideOffset={12}
                      align="end"
                      aria-labelledby="notification-heading"
                      className="z-30 w-[min(420px,calc(100vw-24px))] overflow-hidden rounded-xl border bg-background shadow-xl"
                    >
                      {feed}
                    </Popover.Content>
                  </Popover.Portal>
                </Popover.Root>
              ) : (
                bell
              )}
            </div>
          </header>
          <div className="p-5 lg:p-8">
            <h1 className="text-3xl font-bold">
              {variant === "C" ? "Notifications" : "My Dashboard"}
            </h1>
            <p className="mt-2 text-muted-foreground">
              {variant === "C"
                ? "Your discussions and important updates, in one place."
                : "Track your learning progress"}
            </p>
            {variant === "C" ? (
              <section
                aria-labelledby="notification-heading"
                className="mt-7 max-w-3xl overflow-hidden rounded-xl border"
              >
                {feed}
              </section>
            ) : (
              <section className="mt-8">
                <h2 className="mb-4 text-xl font-semibold">In Progress</h2>
                <div className="grid max-w-4xl gap-6 lg:grid-cols-2">
                  {["TypeScript Essentials", "React Patterns"].map(
                    (title, i) => (
                      <article
                        className="overflow-hidden rounded-xl border"
                        key={title}
                      >
                        <div className="flex h-36 items-center justify-center bg-muted">
                          <BookOpen className="size-12 text-muted-foreground" />
                        </div>
                        <div className="space-y-4 p-5">
                          <h3 className="text-lg font-semibold">{title}</h3>
                          <p className="text-sm text-muted-foreground">
                            Continue building your skills, one lesson at a time.
                          </p>
                          <div className="h-2 rounded bg-muted">
                            <div
                              className="h-2 rounded bg-primary"
                              style={{ width: i ? "25%" : "60%" }}
                            />
                          </div>
                          <Button
                            variant="outline"
                            onClick={() =>
                              setDestination(`Mock course preview: ${title}`)
                            }
                          >
                            Continue Learning
                          </Button>
                        </div>
                      </article>
                    )
                  )}
                </div>
              </section>
            )}
            <p role="status" className="mt-5 text-sm text-primary">
              {destination}
            </p>
          </div>
        </main>
      </div>
      {variant === "B" && (
        <Dialog.Root modal={smallScreen} open={open} onOpenChange={setOpen}>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-20 bg-black/20" />
            <Dialog.Content
              onInteractOutside={(event) => {
                if (
                  event.target instanceof Element &&
                  event.target.closest("[data-prototype-controls]")
                )
                  event.preventDefault();
              }}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                const visibleTrigger = Array.from(
                  document.querySelectorAll<HTMLButtonElement>(
                    "[data-notification-trigger]"
                  )
                ).find((button) => button.getClientRects().length > 0);
                (visibleTrigger ?? trigger.current)?.focus();
              }}
              className="fixed inset-y-0 right-0 z-30 w-full overflow-y-auto border-l bg-background shadow-xl md:max-w-lg"
            >
              <Dialog.Title className="sr-only">
                Notification drawer
              </Dialog.Title>
              <Dialog.Description className="sr-only">
                Review notifications without leaving your current page.
              </Dialog.Description>
              {feed}
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
      {import.meta.env.DEV && (
        <div
          data-prototype-controls
          className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-3xl rounded-2xl bg-slate-950 p-3 text-xs text-white shadow-2xl"
        >
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button aria-label="Previous variant" onClick={() => cycle(-1)}>
              ←
            </button>
            <strong>
              {variant} · {names[variant]}
            </strong>
            <button aria-label="Next variant" onClick={() => cycle(1)}>
              →
            </button>
            <label>
              State{" "}
              <select
                className="ml-1 rounded bg-slate-800 p-1"
                value={state}
                onChange={(e) => setState(e.target.value)}
              >
                {["populated", "empty", "loading", "error"].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <label>
              Recipient{" "}
              <select
                className="ml-1 rounded bg-slate-800 p-1"
                value={role}
                onChange={(e) => {
                  setRole(e.target.value);
                  setRead([4, 5]);
                }}
              >
                {[
                  "All examples",
                  "Student",
                  "Instructor",
                  "Platform Admin",
                  "Team Admin",
                ].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <button
              onClick={() => {
                setRead([4, 5]);
                setState("populated");
                setOpen(true);
                setDestination("");
              }}
            >
              Reset
            </button>
          </div>
          <p className="mt-2 text-center text-slate-300">
            State:{" "}
            {JSON.stringify({
              variant,
              open,
              state,
              role,
              unread: count,
              read,
              unreadOnly,
            })}
          </p>
          <p className="mt-1 text-center text-slate-400">
            Opening and clicking leave read state unchanged in this demo.
            Explicit mark controls are provisional. All examples combines
            recipient fixtures for review only.
          </p>
        </div>
      )}
    </div>
  );
}
