// Takes the screenshots for the user guide in README.md (docs/images/), with the example logs.
// Needs the dev server running (npm run dev) and Chrome or Edge installed.
// Usage: npx tsx scripts/screenshots.ts [base-url] [--only=landing,warlock,...]   (default http://localhost:5173, all)
// The groups: landing, warlock, warrior, peers, hunter, healer, tank, raid.
// CHROME=<path> picks the browser.
import fs from 'node:fs';
import path from 'node:path';

import puppeteer, { type ElementHandle } from 'puppeteer-core';

const BASE = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'http://localhost:5173';
const ONLY = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
const OUT = path.resolve('docs/images');
const BROWSERS = [
  process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter((p): p is string => !!p);

// The guild's example kills (public logs).
// WoW Forever, Hyjal Summit, 10 December 2026.
const WARLOCK = 'r=3HBhDn19wpJMdrc6&f=1&s=32'; // Dotty Mcnutty, Affliction, Bandalar (the top 10 bring an Infernal)
const WARRIOR = 'r=3HBhDn19wpJMdrc6&f=1&s=1'; // Prime Prime, Fury, Bandalar
const RAID = 'r=3HBhDn19wpJMdrc6';
const HEALER = 'r=3HBhDn19wpJMdrc6&f=1&s=11'; // Sancta Lux, Holy Paladin, Bandalar (an even healing split: no hint about anyone holding back)
const TANK = 'r=3HBhDn19wpJMdrc6&f=21&s=17'; // Dark Fade, Protection Warrior, Ancient of Decay (main tank)
const BEAR = 'r=3HBhDn19wpJMdrc6&f=37&s=3'; // Bigbad Justen, bear, Gharalis the Abyssal (main tank: the opener is judged)
const HUNTER = 'r=3HBhDn19wpJMdrc6&f=37&s=18'; // Smed Forever, Marksmanship, Gharalis the Abyssal

fs.mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: BROWSERS.find((p) => fs.existsSync(p)),
  headless: true,
  defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);

const log = (msg: string) => console.log(`[${new Date().toLocaleTimeString()}] ${msg}`);

async function open(query: string) {
  await page.goto(`${BASE}/${query ? `?${query}` : ''}`, { waitUntil: 'networkidle2' });
}

/** Waits until the analysis is shown and its sims are done. */
async function waitForSims() {
  await page.waitForSelector('.kpis', { timeout: 300_000 });
  await page.waitForFunction(() => !document.querySelector('.tabs .dot') && !document.body.innerText.includes('Simming…'), {
    timeout: 600_000,
    polling: 1000,
  });
}

async function tab(name: string) {
  await page.evaluate((n) => {
    [...document.querySelectorAll<HTMLButtonElement>('.tabs button')].find((b) => b.textContent?.startsWith(n))?.click();
  }, name);
  await new Promise((r) => setTimeout(r, 600));
}

/** Screenshot of the panel whose heading starts with `heading`. */
async function panel(file: string, heading: string) {
  const el = await page.evaluateHandle((h) => {
    const head = [...document.querySelectorAll('h2')].find((x) => x.textContent?.trim().startsWith(h));
    return head?.closest('section, details') ?? null;
  }, heading);
  const handle = el.asElement() as ElementHandle<Element> | null;
  if (!handle) throw new Error(`No panel "${heading}"`);
  // The sticky top bar would cover the top of panels taller than the window.
  await page.addStyleTag({ content: 'header.top { visibility: hidden !important; }' }).then((tag) => tag.evaluate((t) => t.setAttribute('data-shot', '1')));
  await handle.scrollIntoView();
  await handle.screenshot({ path: path.join(OUT, file) });
  await page.evaluate(() => document.querySelectorAll('style[data-shot]').forEach((t) => t.remove()));
  log(file);
}

/** Screenshot of the visible window (optionally a taller one). */
async function view(file: string, height = 900) {
  await page.setViewport({ width: 1440, height, deviceScaleFactor: 1 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(OUT, file) });
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  log(file);
}

async function click(text: string, selector = 'button') {
  await page.evaluate(
    (t, s) => [...document.querySelectorAll<HTMLElement>(s)].find((b) => b.textContent?.includes(t))?.click(),
    text,
    selector,
  );
  await new Promise((r) => setTimeout(r, 600));
}

const shots: Record<string, () => Promise<void>> = {
  async landing() {
    log('Landing page');
    await open('');
    await view('01-landing.png', 820);
  },
  async warlock() {
    log('Warlock kill vs top 10 (waits for the sims)');
    await open(WARLOCK);
    await waitForSims();
    await view('02-overview.png', 1250);
    // A log that couldn't be fetched right now is about this run, not something to show in the docs.
    await page.evaluate(() => document.querySelectorAll('li').forEach((li) => li.textContent?.startsWith('Skipped rank') && li.remove()));
    await panel('03-findings.png', 'What to look at');

    await tab('Rotation');
    await panel('04-gaps.png', 'Gaps between casts');
    await panel('05-casts.png', 'Casts per minute');

    await tab('Sim');
    await panel('06-luck.png', 'Was it luck?');
    await click('What changed', 'summary');
    await panel('07-whatif.png', 'What would change your DPS?');
    await panel('08-difference.png', 'Where the DPS difference');
    await click('Play by ability', 'summary');
    await panel('34-play-ability.png', 'Play by ability');
    await click('Execution');
    await panel('09-execution.png', 'Where the DPS difference');

    await tab('Gear');
    await panel('10-hit.png', 'Hit chance');
    await panel('11-gear.png', 'Gear vs');

    await tab('Players');
    await panel('12-players.png', 'Compared players');
  },
  async warrior() {
    log('Warrior kill: cooldowns and consumables');
    await open(`${WARRIOR}&tab=Cooldowns`);
    await waitForSims();
    await panel('13-cooldowns.png', 'Cooldown timing');
    await tab('Consumes');
    await click('every player');
    await panel('14-consumables.png', 'Consumables');
  },
  async peers() {
    log('Same gear, a step ahead');
    await open(`${WARRIOR}&vs=peers`);
    await waitForSims();
    await view('15-peers.png', 700);
  },
  async hunter() {
    log('Hunter: pet in the header and in luck');
    await open(HUNTER);
    await waitForSims();
    await view('32-hunter.png', 640);
    await tab('Sim');
    await panel('33-hunter-luck.png', 'Was it luck?');
  },
  async healer() {
    log('Healer: Holy Paladin on Bandalar');
    await open(HEALER);
    await page.waitForSelector('.kpis', { timeout: 300_000 });
    // The healer score with its four weeks: find the kills and score them.
    await page.waitForFunction(() => !document.body.innerText.includes('Finding your kills') && !document.body.innerText.includes('Looking up your ranked kills'), { timeout: 120_000 });
    await click('more kill');
    await page.waitForFunction(() => !/Fetching kill|Score \d+ more kill/.test(document.body.innerText), { timeout: 300_000 });
    await view('21-healer.png', 1150);
    await tab('Mana');
    await panel('22-healer-mana.png', 'Mana over the kill');
    await tab('Overheal');
    await panel('23-healer-overheal.png', 'Overheal by cause');
    await tab('Deaths');
    await panel('24-healer-deaths.png', 'Deaths');
  },
  async tank() {
    log('Tank: Protection Warrior on Ancient of Decay');
    await open(TANK);
    await page.waitForSelector('.kpis', { timeout: 300_000 });
    await view('26-tank.png', 1400);
    await tab('Swings');
    await panel('27-tank-swings.png', 'How the boss');
    await tab('Threat');
    await panel('28-tank-threat.png', 'Threat');
    await tab('Sim');
    await page.waitForSelector('.setup-notes', { timeout: 600_000 });
    await panel('31-tank-sim.png', 'Threat next to what your gear can do');
    await open(`${BEAR}&tab=Threat`);
    await page.waitForFunction(() => [...document.querySelectorAll('h2')].some((h) => h.textContent === 'Your opener'), { timeout: 300_000 });
    await panel('30-tank-opener.png', 'Your opener');
  },
  async raid() {
    log('Raid, progress and guild overviews');
    await open(`${RAID}&s=1`);
    await page.waitForSelector('h2', { timeout: 300_000 });
    await page.waitForFunction(() => document.body.innerText.includes('Boss kills'), { timeout: 300_000 });
    await view('16-raid.png', 1500);
    await open(`${RAID}&s=1&p=1`);
    await page.waitForFunction(() => document.body.innerText.includes('Every boss'), { timeout: 300_000 });
    await view('17-progress.png', 1000);
    await open(RAID);
    await page.waitForFunction(() => document.body.innerText.includes('Everyone, every boss'), { timeout: 300_000 });
    await view('18-guild.png', 1000);
    // Debuffs and gear check sit side by side; shoot the row they share.
    await row('19-debuffs-gear.png', 'Debuffs on the boss');
    await click('Show healers');
    await page.waitForFunction(() => document.body.innerText.includes('Overheal by choice'), { timeout: 300_000 });
    // Without the hints about who may have held back: public docs don't name anyone for that.
    await page.evaluate(() => {
      const panel = [...document.querySelectorAll('h2')].find((h) => h.textContent === 'Healers')?.closest('.panel');
      panel?.querySelectorAll('.banner.warn').forEach((b) => b.remove());
      panel?.querySelectorAll('.cell-bad').forEach((c) => c.classList.remove('cell-bad'));
      panel?.querySelectorAll('th.tone-bad').forEach((h) => (h.classList.remove('tone-bad'), h.childNodes.forEach((n) => n.nodeType === 3 && n.textContent === ' !' && (n.textContent = ''))));
    });
    await panel('25-healers.png', 'Healers');
    await click('Show tanks');
    await page.waitForFunction(() => document.body.innerText.includes('Holy Shield / Shield Block'), { timeout: 300_000 });
    await panel('29-tanks.png', 'Tanks');
  },
};

/** Screenshot of the grid row holding the panel whose heading starts with `heading`. */
async function row(file: string, heading: string) {
  const el = await page.evaluateHandle((h) => {
    const head = [...document.querySelectorAll('h2')].find((x) => x.textContent?.trim().startsWith(h));
    return head?.closest('.grid-2') ?? null;
  }, heading);
  const handle = el.asElement() as ElementHandle<Element> | null;
  if (!handle) throw new Error(`No row with "${heading}"`);
  await page.addStyleTag({ content: 'header.top { visibility: hidden !important; }' }).then((tag) => tag.evaluate((t) => t.setAttribute('data-shot', '1')));
  await handle.scrollIntoView();
  await handle.screenshot({ path: path.join(OUT, file) });
  await page.evaluate(() => document.querySelectorAll('style[data-shot]').forEach((t) => t.remove()));
  log(file);
}

try {
  for (const [name, take] of Object.entries(shots)) {
    if (ONLY && !ONLY.includes(name)) continue;
    // One group that fails doesn't keep the others from being taken.
    await take().catch((err) => {
      log(`${name} FAILED: ${(err as Error).message}`);
      process.exitCode = 1;
    });
  }
} finally {
  await browser.close();
}
