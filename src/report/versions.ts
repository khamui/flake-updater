import type { Finding } from "../probes/t0.js";

/** An installed package whose version changed, or that was added or removed. */
export interface PackageChange {
  name: string;
  /** Absent: added. */
  from?: string;
  /** Absent: removed. */
  to?: string;
}

/** A root input the run moved to another revision. */
export interface InputChange {
  input: string;
  /** Short revs (or narHash prefixes when the input has no rev). */
  from: string;
  to: string;
  /** The new revision's commit date, YYYY-MM-DD, when the lock knows it. */
  date?: string;
}

/** Several outputs of one package at the same version are one version. */
const versions = (detail: string) => [...new Set(detail.split(", ").filter(Boolean))].join(", ");

/** T0's package findings as version changes, sorted by name. */
export function packageChanges(t0: Finding[]): PackageChange[] {
  const out: PackageChange[] = [];
  for (const f of t0) {
    if (f.kind === "package-version") {
      const [from, to] = f.detail.split(" → ");
      out.push({ name: f.subject, from: versions(from ?? ""), to: versions(to ?? "") });
    } else if (f.kind === "package-added") {
      out.push({ name: f.subject, to: versions(f.detail) });
    } else if (f.kind === "package-removed") {
      out.push({ name: f.subject, from: versions(f.detail) });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** `neovim 0.11.4 → 0.11.5`, `foo 1.2 (added)`, `bar 1.0 (removed)`. */
export function packageText(p: PackageChange): string {
  if (p.from === undefined) return `${p.name}${p.to ? ` ${p.to}` : ""} (added)`;
  if (p.to === undefined) return `${p.name}${p.from ? ` ${p.from}` : ""} (removed)`;
  return `${p.name} ${p.from || "?"} → ${p.to || "?"}`;
}

/** A terminal line: `+`/`-` for added/removed, aligned with version changes. */
export function packageLine(p: PackageChange): string {
  if (p.from === undefined) return `+ ${p.name}${p.to ? ` ${p.to}` : ""}`;
  if (p.to === undefined) return `- ${p.name}${p.from ? ` ${p.from}` : ""}`;
  return `  ${packageText(p)}`;
}

type Lock = { root: string; nodes: Record<string, { inputs?: Record<string, unknown>; locked?: Record<string, unknown> }> };

function rootLocked(lock: Lock): Map<string, Record<string, unknown>> {
  const out = new Map<string, Record<string, unknown>>();
  for (const [name, node] of Object.entries(lock.nodes[lock.root]?.inputs ?? {})) {
    const locked = typeof node === "string" ? lock.nodes[node]?.locked : undefined;
    if (locked) out.set(name, locked);
  }
  return out;
}

const ident = (l: Record<string, unknown>) =>
  typeof l.rev === "string" ? l.rev.slice(0, 7) : typeof l.narHash === "string" ? l.narHash.replace(/^sha256-/, "").slice(0, 7) : "?";

/** Root inputs whose locked revision differs between two flake.lock texts. */
export function inputChanges(oldLock: string, newLock: string): InputChange[] {
  const before = rootLocked(JSON.parse(oldLock) as Lock);
  const after = rootLocked(JSON.parse(newLock) as Lock);
  const out: InputChange[] = [];
  for (const [input, now] of after) {
    const was = before.get(input);
    if (!was || (was.rev ?? was.narHash) === (now.rev ?? now.narHash)) continue;
    const date = typeof now.lastModified === "number" ? new Date(now.lastModified * 1000).toISOString().slice(0, 10) : undefined;
    out.push({ input, from: ident(was), to: ident(now), ...(date ? { date } : {}) });
  }
  return out.sort((a, b) => a.input.localeCompare(b.input));
}
