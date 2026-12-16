"use client";

import clsx from "clsx";
import { useOffice } from "@/lib/store";
import { BOTTOM, DEFAULT_LOOK, encodeLook, FUR, HAIR, parseLook, SKIN, STYLES, TOP, TYPES } from "@/engine/looks";

// Build a character from fixed palettes. `value` is a custom look code;
// `onChange` gets the new code after every pick.

const TYPE_LABEL: Record<string, string> = { human: "Person", hoodie: "Hoodie", cat: "Cat", robot: "Robot" };
const PRESET_TYPE: Record<string, number> = { simple: 0, hoodie: 1, cat: 2, robot: 3 };

/** A custom code to start editing from, given whatever look is picked now. */
export function startCode(look: string): string {
  if (parseLook(look)) return look;
  const p = parseLook(DEFAULT_LOOK)!;
  p[0] = PRESET_TYPE[look] ?? 0;
  return encodeLook(p);
}

export function AvatarMaker({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const game = useOffice((s) => s.game);
  const parts = parseLook(value) ?? parseLook(DEFAULT_LOOK)!;
  const type = TYPES[parts[0]];
  const set = (i: number, v: number) => {
    const next = [...parts];
    next[i] = v;
    onChange(encodeLook(next));
  };
  const preview = (code: string) => game?.previewLook(code) ?? "";

  return (
    <div className="flex gap-4">
      <div className="grid w-[92px] shrink-0 place-items-center self-start rounded-2xl border border-line bg-raised/60 py-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={preview(value)} alt="Your character" className="pixel h-[100px] w-[80px]" />
      </div>
      <div className="min-w-0 flex-1 space-y-2.5">
        <Row label="Body">
          {TYPES.map((t, i) => {
            const p = [...parts];
            p[0] = i;
            return (
              <button
                key={t}
                type="button"
                onClick={() => set(0, i)}
                aria-pressed={parts[0] === i}
                title={TYPE_LABEL[t]}
                className={clsx("grid size-9 place-items-center rounded-lg border transition", parts[0] === i ? "border-accent bg-accent/15" : "border-line hover:bg-raised")}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={preview(encodeLook(p))} alt={TYPE_LABEL[t]} className="pixel h-7 w-[22px] object-cover object-top" />
              </button>
            );
          })}
        </Row>
        {type !== "robot" && <Swatches label={type === "cat" ? "Fur" : "Skin"} colors={type === "cat" ? FUR : SKIN} sel={parts[1]} onPick={(v) => set(1, v)} />}
        {(type === "human" || type === "hoodie") && (
          <>
            <Swatches label="Hair" colors={HAIR} sel={parts[2]} onPick={(v) => set(2, v)} />
            <Row label="Style">
              {STYLES.map((s, i) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => set(3, i)}
                  aria-pressed={parts[3] === i}
                  className={clsx("h-7 rounded-lg border px-2 text-[12px] font-semibold transition", parts[3] === i ? "border-accent bg-accent/15 text-fg" : "border-line text-dim hover:bg-raised")}
                >
                  {s}
                </button>
              ))}
            </Row>
          </>
        )}
        <Swatches label="Top" colors={TOP} sel={parts[4]} onPick={(v) => set(4, v)} />
        <Swatches label="Bottom" colors={BOTTOM} sel={parts[5]} onPick={(v) => set(5, v)} />
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-12 shrink-0 text-[11.5px] font-semibold text-dim">{label}</span>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

function Swatches({ label, colors, sel, onPick }: { label: string; colors: string[]; sel: number; onPick: (i: number) => void }) {
  return (
    <Row label={label}>
      {colors.map((c, i) => (
        <button
          key={c}
          type="button"
          onClick={() => onPick(i)}
          aria-label={`${label} ${i + 1}`}
          aria-pressed={sel === i}
          style={{ background: c }}
          className={clsx("size-6 rounded-full border border-black/15 transition", sel === i ? "ring-2 ring-accent ring-offset-2 ring-offset-panel" : "hover:scale-110")}
        />
      ))}
    </Row>
  );
}
