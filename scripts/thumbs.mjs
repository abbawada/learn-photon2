// Render each lesson's hero part (src/scene/ThumbStudio.tsx) to public/thumbs/<hero>.png.
// usage: node scripts/thumbs.mjs [--url http://localhost:5188/]
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const base = process.argv.includes('--url') ? process.argv[process.argv.indexOf('--url') + 1] : 'http://localhost:5188/';
const heroes = ['board', 'led', 'pot', 'pwm', 'button', 'rgb', 'millis', 'light', 'cloud'];
const out = path.resolve('public/thumbs');
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 160, height: 160 }, deviceScaleFactor: 2 });
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(e.message));
for (const h of heroes) {
  await page.goto(`${base}?thumb=${h}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('canvas');
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(out, `${h}.png`), omitBackground: true });
  console.log('wrote', h);
}
await browser.close();
if (errors.length) {
  console.log('errors:\n' + errors.join('\n'));
  process.exit(1);
}
