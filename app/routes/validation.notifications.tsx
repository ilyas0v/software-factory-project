import {
  data,
  Link,
  useLoaderData,
  type LoaderFunctionArgs,
  type HeadersFunction,
} from "react-router";
import { validationSession } from "~/lib/notification-validation.server";
import { NotificationCenter } from "~/components/notifications";

export function loader({ request }: LoaderFunctionArgs) {
  return data(validationSession(request), {
    headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
  });
}
export const headers: HeadersFunction = ({ loaderHeaders }) => loaderHeaders;
export default function NotificationValidation() {
  const loaderData = useLoaderData<typeof loader>();
  const { person, session } = loaderData;
  return (
    <NotificationCenter
      key={session.userId}
      state={{ status: "ready", session }}
      sessionEndpoint={`/api/validation/notifications-session?person=${person}`}
    >
      {(trigger) => (
        <div className="min-h-screen bg-background text-foreground">
          <div className="border-b bg-amber-50 px-5 py-2 text-sm text-amber-950">
            Development validation · synthetic person {person} · no app database
            access
          </div>
          <div className="flex min-h-[calc(100vh-40px)]">
            <aside className="hidden w-56 shrink-0 border-r bg-sidebar p-4 md:block">
              <div className="mb-8 text-lg font-bold">Cadence</div>
              <div className="mb-3 rounded bg-sidebar-accent p-3 text-sm">
                Dashboard
              </div>
              {trigger}
            </aside>
            <main className="min-w-0 flex-1">
              <header className="flex items-center justify-between border-b p-4">
                <span className="font-semibold">Cadence</span>
                <div className="md:hidden">{trigger}</div>
              </header>
              <div className="max-w-3xl space-y-5 p-6">
                <h1 className="text-3xl font-bold">Notification validation</h1>
                <p>
                  Use the real notification drawer to review delivery, filters,
                  keyboard behavior, reloads, and identity switching.
                </p>
                <div className="flex gap-3">
                  <Link to="?person=A" className="rounded border px-4 py-2">
                    Person A
                  </Link>
                  <Link to="?person=B" className="rounded border px-4 py-2">
                    Person B
                  </Link>
                </div>
                <p role="status">
                  Current synthetic identity: <strong>{person}</strong>
                </p>
                <p className="text-sm text-muted-foreground">
                  The test sends one example of each catalogue type across two
                  synthetic feeds. Item destinations are synthetic; validate
                  production destination authorization with the isolated route
                  tests. Only use read-state controls within an approved hosted
                  mutation batch.
                </p>
                <div className="rounded-xl border p-6">
                  <h2 className="font-semibold">Course context</h2>
                  <p className="mt-2 text-sm text-muted-foreground">
                    The desktop drawer leaves this page visible. On narrow
                    screens it occupies the full screen and contains keyboard
                    focus.
                  </p>
                </div>
              </div>
            </main>
          </div>
        </div>
      )}
    </NotificationCenter>
  );
}
