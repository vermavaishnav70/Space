import { defineSchema, defineTable } from "convex/server";

import { v } from "convex/values";

const role = v.union(
  v.literal("viewer"),
  v.literal("commenter"),
  v.literal("editor")
);

export default defineSchema({
  documents: defineTable({
    title: v.string(),
    userId: v.string(),
    isArchived: v.boolean(),
    parentDocument: v.optional(v.id("documents")),
    content: v.optional(v.string()),
    coverImage: v.optional(v.string()),
    icon: v.optional(v.string()),
    isPublished: v.boolean(),
  })
    .index("by_user", ["userId"])
    .index("by_user_parent", ["userId", "parentDocument"])
    .index("by_parent", ["parentDocument"]),

  // Per-page grants. `userId` is set once the invitee has an account / accepts.
  members: defineTable({
    documentId: v.id("documents"),
    userId: v.optional(v.string()),
    email: v.string(), // lower-cased
    role,
    status: v.union(v.literal("pending"), v.literal("active")),
    invitedBy: v.string(),
  })
    .index("by_doc", ["documentId"])
    .index("by_doc_user", ["documentId", "userId"])
    .index("by_doc_email", ["documentId", "email"])
    .index("by_user", ["userId"])
    .index("by_email", ["email"]),

  // "Anyone with the link" access; revocable.
  shareLinks: defineTable({
    documentId: v.id("documents"),
    token: v.string(),
    role: v.union(v.literal("viewer"), v.literal("editor")),
    revoked: v.boolean(),
    createdBy: v.string(),
  })
    .index("by_token", ["token"])
    .index("by_doc", ["documentId"]),

  // Live collaborator cursor and presence state per document & tab session.
  presence: defineTable({
    documentId: v.id("documents"),
    userId: v.string(),
    sessionId: v.string(),
    name: v.string(),
    color: v.string(),
    anchor: v.optional(v.number()),
    head: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_doc", ["documentId"])
    .index("by_doc_session", ["documentId", "sessionId"]),

  // Quoted and page-level comment threads per document.
  comments: defineTable({
    documentId: v.id("documents"),
    userId: v.string(),
    authorName: v.string(),
    body: v.string(),
    quote: v.optional(v.string()),
    blockId: v.optional(v.string()),
    parentId: v.optional(v.id("comments")),
    resolved: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_doc", ["documentId"])
    .index("by_parent", ["parentId"]),
});
