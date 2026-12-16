// Copies the Next.js static export into the Go server's embed folder.
import { cpSync, rmSync, existsSync } from "node:fs";
const from = new URL("../apps/web/out/", import.meta.url);
const to = new URL("../apps/server/web/dist/", import.meta.url);
if (!existsSync(from)) throw new Error("apps/web/out is missing: run `pnpm --filter web build` first");
rmSync(to, { recursive: true, force: true });
cpSync(from, to, { recursive: true });
console.log("copied apps/web/out -> apps/server/web/dist");
