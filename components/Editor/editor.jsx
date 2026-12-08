"use client";

import { useEffect, useMemo, useRef } from "react";
import { useBlockNoteSync } from "@convex-dev/prosemirror-sync/blocknote";
import { BlockNoteView } from "@blocknote/mantine";
import { useTheme } from "next-themes";
import { useUser } from "@clerk/nextjs";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useEdgeStore } from "@/lib/edgestore";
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

const Editor = ({ documentId, editable = true, token }) => {
  const { resolvedTheme } = useTheme();
  const { edgestore } = useEdgeStore();
  const { user, isSignedIn } = useUser();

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
    <div>
      <BlockNoteView
        editable={editable}
        editor={sync.editor}
        theme={resolvedTheme === "dark" ? "dark" : "light"}
      />
    </div>
  );
};

export default Editor;
