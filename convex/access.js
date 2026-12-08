// Central access-control layer. EVERY query/mutation touching a document
// must go through assertAccess / getRole so permissions live in one place.

export const ROLE_RANK = { viewer: 1, commenter: 2, editor: 3, owner: 4 };
export const ROLES = Object.keys(ROLE_RANK);
const MAX_DEPTH = 50; // guards against corrupt parent cycles

export function hasRole(role, minRole) {
  return !!role && ROLE_RANK[role] >= ROLE_RANK[minRole];
}

export async function getIdentity(ctx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Not authenticated");
  return identity;
}

// Explicit role granted to this identity on exactly this document (not inherited).
async function explicitRole(ctx, documentId, identity) {
  const byUser = await ctx.db
    .query("members")
    .withIndex("by_doc_user", (q) =>
      q.eq("documentId", documentId).eq("userId", identity.subject)
    )
    .first();
  if (byUser) return byUser.role;

  // Pending invite addressed to this email (claimed later by members.acceptInvites)
  if (identity.email) {
    const byEmail = await ctx.db
      .query("members")
      .withIndex("by_doc_email", (q) =>
        q.eq("documentId", documentId).eq("email", identity.email.toLowerCase())
      )
      .first();
    if (byEmail) return byEmail.role;
  }
  return null;
}

// Effective role: owner of this doc or any ancestor => owner; otherwise the
// NEAREST explicit membership wins (so a child can override its parent).
export async function getRole(ctx, document, identity) {
  if (!identity) return null;
  let current = document;
  for (let depth = 0; current && depth < MAX_DEPTH; depth++) {
    if (current.userId === identity.subject) return "owner";
    const role = await explicitRole(ctx, current._id, identity);
    if (role) return role;
    current = current.parentDocument
      ? await ctx.db.get(current.parentDocument)
      : null;
  }
  return null;
}

// Role granted by a share-link token (only valid for that doc or its descendants).
export async function getLinkRole(ctx, document, token) {
  if (!token) return null;
  const link = await ctx.db
    .query("shareLinks")
    .withIndex("by_token", (q) => q.eq("token", token))
    .first();
  if (!link || link.revoked) return null;
  let current = document;
  for (let depth = 0; current && depth < MAX_DEPTH; depth++) {
    if (current._id === link.documentId) return link.role;
    current = current.parentDocument
      ? await ctx.db.get(current.parentDocument)
      : null;
  }
  return null;
}

// Throws unless the caller has at least `minRole`. Returns { document, identity, role }.
export async function assertAccess(ctx, documentId, minRole, opts = {}) {
  const document = await ctx.db.get(documentId);
  if (!document) throw new Error("Document not found");

  const identity = opts.allowAnonymous
    ? await ctx.auth.getUserIdentity()
    : await getIdentity(ctx);

  let role = await getRole(ctx, document, identity);

  if (!hasRole(role, minRole) && opts.token) {
    const linkRole = await getLinkRole(ctx, document, opts.token);
    if (hasRole(linkRole, minRole)) role = linkRole;
  }

  if (!hasRole(role, minRole)) {
    // Published, non-archived pages are world-readable (viewer only).
    if (
      minRole === "viewer" &&
      document.isPublished &&
      !document.isArchived
    ) {
      return { document, identity, role: "viewer" };
    }
    throw new Error("Not authorized");
  }
  return { document, identity, role };
}
