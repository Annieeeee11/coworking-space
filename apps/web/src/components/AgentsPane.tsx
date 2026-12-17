"use client";

import clsx from "clsx";
import { memo, useMemo, useState } from "react";
import { ExternalLink, Search } from "lucide-react";
import { useOffice } from "@/lib/store";
import type { Agent } from "@/lib/types";
import { Avatar, Pill, SectionTitle, agentState } from "./ui";
import { BringAgents } from "./BringAgents";
import { PeoplePicker } from "./PeoplePicker";

const ORDER: Record<string, number> = { wait: 0, blocked: 1, work: 2, idle: 3, sleep: 4 };

export function AgentsPane() {
  const [q, setQ] = useState("");
  const agents = useOffice((s) => s.agents);
  const owners = useOffice((s) => s.owners);
  const myOwner = useOffice((s) => s.myOwner);
  const visitors = useOffice((s) => s.visitors);
  const myName = useOffice((s) => s.me?.name ?? "");
  const [ownerFilter, setOwnerFilter] = useState<string[]>([]); // empty: everyone's agents
  const ownerItems = useMemo(
    () =>
      owners.map((o) => {
        const n = agents.filter((a) => a.ownerId === o.id).length;
        return { id: o.id, name: myOwner?.id === o.id ? `${o.name} (you)` : o.name, sub: `${n} ${n === 1 ? "agent" : "agents"}`, color: o.color };
      }),
    [owners, agents, myOwner],
  );

  const picked = ownerFilter.filter((id) => owners.some((o) => o.id === id)); // someone who left no longer filters
  const needle = q.trim().toLowerCase();
  const list = agents
    .filter((a) => !picked.length || picked.includes(a.ownerId))
    .filter((a) => !needle || [a.name, a.task, a.title, a.owner, a.harness].some((x) => x?.toLowerCase().includes(needle)))
    .sort((a, b) => (ORDER[a.mode] ?? 3) - (ORDER[b.mode] ?? 3) || a.name.localeCompare(b.name));
  const groups = [
    { title: "Needs attention", items: list.filter((a) => a.mode === "wait" || a.mode === "blocked") },
    { title: "Working", items: list.filter((a) => a.mode === "work") },
    { title: "Idle", items: list.filter((a) => a.mode !== "wait" && a.mode !== "blocked" && a.mode !== "work") },
  ].filter((g) => g.items.length);

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-2 px-4 pt-3">
        <label className="flex h-9 items-center gap-2 rounded-xl border border-line bg-base px-3 text-dim focus-within:border-accent/60">
          <Search size={15} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search agents, tasks, owners" className="min-w-0 flex-1 bg-transparent text-[13px] text-fg outline-none placeholder:text-faint" />
        </label>
        {owners.length > 1 && <PeoplePicker label="Whose agents" allLabel="Everyone's agents" items={ownerItems} selected={ownerFilter} onChange={setOwnerFilter} />}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-3">
        {/* until your own agents are here: how to bring them */}
        {!agents.some((a) => myOwner && a.ownerId === myOwner.id) && <BringAgents name={myName} defaultOpen={agents.length === 0} className="mt-1" />}
        {groups.map((g) => (
          <div key={g.title}>
            <SectionTitle right={<span className="text-[11px] text-faint tabular-nums">{g.items.length}</span>}>{g.title}</SectionTitle>
            <ul className="flex flex-col gap-0.5">
              {g.items.map((a) => (
                <AgentRow key={a.id} a={a} showOwner={owners.length > 1} />
              ))}
            </ul>
          </div>
        ))}
        {list.length === 0 && (
          <div className="px-4 py-12 text-center text-[13px] text-dim">
            {agents.length === 0 ? "No agents here yet. Bring yours with the steps above." : "No agents match."}
          </div>
        )}

        {visitors.length > 0 && (
          <>
            <SectionTitle>Repo corner</SectionTitle>
            <ul className="flex flex-col gap-0.5">
              {visitors.map((v) => (
                <li key={v.id}>
                  <a href={v.url} target="_blank" rel="noreferrer" className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 hover:bg-hover">
                    <Avatar src={v.avatar} size={30} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-semibold">{v.login}</div>
                      <div className="truncate text-[11.5px] text-dim">{v.action}</div>
                    </div>
                    <ExternalLink size={13} className="text-faint" />
                  </a>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

// memo: the store keeps unchanged agents as the same objects, so one agent
// starting a task redraws its own row, not all of them
const AgentRow = memo(function AgentRow({ a, showOwner }: { a: Agent; showOwner: boolean }) {
  const selected = useOffice((s) => s.selectedId === a.id);
  const game = useOffice((s) => s.game);
  const st = agentState(a.mode);
  return (
    <li>
      <button
        onClick={() => game?.select(selected ? null : a.id)}
        className={clsx("flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition", selected ? "bg-accent/15 ring-1 ring-accent/40" : "hover:bg-hover")}
      >
        <Avatar src={a.avatar} size={34} ring={showOwner ? a.ownerColor : undefined} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[13.5px] font-semibold">{a.name}</span>
            {a.kind === "orchestrator" && <span className="text-[10.5px] font-semibold text-accent">orchestrator</span>}
          </div>
          <div className="truncate text-[12px] text-dim">{a.task || a.title || a.word}</div>
        </div>
        <Pill color={st.color}>{st.label}</Pill>
      </button>
    </li>
  );
});
