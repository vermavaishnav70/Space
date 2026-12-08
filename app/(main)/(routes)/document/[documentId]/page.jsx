"use client";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import React from "react";
import { Toolbar } from "@/components/toolbar";
import { Cover } from "@/components/cover";
import { Skeleton } from "@/components/ui/skeleton";
import { CommentsPanel } from "@/app/(main)/_components/Comments";
const DocumentID = ({ params }) => {
  const token = useSearchParams().get("token") ?? undefined;
  const redeemLink = useMutation(api.members.redeemLink);
  const redeemedRef = useRef(null);
  useEffect(() => {
    const key = token ? `${params.documentId}:${token}` : null;
    if (!key || redeemedRef.current === key) return;
    redeemedRef.current = key;
    redeemLink({ documentId: params.documentId, token }).catch(() => {});
  }, [params.documentId, token, redeemLink]);

  const document = useQuery(api.documents.getById, {
    documentId: params.documentId,
    token,
  });
  const Editor = useMemo(() => dynamic(() => import("@/components/Editor/editor"), { ssr: false }), []);
  if (document === undefined) {
    return (
      <div>
        <Cover.Skeleton />
        <div className="md:max-w-3xl lg:max-w-4xl mx-auto mt-10">
          <div className="space-y-4 pl-8 pt-4">
            <Skeleton className="h-10 w-[50%]" />
            <Skeleton className="h-4 w-[80%]" />
            <Skeleton className="h-4 w-[40%]" />
            <Skeleton className="h-4 w-[60%]" />
          </div>
        </div>
      </div>
    );
  }

  if (document === null) {
    return <div>Document not found</div>;
  }
  // viewers/commenters get a read-only page; commenters can still post quoted comments
  const canEdit = document.role === "editor" || document.role === "owner";
  const canComment = canEdit || document.role === "commenter";

  return (
    <div className="pb-40">
      <Cover preview={!canEdit} url={document.coverImage} />
      <div className="pb-8"></div>
      <div className="md:max-w-3xl lg:max-w-4xl mx-auto">
        <Toolbar initialData={document} preview={!canEdit} />
        <Editor
          documentId={params.documentId}
          editable={canEdit}
          canComment={canComment}
          token={token}
        />
      </div>
      <CommentsPanel
        documentId={params.documentId}
        role={document.role}
        token={token}
      />
    </div>
  );
};

export default DocumentID;
