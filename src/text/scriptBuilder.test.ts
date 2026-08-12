import { describe, it, expect } from "vitest";
import { buildScript, resolveScriptMode, MODE_BY_KEY_PREFIX, type LogEntryLike, type TFunction } from "./scriptBuilder";

const stubT: TFunction = (k, p) => k + JSON.stringify(p ?? {});

describe("resolveScriptMode / MODE_BY_KEY_PREFIX registry", () => {
  it("maps trpg:log. prefixed keys to log mode", () => {
    expect(resolveScriptMode("trpg:log.commandSeal")).toBe("log");
    expect(MODE_BY_KEY_PREFIX["trpg:log."]).toBe("log");
  });

  it("maps trpg:narrative. prefixed keys to adv mode", () => {
    expect(resolveScriptMode("trpg:narrative.quietNight")).toBe("adv");
  });

  it("maps trpg:memoir. prefixed keys to nvl mode", () => {
    expect(resolveScriptMode("trpg:memoir.npDeploy")).toBe("nvl");
  });

  it("promotes any key containing 'np' to nvl regardless of prefix", () => {
    expect(resolveScriptMode("trpg:log.npDeploy")).toBe("nvl");
    expect(resolveScriptMode("trpg:narrative.npSealUse")).toBe("nvl");
  });

  it("falls back to adv for unknown prefixes", () => {
    expect(resolveScriptMode("trpg:someOtherThing")).toBe("adv");
  });
});

describe("buildScript", () => {
  it("maps entries to ScriptEvents with correct modes", () => {
    const entries: LogEntryLike[] = [
      { day: 1, key: "trpg:log.quietNight", params: { day: 1 } },
      { day: 1, key: "trpg:narrative.eliminated", params: { name: "Saber" } },
      { day: 2, key: "trpg:narrative.npSealUse", params: { name: "Archer", np: "Unlimited Blade Works" } },
    ];

    const events = buildScript(entries, stubT);

    expect(events).toHaveLength(3);
    expect(events[0].mode).toBe("log");
    expect(events[1].mode).toBe("adv");
    expect(events[2].mode).toBe("nvl");
  });

  it("passes params through to t() and produces a single-line event", () => {
    const entries: LogEntryLike[] = [{ day: 3, key: "trpg:narrative.eliminated", params: { name: "Rider" } }];
    const events = buildScript(entries, stubT);

    expect(events[0].lines).toHaveLength(1);
    expect(events[0].lines[0].text).toBe('trpg:narrative.eliminated{"name":"Rider"}');
    expect(events[0].lines[0].effect).toBe("normal");
    expect(events[0].lines[0].speed).toBe("normal");
  });

  it("produces stable, unique ids derived from day/index/key", () => {
    const entries: LogEntryLike[] = [
      { day: 1, key: "trpg:log.a", params: {} },
      { day: 1, key: "trpg:log.b", params: {} },
    ];
    const events = buildScript(entries, stubT);
    expect(events[0].id).not.toBe(events[1].id);
  });

  it("returns an empty array for an empty input", () => {
    expect(buildScript([], stubT)).toEqual([]);
  });
});
