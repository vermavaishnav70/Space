import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { assertAccess, getIdentity, getRole } from "./access";

// Sets isArchived on all descendants (awaited, unlike the previous version).
async function setArchivedRecursive(ctx, documentId, isArchived) {
  const children = await ctx.db
    .query("documents")
    .withIndex("by_parent", (q) => q.eq("parentDocument", documentId))
    .collect();
  for (const child of children) {
    await ctx.db.patch(child._id, { isArchived });
    await setArchivedRecursive(ctx, child._id, isArchived);
  }
}

async function deleteRecursive(ctx, documentId) {
  const children = await ctx.db
    .query("documents")
    .withIndex("by_parent", (q) => q.eq("parentDocument", documentId))
    .collect();
  for (const child of children) await deleteRecursive(ctx, child._id);
  const members = await ctx.db
    .query("members")
    .withIndex("by_doc", (q) => q.eq("documentId", documentId))
    .collect();
  for (const m of members) await ctx.db.delete(m._id);
  const links = await ctx.db
    .query("shareLinks")
    .withIndex("by_doc", (q) => q.eq("documentId", documentId))
    .collect();
  for (const l of links) await ctx.db.delete(l._id);
  const presences = await ctx.db
    .query("presence")
    .withIndex("by_doc", (q) => q.eq("documentId", documentId))
    .collect();
  for (const p of presences) await ctx.db.delete(p._id);
  const comments = await ctx.db
    .query("comments")
    .withIndex("by_doc", (q) => q.eq("documentId", documentId))
    .collect();
  for (const c of comments) await ctx.db.delete(c._id);
  await ctx.db.delete(documentId);
}

export const archive = mutation({
  args: { id: v.id("documents") },
  handler: async (ctx, args) => {
    await assertAccess(ctx, args.id, "owner");
    const document = await ctx.db.patch(args.id, { isArchived: true });
    await setArchivedRecursive(ctx, args.id, true);
    return document;
  },
});

export const restore = mutation({
  args: { id: v.id("documents") },
  handler: async (ctx, args) => {
    const { document: existing } = await assertAccess(ctx, args.id, "owner");
    const options = { isArchived: false };
    if (existing.parentDocument) {
      const parent = await ctx.db.get(existing.parentDocument);
      if (parent?.isArchived) options.parentDocument = undefined;
    }
    const document = await ctx.db.patch(args.id, options);
    await setArchivedRecursive(ctx, args.id, false);
    return document;
  },
});

export const remove = mutation({
  args: { id: v.id("documents") },
  handler: async (ctx, args) => {
    await assertAccess(ctx, args.id, "owner");
    await deleteRecursive(ctx, args.id);
  },
});

// Children of `parentDocument` the caller may see; root level = caller's own roots.
export const getSidebar = query({
  args: { parentDocument: v.optional(v.id("documents")) },
  handler: async (ctx, args) => {
    const identity = await getIdentity(ctx);

    if (!args.parentDocument) {
      return await ctx.db
        .query("documents")
        .withIndex("by_user_parent", (q) =>
          q.eq("userId", identity.subject).eq("parentDocument", undefined)
        )
        .filter((q) => q.eq(q.field("isArchived"), false))
        .order("desc")
        .collect();
    }

    await assertAccess(ctx, args.parentDocument, "viewer");
    return await ctx.db
      .query("documents")
      .withIndex("by_parent", (q) => q.eq("parentDocument", args.parentDocument))
      .filter((q) => q.eq(q.field("isArchived"), false))
      .order("desc")
      .collect();
  },
});

// Pages explicitly shared with the caller (the "Shared with me" section).
export const getShared = query({
  handler: async (ctx) => {
    const identity = await getIdentity(ctx);
    const byUser = await ctx.db
      .query("members")
      .withIndex("by_user", (q) => q.eq("userId", identity.subject))
      .collect();
    const byEmail = identity.email
      ? await ctx.db
          .query("members")
          .withIndex("by_email", (q) => q.eq("email", identity.email.toLowerCase()))
          .collect()
      : [];
    const ids = new Set([...byUser, ...byEmail].map((m) => m.documentId));
    const docs = [];
    for (const id of ids) {
      const doc = await ctx.db.get(id);
      if (doc && !doc.isArchived && doc.userId !== identity.subject) {
        docs.push({ ...doc, role: await getRole(ctx, doc, identity) });
      }
    }
    return docs;
  },
});

export const create = mutation({
  args: {
    title: v.string(),
    parentDocument: v.optional(v.id("documents")),
  },
  handler: async (ctx, args) => {
    const identity = await getIdentity(ctx);
    if (args.parentDocument) {
      // Creating a sub-page requires edit rights on the parent.
      await assertAccess(ctx, args.parentDocument, "editor");
    }
    return await ctx.db.insert("documents", {
      title: args.title,
      userId: identity.subject,
      isArchived: false,
      parentDocument: args.parentDocument,
      isPublished: false,
    });
  },
});

export const getTrash = query({
  handler: async (ctx) => {
    const identity = await getIdentity(ctx);
    return await ctx.db
      .query("documents")
      .withIndex("by_user", (q) => q.eq("userId", identity.subject))
      .filter((q) => q.eq(q.field("isArchived"), true))
      .order("desc")
      .collect();
  },
});

export const getSearch = query({
  handler: async (ctx) => {
    const identity = await getIdentity(ctx);
    const own = await ctx.db
      .query("documents")
      .withIndex("by_user", (q) => q.eq("userId", identity.subject))
      .filter((q) => q.eq(q.field("isArchived"), false))
      .order("desc")
      .collect();
    const memberships = await ctx.db
      .query("members")
      .withIndex("by_user", (q) => q.eq("userId", identity.subject))
      .collect();
    const shared = [];
    for (const m of memberships) {
      const doc = await ctx.db.get(m.documentId);
      if (doc && !doc.isArchived && doc.userId !== identity.subject) {
        shared.push(doc);
      }
    }
    return [...own, ...shared];
  },
});

export const getById = query({
  args: {
    documentId: v.id("documents"),
    token: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { document, role } = await assertAccess(ctx, args.documentId, "viewer", {
      allowAnonymous: true,
      token: args.token,
    });
    return { ...document, role };
  },
});

export const update = mutation({
  args: {
    id: v.id("documents"),
    title: v.optional(v.string()),
    content: v.optional(v.string()),
    coverImage: v.optional(v.string()),
    icon: v.optional(v.string()),
    isPublished: v.optional(v.boolean()),
    token: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { id, token, ...rest } = args;
    // Publishing is an owner-only action; everything else needs editor.
    const min = rest.isPublished !== undefined ? "owner" : "editor";
    await assertAccess(ctx, id, min, { token });
    return await ctx.db.patch(id, rest);
  },
});

export const removeIcon = mutation({
  args: { id: v.id("documents") },
  handler: async (ctx, args) => {
    await assertAccess(ctx, args.id, "editor");
    return await ctx.db.patch(args.id, { icon: undefined });
  },
});

export const removeCoverImage = mutation({
  args: { id: v.id("documents") },
  handler: async (ctx, args) => {
    await assertAccess(ctx, args.id, "editor");
    return await ctx.db.patch(args.id, { coverImage: undefined });
  },
});
