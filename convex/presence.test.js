import { convexTest } from "convex-test";
import { describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.js", "!./**/*.test.js"]);

const alice = { subject: "alice", email: "alice@x.com" };
const bob = { subject: "bob", email: "bob@x.com" };
const eve = { subject: "eve", email: "eve@x.com" };

async function setup() {
  const t = convexTest(schema, modules);
  const A = t.withIdentity(alice);
  const docId = await A.mutation(api.documents.create, { title: "doc" });
  return { t, A, B: t.withIdentity(bob), E: t.withIdentity(eve), docId };
}

describe("presence", () => {
  test("owner, editor, and viewer can heartbeat and list", async () => {
    const { A, B, docId } = await setup();
    await A.mutation(api.members.invite, {
      documentId: docId,
      email: "bob@x.com",
      role: "viewer",
    });

    await A.mutation(api.presence.heartbeat, {
      documentId: docId,
      sessionId: "s-alice",
      name: "Alice",
      color: "#2563eb",
      anchor: 1,
      head: 5,
    });
    await B.mutation(api.presence.heartbeat, {
      documentId: docId,
      sessionId: "s-bob",
      name: "Bob",
      color: "#db2777",
      anchor: 2,
      head: 2,
    });

    const rows = await B.query(api.presence.list, { documentId: docId });
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.sessionId).sort()).toEqual(["s-alice", "s-bob"]);
  });

  test("strangers cannot heartbeat or list", async () => {
    const { E, docId } = await setup();
    await expect(
      E.mutation(api.presence.heartbeat, {
        documentId: docId,
        sessionId: "s-eve",
        name: "Eve",
        color: "#000000",
      })
    ).rejects.toThrow("Not authorized");

    await expect(
      E.query(api.presence.list, { documentId: docId })
    ).rejects.toThrow("Not authorized");
  });

  test("leave removes caller session and cannot delete another user's session", async () => {
    const { A, B, docId } = await setup();
    await A.mutation(api.members.invite, {
      documentId: docId,
      email: "bob@x.com",
      role: "editor",
    });

    await A.mutation(api.presence.heartbeat, {
      documentId: docId,
      sessionId: "s-alice",
      name: "Alice",
      color: "#2563eb",
    });
    await B.mutation(api.presence.heartbeat, {
      documentId: docId,
      sessionId: "s-bob",
      name: "Bob",
      color: "#db2777",
    });

    // Bob tries to remove Alice's sessionId -> no effect
    await B.mutation(api.presence.leave, {
      documentId: docId,
      sessionId: "s-alice",
    });
    let rows = await A.query(api.presence.list, { documentId: docId });
    expect(rows.map((r) => r.sessionId)).toContain("s-alice");

    // Alice removes her own session
    await A.mutation(api.presence.leave, {
      documentId: docId,
      sessionId: "s-alice",
    });
    rows = await A.query(api.presence.list, { documentId: docId });
    expect(rows.map((r) => r.sessionId)).toEqual(["s-bob"]);
  });

  test("stale sessions older than 30s are excluded from list", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
      const { A, docId } = await setup();

      await A.mutation(api.presence.heartbeat, {
        documentId: docId,
        sessionId: "s-stale",
        name: "Old",
        color: "#2563eb",
      });

      vi.advanceTimersByTime(31_000);

      await A.mutation(api.presence.heartbeat, {
        documentId: docId,
        sessionId: "s-fresh",
        name: "Fresh",
        color: "#059669",
      });

      const rows = await A.query(api.presence.list, { documentId: docId });
      expect(rows.map((r) => r.sessionId)).toEqual(["s-fresh"]);
    } finally {
      vi.useRealTimers();
    }
  });

  test("removing a document deletes associated presence rows", async () => {
    const { t, A, docId } = await setup();
    await A.mutation(api.presence.heartbeat, {
      documentId: docId,
      sessionId: "s-alice",
      name: "Alice",
      color: "#2563eb",
    });

    await A.mutation(api.documents.remove, { id: docId });
    await t.run(async (ctx) => {
      expect((await ctx.db.query("presence").collect()).length).toBe(0);
    });
  });
});
