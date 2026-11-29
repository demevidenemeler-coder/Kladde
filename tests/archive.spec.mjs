// Archiv und Suche (Treffer markieren, mehrere Wörter, „Suche eingrenzen“).
import { test, expect, seed, tab, TODAY, tool, closeTool, group, openTrash } from './helpers.mjs';

const OLD = new Date('2026-03-05T10:00:00+01:00').getTime();
const note = (id, title, extra = {}) => ({ id, kind: 'note', title, body: '', html: '', tags: [], checklist: [], updatedAt: OLD, ...extra });
const folder = (id, name, sec = 'notes') => ({ id, kind: 'folder', sec, name });
const card = (page, id) => page.locator(`#main .item[data-id="${id}"]`);
const arch = page => page.locator('#folders [data-arch]');
const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem('kladde.v1')).items);
const shown = page => expect.poll(() => page.locator('#main .item').evaluateAll(l => l.map(e => e.dataset.id).sort().join(' ')));
const steps = page => expect.poll(() => page.evaluate(() => (history.state && history.state.kladde) || 0));

async function hold(page, id) {
  const b = await card(page, id).boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await expect(page.locator('#selbar')).toBeVisible();
  await page.mouse.up();
}
async function filter(page, fn) {
  await page.locator('#sfb').click();
  await fn(page.locator('.dlg'));
  await page.locator('.dlg .yes').click();
  await expect(page.locator('.dlg')).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  // Frische Sicherung, damit die Erinnerung beim Öffnen nicht davorliegt.
  await page.addInitScript(t => localStorage.setItem('kladde.lastBackup', String(t)), TODAY.getTime());
});

test.describe('Archiv', () => {
  test('Archivieren, rückgängig, zurückholen: Datum, Ordner und Pin bleiben', async ({ page }) => {
    await seed(page, [folder('f1', 'Arbeit'), note('n1', 'Eins', { folderId: 'f1', pinned: true }), note('n2', 'Zwei')]);
    await expect(arch(page)).toHaveCount(0);
    await hold(page, 'n1');
    await expect(page.locator('#selbar [data-sa="arch"]')).toHaveText('Archiv');
    await page.locator('#selbar [data-sa="arch"]').click();
    await expect(page.locator('.toast')).toContainText('1 Eintrag archiviert');
    await shown(page).toBe('n2');
    await expect(page.locator('#sub')).toHaveText('1 Notiz');
    await expect(page.locator('[data-folder="f1"] small')).toHaveText('0');
    await page.locator('.toast').getByText('Rückgängig').click();
    await shown(page).toBe('n1 n2');

    await hold(page, 'n1');
    await page.locator('#selbar [data-sa="arch"]').click();
    expect((await stored(page)).n1).toMatchObject({ archived: true, updatedAt: OLD, folderId: 'f1', pinned: true });
    await page.reload();
    await arch(page).click();
    await shown(page).toBe('n1');
    await expect(page.locator('#sub')).toHaveText('1 im Archiv');
    await expect(page.locator('#fab')).toBeHidden();
    await hold(page, 'n1');
    await expect(page.locator('#selbar [data-sa="arch"]')).toHaveText('Holen');
    await page.locator('#selbar [data-sa="arch"]').click();
    // Das Archiv ist leer, also geht es zurück zu den Notizen.
    await shown(page).toBe('n1 n2');
    await expect(arch(page)).toHaveCount(0);
    await expect(page.locator('#fab')).toBeVisible();
    expect((await stored(page)).n1).toMatchObject({ updatedAt: OLD, folderId: 'f1', pinned: true });
    expect((await stored(page)).n1.archived).toBeUndefined();
  });

  test('Aus der geöffneten Notiz: Änderungen werden gespeichert, nichts geht verloren', async ({ page }) => {
    await seed(page, [note('n1', 'Eins'), note('n2', 'Zwei')]);
    await card(page, 'n1').click();
    await page.locator('#nt').fill('Eins neu');
    await tool(page, 'more');
    await page.locator('#earch').click();
    await expect(page.locator('#editor')).not.toHaveClass(/\bopen\b/);
    await shown(page).toBe('n2');
    expect((await stored(page)).n1).toMatchObject({ title: 'Eins neu', archived: true });
    await arch(page).click();
    await card(page, 'n1').click();
    await expect(page.locator('#estat')).toHaveText('Im Archiv');
    await page.locator('#nt').fill('Noch neuer');
    await page.locator('#save').click();
    await shown(page).toBe('n1');
    expect((await stored(page)).n1).toMatchObject({ title: 'Noch neuer', archived: true });
    await card(page, 'n1').click();
    await tool(page, 'more');
    await page.locator('#earch').click();
    await shown(page).toBe('n1 n2');
    await steps(page).toBe(0);
    await page.locator('#fab').click();
    await tool(page, 'more');
    await expect(page.locator('#ncopy')).toBeVisible();
    await expect(page.locator('#earch')).toHaveCount(0);
    await closeTool(page);
  });

  test('Zurück-Taste und Bereichswechsel verlassen das Archiv', async ({ page }) => {
    await seed(page, [note('n1', 'Eins', { archived: true }), note('n2', 'Zwei')]);
    await arch(page).click();
    await steps(page).toBe(1);
    await page.evaluate(() => history.back());
    await shown(page).toBe('n2');
    await steps(page).toBe(0);
    await arch(page).click();
    await tab(page, 'Zähler').click();
    await tab(page, 'Notizen').click();
    await shown(page).toBe('n2');
    await arch(page).click();
    await page.locator('#folders [data-folder=""]').click();
    await shown(page).toBe('n2');
  });

  test('Sind alle archiviert, steht ein Hinweis da', async ({ page }) => {
    await seed(page, [note('n1', 'Eins', { archived: true })]);
    await expect(page.locator('#main')).toContainText('Alles ist im Archiv');
    await arch(page).click();
    await shown(page).toBe('n1');
  });

  test('Zähler und Verträge im Archiv zählen nicht mit, die Sicherung enthält sie', async ({ page }) => {
    const c = (id, title, extra = {}) => ({ id, kind: 'contract', title, cost: 10, interval: 'month', start: '2020-01-01', minTerm: 0, renewal: 'monthly', noticeN: 1, noticeU: 'months', ...extra });
    await seed(page, [
      c('k1', 'Handy'), c('k2', 'Altes Abo', { cost: 500, archived: true }),
      { id: 'c1', kind: 'counter', title: 'Heute wichtig', date: '2026-09-30', mode: 'until', archived: true },
    ]);
    await expect(page.locator('.today')).toHaveCount(0);
    await tab(page, 'Verträge').click();
    await expect(page.locator('.sumcard')).toContainText('10,00');
    await expect(page.locator('.sumcard')).not.toContainText('510');
    await arch(page).click();
    await shown(page).toBe('k2');
    await expect(page.locator('.sumcard')).toHaveCount(0);
    await tab(page, 'Einstellungen').click();
    await expect(page.locator('.stat', { hasText: 'Verträge' }).first()).toContainText('2');
    const dl = page.waitForEvent('download');
    await group(page, 'backup');
    await page.locator('#bsave').click();
    const fs = await import('node:fs/promises');
    const file = JSON.parse(await fs.readFile(await (await dl).path(), 'utf8'));
    expect(file.items.find(i => i.id === 'k2').archived).toBe(true);
  });

  test('Im Archiv gelöscht und wiederhergestellt: bleibt im Archiv', async ({ page }) => {
    await seed(page, [note('n1', 'Eins', { archived: true }), note('n2', 'Zwei')]);
    await arch(page).click();
    await hold(page, 'n1');
    await page.locator('#selbar .del').click();
    await shown(page).toBe('n2');
    await openTrash(page);
    await page.locator('[data-restore="n1"]').click();
    await page.locator('#folders [data-folder=""]').click();
    await shown(page).toBe('n2');
    await arch(page).click();
    await shown(page).toBe('n1');
  });

  test('Sicherung laden: Es gilt, was zuletzt archiviert oder zurückgeholt wurde', async ({ page }) => {
    await seed(page, [
      note('n1', 'A', { updatedAt: 9000, archived: true, archAt: 1000 }),
      note('n2', 'B', { updatedAt: 9000, archived: true, archAt: 5000 }),
      note('n3', 'C', { updatedAt: 1000, archived: true, archAt: 5000 }),
    ]);
    await tab(page, 'Einstellungen').click();
    const items = [note('n1', 'alt', { updatedAt: 8000, archAt: 2000 }), note('n2', 'alt', { updatedAt: 8000, archAt: 4000 }), note('n3', 'C neu', { updatedAt: 2000 })];
    await page.locator('#file').setInputFiles({ name: 's.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'kladde', items })) });
    await page.locator('.dlg .yes').click();
    await expect(page.locator('.toast')).toContainText('übernommen');
    const s = await stored(page);
    expect(s.n1.archived).toBeUndefined();
    expect(s.n1.title).toBe('A');
    expect(s.n2.archived).toBe(true);
    expect(s.n3).toMatchObject({ title: 'C neu', archived: true });
  });

  test('Im Archiv lässt sich nichts ziehen', async ({ page }) => {
    await seed(page, [folder('f1', 'Arbeit'), note('n1', 'Eins', { archived: true }), note('n2', 'Zwei', { archived: true }), note('n3', 'Drei')]);
    await arch(page).click();
    const b = await card(page, 'n1').boundingBox();
    await page.mouse.move(b.x + 40, b.y + b.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(600);
    await page.mouse.move(b.x + 60, b.y - 60, { steps: 6 });
    await expect(page.locator('#ghost')).toHaveCount(0);
    await page.mouse.up();
    await expect(page.locator('#selbar')).toBeVisible();
  });
});

test.describe('Suche', () => {
  test('Treffer werden markiert, mehrere Wörter in beliebiger Reihenfolge, auch im Archiv', async ({ page }) => {
    await seed(page, [
      note('n1', 'Kuchen backen', { body: 'Mit Äpfeln und Zimt' }),
      note('n2', 'Kuchen kaufen', { body: 'Beim Bäcker' }),
      note('n3', 'Alter Kuchen', { body: 'Zimt', archived: true }),
      { id: 'd1', kind: 'dream', title: 'Zimt und Kuchen', date: '2026-09-01', text: '', symbols: [], archived: true },
    ]);
    await page.locator('#q').fill('zimt  KUCHEN');
    await shown(page).toBe('n1 n3');
    await expect(page.locator('#sub')).toHaveText('3 Treffer insgesamt');
    await expect(card(page, 'n1').locator('mark')).toHaveText(['Kuchen', 'Zimt']);
    await expect(card(page, 'n3').locator('.ftag')).toHaveText('Archiv');
    await expect(card(page, 'n1').locator('.ftag')).toHaveCount(0);
    await expect(page.locator('.xhit .xk')).toHaveText('Traum · Archiv');
    await expect(page.locator('.xhit mark')).toHaveText(['Zimt', 'Kuchen']);
    await page.locator('#q').fill('äpfeln');
    await shown(page).toBe('n1');
    await page.locator('#q').fill('');
    await expect(page.locator('mark')).toHaveCount(0);
    await shown(page).toBe('n1 n2');
  });

  test('Vorschau und Checkliste zeigen die Stelle mit dem Treffer', async ({ page }) => {
    await seed(page, [
      note('n1', 'Lang', { body: 'Wort '.repeat(80) + 'Nadel am Ende' }),
      note('n2', 'Liste', { checklist: Array.from({ length: 9 }, (_, i) => ({ id: 'p' + i, text: i === 8 ? 'Nadel kaufen' : 'Punkt ' + i, done: i === 8 })) }),
    ]);
    await page.locator('#q').fill('nadel');
    await expect(card(page, 'n1').locator('.preview mark')).toHaveText('Nadel');
    await expect(card(page, 'n2').locator('.cli').first()).toContainText('Nadel kaufen');
    // Abhaken trifft trotzdem den richtigen Punkt
    await card(page, 'n2').locator('[data-check]').first().click();
    expect((await stored(page)).n2.checklist[8].done).toBe(false);
  });

  test('Sonderzeichen und Schadcode im Suchtext richten nichts an', async ({ page }) => {
    const evil = '<img src=x onerror="window.__pwned=1">';
    await seed(page, [note('n1', 'a.b*c (x) [y] \\d $& ' + evil), note('n2', 'axbxc')]);
    for (const t of ['.', '*', '(', '[y', '\\d', '$&', '(x) a.b*c', '<img', evil]) {
      await page.locator('#q').fill(t);
      await shown(page).toBe('n1');
      await expect(card(page, 'n1').locator('mark').first()).toBeVisible();
    }
    await expect(card(page, 'n1').locator('h3')).toHaveText('a.b*c (x) [y] \\d $& ' + evil);
    await expect(page.locator('#main img')).toHaveCount(0);
    expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
  });
});

test.describe('Suche eingrenzen', () => {
  const day = d => new Date(d + 'T12:00:00+02:00').getTime();
  const DATA = [
    folder('f1', 'Arbeit'), folder('f2', 'Sport', 'counters'),
    note('n1', 'Rot neu', { color: 'red', updatedAt: day('2026-09-29'), folderId: 'f1' }),
    note('n2', 'Rot alt', { color: 'red', updatedAt: day('2026-05-10') }),
    note('n3', 'Blau archiviert', { color: 'blue', updatedAt: day('2026-09-28'), archived: true }),
    { id: 'c1', kind: 'counter', title: 'Laufen', date: '2026-01-01', mode: 'since', color: 'red', updatedAt: day('2025-12-31'), folderId: 'f2' },
    { id: 'd1', kind: 'dream', title: 'Albtraum', date: '2026-05-11', mood: 'bad', text: '', symbols: [], updatedAt: day('2026-09-29') },
  ];

  test('Nach Farbe ohne Suchwort, in allen Bereichen, Filter einzeln entfernen', async ({ page }) => {
    await seed(page, DATA);
    await filter(page, d => d.locator('[data-col="red"]').click());
    await shown(page).toBe('n1 n2');
    await expect(page.locator('.xhit')).toHaveCount(2);
    await expect(page.locator('#sub')).toHaveText('4 Treffer insgesamt');
    await expect(page.locator('#sfb')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#folders')).toBeHidden();
    await page.locator('#q').fill('alt');
    await shown(page).toBe('n2');
    // Zurück: erst das Suchwort, dann die Filter
    await steps(page).toBe(2);
    await page.evaluate(() => history.back());
    await shown(page).toBe('n1 n2');
    await steps(page).toBe(1);
    await page.locator('#sfbar [data-sfx="color"]').click();
    await expect(page.locator('#sfbar')).toBeHidden();
    await expect(page.locator('#folders')).toBeVisible();
    await expect(page.locator('.xhit')).toHaveCount(0);
    await steps(page).toBe(0);
  });

  test('Zeitraum: Träume nach der Nacht, sonst nach letzter Änderung, vertauschte Daten gehen', async ({ page }) => {
    await seed(page, DATA);
    await filter(page, d => d.locator('[data-from="2026-09-24"]').click());
    await shown(page).toBe('n1 n3');
    await expect(page.locator('.xhit')).toHaveCount(0);
    await expect(page.locator('#sfbar')).toContainText('Ab 24.09.2026');
    await filter(page, async d => {
      await expect(d.locator('[data-from="2026-09-24"]')).toHaveAttribute('aria-pressed', 'true');
      await d.locator('#sff').fill('2026-05-11');
      await d.locator('#sft').fill('2026-05-10');
    });
    await expect(page.locator('#sfbar')).toContainText('10.05.2026 bis 11.05.2026');
    await shown(page).toBe('n2');
    await expect(page.locator('.xhit')).toHaveText(/Albtraum/);
    await filter(page, d => d.locator('[data-from="2026-01-01"]').click());
    await shown(page).toBe('n1 n2 n3');
    await expect(page.locator('.xhit')).toHaveCount(1);
  });

  test('Bereich und Ordner: wechselt in den passenden Bereich, alle Filter entfernen', async ({ page }) => {
    await seed(page, DATA);
    await filter(page, d => d.locator('#sfo').selectOption('f2'));
    await expect(tab(page, 'Zähler')).toHaveAttribute('aria-selected', 'true');
    await shown(page).toBe('c1');
    await expect(page.locator('#sfbar button')).toHaveCount(2);
    await page.locator('#sfb').click();
    await page.locator('[data-fs="notes"]').click();
    await expect(page.locator('#sfo option')).toHaveText(['Alle', 'Arbeit']);
    await expect(page.locator('#sfo')).toHaveValue('');
    await page.locator('[data-fs="dreams"]').click();
    await expect(page.locator('#sfo')).toBeHidden();
    await page.locator('.dlg .no').click();
    await shown(page).toBe('c1');
    await page.locator('#sfb').click();
    await page.locator('[data-clr]').click();
    await expect(page.locator('#sfbar')).toBeHidden();
    await filter(page, d => d.locator('[data-fs="notes"]').click());
    await shown(page).toBe('n1 n2 n3');
    await expect(page.locator('.xhit')).toHaveCount(0);
    // Wechsel über die Leiste unten beendet die Suche
    await tab(page, 'Träume').click();
    await expect(page.locator('#sfbar')).toBeHidden();
    await shown(page).toBe('d1');
  });

  test('Schmales Handy: Fenster beginnt oben, Suchfeld und Knöpfe passen', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await seed(page, DATA);
    await page.locator('#q').fill('rot');
    await expect(page.locator('#sub')).toContainText('Treffer');
    const box = await page.locator('.search').boundingBox(), inp = await page.locator('#q').boundingBox();
    expect(inp.x + inp.width).toBeLessThanOrEqual(box.x + box.width);
    await expect(page.locator('#vt')).toBeInViewport({ ratio: 1 });
    await page.locator('#sfb').click();
    await expect(page.locator('.dlg h3')).toBeInViewport({ ratio: 1 });
    expect(await page.locator('.dlg .box').evaluate(e => e.scrollTop)).toBe(0);
    await page.locator('.dlg .yes').click();
    await expect(page.locator('.dlg')).toHaveCount(0);
  });

  test('Keine Treffer: Hinweis, und Ordnernamen mit Schadcode bleiben Text', async ({ page }) => {
    const evil = '<img src=x onerror="window.__pwned=1">';
    await seed(page, [folder('f1', evil), note('n1', 'Eins')]);
    await filter(page, d => d.locator('#sfo').selectOption('f1'));
    await expect(page.locator('#main')).toContainText('entferne oben einen Filter');
    await expect(page.locator('#sfbar')).toContainText('<img');
    await expect(page.locator('#sfbar img')).toHaveCount(0);
    expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
  });
});

test('Leere Notiz: „Hier schreiben …“ steht links oben, wo auch der Text beginnt', async ({ page }) => {
  await page.goto('./');
  await page.locator('#fab').click();
  const style = () => page.locator('#nb').evaluate(e => { const c = getComputedStyle(e); return [c.textAlign, c.paddingLeft, c.paddingTop, c.marginTop].join(' '); });
  await expect(page.locator('#nb')).toHaveClass(/\bempty\b/);
  const empty = await style();
  await page.locator('#nb').fill('Text');
  await expect(page.locator('#nb')).not.toHaveClass(/\bempty\b/);
  expect((await style()).replace('start', 'left')).toBe(empty);
});
