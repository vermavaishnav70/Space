"use client";
import { api } from "@/convex/_generated/api";
import { useQuery } from "convex/react";
import { useParams, useRouter } from "next/navigation";
import { FileIcon } from "lucide-react";
import { Item } from "./Item";

// "Shared with me": pages other users granted to the current user.
const SharedList = () => {
  const params = useParams();
  const router = useRouter();
  const shared = useQuery(api.documents.getShared);

  if (!shared || shared.length === 0) return null;

  return (
    <div className="mt-4">
      <p className="px-3 py-1 text-xs font-medium text-muted-foreground/80">
        Shared with me
      </p>
      {shared.map((document) => (
        <Item
          key={document._id}
          label={`${document.title} · ${document.role}`}
          Icon={FileIcon}
          documentIcon={document.icon}
          active={params.documentId === document._id}
          onClick={() => router.push(`/document/${document._id}`)}
        />
      ))}
    </div>
  );
};

export default SharedList;
