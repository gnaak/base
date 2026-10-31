import { describe, expect, it } from "vitest";
import html from "../index.html?raw";

// CSP(deploy/site.conf)가 script-src 'self' 라 인라인 <script> 는 막힌다 — 파일(public/*.js)로 빼서 src 로 부른다.
// 실행되지 않는 데이터 블록(application/ld+json)은 CSP 와 상관없다
describe("index.html", () => {
  it("실행되는 인라인 스크립트가 없다", () => {
    const code = html.replace(/<!--[\s\S]*?-->/g, "");
    const inline = [...code.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
      .filter(([, attrs, body]) => !/\bsrc\s*=/i.test(attrs) && !/application\/ld\+json/i.test(attrs) && body.trim() !== "")
      .map(([tag]) => tag.slice(0, 80));
    expect(inline).toEqual([]);
  });
});
