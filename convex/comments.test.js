import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.js", "!./**/*.test.js"]);

const alice = { subject: "alice", email: "alice@x.com", name: "Alice" };
const bob = { subject: "bob", email: "bob@x.com", name: "Bob" };
const charlie = { subject: "charlie", email: "charlie@x.com", name: "Charlie" };
const eve = { subject: "eve", email: "eve@x.com", name: "Eve" };

async function setup() {
  const t = convexTest(schema, modules);
  const A = t.withIdentity(alice);
  const docId = await A.mutation(api.documents.create, { title: "spec" });
  return {
    t,
    A,
    B: t.withIdentity(bob),
    C: t.withIdentity(charlie),
    E: t.withIdentity(eve),
    docId,
  };
}

describe("quoted comments RBAC & lifecycle", () => {
  test("commenter can create quoted comment, reply, and resolve; viewer can only read", async () => {
    const { A, B, C, docId } = await setup();
    await A.mutation(api.members.invite, {
      documentId: docId,
      email: "bob@x.com",
      role: "commenter",
    });
    await A.mutation(api.members.invite, {
      documentId: docId,
      email: "charlie@x.com",
      role: "viewer",
    });

    const threadId = await B.mutation(api.comments.create, {
      documentId: docId,
      body: "Can we clarify this?",
      quote: "low-latency reads",
      blockId: "blk-1",
    });

    await A.mutation(api.comments.create, {
      documentId: docId,
      body: "Updated!",
      parentId: threadId,
    });

    // Viewer can read both root + reply
    const list = await C.query(api.comments.list, { documentId: docId });
    expect(list).toHaveLength(2);
    expect(list[0].quote).toBe("low-latency reads");
    expect(list[0].blockId).toBe("blk-1");
    expect(list[1].parentId).toBe(threadId);

    // Viewer cannot create or resolve
    await expect(
      C.mutation(api.comments.create, { documentId: docId, body: "nope" })
    ).rejects.toThrow("Not authorized");
    await expect(
      C.mutation(api.comments.resolve, { commentId: threadId, resolved: true })
    ).rejects.toThrow("Not authorized");

    // Commenter can resolve
    await B.mutation(api.comments.resolve, {
      commentId: threadId,
      resolved: true,
    });
    const after = await B.query(api.comments.list, { documentId: docId });
    expect(after[0].resolved).toBe(true);
  });

  test("strangers cannot list or create comments", async () => {
    const { E, docId } = await setup();
    await expect(
      E.query(api.comments.list, { documentId: docId })
    ).rejects.toThrow("Not authorized");
    await expect(
      E.mutation(api.comments.create, { documentId: docId, body: "spam" })
    ).rejects.toThrow("Not authorized");
  });

  test("author or owner can delete a thread (cascading replies); other members cannot", async () => {
    const { A, B, C, docId } = await setup();
    await A.mutation(api.members.invite, {
      documentId: docId,
      email: "bob@x.com",
      role: "commenter",
    });
    await A.mutation(api.members.invite, {
      documentId: docId,
      email: "charlie@x.com",
      role: "editor",
    });

    const threadId = await B.mutation(api.comments.create, {
      documentId: docId,
      body: "Bob's comment",
    });
    await A.mutation(api.comments.create, {
      documentId: docId,
      body: "Alice reply",
      parentId: threadId,
    });

    // Editor who is not the author or owner cannot delete Bob's comment
    await expect(
      C.mutation(api.comments.remove, { commentId: threadId })
    ).rejects.toThrow("Not authorized");

    // Owner can delete Bob's thread + cascade its reply
    await A.mutation(api.comments.remove, { commentId: threadId });
    expect(await A.query(api.comments.list, { documentId: docId })).toHaveLength(
      0
    );
  });

  test("removing a document deletes associated comments", async () => {
    const { t, A, docId } = await setup();
    await A.mutation(api.comments.create, {
      documentId: docId,
      body: "to be cleaned up",
      quote: "snippet",
    });
    await A.mutation(api.documents.remove, { id: docId });
    await t.run(async (ctx) => {
      expect((await ctx.db.query("comments").collect()).length).toBe(0);
    });
  });
});
