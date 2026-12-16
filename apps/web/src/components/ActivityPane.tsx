"use client";

import { Bell } from "lucide-react";
import { useOffice } from "@/lib/store";
import { Avatar } from "./ui";

const ago = (ts: number) => {
  const s = Math.round((Date.now() - ts) / 1000);
  return s < 60 ? "now" : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h`;
};

// Waves, mentions and messages you got, newest first. Kept for this visit only.
export function ActivityPane() {
  const items = useOffice((s) => s.activity);
  if (!items.length)
    return (
      <div className="grid h-full place-items-center px-8 pb-20 text-center text-[13px] text-dim">
        <div>
          <Bell className="mx-auto mb-3 text-faint" size={28} />
          Waves and messages you get show up here.
        </div>
      </div>
    );
  return (
    <ul className="h-full overflow-y-auto px-2 pb-4">
      {items.map((a) => (
        <li key={a.id} className="flex gap-3 rounded-xl px-2 py-2.5 hover:bg-hover">
          {a.avatar ? <Avatar src={a.avatar} size={32} /> : <span className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-raised text-dim"><Bell size={15} /></span>}
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              <span className="truncate text-[13px] font-semibold">{a.title}</span>
              <span className="ml-auto shrink-0 text-[11px] text-faint">{ago(a.ts)}</span>
            </div>
            {a.body && <p className="line-clamp-2 text-[12.5px] text-dim">{a.body}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}
