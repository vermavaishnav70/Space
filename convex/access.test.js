import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.js", "!./**/*.test.js"]);

const alice = { subject: "alice", email: "alice@x.com" };
const bob = { subject: "bob", email: "bob@x.com" };
const eve = { subject: "eve", email: "eve@x.com" };

async function setup() {
  const t = convexTest(schema, modules);
  const A = t.withIdentity(alice);
  const root = await A.mutation(api.documents.create, { title: "root" });
  const child = await A.mutation(api.documents.create, {
    title: "child",
    parentDocument: root,
  });
  return { t, A, B: t.withIdentity(bob), E: t.withIdentity(eve), root, child };
}

describe("RBAC permission matrix", () => {
  test("strangers cannot read or write", async () => {
    const { E, root } = await setup();
    await expect(E.query(api.documents.getById, { documentId: root })).rejects.toThrow("Not authorized");
    await expect(E.mutation(api.documents.update, { id: root, title: "x" })).rejects.toThrow("Not authorized");
  });

  test("unauthenticated users are rejected", async () => {
    const { t, root } = await setup();
    await expect(t.query(api.documents.getById, { documentId: root })).rejects.toThrow();
    await expect(t.mutation(api.documents.create, { title: "x" })).rejects.toThrow("Not authenticated");
  });

  test("viewer can read but not edit", async () => {
    const { A, B, root } = await setup();
    await A.mutation(api.members.invite, { documentId: root, email: "bob@x.com", role: "viewer" });
    const doc = await B.query(api.documents.getById, { documentId: root });
    expect(doc.role).toBe("viewer");
    await expect(B.mutation(api.documents.update, { id: root, title: "x" })).rejects.toThrow("Not authorized");
  });

  test("editor can edit but not archive, publish, or share", async () => {
    const { A, B, root } = await setup();
    await A.mutation(api.members.invite, { documentId: root, email: "bob@x.com", role: "editor" });
    await B.mutation(api.documents.update, { id: root, title: "edited" });
    await expect(B.mutation(api.documents.archive, { id: root })).rejects.toThrow("Not authorized");
    await expect(B.mutation(api.documents.update, { id: root, isPublished: true })).rejects.toThrow("Not authorized");
    await expect(
      B.mutation(api.members.invite, { documentId: root, email: "eve@x.com", role: "viewer" })
    ).rejects.toThrow("Not authorized");
  });

  test("access inherits to children", async () => {
    const { A, B, root, child } = await setup();
    await A.mutation(api.members.invite, { documentId: root, email: "bob@x.com", role: "editor" });
    const doc = await B.query(api.documents.getById, { documentId: child });
    expect(doc.role).toBe("editor");
  });

  test("child override beats parent grant (nearest wins)", async () => {
    const { A, B, root, child } = await setup();
    await A.mutation(api.members.invite, { documentId: root, email: "bob@x.com", role: "editor" });
    await A.mutation(api.members.invite, { documentId: child, email: "bob@x.com", role: "viewer" });
    await expect(B.mutation(api.documents.update, { id: child, title: "x" })).rejects.toThrow("Not authorized");
    await B.mutation(api.documents.update, { id: root, title: "still ok" });
  });

  test("child grant does not leak upward", async () => {
    const { A, B, root, child } = await setup();
    await A.mutation(api.members.invite, { documentId: child, email: "bob@x.com", role: "editor" });
    await expect(B.query(api.documents.getById, { documentId: root })).rejects.toThrow("Not authorized");
  });

  test("removing a member revokes access", async () => {
    const { A, B, root } = await setup();
    const id = await A.mutation(api.members.invite, { documentId: root, email: "bob@x.com", role: "viewer" });
    await A.mutation(api.members.remove, { memberId: id });
    await expect(B.query(api.documents.getById, { documentId: root })).rejects.toThrow("Not authorized");
  });

  test("published page is readable anonymously, read-only", async () => {
    const { t, A, root } = await setup();
    await A.mutation(api.documents.update, { id: root, isPublished: true });
    const doc = await t.query(api.documents.getById, { documentId: root });
    expect(doc.role).toBe("viewer");
    await expect(t.mutation(api.documents.update, { id: root, title: "x" })).rejects.toThrow();
  });

  test("archived published page is no longer public", async () => {
    const { t, A, root } = await setup();
    await A.mutation(api.documents.update, { id: root, isPublished: true });
    await A.mutation(api.documents.archive, { id: root });
    await expect(t.query(api.documents.getById, { documentId: root })).rejects.toThrow();
  });
});

describe("share links", () => {
  test("valid link grants its role, revoked link does not", async () => {
    const { t, A, root, child } = await setup();
    const token = await A.mutation(api.members.createLink, { documentId: root, role: "viewer" });
    const anon = t.withIdentity(eve);
    const doc = await anon.query(api.documents.getById, { documentId: child, token });
    expect(doc.role).toBe("viewer");
    const { links } = await A.query(api.members.list, { documentId: root });
    await A.mutation(api.members.revokeLink, { linkId: links[0]._id });
    await expect(anon.query(api.documents.getById, { documentId: root, token })).rejects.toThrow("Not authorized");
  });

  test("link for one page does not open a sibling", async () => {
    const { A, E, root } = await setup();
    const other = await A.mutation(api.documents.create, { title: "other" });
    const token = await A.mutation(api.members.createLink, { documentId: root, role: "editor" });
    await expect(E.query(api.documents.getById, { documentId: other, token })).rejects.toThrow("Not authorized");
  });

  test("redeemLink converts a valid share link into an active membership", async () => {
    const { A, E, root } = await setup();
    const token = await A.mutation(api.members.createLink, { documentId: root, role: "editor" });
    const role = await E.mutation(api.members.redeemLink, { documentId: root, token });
    expect(role).toBe("editor");
    // Now tokenless reads & writes succeed
    const doc = await E.query(api.documents.getById, { documentId: root });
    expect(doc.role).toBe("editor");
    await E.mutation(api.documents.update, { id: root, title: "via redeemed link" });
  });
});

describe("archive / delete cascade", () => {
  test("archive and restore cascade to children", async () => {
    const { A, root, child } = await setup();
    await A.mutation(api.documents.archive, { id: root });
    expect((await A.query(api.documents.getTrash, {})).length).toBe(2);
    await A.mutation(api.documents.restore, { id: root });
    expect((await A.query(api.documents.getTrash, {})).length).toBe(0);
    void child;
  });

  test("removing a page deletes its descendants and grants", async () => {
    const { t, A, root } = await setup();
    await A.mutation(api.members.invite, { documentId: root, email: "bob@x.com", role: "viewer" });
    await A.mutation(api.documents.remove, { id: root });
    await t.run(async (ctx) => {
      expect((await ctx.db.query("documents").collect()).length).toBe(0);
      expect((await ctx.db.query("members").collect()).length).toBe(0);
    });
  });
});

describe("invites", () => {
  test("acceptInvites binds userId and shows page under Shared with me", async () => {
    const { A, B, root } = await setup();
    await A.mutation(api.members.invite, { documentId: root, email: "BOB@x.com", role: "editor" });
    expect(await B.mutation(api.members.acceptInvites, {})).toBe(1);
    const shared = await B.query(api.documents.getShared, {});
    expect(shared.map((d) => d._id)).toContain(root);
    expect(shared[0].role).toBe("editor");
  });
});
