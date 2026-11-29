// Notizen mit Datum (heute ist der 30.9.2026) und eigene Reihenfolge bei Zählern, Träumen und Verträgen.
import { readFile } from 'node:fs/promises';
import { test, expect, seed, tab, TODAY, tool, closeTool } from './helpers.mjs';

const OLD = new Date('2026-03-05T10:00:00+01:00').getTime();
const note = (id, title, extra = {}) => ({ id, kind: 'note', title, body: '', html: '', tags: [], checklist: [], updatedAt: OLD, ...extra });
const card = (page, id) => page.locator(`#main .item[data-id="${id}"]`);
const due = (page, id) => card(page, id).locator('.due');
const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem('kladde.v1')).items);
const ids = page => page.locator('#main .item').evaluateAll(l => l.map(e => e.dataset.id).join(' '));
const order = page => expect.poll(() => ids(page));
// Nach dem Loslassen werden Klicks kurz ignoriert, damit sich keine Karte öffnet.
const settle = page => page.waitForTimeout(450);

async function openCard(page, id) {
  await card(page, id).locator('h3').click();
  await page.locator('#save').click({ trial: true });
}
async function importItems(page, items) {
  await tab(page, 'Einstellungen').click();
  await page.locator('#file').setInputFiles({ name: 's.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'kladde', items })) });
  await page.locator('.dlg .yes').click();
  await expect(page.locator('.toast')).toContainText('übernommen');
}

test.beforeEach(async ({ page }) => {
  // Frische Sicherung, damit die Erinnerung beim Öffnen nicht davorliegt.
  await page.addInitScript(t => localStorage.setItem('kladde.lastBackup', String(t)), TODAY.getTime());
});

test.describe('Notizen mit Datum', () => {
  test('Datum eintragen, ändern und entfernen, bleibt nach dem Neuladen', async ({ page }) => {
    await seed(page, [note('n1', 'Zahnarzt')]);
    await expect(due(page, 'n1')).toHaveCount(0);
    await openCard(page, 'n1');
    await tool(page, 'date');
    await expect(page.locator('#ndx')).toBeHidden();
    await expect(page.locator('#ical')).toHaveCount(0);
    await page.locator('#nd').fill('2026-10-01');
    await expect(page.locator('#ical')).toBeVisible();
    await closeTool(page);
    await expect(page.locator('#nsum')).toHaveText('Morgen');
    await page.locator('#save').click();
    await expect(due(page, 'n1')).toHaveText('Morgen');
    await page.reload();
    await expect(due(page, 'n1')).toHaveText('Morgen');

    await openCard(page, 'n1');
    await page.locator('#nsum [data-nb="date"]').click();
    await expect(page.locator('#nd')).toHaveValue('2026-10-01');
    await page.locator('#nd').fill('2027-01-15');
    await closeTool(page);
    await page.locator('#save').click();
    await expect(due(page, 'n1')).toHaveText('15. Januar 2027');

    await openCard(page, 'n1');
    await tool(page, 'date');
    await page.locator('#ndx').click();
    await expect(page.locator('#nd')).toHaveValue('');
    await expect(page.locator('#ical')).toHaveCount(0);
    await closeTool(page);
    await expect(page.locator('#nsum')).toBeHidden();
    await page.locator('#save').click();
    await expect(due(page, 'n1')).toHaveCount(0);
    expect((await stored(page)).n1.due).toBeUndefined();
  });

  test('Karte und „Heute und die nächsten Tage“ zeigen nur, was ansteht', async ({ page }) => {
    const d = { a: '2026-09-22', b: '2026-09-23', c: '2026-09-29', d: '2026-09-30', e: '2026-10-03', f: '2026-10-04' };
    await seed(page, [...Object.entries(d).map(([k, v]) => note('n' + k, 'Notiz ' + k, { due: v })), note('nx', 'Archiviert', { due: '2026-09-30', archived: true })]);
    await expect(page.locator('#top .today button')).toHaveText([/Notiz b\s*7 Tage überfällig/, /Notiz c\s*1 Tag überfällig/, /Notiz d\s*heute/, /Notiz e\s*in 3 Tagen/]);
    await expect(due(page, 'na')).toHaveText('Überfällig: 22. September');
    await expect(due(page, 'nd')).toHaveText('Heute');
    await expect(due(page, 'nd')).toHaveClass(/hot/);
    await expect(due(page, 'nf')).toHaveText('4. Oktober');
    await expect(due(page, 'nf')).not.toHaveClass(/hot/);
    // Antippen öffnet die Notiz, auch aus einem anderen Bereich.
    await tab(page, 'Verträge').click();
    await page.locator('#top .today button').filter({ hasText: 'Notiz d' }).click();
    await expect(page.locator('#nt')).toHaveValue('Notiz d');
  });

  test('Ist der Bereich Notizen aus, stehen sie nicht bei „Heute“', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('kladde.settings', JSON.stringify({ sections: { notes: false } })));
    await seed(page, [note('n1', 'Geheim', { due: '2026-09-30' })]);
    await expect(page.locator('#fab')).toBeVisible();
    await expect(page.locator('#top')).not.toContainText('Geheim');
  });

  test('Kalenderdatei: Termin mit Erinnerung, nur der Titel, nie der Text', async ({ page }) => {
    await seed(page, [note('n1', 'Alt', { body: 'Streng privat', html: '<div>Streng privat</div>', checklist: [{ id: 'p', text: 'Punkt privat', done: false }], due: '2026-10-15' })]);
    const file = async () => {
      const dl = page.waitForEvent('download');
      await page.locator('#ical').click();
      return readFile(await (await dl).path(), 'utf8');
    };
    await openCard(page, 'n1');
    await page.locator('#nt').fill('Prüfung; Teil 1');
    await tool(page, 'date');
    const t = await file();
    expect(t).toContain('SUMMARY:Prüfung\\; Teil 1\r\n');
    expect(t).toContain('DTSTART;VALUE=DATE:20261015\r\n');
    expect(t.match(/TRIGGER:.*/g).map(x => x.trim())).toEqual(['TRIGGER:-P1DT15H', 'TRIGGER:PT9H']);
    expect(t).not.toContain('privat');
    // Auch ohne Titel kommt nicht die erste Zeile in den Kalender.
    await closeTool(page);
    await page.locator('#nt').fill('');
    await tool(page, 'date');
    const t2 = await file();
    expect(t2).toContain('SUMMARY:Notiz\r\n');
    expect(t2).not.toContain('privat');
    // Vergangenes lässt sich nicht eintragen.
    await page.locator('#nd').fill('2026-09-29');
    await expect(page.locator('#ical')).toHaveCount(0);
  });

  test('Kopien und Vorlagen übernehmen das Datum nicht', async ({ page }) => {
    await seed(page, [note('n1', 'Reise', { due: '2026-10-15' })]);
    await openCard(page, 'n1');
    await tool(page, 'more');
    await page.locator('#ntpl').click();
    await page.locator('.dlg .yes').click();
    await expect(page.locator('.dlg')).toHaveCount(0);
    await tool(page, 'more');
    await page.locator('#ncopy').click();
    await expect(page.locator('#nt')).toHaveValue('Reise (Kopie)');
    await tool(page, 'date');
    await expect(page.locator('#nd')).toHaveValue('');
    const all = Object.values(await stored(page));
    expect(all).toHaveLength(3);
    expect(all.filter(i => i.due).map(i => i.id)).toEqual(['n1']);
  });

  test('Sicherung: Datum kommt mit, Ungültiges und Schadcode schaden nicht', async ({ page }) => {
    await seed(page, []);
    const bad = ['2026-02-30', '2026-13-01', '0001-01-01', '"><img src=x onerror=window.__x=1>', 20261001, { a: 1 }, null, ['2026-10-01']];
    await importItems(page, [note('ok', 'Gut', { due: '2026-10-01' }), ...bad.map((v, i) => note('b' + i, 'Kaputt ' + i, { due: v }))]);
    await tab(page, 'Notizen').click();
    await expect(page.locator('#main .item')).toHaveCount(9);
    await expect(page.locator('#main .due')).toHaveCount(1);
    await expect(due(page, 'ok')).toHaveText('Morgen');
    await expect(page.locator('#top .today button')).toHaveCount(1);
    await openCard(page, 'b3');
    await tool(page, 'date');
    await expect(page.locator('#nd')).toHaveValue('');
    await expect(page.locator('#ical')).toHaveCount(0);
    expect(await page.evaluate(() => window.__x)).toBeUndefined();
  });
});

/* ---------- Eigene Reihenfolge ---------- */
const counter = (id, title, date, mode, extra = {}) => ({ id, kind: 'counter', title, date, mode, note: '', updatedAt: OLD, ...extra });
const dream = (id, date) => ({ id, kind: 'dream', title: 'Traum ' + id, text: 'Text', date, symbols: [], updatedAt: OLD });
const contract = (id, title, extra = {}) => ({ id, kind: 'contract', title, cost: 10, interval: 'month', start: '2020-01-01', minTerm: 0, renewal: 'monthly', noticeN: 1, noticeU: 'months', updatedAt: OLD, ...extra });

const AREAS = [
  { sec: 'counters', name: 'Zähler', auto: 'c1 c2 c3 c4', items: [counter('c4', 'Neu', '2026-09-01', 'since'), counter('c3', 'Alt', '2020-01-01', 'since'), counter('c2', 'Später', '2027-03-01', 'until'), counter('c1', 'Bald', '2026-11-01', 'until')] },
  { sec: 'dreams', name: 'Träume', auto: 'd1 d2 d3 d4', items: [dream('d4', '2026-07-01'), dream('d3', '2026-08-10'), dream('d2', '2026-09-10'), dream('d1', '2026-09-20')] },
  { sec: 'contracts', name: 'Verträge', auto: 'k1 k2 k3 k4', items: [contract('k4', 'Delta'), contract('k3', 'Charlie'), contract('k2', 'Bravo'), contract('k1', 'Alpha')] },
];

async function setSort(page, mode) {
  await page.locator('#sortb').click();
  await page.locator(`.dlg [data-sort="${mode}"]`).click();
  await expect(page.locator('.dlg')).toHaveCount(0);
}
async function hold(page, id) {
  await card(page, id).evaluate(e => e.scrollIntoView({ block: 'center' }));
  const b = await card(page, id).boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(600);
  await expect(page.locator('#selbar')).toBeVisible();
}
async function over(page, id, where) {
  const b = await card(page, id).boundingBox(), p = where === 'after' ? 0.85 : 0.15;
  const list = await page.evaluate(() => document.documentElement.dataset.view === 'list');
  await page.mouse.move(b.x + b.width * (list ? 0.5 : p), b.y + b.height * (list ? p : 0.5), { steps: 8 });
}

for (const a of AREAS) {
  test.describe(`${a.name} frei sortieren`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width: 412, height: 1100 });
      await seed(page, [{ id: 'f1', kind: 'folder', sec: a.sec, name: 'Ablage' }, ...a.items]);
      await tab(page, a.name).click();
    });

    test('Umschalten behält die Anordnung, Ziehen, Rückgängig, Neuladen und zurück', async ({ page }) => {
      const start = (await ids(page));
      expect(start.split(' ').sort().join(' ')).toBe(a.auto);
      await expect(page.locator('#sortb')).toHaveText('Automatisch');
      await expect(page.locator('#main .group').first()).toBeVisible();
      const extra = await page.locator('#main .stats, #main .sumcard').count();
      expect(extra).toBe(a.sec === 'counters' ? 0 : 1);

      await setSort(page, 'manual');
      await order(page).toBe(start);
      await expect(page.locator('#main .group')).toHaveCount(0);
      // Ohne Monatsüberschriften steht der Monat auf der Karte.
      if (a.sec === 'dreams') await expect(card(page, 'd3').locator('.dday')).toHaveText(/^\s*10\s*Mo\s*Aug\.? 2026$/);
      await expect(page.locator('#main .list.man')).toHaveCount(1);
      await expect(page.locator('#main .stats, #main .sumcard')).toHaveCount(extra);

      const s = start.split(' ');
      await hold(page, s[3]);
      await over(page, s[0], 'before');
      await expect(page.locator('#ghost')).toHaveText('Hierhin');
      await page.mouse.up();
      await order(page).toBe([s[3], s[0], s[1], s[2]].join(' '));
      expect((await stored(page))[s[3]].updatedAt).toBe(OLD);
      await page.locator('.toast button').click();
      await order(page).toBe(start);
      await settle(page);

      await hold(page, s[0]);
      await over(page, s[2], 'after');
      await page.mouse.up();
      const moved = [s[1], s[2], s[0], s[3]].join(' ');
      await order(page).toBe(moved);
      await settle(page);
      await page.reload();
      await tab(page, a.name).click();
      await order(page).toBe(moved);
      // Andere Bereiche behalten ihre eigene Einstellung.
      await tab(page, 'Notizen').click();
      await expect(page.locator('#sortb')).toHaveText('Zuletzt geändert');
      await tab(page, a.name).click();
      await setSort(page, 'auto');
      await order(page).toBe(start);
      await setSort(page, 'manual');
      await order(page).toBe(moved);
    });

    test('Liste, Ordner, Archiv und Suche', async ({ page }) => {
      await page.locator('#vt').click();
      const s = (await ids(page)).split(' ');
      // Automatisch: Ziehen sortiert nichts um.
      await hold(page, s[3]);
      await over(page, s[0], 'before');
      await expect(page.locator('.insa, .insb')).toHaveCount(0);
      await page.mouse.up();
      await order(page).toBe(s.join(' '));
      await settle(page);
      await page.locator('[data-sa="x"]').click();

      await setSort(page, 'manual');
      await hold(page, s[0]);
      await over(page, s[1], 'after');
      await expect(card(page, s[1])).toHaveClass(/\binsa\b/);
      await page.mouse.up();
      await order(page).toBe([s[1], s[0], s[2], s[3]].join(' '));
      await settle(page);

      await hold(page, s[2]);
      const b = await page.locator('#folders [data-folder="f1"]').boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
      await expect(page.locator('#ghost')).toHaveText('In „Ablage“');
      await page.mouse.up();
      await expect.poll(async () => (await stored(page))[s[2]].folderId).toBe('f1');
      await order(page).toBe([s[1], s[0], s[2], s[3]].join(' '));
      await settle(page);

      // Beim Suchen wird nicht umsortiert.
      await page.locator('#q').fill('e');
      await expect(page.locator('#sub')).toContainText('Treffer');
      await expect(page.locator('#main .item').first()).toBeVisible();
      const found = (await ids(page)).split(' ');
      if (found.length > 1) {
        await hold(page, found[1]);
        await over(page, found[0], 'before');
        await expect(page.locator('.insa, .insb')).toHaveCount(0);
        await page.mouse.up();
        expect((await ids(page)).split(' ')).toEqual(found);
      }
    });
  });
}

test('Angepinnte Zähler bleiben oben, neue Zähler kommen darunter nach oben', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 1100 });
  await seed(page, AREAS[0].items.map(i => (i.id === 'c3' || i.id === 'c4' ? { ...i, pinned: true } : i)));
  await tab(page, 'Zähler').click();
  await page.locator('#sortb').click();
  await expect(page.locator('.dlg')).toContainText('Angepinnte Zähler stehen immer oben.');
  await page.locator('.dlg [data-sort="manual"]').click();
  await order(page).toBe('c4 c3 c1 c2');
  await hold(page, 'c3');
  await over(page, 'c4', 'before');
  await page.mouse.up();
  await order(page).toBe('c3 c4 c1 c2');
  await settle(page);
  await hold(page, 'c2');
  await over(page, 'c3', 'before');
  await expect(page.locator('#ghost')).toHaveText('Angepinnte bleiben oben');
  await page.mouse.up();
  await order(page).toBe('c3 c4 c1 c2');
  await settle(page);
  await page.locator('[data-sa="x"]').click();
  await page.locator('#fab').click();
  await page.locator('#ct').fill('Ganz neu');
  await page.locator('#save').click();
  await expect(page.locator('#main .item').nth(2)).toContainText('Ganz neu');
});

test('Träume und Verträge: ein fremdes „angepinnt“ stört das Sortieren nicht', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 1100 });
  await seed(page, AREAS[2].items.map(i => (i.id === 'k3' ? { ...i, pinned: true } : i)));
  await tab(page, 'Verträge').click();
  await setSort(page, 'manual');
  await order(page).toBe('k1 k2 k3 k4');
  await hold(page, 'k4');
  await over(page, 'k3', 'before');
  await page.mouse.up();
  await order(page).toBe('k1 k2 k4 k3');
});

test('Sicherung: die zuletzt sortierte Reihenfolge gilt auch bei Verträgen', async ({ page }) => {
  await seed(page, AREAS[2].items.map(i => ({ ...i, pos: +i.id[1], posAt: 1000 })));
  await tab(page, 'Verträge').click();
  await setSort(page, 'manual');
  await order(page).toBe('k1 k2 k3 k4');
  await importItems(page, [
    contract('k1', 'Alt', { updatedAt: 1, pos: 9, posAt: 2000 }),
    contract('k2', 'Alt', { updatedAt: 1, pos: 99, posAt: 500 }),
    contract('k5', 'Kaputt', { pos: 'quatsch', posAt: 3000 }),
  ]);
  await tab(page, 'Verträge').click();
  await order(page).toBe('k5 k2 k3 k4 k1');
  expect((await stored(page)).k1.title).toBe('Alpha');
});

test('Unbrauchbare Einstellung zum Sortieren schadet nicht', async ({ page }) => {
  await page.addInitScript(() => { if (!localStorage.getItem('kladde.settings')) localStorage.setItem('kladde.settings', JSON.stringify({ sorts: 'quatsch', noteSort: 7 })); });
  await seed(page, AREAS[1].items);
  await expect(page.locator('#sortb')).toHaveText('Zuletzt geändert');
  await tab(page, 'Träume').click();
  await expect(page.locator('#sortb')).toHaveText('Automatisch');
  await setSort(page, 'manual');
  await expect(page.locator('#main .list.man')).toHaveCount(1);
  await page.reload();
  await tab(page, 'Träume').click();
  await expect(page.locator('#main .list.man')).toHaveCount(1);
});

for (const a of AREAS) {
  test(`${a.name}: mit dem Finger sortieren`, async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 1100 });
    await seed(page, a.items);
    await tab(page, a.name).click();
    await setSort(page, 'manual');
    const s = (await ids(page)).split(' ');
    const cdp = await page.context().newCDPSession(page);
    const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    const from = await card(page, s[3]).boundingBox(), to = await card(page, s[0]).boundingBox();
    const x0 = from.x + from.width / 2, y0 = from.y + from.height / 2, x1 = to.x + to.width * 0.15, y1 = to.y + to.height / 2;
    await send('touchStart', [{ x: x0, y: y0 }]);
    await expect(page.locator('#selbar')).toBeVisible();
    await page.waitForTimeout(150);
    for (let i = 1; i <= 12; i++) { await send('touchMove', [{ x: x0 + (x1 - x0) * i / 12, y: y0 + (y1 - y0) * i / 12 }]); await page.waitForTimeout(16); }
    await expect(card(page, s[0])).toHaveClass(/\binsb\b/);
    await send('touchEnd', []);
    await order(page).toBe([s[3], s[0], s[1], s[2]].join(' '));
  });
}
