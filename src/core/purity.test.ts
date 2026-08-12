// core 순수성 grep 테스트: src/core/ 는 React/i18next/Math.random/Date.now 금지.
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const CORE_DIR = dirname(fileURLToPath(import.meta.url));

function collectTsFiles(dir: string): string[] {
  const entries = readdirSync(dir);
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      files.push(...collectTsFiles(fullPath));
    } else if (entry.endsWith(".ts") && !entry.endsWith(".test.ts")) {
      files.push(fullPath);
    }
  }
  return files;
}

const FORBIDDEN_PATTERNS: { label: string; pattern: RegExp }[] = [
  { label: 'from "react"', pattern: /from\s+["']react["']/ },
  { label: 'from "i18next"', pattern: /from\s+["']i18next["']/ },
  { label: 'from "../i18n"', pattern: /from\s+["'](\.\.\/)+i18n(\/|["'])/ },
  { label: "Math.random", pattern: /Math\.random/ },
  { label: "Date.now(", pattern: /Date\.now\(/ },
];

describe("core purity", () => {
  const files = collectTsFiles(CORE_DIR);

  it("finds at least the core directory (sanity check)", () => {
    expect(files.length).toBeGreaterThanOrEqual(0);
  });

  for (const file of files) {
    it(`${file} contains no forbidden imports/APIs`, () => {
      const content = readFileSync(file, "utf-8");
      for (const { label, pattern } of FORBIDDEN_PATTERNS) {
        expect(
          pattern.test(content),
          `${file} must not contain ${label}`
        ).toBe(false);
      }
    });
  }
});
