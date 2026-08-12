// T16 — i18n 키 패리티 회귀 가드.
//
// en/ja 는 R1 시점에 **한국어 값을 그대로 들고 있다**(유저 확정: "한국어 우선", 번역은 후속 패스).
// 따라서 이 테스트가 보는 것은 값이 아니라 **키 집합**이다: ko 에 키를 추가/삭제했는데
// en/ja 를 빼먹으면 i18next 가 fallback 으로 조용히 넘어가 드리프트가 누적된다 — 그걸 막는다.
//
// i18next 를 초기화하지 않고 node fs 로 JSON 을 직접 읽는다(브라우저 API 의존 없음).

import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LOCALES = path.join(HERE, "locales");

export const LANGS = ["ko", "en", "ja"] as const;
export type Lang = (typeof LANGS)[number];

/** i18n/index.ts 의 `ns:` 배열과 반드시 일치해야 한다 (아래 첫 테스트가 강제한다). */
export const NAMESPACES = ["common", "incantation", "trpg"] as const;
export type Namespace = (typeof NAMESPACES)[number];

type Json = { [k: string]: string | Json };

export function loadLocale(lang: Lang, ns: Namespace): Json {
  return JSON.parse(fs.readFileSync(path.join(LOCALES, lang, `${ns}.json`), "utf8")) as Json;
}

/** 중첩 객체 → 점 경로 리프 목록 (정렬됨) */
export function leafPaths(node: Json, prefix = ""): string[] {
  const out: string[] = [];
  for (const [key, value] of Object.entries(node)) {
    const p = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === "object") out.push(...leafPaths(value as Json, p));
    else out.push(p);
  }
  return out.sort();
}

/** 점 경로 조회. 없으면 undefined. */
export function resolveKey(node: Json, dotted: string): string | Json | undefined {
  let cur: string | Json | undefined = node;
  for (const part of dotted.split(".")) {
    if (cur === undefined || typeof cur !== "object") return undefined;
    cur = (cur as Json)[part];
  }
  return cur;
}

describe("i18n 네임스페이스 구성", () => {
  it("i18n/index.ts 가 등록한 네임스페이스와 locales/ 디렉터리가 일치한다", () => {
    const source = fs.readFileSync(path.join(HERE, "index.ts"), "utf8");
    const match = source.match(/ns:\s*\[([^\]]*)\]/);
    expect(match, "i18n/index.ts 에서 ns 배열을 찾지 못했다").not.toBeNull();
    const declared = [...match![1].matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort();
    expect(declared).toEqual([...NAMESPACES].sort());

    for (const lang of LANGS) {
      const files = fs
        .readdirSync(path.join(LOCALES, lang))
        .filter((f) => f.endsWith(".json"))
        .map((f) => f.replace(/\.json$/, ""))
        .sort();
      expect(files, `${lang}: 등록되지 않은 로케일 파일이 남아 있다`).toEqual([...NAMESPACES].sort());
    }
  });
});

describe("i18n 키 패리티 (ko / en / ja)", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: 세 언어의 리프 키 집합이 완전히 동일하다`, () => {
      const ko = leafPaths(loadLocale("ko", ns));
      for (const lang of ["en", "ja"] as const) {
        const other = leafPaths(loadLocale(lang, ns));
        const missing = ko.filter((k) => !other.includes(k));
        const extra = other.filter((k) => !ko.includes(k));
        expect(missing, `${lang}/${ns}: ko 에 있는데 없는 키`).toEqual([]);
        expect(extra, `${lang}/${ns}: ko 에 없는 잉여 키`).toEqual([]);
      }
    });

    it(`${ns}: 모든 리프가 비어 있지 않은 문자열이다`, () => {
      for (const lang of LANGS) {
        const bundle = loadLocale(lang, ns);
        for (const leaf of leafPaths(bundle)) {
          const value = resolveKey(bundle, leaf);
          expect(typeof value, `${lang}/${ns}:${leaf} 값이 문자열이 아니다`).toBe("string");
          expect((value as string).length, `${lang}/${ns}:${leaf} 가 빈 문자열이다`).toBeGreaterThan(0);
        }
      }
    });

    it(`${ns}: 보간 플레이스홀더 {{...}} 집합이 언어별로 일치한다`, () => {
      const ko = loadLocale("ko", ns);
      const placeholders = (s: string) =>
        [...s.matchAll(/\{\{\s*([\w.]+)[^}]*\}\}/g)].map((m) => m[1]).sort();

      for (const lang of ["en", "ja"] as const) {
        const other = loadLocale(lang, ns);
        for (const leaf of leafPaths(ko)) {
          const a = resolveKey(ko, leaf);
          const b = resolveKey(other, leaf);
          if (typeof a !== "string" || typeof b !== "string") continue;
          expect(placeholders(b), `${lang}/${ns}:${leaf} 보간 변수 불일치`).toEqual(placeholders(a));
        }
      }
    });
  }
});
