"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useBlockNoteSync } from "@convex-dev/prosemirror-sync/blocknote";
import { BlockNoteView } from "@blocknote/mantine";
import { useTheme } from "next-themes";
import { useUser } from "@clerk/nextjs";
import { useMutation, useQuery } from "convex/react";
import { MessageSquarePlus } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { useEdgeStore } from "@/lib/edgestore";
import { useComments } from "@/hooks/use-comments";
import { Skeleton } from "@/components/ui/skeleton";
import {
  RemoteCursorsExtension,
  colorForSession,
  cursorPluginKey,
} from "./cursor-plugin";
import "@blocknote/core/fonts/inter.css";
import "@blocknote/mantine/style.css";

const EMPTY_PROSEMIRROR_DOC = {
  type: "doc",
  content: [
    {
      type: "blockGroup",
      content: [
        {
          type: "blockContainer",
          attrs: { id: null, textColor: "default", backgroundColor: "default" },
          content: [{ type: "paragraph", attrs: { textAlignment: "left" } }],
        },
      ],
    },
  ],
};

const Editor = ({ documentId, editable = true, canComment = false, token }) => {
  const { resolvedTheme } = useTheme();
  const { edgestore } = useEdgeStore();
  const { user, isSignedIn } = useUser();
  const openWithQuote = useComments((s) => s.openWithQuote);
  const containerRef = useRef(null);
  const [selectionBubble, setSelectionBubble] = useState(null);

  const sessionIdRef = useRef(null);
  if (!sessionIdRef.current) {
    sessionIdRef.current =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : Math.random().toString(36).slice(2);
  }
  const sessionId = sessionIdRef.current;
  const color = useMemo(() => colorForSession(sessionId), [sessionId]);
  const displayName =
    user?.fullName ||
    user?.firstName ||
    user?.username ||
    user?.primaryEmailAddress?.emailAddress ||
    "Collaborator";

  const handleUpload = async (file) => {
    const res = await edgestore.publicFiles.upload({ file });
    return res.url;
  };

  const sync = useBlockNoteSync(api.prosemirror, documentId, {
    editorOptions: {
      uploadFile: handleUpload,
      _tiptapOptions: {
        extensions: [RemoteCursorsExtension],
      },
    },
  });

  const createdDocRef = useRef(null);
  useEffect(() => {
    if (
      !sync.isLoading &&
      !sync.editor &&
      editable &&
      createdDocRef.current !== documentId
    ) {
      createdDocRef.current = documentId;
      sync.create(EMPTY_PROSEMIRROR_DOC).catch(() => {});
    }
  }, [sync, editable, documentId]);

  const heartbeat = useMutation(api.presence.heartbeat);
  const leave = useMutation(api.presence.leave);
  const presences = useQuery(api.presence.list, { documentId, token });

  // Push remote cursor positions into the ProseMirror decoration plugin.
  useEffect(() => {
    const tiptap = sync.editor?._tiptapEditor;
    if (!tiptap || tiptap.isDestroyed) return;
    const view = tiptap.view;
    if (!view) return;
    const remote = (presences ?? [])
      .filter((p) => p.sessionId !== sessionId)
      .map((p) => ({
        sessionId: p.sessionId,
        name: p.name,
        color: p.color,
        anchor: p.anchor,
        head: p.head,
      }));
    view.dispatch(view.state.tr.setMeta(cursorPluginKey, remote));
  }, [presences, sync.editor, sessionId]);

  // Publish local selection updates (throttled ~150ms) and keep-alive heartbeats.
  useEffect(() => {
    if (!isSignedIn) return;
    const tiptap = sync.editor?._tiptapEditor;
    let timer = null;
    let lastSent = 0;

    const sendHeartbeat = () => {
      const sel =
        tiptap && !tiptap.isDestroyed ? tiptap.state?.selection : null;
      heartbeat({
        documentId,
        sessionId,
        name: displayName,
        color,
        anchor: sel ? sel.anchor : undefined,
        head: sel ? sel.head : undefined,
        token,
      }).catch(() => {});
      lastSent = Date.now();
    };

    const onSelectionUpdate = () => {
      const elapsed = Date.now() - lastSent;
      if (elapsed >= 150) {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        sendHeartbeat();
      } else if (!timer) {
        timer = setTimeout(() => {
          timer = null;
          sendHeartbeat();
        }, 150 - elapsed);
      }
    };

    sendHeartbeat();
    tiptap?.on("selectionUpdate", onSelectionUpdate);
    const keepAlive = setInterval(sendHeartbeat, 15_000);

    return () => {
      if (timer) clearTimeout(timer);
      clearInterval(keepAlive);
      tiptap?.off("selectionUpdate", onSelectionUpdate);
      leave({ documentId, sessionId }).catch(() => {});
    };
  }, [
    isSignedIn,
    sync.editor,
    documentId,
    sessionId,
    displayName,
    color,
    token,
    heartbeat,
    leave,
  ]);

  // Track text selection inside the editor so commenters/editors can add quoted comments
  // (works even when editable={false} for the commenter role).
  useEffect(() => {
    if (!canComment) {
      setSelectionBubble(null);
      return;
    }

    const updateSelection = () => {
      const container = containerRef.current;
      const sel = window.getSelection();
      if (!container || !sel || sel.isCollapsed || sel.rangeCount === 0) {
        setSelectionBubble(null);
        return;
      }
      const range = sel.getRangeAt(0);
      if (!container.contains(range.commonAncestorContainer)) {
        setSelectionBubble(null);
        return;
      }
      const quote = sel.toString().trim();
      if (!quote) {
        setSelectionBubble(null);
        return;
      }
      const rect = range.getBoundingClientRect();
      if (!rect || (rect.width === 0 && rect.height === 0)) {
        setSelectionBubble(null);
        return;
      }
      const anchorEl =
        range.startContainer.nodeType === 1
          ? range.startContainer
          : range.startContainer.parentElement;
      const blockEl = anchorEl?.closest?.("[data-id]");
      setSelectionBubble({
        quote: quote.slice(0, 300),
        blockId: blockEl?.getAttribute("data-id") || undefined,
        top: Math.max(8, rect.top - 40),
        left: rect.left + rect.width / 2,
      });
    };

    document.addEventListener("selectionchange", updateSelection);
    window.addEventListener("scroll", updateSelection, true);
    return () => {
      document.removeEventListener("selectionchange", updateSelection);
      window.removeEventListener("scroll", updateSelection, true);
    };
  }, [canComment]);

  if (sync.isLoading) {
    return (
      <div className="space-y-3 pl-8 pt-4">
        <Skeleton className="h-4 w-[70%]" />
        <Skeleton className="h-4 w-[50%]" />
        <Skeleton className="h-4 w-[60%]" />
      </div>
    );
  }

  if (!sync.editor) {
    if (!editable) {
      return (
        <p className="pl-12 pt-4 text-sm text-muted-foreground">
          This page is empty.
        </p>
      );
    }
    return null;
  }

  return (
    <div ref={containerRef} className="relative">
      {selectionBubble && (
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            openWithQuote({
              quote: selectionBubble.quote,
              blockId: selectionBubble.blockId,
            });
            setSelectionBubble(null);
            window.getSelection()?.removeAllRanges();
          }}
          style={{
            position: "fixed",
            top: selectionBubble.top,
            left: selectionBubble.left,
            transform: "translateX(-50%)",
          }}
          className="z-[360] flex items-center gap-x-1.5 rounded-md border bg-popover px-2.5 py-1 text-xs font-medium text-popover-foreground shadow-md hover:bg-accent"
        >
          <MessageSquarePlus className="h-3.5 w-3.5" />
          Comment
        </button>
      )}
      <BlockNoteView
        editable={editable}
        editor={sync.editor}
        theme={resolvedTheme === "dark" ? "dark" : "light"}
      />
    </div>
  );
};

export default Editor;
