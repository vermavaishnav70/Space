import { api } from "@/convex/_generated/api";
import { useQuery } from "convex/react"
import { useParams, useSearchParams } from "next/navigation"
import { MenuIcon, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useComments } from "@/hooks/use-comments";
import { Title } from "./title";
import { Banner } from "./Banner";
import { Menu } from "./Menu";
import { Publish } from "./Publish";
import { Share } from "./Share";
export const Navbar = ({ isCollapsed, onResetWidth }) => {
  const params = useParams();
  const token = useSearchParams().get("token") ?? undefined;
  const toggleComments = useComments((s) => s.onToggle);
  const document = useQuery(api.documents.getById, {
    documentId: params.documentId,
    token,
  });
  const comments = useQuery(
    api.comments.list,
    document ? { documentId: document._id, token } : "skip"
  );
  const openCommentsCount = (comments ?? []).filter(
    (c) => !c.parentId && !c.resolved
  ).length;
  if (document === undefined) {
    return (
      <nav className="flex  w-full items-center bg-background px-3 py-2 dark:bg-[#1F1F1F] justify-between ">
        <Title.Skeleton />
        <div className="flex items-center gap-x-2">
          <Menu.Skeleton />
        </div>
      </nav>
      );
  }

  if (document === null) {
    return null;
  }

  return (
    <>
      <nav className="flex  w-full items-center gap-x-2 bg-background px-3 py-2 dark:bg-[#1F1F1F]">
        {isCollapsed && (
            <MenuIcon
                role="button"
              onClick={onResetWidth}
              className="h-6 w-6 text-muted-foreground"
            />
        )}
        <div className="flex w-full items-center justify-between">
          <Title initialData={document} />  
          <div className="flex items-center gap-x-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={toggleComments}
              className="gap-x-1.5"
            >
              <MessageSquare className="h-4 w-4" />
              <span className="text-xs">
                {openCommentsCount > 0 ? openCommentsCount : "Comments"}
              </span>
            </Button>
            {document.role === "owner" ? (
              <>
                <Share documentId={document._id} />
                <Publish initialData={document} />
                <Menu documentId={document._id} />
              </>
            ) : (
              <span className="rounded bg-muted px-2 py-1 text-xs capitalize text-muted-foreground">
                {document.role}
              </span>
            )}
          </div>
        </div>
      </nav>
      {document.isArchived && (
        <Banner documentId={document._id} isCollapsed={isCollapsed} />
      )}
    </>
  );
};