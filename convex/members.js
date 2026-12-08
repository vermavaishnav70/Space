import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { assertAccess, getIdentity, getLinkRole, getRole, hasRole } from "./access";

const memberRole = v.union(
  v.literal("viewer"),
  v.literal("commenter"),
  v.literal("editor")
);

// Owner/editor-visible list of who has access to a page.
export const list = query({
  args: { documentId: v.id("documents") },
  handler: async (ctx, args) => {
    const { document } = await assertAccess(ctx, args.documentId, "owner");
    const members = await ctx.db
      .query("members")
      .withIndex("by_doc", (q) => q.eq("documentId", args.documentId))
      .collect();
    const links = await ctx.db
      .query("shareLinks")
      .withIndex("by_doc", (q) => q.eq("documentId", args.documentId))
      .collect();
    return { ownerId: document.userId, members, links: links.filter((l) => !l.revoked) };
  },
});

// Invite by email. If the email already has an account it is matched at read time
// (see access.js explicitRole); acceptInvites binds userId on next sign-in.
export const invite = mutation({
  args: {
    documentId: v.id("documents"),
    email: v.string(),
    role: memberRole,
  },
  handler: async (ctx, args) => {
    const { identity } = await assertAccess(ctx, args.documentId, "owner");
    const email = args.email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error("Invalid email");
    if (identity.email && identity.email.toLowerCase() === email) {
      throw new Error("You already own this page");
    }
    const existing = await ctx.db
      .query("members")
      .withIndex("by_doc_email", (q) =>
        q.eq("documentId", args.documentId).eq("email", email)
      )
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, { role: args.role });
      return existing._id;
    }
    return await ctx.db.insert("members", {
      documentId: args.documentId,
      email,
      role: args.role,
      status: "pending",
      invitedBy: identity.subject,
    });
  },
});

export const updateRole = mutation({
  args: { memberId: v.id("members"), role: memberRole },
  handler: async (ctx, args) => {
    const member = await ctx.db.get(args.memberId);
    if (!member) throw new Error("Member not found");
    await assertAccess(ctx, member.documentId, "owner");
    await ctx.db.patch(args.memberId, { role: args.role });
  },
});

export const remove = mutation({
  args: { memberId: v.id("members") },
  handler: async (ctx, args) => {
    const member = await ctx.db.get(args.memberId);
    if (!member) throw new Error("Member not found");
    const identity = await getIdentity(ctx);
    // A member may leave on their own; otherwise owner only.
    const isSelf =
      member.userId === identity.subject ||
      (identity.email && member.email === identity.email.toLowerCase());
    if (!isSelf) await assertAccess(ctx, member.documentId, "owner");
    await ctx.db.delete(args.memberId);
  },
});

// Called once after sign-in: bind pending email invites to this account.
export const acceptInvites = mutation({
  handler: async (ctx) => {
    const identity = await getIdentity(ctx);
    if (!identity.email) return 0;
    const pending = await ctx.db
      .query("members")
      .withIndex("by_email", (q) => q.eq("email", identity.email.toLowerCase()))
      .collect();
    let n = 0;
    for (const m of pending) {
      if (m.userId !== identity.subject) {
        await ctx.db.patch(m._id, { userId: identity.subject, status: "active" });
        n++;
      }
    }
    return n;
  },
});

function randomToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export const createLink = mutation({
  args: {
    documentId: v.id("documents"),
    role: v.union(v.literal("viewer"), v.literal("editor")),
  },
  handler: async (ctx, args) => {
    const { identity } = await assertAccess(ctx, args.documentId, "owner");
    const token = randomToken();
    await ctx.db.insert("shareLinks", {
      documentId: args.documentId,
      token,
      role: args.role,
      revoked: false,
      createdBy: identity.subject,
    });
    return token;
  },
});

export const revokeLink = mutation({
  args: { linkId: v.id("shareLinks") },
  handler: async (ctx, args) => {
    const link = await ctx.db.get(args.linkId);
    if (!link) throw new Error("Link not found");
    await assertAccess(ctx, link.documentId, "owner");
    await ctx.db.patch(args.linkId, { revoked: true });
  },
});

// Converts a valid share-link token into an active membership for the signed-in user
// so tokenless sync endpoints (prosemirror-sync) and toolbar edits work seamlessly.
export const redeemLink = mutation({
  args: {
    documentId: v.id("documents"),
    token: v.string(),
  },
  handler: async (ctx, args) => {
    const identity = await getIdentity(ctx);
    const document = await ctx.db.get(args.documentId);
    if (!document) throw new Error("Document not found");

    const linkRole = await getLinkRole(ctx, document, args.token);
    if (!linkRole) throw new Error("Invalid or revoked link");

    const currentRole = await getRole(ctx, document, identity);
    if (hasRole(currentRole, linkRole)) return currentRole;

    const existing = await ctx.db
      .query("members")
      .withIndex("by_doc_user", (q) =>
        q.eq("documentId", args.documentId).eq("userId", identity.subject)
      )
      .first();

    if (existing) {
      await ctx.db.patch(existing._id, { role: linkRole, status: "active" });
      return linkRole;
    }

    await ctx.db.insert("members", {
      documentId: args.documentId,
      userId: identity.subject,
      email: (identity.email ?? identity.subject).toLowerCase(),
      role: linkRole,
      status: "active",
      invitedBy: document.userId,
    });
    return linkRole;
  },
});
