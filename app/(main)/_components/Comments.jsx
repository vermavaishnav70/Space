"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useUser } from "@clerk/nextjs";
import {
  CheckCircle2,
  CornerDownRight,
  MessageSquare,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { useComments } from "@/hooks/use-comments";
import { toast } from "@/hooks/use-toast";

function jumpToBlock(blockId) {
  if (!blockId || typeof document === "undefined") return;
  const el = document.querySelector(`[data-id="${CSS.escape(blockId)}"]`);
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.add("ring-2", "ring-amber-400/70", "rounded");
  setTimeout(() => {
    el.classList.remove("ring-2", "ring-amber-400/70", "rounded");
  }, 1600);
}

export const CommentsPanel = ({ documentId, role, token }) => {
  const { isOpen, onClose, draftQuote, clearDraftQuote } = useComments();
  const { user } = useUser();
  const comments = useQuery(
    api.comments.list,
    isOpen ? { documentId, token } : "skip"
  );
  const create = useMutation(api.comments.create);
  const resolve = useMutation(api.comments.resolve);
  const remove = useMutation(api.comments.remove);

  const [body, setBody] = useState("");
  const [replyingTo, setReplyingTo] = useState(null);
  const [replyBody, setReplyBody] = useState("");
  const [showResolved, setShowResolved] = useState(false);

  const canComment =
    role === "commenter" || role === "editor" || role === "owner";
  const isOwner = role === "owner";
  const authorName =
    user?.fullName ||
    user?.firstName ||
    user?.username ||
    user?.primaryEmailAddress?.emailAddress ||
    "Collaborator";

  const { roots, repliesByParent, resolvedCount } = useMemo(() => {
    const list = comments ?? [];
    const replies = new Map();
    const top = [];
    for (const c of list) {
      if (c.parentId) {
        const arr = replies.get(c.parentId) ?? [];
        arr.push(c);
        replies.set(c.parentId, arr);
      } else {
        top.push(c);
      }
    }
    return {
      roots: top.filter((t) => (showResolved ? t.resolved : !t.resolved)),
      repliesByParent: replies,
      resolvedCount: top.filter((t) => t.resolved).length,
    };
  }, [comments, showResolved]);

  if (!isOpen) return null;

  const onSubmit = async (e) => {
    e.preventDefault();
    if (!body.trim()) return;
    try {
      await create({
        documentId,
        body,
        quote: draftQuote?.quote,
        blockId: draftQuote?.blockId,
        authorName,
        token,
      });
      setBody("");
      clearDraftQuote();
    } catch {
      toast({ title: "Error", description: "Could not post comment." });
    }
  };

  const onReply = async (e, parentId) => {
    e.preventDefault();
    if (!replyBody.trim()) return;
    try {
      await create({
        documentId,
        body: replyBody,
        parentId,
        authorName,
        token,
      });
      setReplyBody("");
      setReplyingTo(null);
    } catch {
      toast({ title: "Error", description: "Could not post reply." });
    }
  };

  return (
    <aside className="fixed right-0 top-0 z-[350] flex h-full w-80 flex-col border-l bg-background shadow-lg dark:bg-[#1F1F1F]">
      <div className="flex items-center justify-between border-b px-3 py-2.5">
        <div className="flex items-center gap-x-2 text-sm font-medium">
          <MessageSquare className="h-4 w-4" />
          <span>Comments</span>
        </div>
        <div className="flex items-center gap-x-1">
          <Button
            size="sm"
            variant={showResolved ? "secondary" : "ghost"}
            className="h-7 px-2 text-xs"
            onClick={() => setShowResolved((v) => !v)}
          >
            {showResolved ? "Open" : `Resolved (${resolvedCount})`}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 w-7 p-0"
            onClick={onClose}
            aria-label="Close comments"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {canComment && !showResolved && (
        <form onSubmit={onSubmit} className="space-y-2 border-b p-3">
          {draftQuote?.quote && (
            <div className="flex items-start gap-x-2 rounded bg-muted/70 p-2 text-xs">
              <blockquote className="line-clamp-3 flex-1 border-l-2 border-primary/60 pl-2 italic text-muted-foreground">
                &ldquo;{draftQuote.quote}&rdquo;
              </blockquote>
              <button
                type="button"
                onClick={clearDraftQuote}
                className="text-muted-foreground hover:text-foreground"
                aria-label="Remove quote"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={
              draftQuote?.quote
                ? "Comment on selected text..."
                : "Add a comment (or select text in doc to quote)..."
            }
            rows={2}
            className="w-full resize-none rounded-md border bg-muted/40 p-2 text-xs focus:outline-none"
          />
          <div className="flex justify-end">
            <Button size="sm" type="submit" disabled={!body.trim()} className="h-7 text-xs">
              Comment
            </Button>
          </div>
        </form>
      )}

      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {comments === undefined && (
          <p className="text-xs text-muted-foreground">Loading comments...</p>
        )}
        {comments !== undefined && roots.length === 0 && (
          <p className="text-xs text-muted-foreground">
            {showResolved
              ? "No resolved comments."
              : "No comments yet. Highlight text in the page to add a quoted comment."}
          </p>
        )}
        {roots.map((thread) => {
          const replies = repliesByParent.get(thread._id) ?? [];
          const canDeleteThread = isOwner || user?.id === thread.userId;
          return (
            <div
              key={thread._id}
              className="space-y-2 rounded-md border bg-card p-2.5 text-xs"
            >
              {thread.quote && (
                <button
                  type="button"
                  onClick={() => jumpToBlock(thread.blockId)}
                  className="block w-full rounded bg-muted/60 p-1.5 text-left hover:bg-muted"
                  title={thread.blockId ? "Jump to block" : undefined}
                >
                  <span className="line-clamp-3 border-l-2 border-amber-500 pl-2 italic text-muted-foreground">
                    &ldquo;{thread.quote}&rdquo;
                  </span>
                </button>
              )}

              <div className="flex items-start justify-between gap-x-2">
                <div>
                  <p className="font-medium">{thread.authorName}</p>
                  <p className="mt-0.5 whitespace-pre-wrap text-foreground/90">
                    {thread.body}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-x-0.5">
                  {canComment && (
                    <button
                      type="button"
                      onClick={() =>
                        resolve({
                          commentId: thread._id,
                          resolved: !thread.resolved,
                          token,
                        }).catch(() =>
                          toast({
                            title: "Error",
                            description: "Could not update comment.",
                          })
                        )
                      }
                      className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                      title={thread.resolved ? "Reopen" : "Resolve"}
                    >
                      {thread.resolved ? (
                        <RotateCcw className="h-3.5 w-3.5" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  )}
                  {canDeleteThread && (
                    <button
                      type="button"
                      onClick={() =>
                        remove({ commentId: thread._id }).catch(() =>
                          toast({
                            title: "Error",
                            description: "Could not delete comment.",
                          })
                        )
                      }
                      className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive"
                      title="Delete"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {replies.length > 0 && (
                <div className="space-y-1.5 border-l pl-2.5 pt-1">
                  {replies.map((r) => (
                    <div
                      key={r._id}
                      className="flex items-start justify-between gap-x-2"
                    >
                      <div>
                        <p className="font-medium">{r.authorName}</p>
                        <p className="whitespace-pre-wrap text-foreground/90">
                          {r.body}
                        </p>
                      </div>
                      {(isOwner || user?.id === r.userId) && (
                        <button
                          type="button"
                          onClick={() => remove({ commentId: r._id }).catch(() => {})}
                          className="rounded p-0.5 text-muted-foreground hover:text-destructive"
                          title="Delete reply"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {canComment && !thread.resolved && (
                <div>
                  {replyingTo === thread._id ? (
                    <form
                      onSubmit={(e) => onReply(e, thread._id)}
                      className="flex gap-x-1 pt-1"
                    >
                      <input
                        value={replyBody}
                        onChange={(e) => setReplyBody(e.target.value)}
                        placeholder="Write a reply..."
                        className="h-7 min-w-0 flex-1 rounded border bg-muted/40 px-2 text-xs focus:outline-none"
                        autoFocus
                      />
                      <Button size="sm" type="submit" className="h-7 px-2 text-xs">
                        Reply
                      </Button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setReplyingTo(thread._id);
                        setReplyBody("");
                      }}
                      className="flex items-center gap-x-1 text-[11px] text-muted-foreground hover:text-foreground"
                    >
                      <CornerDownRight className="h-3 w-3" /> Reply
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
};
