import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export const cursorPluginKey = new PluginKey("space-remote-cursors");

const CURSOR_COLORS = [
  "#2563eb", // blue
  "#db2777", // pink
  "#059669", // emerald
  "#d97706", // amber
  "#7c3aed", // violet
  "#dc2626", // red
  "#0891b2", // cyan
  "#65a30d", // lime
];

export function colorForSession(id) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return CURSOR_COLORS[hash % CURSOR_COLORS.length];
}

function clampPos(pos, max) {
  return Math.max(0, Math.min(pos, max));
}

function createCaretWidget(cursor) {
  const caret = document.createElement("span");
  caret.className = "remote-cursor-caret";
  caret.contentEditable = "false";
  caret.style.borderLeftColor = cursor.color;
  caret.style.backgroundColor = cursor.color;

  const label = document.createElement("span");
  label.className = "remote-cursor-label";
  label.contentEditable = "false";
  label.style.backgroundColor = cursor.color;
  label.textContent = cursor.name || "Collaborator";
  caret.appendChild(label);

  return caret;
}

export const RemoteCursorsExtension = Extension.create({
  name: "spaceRemoteCursors",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: cursorPluginKey,
        state: {
          init: () => [],
          apply(tr, prev) {
            const next = tr.getMeta(cursorPluginKey);
            return Array.isArray(next) ? next : prev;
          },
        },
        props: {
          decorations(state) {
            const cursors = cursorPluginKey.getState(state);
            if (!cursors || cursors.length === 0) return DecorationSet.empty;

            const maxPos = state.doc.content.size;
            const decorations = [];

            for (const cursor of cursors) {
              if (
                !Number.isFinite(cursor.anchor) ||
                !Number.isFinite(cursor.head)
              ) {
                continue;
              }
              const anchor = clampPos(cursor.anchor, maxPos);
              const head = clampPos(cursor.head, maxPos);
              const color = cursor.color || CURSOR_COLORS[0];

              if (anchor !== head) {
                const from = Math.min(anchor, head);
                const to = Math.max(anchor, head);
                decorations.push(
                  Decoration.inline(from, to, {
                    style: `background-color: ${color}33;`,
                  })
                );
              }

              decorations.push(
                Decoration.widget(
                  head,
                  () => createCaretWidget({ ...cursor, color }),
                  { side: 1, key: cursor.sessionId }
                )
              );
            }

            return DecorationSet.create(state.doc, decorations);
          },
        },
      }),
    ];
  },
});
