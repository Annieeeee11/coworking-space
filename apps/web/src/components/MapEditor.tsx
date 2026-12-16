"use client";

import clsx from "clsx";
import { Check, MousePointer2, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { openEditor, pickKind, useOffice } from "@/lib/store";
import { Button } from "./ui";
import { FELT, FeltLayer } from "./felt";
import { PlushFur } from "./plush/plush";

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
    <div className={clsx(FELT, "absolute top-16 left-3 z-20 flex max-h-[calc(100%-180px)] w-[304px] animate-pop flex-col rounded-3xl")}>
      <FeltLayer />
      <div className="flex items-center gap-3 px-4 pt-4 pb-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-bold">Map editor</h2>
          <div className="mt-0.5 text-[12px] text-dim">
            {count} placed · everyone sees it live
          </div>
        </div>
        <Button className="h-9 px-3.5 text-[12.5px]" onClick={() => openEditor(false)}>
          <Check size={14} /> Done
        </Button>
      </div>

      {/* room round the tiles so their fringe isn't clipped by the scroll */}
      <div className="min-h-0 overflow-y-auto px-4 pt-1 pb-3">
        <div className="grid grid-cols-3 gap-2.5">
          <Tile on={!kind} title="Select and move" onClick={() => pickKind(null)}>
            <MousePointer2 size={20} />
            Select
          </Tile>
          {kinds.map((k) => (
            <Tile key={k.kind} on={kind === k.kind} title={`Place a ${k.label.toLowerCase()}`} onClick={() => pickKind(kind === k.kind ? null : k.kind)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={k.preview} alt="" className="pixel max-h-8 max-w-[48px] object-contain" style={{ minHeight: 18 }} />
              <span className="max-w-full truncate">{k.label}</span>
            </Tile>
          ))}
        </div>
        <p className="mt-3 text-[11.5px] leading-snug text-dim">
          {kind ? "Click the floor to place it. Pick Select to move things." : "Click a thing to select it, drag to move. Arrow keys nudge (Shift: 8px), Delete removes, Esc deselects."}
        </p>

        {selected && <Selected key={selected.id} />}
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-3">
        <span className="text-[11.5px] text-faint">Red areas block walking</span>
        {confirmClear ? (
          <span className="flex gap-1.5">
            <Button variant="ghost" className="h-8 px-2.5 text-[12px]" onClick={() => setConfirmClear(false)}>
              Keep
            </Button>
            <Button tint="var(--color-danger)" className="h-8 px-3 text-[12px]" onClick={() => { game?.editorClear(); setConfirmClear(false); }}>
              Remove all {count}
            </Button>
          </span>
        ) : (
          <Button variant="soft" disabled={!count} className="h-8 px-3 text-[12px]" onClick={() => setConfirmClear(true)}>
            Clear all…
          </Button>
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
          <Button tint="var(--color-danger)" title="Remove (Delete)" className="h-7 px-2.5 text-[12px]" onClick={() => game?.editorDelete()}>
            <Trash2 size={13} /> Remove
          </Button>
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

// one tool: a felt pad, violet with white thread when it's the one picked
function Tile({ on, title, onClick, children }: { on: boolean; title: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      title={title}
      className={clsx(
        "relative isolate flex h-[72px] flex-col items-center justify-center gap-1.5 rounded-2xl px-1 text-[11.5px] font-semibold outline-none",
        "transition-[scale,color] duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] hover:scale-[1.04] active:scale-[0.95] active:duration-100 motion-reduce:transition-[color] motion-reduce:hover:scale-100 motion-reduce:active:scale-100",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:outline-solid",
        on ? "text-white [--plush-color:var(--color-accent)]" : "text-dim hover:text-fg [--plush-color:var(--color-raised)]",
      )}
    >
      <PlushFur fur={on ? 0.9 : 0.45} puff={on ? 0.8 : 0.45} brush={false} />
      {children}
    </button>
  );
}
