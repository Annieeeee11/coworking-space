"use client";

import clsx from "clsx";
import { useEffect, useState } from "react";
import { Moon, Sun, X } from "lucide-react";
import { setTheme, useOffice, type Theme } from "@/lib/store";
import { devices, listDevices, pickDevice } from "@/lib/rtc";
import { notifySupported, setNotify } from "@/lib/notify";

export function SettingsDialog() {
  const open = useOffice((s) => s.settingsOpen);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && useOffice.setState({ settingsOpen: false });
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);
  if (!open) return null;
  return <Settings />;
}

function Settings() {
  const theme = useOffice((s) => s.theme);
  const muted = useOffice((s) => s.muted);
  const minimap = useOffice((s) => s.minimap);
  const game = useOffice((s) => s.game);
  const notify = useOffice((s) => s.notify);
  const [notifyErr, setNotifyErr] = useState("");
  const close = () => useOffice.setState({ settingsOpen: false });

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4 backdrop-blur-sm" onClick={close}>
      <div onClick={(e) => e.stopPropagation()} className="max-h-[90dvh] w-full max-w-[480px] animate-pop overflow-y-auto rounded-3xl border border-line bg-panel p-6 shadow-float">
        <div className="flex items-start justify-between">
          <h2 className="text-[20px] font-bold tracking-tight">Settings</h2>
          <button onClick={close} aria-label="Close" className="rounded-lg p-1.5 text-dim hover:bg-hover hover:text-fg">
            <X size={18} />
          </button>
        </div>

        <Section title="Appearance">
          <div className="grid grid-cols-2 gap-2">
            {(["light", "dark"] as Theme[]).map((t) => (
              <button
                key={t}
                onClick={() => setTheme(t)}
                className={clsx("flex items-center gap-2.5 rounded-xl border p-3 text-left text-[13.5px] font-semibold transition", theme === t ? "border-accent bg-accent/10" : "border-line hover:bg-hover")}
              >
                {t === "light" ? <Sun size={17} /> : <Moon size={17} />}
                {t === "light" ? "Light" : "Dark"}
              </button>
            ))}
          </div>
        </Section>

        <Section title="Audio and video">
          <DevicePicker kind="audioinput" label="Microphone" />
          <DevicePicker kind="videoinput" label="Camera" />
          <p className="text-[12px] text-faint">Voice and video go straight between browsers. The office server only passes along the handshake.</p>
        </Section>

        <Section title="Office">
          <Toggle label="Sound effects" on={!muted} onChange={(v) => game?.setMuted(!v)} />
          <Toggle label="Show the minimap" on={minimap} onChange={(v) => useOffice.setState({ minimap: v })} />
        </Section>

        <Section title="Notifications">
          <Toggle
            label="Desktop notifications"
            on={notify}
            onChange={async (v) => {
              const now = await setNotify(v);
              useOffice.setState({ notify: now });
              setNotifyErr(v && !now ? (notifySupported() ? "Your browser blocked notifications. Allow them in the address bar, then try again." : "This browser can't show notifications.") : "");
            }}
          />
          {notifyErr && <p className="text-[12px] text-danger">{notifyErr}</p>}
          <p className="text-[12px] text-faint">For direct messages, @mentions and waves while the office is in another tab. Focus pauses them.</p>
        </Section>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-5 space-y-2.5">
      <h3 className="text-[11.5px] font-bold tracking-wide text-faint uppercase">{title}</h3>
      {children}
    </section>
  );
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between rounded-xl bg-raised px-3 py-2.5 text-[13.5px]">
      {label}
      <button role="switch" aria-checked={on} onClick={() => onChange(!on)} className={clsx("relative h-6 w-10 rounded-full transition", on ? "bg-accent" : "bg-faint/50")}>
        <span className={clsx("absolute top-0.5 size-5 rounded-full bg-white shadow transition-all", on ? "left-[18px]" : "left-0.5")} />
      </button>
    </label>
  );
}

function DevicePicker({ kind, label }: { kind: "audioinput" | "videoinput"; label: string }) {
  const key = kind === "audioinput" ? "mic" : "cam";
  const [list, setList] = useState<MediaDeviceInfo[]>([]);
  const [cur, setCur] = useState(devices[key]);
  useEffect(() => {
    listDevices(kind).then(setList);
  }, [kind]);
  return (
    <label className="flex items-center justify-between gap-3 rounded-xl bg-raised px-3 py-2 text-[13.5px]">
      {label}
      <select
        value={cur}
        onChange={(e) => { setCur(e.target.value); pickDevice(key, e.target.value); }}
        className="max-w-[60%] truncate rounded-lg border border-line bg-panel px-2 py-1.5 text-[13px]"
      >
        <option value="">System default</option>
        {list.filter((d) => d.deviceId).map((d, i) => (
          <option key={d.deviceId} value={d.deviceId}>{d.label || `${label} ${i + 1}`}</option>
        ))}
      </select>
    </label>
  );
}
