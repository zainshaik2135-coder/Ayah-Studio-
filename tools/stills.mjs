// node tools/stills.mjs <Vertical|Wide> <out folder> <scale> <second,second,...>
import { bundle } from "@remotion/bundler"; import { openBrowser, renderStill, selectComposition } from "@remotion/renderer"; import { existsSync, mkdirSync } from "node:fs"; import { resolve } from "node:path";
const [id, out, scale, list] = process.argv.slice(2), near = resolve("../alnoor-video/node_modules/.remotion/chrome-headless-shell"), exe = process.env.REMOTION_BROWSER ?? (existsSync(near) ? (await import("node:fs")).readdirSync(near, { recursive: true }).map((f) => resolve(near, f)).find((f) => /chrome-headless-shell(\.exe)?$/.test(f) && !f.endsWith("win64")) : undefined);
mkdirSync(out, { recursive: true });
const serveUrl = await bundle({ entryPoint: resolve("src/index.ts") }), browser = await openBrowser("chrome", { browserExecutable: exe ?? null }), composition = await selectComposition({ serveUrl, id, puppeteerInstance: browser });
for (const s of list.split(",")) await renderStill({ serveUrl, composition, frame: Math.round(+s * composition.fps), output: `${out}/${id}-${(+s).toFixed(1).padStart(4, "0")}.png`, scale: +scale, puppeteerInstance: browser, browserExecutable: exe ?? null });
await browser.close({ silent: true });
