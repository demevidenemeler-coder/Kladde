import { readFile } from 'node:fs/promises';
import { test, expect, seed, tab, openTrash, TODAY } from './helpers.mjs';

// Kleinigkeiten, die bei einer Durchsicht aufgefallen sind: Beträge mit Punkt, kaputte Angaben aus Sicherungen,
// 29. Februar im Kalender, Jahr auf älteren Karten, Tastatur in Fragen und der Offline-Speicher.
const NOW = TODAY.getTime(), DAY = 864e5;
const card = (page, id) => page.locator(`#main .item[data-id="${id}"]`);
const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem('kladde.v1') || '{"items":{}}').items);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(t => { try { localStorage.setItem('kladde.lastBackup', String(t)); } catch { /* leere Seite */ } }, NOW);
});

test.describe('Vertrag', () => {
  test('Beträge mit Komma und mit Punkt', async ({ page }) => {
    await page.goto('./');
    await tab(page, 'Verträge').click();
    await page.locator('#fab').click();
    await page.locator('#kt').fill('Abo');
    const year = async v => { await page.locator('#kc').fill(v); return (await page.locator('#kmon').textContent()).replace(/\s/g, ' '); };
    expect(await year('9,99')).toBe('119,88 € im Jahr');
    expect(await year('9.99'), 'Punkt statt Komma').toBe('119,88 € im Jahr');
    expect(await year('1.250'), 'Tausenderpunkt').toBe('15.000,00 € im Jahr');
    expect(await year('1.250,50')).toBe('15.006,00 € im Jahr');
    await page.locator('#kc').fill('9.99');
    await page.locator('#save').click();
    await expect.poll(async () => Object.values(await stored(page)).find(i => i.kind === 'contract').cost).toBe(9.99);
  });

  test('Halbe Monate aus einer Sicherung rechnen wie ganze', async ({ page }) => {
    const k = (id, x) => ({ id, kind: 'contract', title: id, start: '2025-01-31', noticeU: 'months', renewal: 'extend', ...x });
    await seed(page, [k('k1', { minTerm: 1, noticeN: 1, extendM: 1 }), k('k2', { minTerm: 1.5, noticeN: 1.7, extendM: 1.2 }), k('k3', { minTerm: -4, noticeN: -2, extendM: -1 })]);
    await tab(page, 'Verträge').click();
    const line = id => card(page, id).locator('.kline').textContent();
    expect(await line('k2')).toBe(await line('k1'));
    await expect(card(page, 'k3').locator('.kline')).not.toContainText('NaN');
    await card(page, 'k2').locator('.ttl').click();
    await expect(page.locator('#kn')).toHaveValue('1');
  });
});

test('Zähler ohne gültiges Datum zeigt im Editor keine NaN', async ({ page }) => {
  await seed(page, [{ id: 'c1', kind: 'counter', title: 'Kaputt', mode: 'since', date: '2026-02-31' }]);
  await tab(page, 'Zähler').click();
  await card(page, 'c1').locator('.ttl').click();
  await expect(page.locator('#streakw')).toContainText('0 Tage');
  await expect(page.locator('#efields')).not.toContainText('NaN');
  await expect(page.locator('#cd')).toHaveValue('2026-09-30');
});

test('Kalender: Am 29. Februar jedes Jahr am letzten Februartag', async ({ page }) => {
  await seed(page, [{ id: 'c1', kind: 'counter', title: 'Geburtstag', date: '2000-02-29', mode: 'yearly', note: '' }]);
  await tab(page, 'Zähler').click();
  await card(page, 'c1').locator('.ttl').click();
  const dl = page.waitForEvent('download');
  await page.locator('#ical').click();
  const lines = (await readFile(await (await dl).path(), 'utf8')).replace(/\r\n[ \t]/g, '').split('\r\n');
  expect(lines).toContain('DTSTART;VALUE=DATE:20270228');
  expect(lines).toContain('RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1');
});

test('Ältere Notizen zeigen das Jahr', async ({ page }) => {
  const N = (id, at) => ({ id, kind: 'note', title: id, body: '', html: '', tags: [], checklist: [], updatedAt: at });
  await seed(page, [N('n1', NOW - DAY), N('n2', new Date('2025-11-20T10:00:00+01:00').getTime())]);
  await expect(card(page, 'n1').locator('.date')).not.toContainText('2026');
  await expect(card(page, 'n2').locator('.date')).toContainText('20. Nov. 2025');
});

test.describe('Fragen', () => {
  test('Escape bricht ab, und beim Löschen steht der Fokus auf „Abbrechen“', async ({ page }) => {
    await seed(page, [{ id: 'n1', kind: 'note', title: 'Weg', body: '', html: '', tags: [], checklist: [], deletedAt: NOW }]);
    await openTrash(page);
    await card(page, 'n1').click();
    await page.locator('[data-tdel]').click();
    await expect(page.locator('.dlg .no')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('.dlg')).toHaveCount(0);
    await expect(card(page, 'n1')).toBeVisible();
    await card(page, 'n1').click();
    await page.locator('[data-tdel]').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.dlg')).toHaveCount(0);
    await expect(card(page, 'n1')).toBeVisible();
  });

  test('Passwortfenster: Enter auf „Abbrechen“ bricht ab', async ({ page }) => {
    await page.goto('./');
    await page.locator('#file').setInputFiles({ name: 's.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'kladde', enc: 1, iter: 1000, salt: 'AAAA', iv: 'AAAA', data: 'AAAA' })) });
    await expect(page.locator('.dlg #pw1')).toBeVisible();
    await page.locator('.dlg #pw1').fill('irgendwas');
    await page.locator('.dlg .no').focus();
    await page.keyboard.press('Enter');
    // Früher prüfte Enter hier das Passwort und öffnete das Fenster mit „Falsches Passwort“ gleich wieder
    await page.waitForTimeout(500);
    await expect(page.locator('.dlg')).toHaveCount(0);
  });
});

test('Offline-Speicher: Eine andere Datei im Browser überschreibt die App nicht', async ({ page }) => {
  await page.goto('./');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
  });
  const app = () => page.evaluate(() => caches.keys().then(k => caches.open(k.find(x => x.startsWith('kladde-')))).then(c => c.match('./index.html')).then(r => r && r.headers.get('content-type')));
  await expect.poll(app).toContain('text/html');
  // Das Manifest direkt im Browser öffnen. Früher stand es danach als App im Offline-Speicher.
  // (Nur so prüfbar: Die Offline-Schaltung von Playwright gilt nicht für Anfragen des Service Workers.)
  await page.goto('./manifest.webmanifest');
  await page.waitForTimeout(500);
  expect(await app()).toContain('text/html');
  await page.goto('./');
  await expect(tab(page, 'Notizen')).toBeVisible();
});

test.describe('Tippfehler im Jahr', () => {
  // Ein Datumsfeld lässt sich auch mit fünfstelligem Jahr füllen (z. B. 20260). Playwrights fill() nimmt das nicht, darum direkt.
  const typeDate = (page, sel, v) => page.locator(sel).evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }, v);

  test('Zähler: Das falsche Jahr wird nicht übernommen, ein richtiges schon', async ({ page }) => {
    await seed(page, [{ id: 'c1', kind: 'counter', title: 'Urlaub', mode: 'until', date: '2026-10-15' }]);
    await tab(page, 'Zähler').click();
    await card(page, 'c1').locator('.ttl').click();
    await typeDate(page, '#cd', '20261-10-20');
    await expect(page.locator('#cd + .dbad')).toContainText('Bitte prüf das Jahr');
    await expect(page.locator('#pv .num b')).toHaveText('15');
    await typeDate(page, '#cd', '1850-10-20');
    await expect(page.locator('#cd + .dbad')).toBeVisible();
    await typeDate(page, '#cd', '2026-10-20');
    await expect(page.locator('#cd + .dbad')).toBeHidden();
    await expect(page.locator('#pv .num b')).toHaveText('20');
    await page.locator('#save').click();
    await expect.poll(async () => (await stored(page)).c1.date).toBe('2026-10-20');
  });

  test('Alle Datumsfelder sind geschützt', async ({ page }) => {
    await seed(page, [{ id: 'k1', kind: 'contract', title: 'Strom', start: '2026-01-01', cancelled: true, endDate: '2026-12-31' },
      { id: 'd1', kind: 'dream', title: 'Traum', text: 'x', date: '2026-09-29' },
      { id: 'n1', kind: 'note', title: 'Notiz', body: '', html: '', tags: [], checklist: [], due: '2026-10-01' }]);
    const bad = async sel => { await typeDate(page, sel, '20260-01-01'); await expect(page.locator(sel + ' + .dbad')).toBeVisible(); };
    await tab(page, 'Verträge').click();
    await card(page, 'k1').locator('.ttl').click();
    await bad('#ks'); await bad('#ke');
    await page.locator('#save').click();
    await tab(page, 'Träume').click();
    await card(page, 'd1').locator('.ttl').click();
    await bad('#dd');
    await page.locator('#save').click();
    await tab(page, 'Notizen').click();
    await card(page, 'n1').locator('.ttl').click();
    await page.locator('#nbar [data-nb="date"]').click();
    await bad('#nd');
    await page.locator('.dlg .no').click();
    await page.locator('#save').click();
    const s = await stored(page);
    expect([s.k1.start, s.k1.endDate, s.d1.date, s.n1.due]).toEqual(['2026-01-01', '2026-12-31', '2026-09-29', '2026-10-01']);
    await page.locator('#sfb').click();
    await bad('#sff'); await bad('#sft');
  });
});

test.describe('Einstellungen in der Sicherung', () => {
  const file = settings => ({ name: 's.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'kladde', version: 9, settings,
    items: [{ id: 'n9', kind: 'note', title: 'Aus der Sicherung', body: '', html: '', tags: [], checklist: [], updatedAt: NOW - DAY }] })) });
  const S1 = { theme: 'dark', view: 'list', trashDays: 90, sections: { dreams: false }, sorts: { counters: 'manual' },
    trashDaysX: 1, fontSize: 'riesig', lockIdle: 999, startTab: '<b>', __proto__x: 1 };
  const current = page => page.evaluate(() => JSON.parse(localStorage.getItem('kladde.settings') || '{}'));
  async function load(page, settings) {
    await page.locator('#file').setInputFiles(file(settings));
    await expect(page.locator('.dlg h3')).toHaveText('Sicherung laden?');
    await page.locator('.dlg .yes').click();
  }

  test('Neues Gerät: Sie kommen mit, nur gültige Angaben', async ({ page }) => {
    await page.goto('./');
    await load(page, S1);
    await expect(page.locator('.toast')).toContainText('Einstellungen auch');
    const s = await current(page);
    expect([s.theme, s.view, s.trashDays, s.sections.dreams, s.sections.notes, s.sorts.counters]).toEqual(['dark', 'list', 90, false, true, 'manual']);
    expect([s.fontSize, s.lockIdle, s.startTab, 'trashDaysX' in s]).toEqual(['m', 5, 'last', false]);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(tab(page, 'Träume')).toHaveCount(0);
  });

  test('Mit Einträgen wird gefragt, „Behalten“ ändert nichts', async ({ page }) => {
    await seed(page, [{ id: 'n1', kind: 'note', title: 'Schon da', body: '', html: '', tags: [], checklist: [] }]);
    await load(page, S1);
    await expect(page.locator('.dlg h3')).toHaveText('Auch die Einstellungen übernehmen?');
    await page.locator('.dlg .no').click();
    await expect(page.locator('#main')).toContainText('Aus der Sicherung');
    expect((await current(page)).theme).not.toBe('dark');
    await load(page, { theme: 'light' });
    await page.locator('.dlg .yes').click();
    await expect.poll(async () => (await current(page)).theme).toBe('light');
  });

  test('Alle Bereiche aus oder gleiche Einstellungen: keine Frage', async ({ page }) => {
    await seed(page, [{ id: 'n1', kind: 'note', title: 'Schon da', body: '', html: '', tags: [], checklist: [] }]);
    await load(page, { sections: { notes: false, counters: false, dreams: false, contracts: false } });
    await expect(page.locator('.toast')).toContainText('übernommen');
    await expect(page.locator('.dlg')).toHaveCount(0);
    await expect(tab(page, 'Notizen')).toBeVisible();
  });
});

test.describe('Durchsicht 1.38', () => {
  const typeDate = (page, sel, v) => page.locator(sel).evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }, v);

  test('Ein alter Datums-Hinweis verschwindet, wenn die App das Feld selbst setzt', async ({ page }) => {
    await page.goto('./');
    await page.locator('#sfb').click();
    await typeDate(page, '#sff', '20260-01-01');
    await expect(page.locator('#sff + .dbad')).toBeVisible();
    await page.locator('.dlg [data-from]').nth(1).click();
    await expect(page.locator('#sff + .dbad')).toBeHidden();
    await page.locator('.dlg .no').click();

    await seed(page, [{ id: 'n1', kind: 'note', title: 'Notiz', body: '', html: '', tags: [], checklist: [], due: '2026-10-01' }]);
    await card(page, 'n1').locator('.ttl').click();
    await page.locator('#nbar [data-nb="date"]').click();
    await typeDate(page, '#nd', '20260-01-01');
    await expect(page.locator('#nd + .dbad')).toBeVisible();
    await page.locator('#ndx').click();
    await expect(page.locator('#nd + .dbad')).toBeHidden();
  });

  test('Farbe für mehrere: Escape schließt nur das Fenster', async ({ page }) => {
    await seed(page, [{ id: 'n1', kind: 'note', title: 'A', body: '', html: '', tags: [], checklist: [] }]);
    const b = await card(page, 'n1').boundingBox();
    await page.mouse.move(b.x + 20, b.y + 20); await page.mouse.down(); await page.waitForTimeout(700); await page.mouse.up();
    await page.locator('#selbar [data-sa="col"]').click();
    await expect(page.locator('.dlg .no')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('.dlg')).toHaveCount(0);
    await expect(page.locator('#selbar')).toBeVisible();
  });

  test('Sicherung mit „Einstellungen“ als Startbereich: bleibt beim zuletzt benutzten', async ({ page }) => {
    await page.goto('./');
    await page.locator('#file').setInputFiles({ name: 's.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'kladde', settings: { startTab: 'settings', theme: 'dark' },
      items: [{ id: 'n9', kind: 'note', title: 'X', body: '', html: '', tags: [], checklist: [], updatedAt: NOW }] })) });
    await page.locator('.dlg .yes').click();
    await expect(page.locator('.toast')).toContainText('Einstellungen auch');
    const s = await page.evaluate(() => JSON.parse(localStorage.getItem('kladde.settings')));
    expect([s.theme, s.startTab]).toEqual(['dark', 'last']);
  });
});

test.describe('Durchsicht 1.39', () => {
  test('Jahre, Monate und Tage: keine negativen Tage, Monatsende zählt als ganzer Monat', async ({ page }) => {
    await seed(page, [{ id: 'c1', kind: 'counter', title: 'Bis März', mode: 'until', date: '2027-03-01' },
      { id: 'c2', kind: 'counter', title: 'Seit März', mode: 'since', date: '2026-03-31' }]);
    await tab(page, 'Zähler').click();
    await expect(card(page, 'c1')).toContainText('5 Monate, 1 Tag');
    await expect(card(page, 'c1')).not.toContainText('-');
    await expect(card(page, 'c2')).toContainText('6 Monate');
    await expect(card(page, 'c2')).not.toContainText('30 Tage');
  });

  test('Jährlich mit Datum in der Zukunft: Das erste Mal ist das Datum selbst', async ({ page }) => {
    await seed(page, [{ id: 'c1', kind: 'counter', title: 'Jubiläum', mode: 'yearly', date: '2030-05-01' }]);
    await tab(page, 'Zähler').click();
    await expect(card(page, 'c1')).toContainText('Zum ersten Mal am 1. Mai 2030');
    await expect(card(page, 'c1')).not.toContainText('2027');
  });
});

test('Ein schließender Editor nimmt keine Eingaben mehr an', async ({ page }) => {
  await seed(page, [{ id: 'c1', kind: 'counter', title: 'Rauchfrei', mode: 'since', date: '2026-01-01' }]);
  await tab(page, 'Zähler').click();
  await card(page, 'c1').locator('.ttl').click();
  await expect(page.locator('#editor')).toHaveClass(/\bopen\b/);
  await page.locator('#cg').focus();
  // Schließen, während das Feld den Fokus hat. Was danach getippt wird, darf nicht mehr im geschlossenen Editor landen.
  await page.keyboard.press('Escape');
  // Das Feld verliert den Fokus (sonst bliebe auf dem Handy die Tastatur offen) und der Editor ist gesperrt
  expect(await page.evaluate(() => document.querySelector('#editor').contains(document.activeElement))).toBe(false);
  expect(await page.evaluate(() => document.querySelector('#editor').inert)).toBe(true);
  await page.keyboard.type('5');
  await page.keyboard.press('Backspace');
  await expect(page.locator('#editor')).not.toHaveClass(/\bopen\b/);
  await page.waitForTimeout(400);
  expect((await stored(page)).c1.goal).toBeUndefined();
});
