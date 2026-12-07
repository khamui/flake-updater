import { describe, expect, it } from "vitest";
import { status } from "../../src/preflight/cycle.js";
import type { RunState } from "../../src/preflight/state.js";
import { changesEntry, latestEvent } from "../../src/report/report.js";
import { inputChanges, packageChanges } from "../../src/report/versions.js";
import type { RunRecord } from "../../src/run/update.js";
import type { SwitchRecord } from "../../src/switch/switch.js";

const node = (rev: string, lastModified: number) => ({ locked: { type: "github", owner: "o", repo: "r", rev, lastModified } });
const lock = (nixpkgs: string, nvf: string) =>
  JSON.stringify({
    root: "root",
    version: 7,
    nodes: { root: { inputs: { nixpkgs: "nixpkgs", nvf: "nvf" } }, nixpkgs: node(nixpkgs, 1764460800), nvf: node(nvf, 1764000000) },
  });

describe("versions", () => {
  it("lists only the inputs whose revision moved, short revs and the new date", () => {
    expect(inputChanges(lock("a".repeat(40), "c".repeat(40)), lock("b".repeat(40), "c".repeat(40)))).toEqual([
      { input: "nixpkgs", from: "aaaaaaa", to: "bbbbbbb", date: "2025-11-30" },
    ]);
  });

  it("turns T0 package findings into version changes, sorted, one version per package", () => {
    expect(
      packageChanges([
        { severity: "info", kind: "package-version", subject: "neovim", detail: "0.11.4, 0.11.4 → 0.11.5, 0.11.5" },
        { severity: "info", kind: "package-added", subject: "bat", detail: "0.25" },
        { severity: "fail", kind: "package-removed", subject: "light", detail: "1.2.2" },
        { severity: "info", kind: "binary-added", subject: "system/x", detail: "x-1" },
      ]),
    ).toEqual([{ name: "bat", to: "0.25" }, { name: "light", from: "1.2.2" }, { name: "neovim", from: "0.11.4", to: "0.11.5" }]);
  });
});

const SHA = "a".repeat(40);
const upstream = Array.from({ length: 8 }, (_, i) => `- binary-removed system/b${i}: pkg-1`);
const run: RunRecord = {
  at: "2026-11-25T03:00:00.000Z",
  status: "green",
  branch: "agent/update-2026-11-25",
  commit: SHA,
  updatedInputs: ["home-manager", "nixpkgs", "nvf"],
  inputChanges: [{ input: "nixpkgs", from: "aaaaaaa", to: "bbbbbbb", date: "2026-11-24" }],
  packageChanges: [{ name: "bat", to: "0.25" }, { name: "light", from: "1.2.2" }, { name: "neovim", from: "0.11.4", to: "0.11.5" }],
  changes: [],
  behaviourChanges: upstream,
};
const switched: SwitchRecord = { at: "2026-11-25T04:00:00.000Z", commit: SHA, branch: run.branch!, result: "switched", mode: "switch", from: 412, to: 413 };

describe("report versions", () => {
  it("names only the moved inputs and lists every version and upstream change, without paths or revs", () => {
    const text = latestEvent({ lastRun: run }, switched)!.text;
    expect(text).toContain("inputs: nixpkgs, 0 config changes");
    expect(text).toContain("  Versions:\n    + bat 0.25\n    - light 1.2.2\n      neovim 0.11.4 → 0.11.5\n");
    for (let i = 0; i < 8; i++) expect(text).toContain(`system/b${i}`);
    expect(text).not.toContain("more upstream");
    expect(text).not.toContain("/nix/store");
    expect(text).not.toContain("bbbbbbb");
  });

  it("falls back to every input tried for runs recorded before inputs were tracked", () => {
    const { inputChanges: _, ...old } = run;
    expect(latestEvent({ lastRun: old }, switched)!.text).toContain("inputs: home-manager, nixpkgs, nvf,");
  });

  it("puts the versions in CHANGES.md", () => {
    expect(changesEntry(run)).toContain("Versions:\n\n- bat 0.25 (added)\n- light 1.2.2 (removed)\n- neovim 0.11.4 → 0.11.5\n");
  });

  it("status shows input revisions and dates as well as versions", async () => {
    const state = { load: async (): Promise<RunState> => ({ lastRun: run }) } as never;
    const out: string[] = [];
    await status(state, (t) => out.push(t), { now: new Date("2026-11-26T00:00:00Z") });
    const text = out.join("");
    expect(text).toContain("  Inputs:\n    nixpkgs  aaaaaaa → bbbbbbb  (2026-11-24)\n");
    expect(text).toContain("  Versions:\n    + bat 0.25\n    - light 1.2.2\n      neovim 0.11.4 → 0.11.5\n");
  });
});
