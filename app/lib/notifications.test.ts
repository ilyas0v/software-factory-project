import { describe, expect, it } from "vitest";
import { assertReadUpdate, assertBulkReadUpdate } from "./notifications";

describe("Knock mutation responses", () => {
  it("rejects resolved SDK error objects and restores the server's authority over optimistic state", () => {
    expect(() =>
      assertReadUpdate(
        { response: { status: 403 }, message: "Forbidden" },
        "message-1"
      )
    ).toThrow();
    expect(() => assertReadUpdate(undefined, "message-1")).toThrow();
    expect(() =>
      assertReadUpdate([{ id: "other", read_at: "now" }], "message-1")
    ).toThrow();
    expect(() =>
      assertReadUpdate([{ id: "message-1", read_at: null }], "message-1")
    ).toThrow();
    expect(() =>
      assertReadUpdate(
        [{ id: "message-1", read_at: "2026-11-15T00:00:00Z" }],
        "message-1"
      )
    ).not.toThrow();
  });
  it("distinguishes queued bulk operations from failed operations and resolved errors", () => {
    expect(() =>
      assertBulkReadUpdate({ id: "operation", status: "queued" })
    ).not.toThrow();
    expect(() =>
      assertBulkReadUpdate({ id: "operation", status: "failed" })
    ).toThrow();
    expect(() => assertBulkReadUpdate({ response: { status: 401 } })).toThrow();
  });
});
