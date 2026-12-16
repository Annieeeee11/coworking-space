"use client";

import clsx from "clsx";
import { Check, MousePointer2, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { openEditor, pickKind, useOffice } from "@/lib/store";
import { Button } from "./ui";

// The map editor (admins): pick a thing and click the floor to place it,
// drag things to move them, Delete removes the selected one. Everyone sees
// changes right away; they're saved with the chat history.
export function MapEditor() {
  const open = useOffice((s) => s.editor.open);
  return open ? <Panel /> : null;
}

function Panel() {
  const game = useOffice((s) => s.game);
  const { kind, selected, count } = useOffice((s) => s.editor);
  const kinds = useMemo(() => game?.objectKinds() ?? [], [game]);
  const [confirmClear, setConfirmClear] = useState(false);

  return (
    <div className="absolute top-16 left-3 z-20 flex max-h-[calc(100%-180px)] w-[272px] animate-pop flex-col overflow-hidden rounded-2xl border border-line bg-panel/95 shadow-float backdrop-blur">
      <div className="flex items-center gap-2 border-b border-line px-3.5 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-bold">Map editor</div>
          <div className="text-[11.5px] text-dim">{count} placed · everyone sees changes live</div>
        </div>
        <Button className="h-8 px-3 text-[12.5px]" onClick={() => openEditor(false)}>
          <Check size={14} /> Done
        </Button>
      </div>

      <div className="min-h-0 overflow-y-auto p-3">
        <div className="grid grid-cols-4 gap-1.5">
          <button
            onClick={() => pickKind(null)}
            aria-pressed={!kind}
            title="Select and move"
            className={clsx("flex h-[62px] flex-col items-center justify-center gap-1 rounded-xl border text-[10.5px] font-semibold transition", !kind ? "border-accent bg-accent/15 text-fg" : "border-line text-dim hover:bg-hover")}
          >
            <MousePointer2 size={18} />
            Select
          </button>
          {kinds.map((k) => (
            <button
              key={k.kind}
              onClick={() => pickKind(kind === k.kind ? null : k.kind)}
              aria-pressed={kind === k.kind}
              title={`Place a ${k.label.toLowerCase()}`}
              className={clsx("flex h-[62px] flex-col items-center justify-center gap-1 overflow-hidden rounded-xl border px-0.5 text-[10.5px] font-semibold transition", kind === k.kind ? "border-accent bg-accent/15 text-fg" : "border-line text-dim hover:bg-hover")}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={k.preview} alt="" className="pixel max-h-8 max-w-[44px] object-contain" style={{ minHeight: 18 }} />
              <span className="max-w-full truncate">{k.label}</span>
            </button>
          ))}
        </div>
        <p className="mt-2.5 text-[11.5px] leading-snug text-dim">
          {kind ? "Click the floor to place it. Pick Select to move things." : "Click a thing to select it, drag to move. Arrow keys nudge (Shift: 8px), Delete removes, Esc deselects."}
        </p>

        {selected && <Selected key={selected.id} />}
      </div>

      <div className="flex items-center justify-between border-t border-line px-3 py-2">
        <span className="text-[11px] text-faint">Red areas block walking</span>
        {confirmClear ? (
          <span className="flex gap-1">
            <button onClick={() => setConfirmClear(false)} className="rounded-lg px-2 py-1 text-[12px] font-semibold text-dim hover:bg-hover">Keep</button>
            <button
              onClick={() => { game?.editorClear(); setConfirmClear(false); }}
              className="rounded-lg bg-danger px-2 py-1 text-[12px] font-semibold text-white hover:brightness-110"
            >
              Remove all {count}
            </button>
          </span>
        ) : (
          <button disabled={!count} onClick={() => setConfirmClear(true)} className="rounded-lg px-2 py-1 text-[12px] font-semibold text-dim hover:bg-hover hover:text-danger disabled:opacity-40">
            Clear all…
          </button>
        )}
      </div>
    </div>
  );
}

// the selected thing: rename a sign, or remove it
function Selected() {
  const game = useOffice((s) => s.game);
  const sel = useOffice((s) => s.editor.selected)!;
  const [text, setText] = useState(sel.text);
  const save = () => text.trim() && text.trim() !== sel.text && game?.editorText(text.trim());
  return (
    <div className="mt-3 rounded-xl border border-accent/40 bg-accent/5 p-2.5">
      <div className="flex items-center justify-between">
        <span className="text-[12.5px] font-semibold">{sel.label}</span>
        <div className="flex gap-1">
          <button onClick={() => game?.editorDelete()} title="Remove (Delete)" className="flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-semibold text-danger hover:bg-danger/10">
            <Trash2 size={13} /> Remove
          </button>
          <button onClick={() => game?.editorDeselect()} title="Deselect (Esc)" aria-label="Deselect" className="grid size-7 place-items-center rounded-lg text-dim hover:bg-hover">
            <X size={14} />
          </button>
        </div>
      </div>
      {sel.kind === "sign" && (
        <form className="mt-2 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <input
            value={text}
            maxLength={24}
            onChange={(e) => setText(e.target.value)}
            onBlur={save}
            placeholder="Sign text"
            className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-base px-2.5 text-[12.5px] outline-none focus:border-accent/60"
          />
        </form>
      )}
    </div>
  );
}
