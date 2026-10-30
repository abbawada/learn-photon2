// End-to-end check of the lessons in a real browser: run code, press the 3D button, turn the knob,
// move the flashlight, watch cloud events, use clickable numbers, and hit a compile error.
// usage: node scripts/e2e.mjs [outDir] [--url http://localhost:5188/]
import { chromium } from 'playwright';
import fs from 'node:fs';

const outDir = process.argv[2] ?? 'test-results';
const base = process.argv.includes('--url') ? process.argv[process.argv.indexOf('--url') + 1] : 'http://localhost:5188/';
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const problems = [];
page.on('console', (m) => {
  if (/GPU stall due to ReadPixels/.test(m.text())) return;
  if (m.type() === 'error' || m.type() === 'warning') problems.push(`[${m.type()}] ${m.text()}`);
});
page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message}`));

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  · ' + detail : ''}`);
  if (!ok) failures++;
};
const sleep = (ms) => page.waitForTimeout(ms);
const state = () => page.evaluate(() => {
  const r = window.__lp.sim.runner;
  return { state: r.state, ms: r.device.ms, serial: r.device.serial.map((l) => l.text), events: r.device.events.map((e) => ({ name: e.name, data: e.data, sent: e.sent })) };
});
const screen = (x, y, z) => page.evaluate(([x, y, z]) => {
  const { camera } = window.__lp;
  const v = new camera.position.constructor(x, y, z).project(camera);
  const rect = document.querySelector('canvas').getBoundingClientRect();
  return [rect.left + ((v.x + 1) / 2) * rect.width, rect.top + ((1 - v.y) / 2) * rect.height];
}, [x, y, z]);
async function open(id) {
  await page.goto(base + '#' + id, { waitUntil: 'networkidle' });
  await page.waitForSelector('canvas');
  await sleep(1500);
}
async function runAndWait() {
  await page.click('button.run-btn');
  await page.waitForFunction(() => window.__lp.sim.runner.state === 'running' && window.__lp.sim.runner.device.ms > 200, null, { timeout: 15000 });
}

// ---- 1. button lesson: press the 3D button twice
await open('button');
await runAndWait();
const TOP = 3.4;
const [bx, by] = await screen(9.5, TOP + 2.6, 0);
for (let i = 0; i < 2; i++) {
  await page.mouse.move(bx, by);
  await page.mouse.down();
  await sleep(350);
  const d7 = await page.evaluate(() => window.__lp.sim.runner.device.pins.get(7).out);
  if (i === 0) check('holding the 3D button lights the D7 LED', d7 === 1);
  await page.mouse.up();
  await sleep(300);
}
let st = await state();
check('two presses print counter = 1 and counter = 2', st.serial.includes('counter = 1') && st.serial.includes('counter = 2'), st.serial.slice(-2).join(' | '));
await page.screenshot({ path: `${outDir}/e2e-button.png` });

// ---- 2. knob lesson: drag around the knob
await open('knob');
await runAndWait();
await sleep(600);
const before = (await state()).serial.filter((l) => l.startsWith('potVal')).pop();
const [kx, ky] = await screen(7.5, TOP + 2.45, 3.2);
await page.mouse.move(kx - 24, ky);
await page.mouse.down();
for (let a = 180; a >= 0; a -= 10) {
  const rad = (a * Math.PI) / 180;
  await page.mouse.move(kx + Math.cos(rad) * 24, ky - Math.sin(rad) * 24);
  await sleep(16);
}
await page.mouse.up();
await sleep(700);
const after = (await state()).serial.filter((l) => l.startsWith('potVal')).pop();
const num = (s) => Number(/potVal = (\d+)/.exec(s ?? '')?.[1] ?? NaN);
check('dragging the knob clockwise raises the reading', num(after) > num(before) + 300, `${num(before)} → ${num(after)}`);
await page.screenshot({ path: `${outDir}/e2e-knob.png` });

// ---- 3. light lesson: room lights off → dark; flashlight over the sensor → bright
await open('light');
await runAndWait();
await sleep(800);
await page.getByRole('button', { name: /Room lights/ }).click();
await sleep(900);
st = await state();
check('room lights off reads dark', /\(dark\)/.test(st.serial.at(-1) ?? ''), st.serial.at(-1));
const HEAD = TOP + 8.5;
const [fx, fy] = await screen(4, HEAD + 2.4, -13);
await page.mouse.click(fx, fy);
await sleep(300);
const flashOn = await page.evaluate(() => window.__lp.sim && document.querySelector('.vc.wide:last-child')?.getAttribute('aria-pressed'));
check('clicking the flashlight switches it on', flashOn === 'true');
const [tx, ty] = await screen(5, HEAD + 2.4, 1.6 + 0);
await page.mouse.move(fx, fy);
await page.mouse.down();
for (let i = 1; i <= 12; i++) {
  await page.mouse.move(fx + ((tx - fx) * i) / 12, fy + ((ty - fy) * i) / 12);
  await sleep(20);
}
await page.mouse.up();
await sleep(900);
st = await state();
check('flashlight over the photoresistor reads bright', /\(bright\)/.test(st.serial.at(-1) ?? ''), st.serial.at(-1));
await page.screenshot({ path: `${outDir}/e2e-light.png` });

// ---- 4. cloud lesson: events arrive in the Particle Console
await open('cloud');
await runAndWait();
await sleep(4600);
st = await state();
check('publish sends an event every 2 s', st.events.filter((e) => e.sent && e.name === 'pot').length >= 2, `${st.events.length} events`);
const rows = await page.locator('table.events tbody tr').count();
check('Particle Console tab lists the events', rows >= 2, `${rows} rows`);
const varText = await page.locator('.cloud-var').first().textContent();
check('Particle.variable shows its live value', /potVal\s*\d+/.test(varText ?? ''), varText ?? '');
await page.screenshot({ path: `${outDir}/e2e-cloud.png` });

// ---- 5. clickable number: change INTERVAL_PUBLISH to 200 → rate limit drops events
await page.locator('.cm-tunable').first().click();
await sleep(200);
await page.locator('.tune-pop button', { hasText: /^200$/ }).click();
await page.waitForFunction(() => window.__lp.sim.runner.state === 'running' && window.__lp.sim.runner.device.ms > 300, null, { timeout: 15000 });
await sleep(5000);
st = await state();
const dropped = st.events.filter((e) => !e.sent).length;
check('picking 200 from the number chip re-flashes the code', /INTERVAL_PUBLISH = 200/.test(await page.locator('.cm-content').textContent()));
check('publishing every 200 ms drops events at the rate limit', dropped > 0, `${dropped} dropped`);

// ---- 6. compile errors: a typo gets a suggestion; a missing semicolon names the line
await open('blink');
await page.locator('.cm-content').click();
await page.keyboard.press(process.platform === 'darwin' ? 'Meta+End' : 'Control+End');
await page.keyboard.type('\nvoid broken() { digitalWrite(PIN_LEDD, HIGH); }');
await page.click('button.run-btn');
await sleep(500);
let probs = await page.locator('.problem').allTextContents();
check('a typo shows a compile error with a suggestion', probs.some((p) => /PIN_LEDD/.test(p) && /Did you mean 'PIN_LED'/.test(p)), probs[0]?.slice(0, 120));
await page.screenshot({ path: `${outDir}/e2e-error.png` });
await page.getByRole('button', { name: 'Reset code' }).click();
await sleep(200);
await page.locator('.cm-content').click();
await page.keyboard.press(process.platform === 'darwin' ? 'Meta+End' : 'Control+End');
await page.keyboard.type('\nvoid broken() { delay(5) }');
await page.click('button.run-btn');
await sleep(500);
probs = await page.locator('.problem').allTextContents();
const lastLine = await page.locator('.cm-line').count();
check('a missing semicolon is reported on its line', probs.some((p) => p.includes(`line ${lastLine}`) && /expected ';'/.test(p)), `${probs[0]?.slice(0, 80)} (typed on line ${lastLine})`);
await page.getByRole('button', { name: 'Reset code' }).click();

// ---- 7. lesson strip navigation and progress
await page.getByRole('button', { name: /Lesson 6: Mix colors/ }).click();
await sleep(800);
check('lesson cards switch lessons', (await page.locator('.info-title').textContent())?.trim().toLowerCase() === 'mix colors');

console.log(problems.length ? 'console problems:\n' + problems.join('\n') : 'console: clean');
console.log(failures ? `${failures} check(s) failed` : 'all checks passed');
await browser.close();
process.exit(failures || problems.length ? 1 : 0);
