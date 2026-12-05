// Capture StudioPass screens with headless Chrome (CDP) and compose 1920x1080 listing previews.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.dirname(new URL(import.meta.url).pathname);
const OUT = process.argv[2];
const UI = 'http://localhost:5175';
const LOC = 'preview_studio';
const KIOSK = process.argv[3];
const SCHED = process.argv[4];
const ICON = '/Users/varaprasad.prasad/Desktop/marketplace/classkit/brand/icon-512.png';
fs.mkdirSync(path.join(DIR, 'raw'), { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--remote-debugging-port=9333', `--user-data-dir=${path.join(DIR, 'profile')}`,
  '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--allow-file-access-from-files', 'about:blank'
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let target;
for (let i = 0; i < 40 && !target; i++) {
  try { target = (await (await fetch('http://127.0.0.1:9333/json/list')).json()).find((t) => t.type === 'page'); } catch { await sleep(250); }
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, (m) => m.error ? rej(new Error(method + ': ' + m.error.message)) : res(m.result)); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result.value;

await send('Page.enable'); await send('Runtime.enable');
const size = (width, height, scale = 2) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false });
const go = async (url, wait = 2500) => { await send('Page.navigate', { url }); await sleep(wait); };
const shot = async (name, clip) => {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, ...(clip ? { clip: { ...clip, scale: 1 } } : {}) });
  fs.writeFileSync(path.join(DIR, 'raw', name + '.png'), Buffer.from(r.data, 'base64'));
};
const clickText = (sel, text) => evaluate(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(sel)})].find(b => b.textContent.trim().startsWith(${JSON.stringify(text)})); if (el) el.click(); return !!el; })()`);

// App screens
await size(1160, 740);
await go(`${UI}/?locationId=${LOC}`, 3500);
await shot('classes');
for (const [tab, name] of [['Members', 'members'], ['Packages', 'packages'], ['Reports', 'reports']]) {
  console.log(tab, await clickText('button, a', tab));
  await sleep(2200);
  await shot(name);
}
// Check-in screen: type a member number to show the success state
await go(`${UI}/checkin/${KIOSK}`, 2500);
await shot('checkin-idle');
for (const d of '5550101002') { await clickText('button', d); await sleep(60); }
await sleep(400);
console.log('kiosk-submit', await clickText('button', 'Check in'));
await sleep(2200);
await shot('checkin-done');
// Public schedule
await go(SCHED, 3000);
await shot('schedule');

// Compose slides
const SLIDES = [
  { file: '1-studiopass', raw: 'classes', kicker: 'StudioPass', title: 'Appointment & class packs with credits and waitlists', sub: 'Sell packs, take a credit with every booking, and fill every class, all from your CRM.', cover: true },
  { file: '2-classes', raw: 'classes', kicker: 'Classes', title: 'Every class and appointment at a glance', sub: 'See who’s booked, who’s waiting and how full each session is. Book a member in two clicks.' },
  { file: '3-packages', raw: 'packages', kicker: 'Packages', title: 'Sell packs, memberships and drop-ins', sub: 'Link a package to a product in your CRM. Every payment adds credits automatically.' },
  { file: '4-members', raw: 'members', kicker: 'Members', title: 'Credits that count themselves', sub: 'Each booking takes a credit. Early cancellations give it back. Every change is logged.' },
  { file: '5-checkin', raw: 'checkin-done', kicker: 'Check-in screen', title: 'Front\u2011desk check\u2011in on any tablet', sub: 'Members type their mobile number. No\u2011shows are marked automatically after class.' },
  { file: '6-schedule', raw: 'schedule', kicker: 'Public schedule', title: 'Your schedule on your website', sub: 'Members book or join the waitlist. When a seat opens, the next person is booked for them.' },
  { file: '7-reports', raw: 'reports', kicker: 'Reports', title: 'Know your numbers', sub: 'Pack revenue, fill rate, no-shows, unused credits and members at risk of leaving.' }
];
const icon = 'data:image/png;base64,' + fs.readFileSync(ICON).toString('base64');
await size(1920, 1080, 1);
for (const s of SLIDES) {
  const img = 'data:image/png;base64,' + fs.readFileSync(path.join(DIR, 'raw', s.raw + '.png')).toString('base64');
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  *{box-sizing:border-box} html,body{margin:0;width:1920px;height:1080px;overflow:hidden}
  body{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","Segoe UI",sans-serif;color:#1c1838;
    background:radial-gradient(1200px 800px at 85% 110%,#ffd9cf 0%,transparent 60%),radial-gradient(1100px 900px at 100% -10%,#dcd6ff 0%,transparent 55%),#f7f5ff}
  .wrap{position:absolute;inset:0;display:flex;align-items:center}
  .copy{width:640px;padding:0 0 0 100px;flex:none}
  .brand{display:flex;align-items:center;gap:14px;margin-bottom:40px}
  .brand img{width:56px;height:56px;border-radius:14px}
  .brand b{font-size:26px;letter-spacing:-.01em}
  .kicker{display:inline-block;padding:8px 16px;border-radius:999px;background:#5b4bdb;color:#fff;font-weight:650;font-size:20px;margin-bottom:26px}
  h1{text-wrap:balance;font-size:${s.cover ? 64 : 56}px;line-height:1.06;letter-spacing:-.025em;margin:0 0 26px;font-weight:780}
  p{text-wrap:pretty;font-size:26px;line-height:1.45;color:#4a4566;margin:0}
  .shot{position:absolute;left:770px;top:190px;width:1050px;border-radius:22px;overflow:hidden;
    box-shadow:0 50px 110px -30px rgba(40,28,120,.45),0 0 0 1px rgba(28,24,56,.08);background:#fff}
  .shot .bar{height:38px;background:#efedf8;display:flex;align-items:center;gap:9px;padding:0 18px}
  .shot .bar i{width:12px;height:12px;border-radius:50%;background:#d6d2e8}
  .shot img{display:block;width:100%}
  </style></head><body><div class="wrap"><div class="copy">
  <div class="brand"><img src="${icon}"><b>StudioPass</b></div>
  ${s.cover ? '' : `<span class="kicker">${s.kicker}</span>`}
  <h1>${s.title}</h1><p>${s.sub}</p></div></div>
  <div class="shot"><div class="bar"><i></i><i></i><i></i></div><img src="${img}"></div></body></html>`;
  const f = path.join(DIR, s.file + '.html');
  fs.writeFileSync(f, html);
  await go('file://' + f, 900);
  const r = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, `studiopass-${s.file}.png`), Buffer.from(r.data, 'base64'));
  console.log('slide', s.file);
}
ws.close(); chrome.kill();
