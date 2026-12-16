"use client";

import clsx from "clsx";
import { useState } from "react";
import { useOffice } from "@/lib/store";
import { parseLook } from "@/engine/looks";
import { AvatarMaker, startCode } from "./AvatarMaker";

// Pick a look: a ready-made preset, or build your own. Shared by the
// first-visit pop-up and the Look page in Settings.
export function LookPicker({ look, onChange }: { look: string; onChange: (look: string) => void }) {
  const looks = useOffice((s) => s.looks);
  const [custom, setCustom] = useState(() => !!parseLook(look));
  return (
    <div>
      <div className="flex rounded-full bg-raised p-1 text-[12.5px] font-semibold" role="group" aria-label="Kind of look">
        {(["Presets", "Make your own"] as const).map((t, i) => (
          <button
            key={t}
            type="button"
            aria-pressed={custom === (i === 1)}
            onClick={() => {
              setCustom(i === 1);
              if (i === 1) onChange(startCode(look));
            }}
            className={clsx("flex-1 rounded-full px-3 py-1.5 transition", custom === (i === 1) ? "bg-panel text-fg shadow-sm" : "text-dim hover:text-fg")}
          >
            {t}
          </button>
        ))}
      </div>
      {custom ? (
        <div className="mt-4">
          <AvatarMaker value={look} onChange={onChange} />
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-4 gap-2">
          {looks.map((l) => (
            <button
              type="button"
              key={l.key}
              onClick={() => onChange(l.key)}
              aria-pressed={look === l.key}
              className={clsx(
                "flex flex-col items-center gap-1.5 rounded-2xl border p-2.5 pb-2 text-[12px] font-semibold transition",
                look === l.key ? "border-accent bg-accent/15 text-fg" : "border-line bg-raised/60 text-dim hover:bg-raised",
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={l.preview} alt="" className="pixel h-12 w-[38px]" />
              {l.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
