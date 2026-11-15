import { data, type LoaderFunctionArgs } from "react-router";
import { validationSession } from "~/lib/notification-validation.server";
export function loader({ request }: LoaderFunctionArgs) {
  return data(validationSession(request).session, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
