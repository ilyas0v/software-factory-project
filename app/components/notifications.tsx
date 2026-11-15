import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useRevalidator } from "react-router";
import { Bell, X } from "lucide-react";
import { Dialog } from "radix-ui";
import {
  KnockFeedProvider,
  KnockProvider,
  NotificationFeed,
  NotificationFeedContainer,
  FilterStatus,
  useKnockFeed,
} from "@knocklabs/react";
import type { RenderItemProps } from "@knocklabs/react";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "~/components/ui/button";
import {
  notificationSessionSchema,
  assertReadUpdate,
  assertBulkReadUpdate,
  type NotificationSessionState,
} from "~/lib/notifications";
import "@knocklabs/react/dist/index.css";
import "./notifications.css";

type Children = (trigger: ReactNode) => ReactNode;
type FeedItem = RenderItemProps["item"];

export function NotificationCenter({
  state,
  children,
  sessionEndpoint = "/api/notifications/session",
}: {
  state: NotificationSessionState;
  children: Children;
  sessionEndpoint?: string;
}) {
  const [mounted, setMounted] = useState(false);
  const [authFailed, setAuthFailed] = useState(false);
  const session = state.status === "ready" ? state.session : null;
  useEffect(() => setMounted(true), []);
  useEffect(() => setAuthFailed(false), [session?.token]);
  if (state.status === "disabled") return children(null);
  if (!mounted)
    return children(
      <Button variant="ghost" disabled aria-label="Loading notifications">
        <Bell className="size-4" />
        <span className="hidden md:inline">Notifications</span>
      </Button>
    );
  if (!session || authFailed)
    return <UnavailableNotifications>{children}</UnavailableNotifications>;
  return (
    <KnockProvider
      key={session.userId}
      apiKey={session.publicKey}
      user={{ id: session.userId }}
      userToken={session.token}
      identificationStrategy="skip"
      onUserTokenExpiring={async () => {
        try {
          const response = await fetch(sessionEndpoint, {
            credentials: "same-origin",
            cache: "no-store",
          });
          if (!response.ok) throw new Error("Session unavailable");
          const refreshed = notificationSessionSchema.parse(
            await response.json()
          );
          if (refreshed.userId !== session.userId)
            throw new Error("Identity changed");
          return refreshed.token;
        } catch {
          setAuthFailed(true);
        }
      }}
    >
      <KnockFeedProvider feedId={session.feedId}>
        <ConnectedNotifications>{children}</ConnectedNotifications>
      </KnockFeedProvider>
    </KnockProvider>
  );
}

function useDrawer() {
  const [open, setOpen] = useState(false);
  const [mobile, setMobile] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 767px)");
    const update = () => setMobile(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  function button(count: number | null) {
    return (
      <Button
        variant="ghost"
        className="w-full justify-start gap-3"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={
          count === null
            ? "Notifications unavailable"
            : `Notifications, ${count} unread`
        }
        onClick={(event) => {
          trigger.current = event.currentTarget;
          setOpen(!open);
        }}
      >
        <Bell className="size-4" />
        <span className="hidden md:inline">Notifications</span>
        {count !== null && count > 0 && (
          <span
            aria-hidden="true"
            className="ml-auto rounded-full bg-primary px-2 text-xs leading-5 text-primary-foreground"
          >
            {count > 99 ? "99+" : count}
          </span>
        )}
      </Button>
    );
  }
  function drawer(content: ReactNode) {
    return (
      <Dialog.Root open={open} onOpenChange={setOpen} modal={mobile}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/30" />
          <Dialog.Content
            className="cadence-notifications fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l bg-background text-foreground shadow-xl md:max-w-lg"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              trigger.current?.focus();
            }}
          >
            <div className="flex shrink-0 items-center justify-between border-b px-5 py-4">
              <Dialog.Title className="text-lg font-semibold">
                Notifications
              </Dialog.Title>
              <Dialog.Close asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Close notifications"
                >
                  <X className="size-4" />
                </Button>
              </Dialog.Close>
            </div>
            <Dialog.Description className="sr-only">
              Discussion replies and important updates. Opening this drawer does
              not mark notifications as read.
            </Dialog.Description>
            {content}
            <div className="mt-auto shrink-0 border-t px-5 py-3 text-sm">
              <Link
                to="/settings/notifications"
                onClick={() => setOpen(false)}
                className="text-primary hover:underline"
              >
                Notification preferences
              </Link>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    );
  }
  return { button, drawer, close: () => setOpen(false) };
}

function UnavailableNotifications({ children }: { children: Children }) {
  const { button, drawer } = useDrawer();
  const revalidator = useRevalidator();
  return (
    <>
      {children(button(null))}
      {drawer(
        <div role="alert" className="space-y-3 p-6">
          <h2 className="font-medium">
            Notifications are temporarily unavailable
          </h2>
          <p className="text-sm text-muted-foreground">
            Your courses are still available. Try loading notifications again.
          </p>
          <Button
            variant="outline"
            onClick={() => void revalidator.revalidate()}
            disabled={revalidator.state !== "idle"}
          >
            Retry
          </Button>
        </div>
      )}
    </>
  );
}

const itemData = z.object({
  notification_id: z.string().uuid(),
  message: z.string(),
  context: z.string(),
});

function ConnectedNotifications({ children }: { children: Children }) {
  const { feedClient, useFeedStore } = useKnockFeed();
  const { metadata, networkStatus } = useFeedStore();
  const { button, drawer, close } = useDrawer();
  const navigate = useNavigate();
  const [filter, setFilter] = useState(FilterStatus.All);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void feedClient.fetch();
  }, [feedClient]);
  const error = networkStatus === "error";

  async function markRead(item: FeedItem) {
    if (item.read_at) return;
    const response = await feedClient.markAsRead(item);
    try {
      assertReadUpdate(response, item.id);
    } catch (error) {
      await feedClient.fetch({ status: filter });
      throw error;
    }
  }

  return (
    <>
      {children(button(error ? null : metadata.unread_count))}
      {drawer(
        <div className="min-h-0 flex-1 overflow-y-auto">
          {error && (
            <div role="alert" className="space-y-3 border-b p-5">
              <p>
                Notifications couldn’t load. Previously loaded items may be out
                of date.
              </p>
              <Button
                variant="outline"
                onClick={() => void feedClient.fetch({ status: filter })}
              >
                Retry
              </Button>
            </div>
          )}
          <NotificationFeedContainer>
            <NotificationFeed
              initialFilterStatus={filter}
              renderHeader={({ filterStatus, setFilterStatus }) => (
                <div className="flex items-center justify-between gap-3 border-b px-5 py-3 text-sm">
                  <label className="flex items-center gap-2">
                    Show
                    <select
                      aria-label="Filter notifications"
                      value={filterStatus}
                      onChange={(event) => {
                        const next =
                          event.target.value === FilterStatus.Unread
                            ? FilterStatus.Unread
                            : FilterStatus.All;
                        setFilter(next);
                        setFilterStatus(next);
                      }}
                      className="rounded border bg-background p-1"
                    >
                      <option value={FilterStatus.All}>All</option>
                      <option value={FilterStatus.Unread}>Unread</option>
                    </select>
                  </label>
                  <button
                    className="text-primary disabled:opacity-50"
                    disabled={busy || metadata.unread_count === 0 || error}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        assertBulkReadUpdate(await feedClient.markAllAsRead());
                        await feedClient.fetch({ status: filter });
                      } catch {
                        await feedClient.fetch({ status: filter });
                        toast.error(
                          "Couldn’t mark notifications as read. Please retry."
                        );
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    Mark all as read
                  </button>
                </div>
              )}
              EmptyComponent={
                error ? (
                  <div />
                ) : (
                  <div role="status" className="px-6 py-12 text-center">
                    <Bell className="mx-auto mb-3 size-8 text-muted-foreground" />
                    <h2 className="font-semibold">
                      {filter === FilterStatus.Unread
                        ? "You’re all caught up"
                        : "No notifications yet"}
                    </h2>
                    <p className="mt-2 text-sm text-muted-foreground">
                      {filter === FilterStatus.Unread
                        ? "Your read notifications remain in All."
                        : "Discussion replies and important updates will appear here."}
                    </p>
                  </div>
                )
              }
              renderLoading={() => (
                <div role="status" className="space-y-4 p-5">
                  <p className="text-sm text-muted-foreground">
                    Loading notifications…
                  </p>
                  {[0, 1, 2].map((id) => (
                    <div
                      key={id}
                      className="h-20 animate-pulse rounded bg-muted"
                    />
                  ))}
                </div>
              )}
              renderItem={({ item }) => {
                const parsed = itemData.safeParse(item.data);
                if (!parsed.success)
                  return (
                    <div
                      key={item.id}
                      className="border-b p-5 text-sm text-muted-foreground"
                    >
                      This notification can’t be opened.
                    </div>
                  );
                const info = parsed.data;
                return (
                  <article
                    key={item.id}
                    className={`flex gap-3 border-b p-5 ${item.read_at ? "" : "bg-primary/5"}`}
                  >
                    <span
                      className="mt-1 text-xs text-primary"
                      aria-label={item.read_at ? "Read" : "Unread"}
                    >
                      {item.read_at ? "○" : "●"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <button
                        className={`text-left text-sm hover:underline ${item.read_at ? "" : "font-semibold"}`}
                        onClick={async () => {
                          try {
                            await markRead(item);
                          } catch {
                            toast.error(
                              "Couldn’t mark this notification as read."
                            );
                          }
                          close();
                          void navigate(
                            `/notifications/${info.notification_id}`
                          );
                        }}
                      >
                        {info.message}
                      </button>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {info.context}
                      </p>
                      <time
                        dateTime={item.inserted_at}
                        className="mt-2 block text-xs text-muted-foreground"
                      >
                        {new Date(item.inserted_at).toLocaleString()}
                      </time>
                      {!item.read_at && (
                        <button
                          className="mt-2 text-xs text-primary hover:underline"
                          onClick={async () => {
                            try {
                              await markRead(item);
                              await feedClient.fetch({ status: filter });
                            } catch {
                              toast.error(
                                "Couldn’t mark this notification as read. Please retry."
                              );
                            }
                          }}
                        >
                          Mark as read
                        </button>
                      )}
                    </div>
                  </article>
                );
              }}
            />
          </NotificationFeedContainer>
        </div>
      )}
    </>
  );
}
