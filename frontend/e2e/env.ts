import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * E2E 전용 포트·DB. 개발 서버(3000/8000)와 겹치지 않게 따로 띄운다 —
 * 같은 PC 에서 다른 프로젝트가 3000/8000 을 쓰고 있으면, 그 서버를 테스트하게 되는 사고가 난다.
 *
 * 포트는 3100 · 8100 부터 +1 씩 비어 있는 번호다 (`scripts/dev.mjs` 의 freePort) — 다른 프로젝트의 E2E 가 돌고 있어도 겹치지 않는다.
 * 고른 번호는 환경변수에 넣어 둔다. 워커가 이 파일을 다시 읽을 때는 서버가 떠 있어 다른 번호가 나오기 때문이다.
 */
const pickPorts = (): [number, number] => {
  const dev = pathToFileURL(resolve(dirname(fileURLToPath(import.meta.url)), "../../scripts/dev.mjs")).href;
  const code = `const { freePort } = await import(${JSON.stringify(dev)});
const web = await freePort(3100);
console.log(web, await freePort(8100, [web]));`;
  const out = execFileSync(process.execPath, ["--input-type=module", "-e", code], { encoding: "utf8" });
  const [web, api] = out.trim().split(" ").map(Number);
  return [web, api];
};

if (!process.env.E2E_WEB_PORT || !process.env.E2E_API_PORT) {
  const [web, api] = pickPorts();
  process.env.E2E_WEB_PORT ||= String(web);
  process.env.E2E_API_PORT ||= String(api);
}

export const WEB_PORT = Number(process.env.E2E_WEB_PORT);
export const API_PORT = Number(process.env.E2E_API_PORT);
export const WEB_URL = `http://localhost:${WEB_PORT}`;
export const API_URL = `http://localhost:${API_PORT}`;

/** 백엔드에 넘길 환경변수 — .env 보다 우선한다 (pydantic-settings). .env 파일은 건드리지 않는다 */
export const backendEnv = (): Record<string, string> => ({
  ...(process.env as Record<string, string>),
  APP_ENV: "local",
  LOCAL_MYSQL_DB: process.env.E2E_MYSQL_DB ?? "db_base_e2e",
  REDIS_DB: process.env.E2E_REDIS_DB ?? "15",
  LOCAL_REDIS_PASSWORD: process.env.E2E_REDIS_PASSWORD ?? "",
  // CORS 허용 오리진 — 프론트를 E2E 포트로 띄우므로
  LOCAL_DOMAIN: `localhost:${WEB_PORT}`,
});
