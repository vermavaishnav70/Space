import { ProsemirrorSync } from "@convex-dev/prosemirror-sync";
import { components } from "./_generated/api";
import { assertAccess } from "./access";

const prosemirrorSync = new ProsemirrorSync(components.prosemirrorSync);

export const {
  getSnapshot,
  submitSnapshot,
  latestVersion,
  getSteps,
  submitSteps,
} = prosemirrorSync.syncApi({
  checkRead: async (ctx, id) => {
    await assertAccess(ctx, id, "viewer", { allowAnonymous: true });
  },
  checkWrite: async (ctx, id) => {
    await assertAccess(ctx, id, "editor");
  },
});
