import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { assertAccess, getIdentity } from "./access";

export const PRESENCE_TTL_MS = 30_000;

export const heartbeat = mutation({
  args: {
    documentId: v.id("documents"),
    sessionId: v.string(),
    name: v.string(),
    color: v.string(),
    anchor: v.optional(v.number()),
    head: v.optional(v.number()),
    token: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { identity } = await assertAccess(ctx, args.documentId, "viewer", {
      token: args.token,
    });
    const existing = await ctx.db
      .query("presence")
      .withIndex("by_doc_session", (q) =>
        q.eq("documentId", args.documentId).eq("sessionId", args.sessionId)
      )
      .first();

    const patch = {
      userId: identity.subject,
      name: args.name,
      color: args.color,
      anchor: args.anchor,
      head: args.head,
      updatedAt: Date.now(),
    };

    if (existing) {
      await ctx.db.patch(existing._id, patch);
      return existing._id;
    }

    return await ctx.db.insert("presence", {
      documentId: args.documentId,
      sessionId: args.sessionId,
      ...patch,
    });
  },
});

export const leave = mutation({
  args: {
    documentId: v.id("documents"),
    sessionId: v.string(),
  },
  handler: async (ctx, args) => {
    const identity = await getIdentity(ctx);
    const existing = await ctx.db
      .query("presence")
      .withIndex("by_doc_session", (q) =>
        q.eq("documentId", args.documentId).eq("sessionId", args.sessionId)
      )
      .first();
    if (existing && existing.userId === identity.subject) {
      await ctx.db.delete(existing._id);
    }
  },
});

export const list = query({
  args: {
    documentId: v.id("documents"),
    token: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await assertAccess(ctx, args.documentId, "viewer", {
      allowAnonymous: true,
      token: args.token,
    });
    const cutoff = Date.now() - PRESENCE_TTL_MS;
    const rows = await ctx.db
      .query("presence")
      .withIndex("by_doc", (q) => q.eq("documentId", args.documentId))
      .collect();
    return rows.filter((row) => row.updatedAt >= cutoff);
  },
});
