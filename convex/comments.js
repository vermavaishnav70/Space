import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { assertAccess, getIdentity } from "./access";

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
    const rows = await ctx.db
      .query("comments")
      .withIndex("by_doc", (q) => q.eq("documentId", args.documentId))
      .collect();
    return rows.sort((a, b) => a.createdAt - b.createdAt);
  },
});

export const create = mutation({
  args: {
    documentId: v.id("documents"),
    body: v.string(),
    quote: v.optional(v.string()),
    blockId: v.optional(v.string()),
    parentId: v.optional(v.id("comments")),
    authorName: v.optional(v.string()),
    token: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { identity } = await assertAccess(ctx, args.documentId, "commenter", {
      token: args.token,
    });
    const body = args.body.trim();
    if (!body) throw new Error("Comment cannot be empty");

    if (args.parentId) {
      const parent = await ctx.db.get(args.parentId);
      if (!parent || parent.documentId !== args.documentId) {
        throw new Error("Parent comment not found");
      }
    }

    const quote = args.quote?.trim() || undefined;
    const authorName =
      args.authorName?.trim() ||
      identity.name ||
      identity.email ||
      "Collaborator";

    return await ctx.db.insert("comments", {
      documentId: args.documentId,
      userId: identity.subject,
      authorName,
      body,
      quote,
      blockId: args.blockId,
      parentId: args.parentId,
      resolved: false,
      createdAt: Date.now(),
    });
  },
});

export const resolve = mutation({
  args: {
    commentId: v.id("comments"),
    resolved: v.boolean(),
    token: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const comment = await ctx.db.get(args.commentId);
    if (!comment) throw new Error("Comment not found");
    await assertAccess(ctx, comment.documentId, "commenter", {
      token: args.token,
    });
    await ctx.db.patch(args.commentId, { resolved: args.resolved });
  },
});

export const remove = mutation({
  args: {
    commentId: v.id("comments"),
  },
  handler: async (ctx, args) => {
    const comment = await ctx.db.get(args.commentId);
    if (!comment) throw new Error("Comment not found");
    const identity = await getIdentity(ctx);
    if (comment.userId !== identity.subject) {
      await assertAccess(ctx, comment.documentId, "owner");
    }
    const replies = await ctx.db
      .query("comments")
      .withIndex("by_parent", (q) => q.eq("parentId", args.commentId))
      .collect();
    for (const r of replies) await ctx.db.delete(r._id);
    await ctx.db.delete(args.commentId);
  },
});
