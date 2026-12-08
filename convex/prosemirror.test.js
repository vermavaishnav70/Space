import { convexTest } from "convex-test";
import prosemirrorSyncTest from "@convex-dev/prosemirror-sync/test";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.js", "!./**/*.test.js"]);

const alice = { subject: "alice", email: "alice@x.com" };
const bob = { subject: "bob", email: "bob@x.com" };
const charlie = { subject: "charlie", email: "charlie@x.com" };
const eve = { subject: "eve", email: "eve@x.com" };

const SAMPLE_DOC = JSON.stringify({
  type: "doc",
  content: [],
});

async function setup() {
  const t = convexTest(schema, modules);
  prosemirrorSyncTest.register(t, "prosemirrorSync");
  const A = t.withIdentity(alice);
  const docId = await A.mutation(api.documents.create, { title: "collab" });
  return {
    t,
    A,
    B: t.withIdentity(bob),
    C: t.withIdentity(charlie),
    E: t.withIdentity(eve),
    docId,
  };
}

describe("prosemirror-sync RBAC", () => {
  test("owner and editor can write and read snapshots", async () => {
    const { A, B, docId } = await setup();
    await A.mutation(api.members.invite, {
      documentId: docId,
      email: "bob@x.com",
      role: "editor",
    });

    await A.mutation(api.prosemirror.submitSnapshot, {
      id: docId,
      version: 1,
      content: SAMPLE_DOC,
    });

    const snap = await B.query(api.prosemirror.getSnapshot, { id: docId });
    expect(snap.content).toBe(SAMPLE_DOC);
    expect(snap.version).toBe(1);

    await B.mutation(api.prosemirror.submitSnapshot, {
      id: docId,
      version: 2,
      content: SAMPLE_DOC,
    });
    const latest = await A.query(api.prosemirror.latestVersion, { id: docId });
    expect(latest).toBe(2);
  });

  test("viewer can read but is rejected on write", async () => {
    const { A, C, docId } = await setup();
    await A.mutation(api.members.invite, {
      documentId: docId,
      email: "charlie@x.com",
      role: "viewer",
    });

    await A.mutation(api.prosemirror.submitSnapshot, {
      id: docId,
      version: 1,
      content: SAMPLE_DOC,
    });

    const snap = await C.query(api.prosemirror.getSnapshot, { id: docId });
    expect(snap.content).toBe(SAMPLE_DOC);

    await expect(
      C.mutation(api.prosemirror.submitSnapshot, {
        id: docId,
        version: 2,
        content: SAMPLE_DOC,
      })
    ).rejects.toThrow("Not authorized");

    await expect(
      C.mutation(api.prosemirror.submitSteps, {
        id: docId,
        version: 1,
        clientId: "c1",
        steps: [],
      })
    ).rejects.toThrow("Not authorized");
  });

  test("stranger is rejected on both read and write", async () => {
    const { E, docId } = await setup();
    await expect(
      E.query(api.prosemirror.getSnapshot, { id: docId })
    ).rejects.toThrow("Not authorized");
    await expect(
      E.query(api.prosemirror.latestVersion, { id: docId })
    ).rejects.toThrow("Not authorized");
    await expect(
      E.mutation(api.prosemirror.submitSnapshot, {
        id: docId,
        version: 1,
        content: SAMPLE_DOC,
      })
    ).rejects.toThrow("Not authorized");
  });

  test("published page allows anonymous read and rejects anonymous write", async () => {
    const { t, A, docId } = await setup();
    await A.mutation(api.prosemirror.submitSnapshot, {
      id: docId,
      version: 1,
      content: SAMPLE_DOC,
    });
    await A.mutation(api.documents.update, { id: docId, isPublished: true });

    const snap = await t.query(api.prosemirror.getSnapshot, { id: docId });
    expect(snap.content).toBe(SAMPLE_DOC);

    await expect(
      t.mutation(api.prosemirror.submitSnapshot, {
        id: docId,
        version: 2,
        content: SAMPLE_DOC,
      })
    ).rejects.toThrow("Not authenticated");
  });
});
