// Headless check: load the app, optionally act, screenshot, and report console errors.
// usage: node scripts/shot.mjs <out.png> [--url http://localhost:5188/] [--hash blink] [--w 1440] [--h 900]
//        [--run] [--wait 2500] [--eval "js"] [--click "css selector"] [--mobile]
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const out = args[0];
const opt = (name, def) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : def;
};
const flag = (name) => args.includes('--' + name);
const evals = [];
const clicks = [];
args.forEach((a, i) => {
  if (a === '--eval') evals.push(args[i + 1]);
  if (a === '--click') clicks.push(args[i + 1]);
});

const url = opt('url', 'http://localhost:5188/') + (opt('hash') ? '#' + opt('hash') : '');
const mobile = flag('mobile');
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({
  viewport: { width: Number(opt('w', mobile ? 390 : 1440)), height: Number(opt('h', mobile ? 844 : 900)) },
  deviceScaleFactor: Number(opt('dpr', mobile ? 2 : 1)),
  isMobile: mobile,
  hasTouch: mobile,
});
const page = await ctx.newPage();
const problems = [];
page.on('console', (m) => {
  // SwiftShader logs a GPU-stall note when Playwright reads the frame back for the screenshot;
  // it comes from this script, not the app
  if (/GPU stall due to ReadPixels/.test(m.text())) return;
  if (m.type() === 'error' || m.type() === 'warning') problems.push(`[${m.type()}] ${m.text()}`);
});
page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message}`));
await page.goto(url, { waitUntil: 'networkidle' });
await page.waitForSelector('canvas', { timeout: 20000 });
await page.waitForTimeout(Number(opt('settle', 1800)));
for (const sel of clicks) {
  await page.click(sel);
  await page.waitForTimeout(300);
}
if (flag('run')) {
  await page.click('button.run-btn');
}
await page.waitForTimeout(Number(opt('wait', 600)));
for (const e of evals) {
  const r = await page.evaluate(e);
  if (r !== undefined) console.log('eval:', typeof r === 'string' ? r : JSON.stringify(r));
}
if (evals.length) await page.waitForTimeout(Number(opt('after', 500)));
await page.screenshot({ path: out, fullPage: flag('full') });
console.log(problems.length ? problems.join('\n') : 'console: clean');
await browser.close();
