"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Check, Copy, Link2, Trash2, UserPlus, X } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useOrigin } from "@/hooks/useOrigin";
import { toast } from "@/hooks/use-toast";

const selectCls =
  "h-8 rounded-md border bg-background px-1 text-xs focus:outline-none";

// Owner-only. Rendered inside the Popover so queries only run when opened.
const ShareBody = ({ documentId }) => {
  const origin = useOrigin();
  const data = useQuery(api.members.list, { documentId });
  const invite = useMutation(api.members.invite);
  const updateRole = useMutation(api.members.updateRole);
  const remove = useMutation(api.members.remove);
  const createLink = useMutation(api.members.createLink);
  const revokeLink = useMutation(api.members.revokeLink);

  const [email, setEmail] = useState("");
  const [role, setRole] = useState("editor");
  const [linkRole, setLinkRole] = useState("viewer");
  const [copied, setCopied] = useState(null);

  const run = (promise, errorMsg) =>
    promise.catch(() => toast({ title: "Error", description: errorMsg }));

  const onInvite = async (e) => {
    e.preventDefault();
    if (!email.trim()) return;
    await run(
      invite({ documentId, email, role }).then(() => {
        setEmail("");
        toast({ title: "Invited", description: `${email} can now access this page` });
      }),
      "Could not invite. Check the email address."
    );
  };

  const onCopy = (token) => {
    navigator.clipboard.writeText(`${origin}/document/${documentId}?token=${token}`);
    setCopied(token);
    setTimeout(() => setCopied(null), 1200);
  };

  return (
    <div className="space-y-4">
      <form onSubmit={onInvite} className="flex gap-x-1">
        <input
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Invite by email"
          type="email"
          className="h-8 min-w-0 flex-1 rounded-md border bg-muted px-2 text-xs"
        />
        <select value={role} onChange={(e) => setRole(e.target.value)} className={selectCls}>
          <option value="viewer">Viewer</option>
          <option value="commenter">Commenter</option>
          <option value="editor">Editor</option>
        </select>
        <Button size="sm" type="submit" className="h-8 px-2">
          <UserPlus className="h-4 w-4" />
        </Button>
      </form>

      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">People with access</p>
        {data === undefined && <p className="text-xs">Loading…</p>}
        {data?.members.length === 0 && (
          <p className="text-xs text-muted-foreground">Only you.</p>
        )}
        {data?.members.map((m) => (
          <div key={m._id} className="flex items-center gap-x-1 text-xs">
            <span className="min-w-0 flex-1 truncate" title={m.email}>
              {m.email}
              {m.status === "pending" && (
                <span className="ml-1 text-muted-foreground">(pending)</span>
              )}
            </span>
            <select
              value={m.role}
              onChange={(e) =>
                run(updateRole({ memberId: m._id, role: e.target.value }), "Could not change role")
              }
              className={selectCls}
            >
              <option value="viewer">Viewer</option>
              <option value="commenter">Commenter</option>
              <option value="editor">Editor</option>
            </select>
            <button
              onClick={() => run(remove({ memberId: m._id }), "Could not remove member")}
              className="rounded p-1 hover:bg-muted"
              aria-label={`Remove ${m.email}`}
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>

      <div className="space-y-2 border-t pt-3">
        <p className="flex items-center gap-x-1 text-xs font-medium text-muted-foreground">
          <Link2 className="h-3 w-3" /> Share links
        </p>
        {data?.links.map((l) => (
          <div key={l._id} className="flex items-center gap-x-1 text-xs">
            <span className="flex-1">Anyone with link · {l.role}</span>
            <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => onCopy(l.token)}>
              {copied === l.token ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2"
              onClick={() => run(revokeLink({ linkId: l._id }), "Could not revoke link")}
            >
              <Trash2 className="h-3 w-3" />
            </Button>
          </div>
        ))}
        <div className="flex gap-x-1">
          <select value={linkRole} onChange={(e) => setLinkRole(e.target.value)} className={selectCls}>
            <option value="viewer">Can view</option>
            <option value="editor">Can edit</option>
          </select>
          <Button
            size="sm"
            variant="outline"
            className="h-8 flex-1 text-xs"
            onClick={() =>
              run(createLink({ documentId, role: linkRole }), "Could not create link")
            }
          >
            Create link
          </Button>
        </div>
      </div>
    </div>
  );
};

export const Share = ({ documentId }) => (
  <Popover>
    <PopoverTrigger asChild>
      <Button size="sm" variant="ghost">
        Share
      </Button>
    </PopoverTrigger>
    <PopoverContent className="w-80" align="end" alignOffset={8}>
      <ShareBody documentId={documentId} />
    </PopoverContent>
  </Popover>
);
