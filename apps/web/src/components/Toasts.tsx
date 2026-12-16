"use client";

import { X } from "lucide-react";
import { dismissToast, useOffice } from "@/lib/store";
import { Avatar } from "./ui";

export function Toasts() {
  const toasts = useOffice((s) => s.toasts);
  const cardOpen = useOffice((s) => !!s.selectedId);
  return (
    <div className={"pointer-events-none absolute right-3 z-30 flex w-[min(340px,calc(100%-24px))] flex-col gap-2 " + (cardOpen ? "top-16 max-[899px]:top-16 min-[900px]:top-auto min-[900px]:bottom-24" : "top-16")}>
      {toasts.map((t) => (
        <div key={t.id} className="pointer-events-auto flex animate-pop items-start gap-3 rounded-2xl border border-line bg-raised/95 p-3 shadow-2xl backdrop-blur">
          {t.avatar && <Avatar src={t.avatar} size={34} />}
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-semibold">{t.title}</div>
            {t.body && <div className="line-clamp-2 text-[12.5px] text-dim">{t.body}</div>}
            {t.action && (
              <button
                onClick={() => {
                  t.action!.run();
                  dismissToast(t.id);
                }}
                className="mt-1.5 text-[12.5px] font-semibold text-accent hover:underline"
              >
                {t.action.label}
              </button>
            )}
          </div>
          <button onClick={() => dismissToast(t.id)} aria-label="Dismiss" className="rounded-md p-0.5 text-faint hover:text-fg">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
