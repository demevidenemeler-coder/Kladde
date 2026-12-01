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
