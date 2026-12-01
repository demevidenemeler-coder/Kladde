// Kaputte und manipulierte Sicherungen: Ein schlechter Eintrag darf nie die ganze Liste lahmlegen.
import { test, expect, seed, tab, TODAY } from './helpers.mjs';

const REAL = { id: 'real', kind: 'note', title: 'Echte Notiz', body: 'Text', html: '<div>Text</div>', tags: ['privat'], checklist: [{ id: 'p1', text: 'Punkt', done: true }] };
const card = (page, id) => page.locator(`#main .item[data-id="${id}"]`);
const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem('kladde.v1')).items);
const AREAS = [['note', 'Notizen'], ['counter', 'Zähler'], ['dream', 'Träume'], ['contract', 'Verträge']];
// Ab drei Einträgen fragt die App sonst zwischendurch nach einer Sicherung.
test.beforeEach(({ page }) => page.addInitScript(t => { try { localStorage.setItem('kladde.lastBackup', t); } catch { /* leere Seite */ } }, String(TODAY.getTime())));
const XSS = '"><img src=x onerror="window.__boom=1">';

async function load(page, items) {
  await tab(page, 'Einstellungen').click();
  await page.locator('#file').setInputFiles({ name: 's.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'kladde', items })) });
  await page.locator('.dlg .yes').click();
  await expect(page.locator('.toast')).toContainText('übernommen');
  await tab(page, 'Notizen').click();
}

const BROKEN = {
  'Titel ist eine Zahl': { title: 2024 },
  'Text ist eine Zahl': { body: 5 },
  'Tags sind ein Text': { tags: 'abc' },
  'Checkliste ist ein Text': { checklist: 'abc' },
  'Punkttext ist eine Zahl': { checklist: [{ id: 'p', text: 5, done: false }] },
  'Punkt ist leer': { checklist: [null] },
};
for (const [name, bad] of Object.entries(BROKEN)) {
  test('Sicherung laden: ' + name, async ({ page }) => {
    await seed(page, [REAL]);
    await load(page, [{ id: 'n9', kind: 'note', title: 'Neu', html: 'x', ...bad }]);
    for (let i = 0; i < 2; i++) {
      await expect(card(page, 'real')).toContainText('Echte Notiz');
      await expect(card(page, 'n9')).toContainText(String(bad.title || 'Neu'));
      await card(page, 'n9').locator('h3').click();
      await expect(page.locator('#nt')).toHaveValue(String(bad.title || 'Neu'));
      await page.locator('#save').click();
      await page.reload();
    }
  });
}

test('Brauchbares bleibt beim Reparieren erhalten', async ({ page }) => {
  await seed(page, [REAL]);
  await load(page, [{ id: 'n9', kind: 'note', title: 2024, html: 'x', tags: ['gut', 7, null], checklist: ['Milch', { text: 12, done: true }, null], updatedAt: 5 }]);
  const n = (await stored(page)).n9;
  expect(n.title).toBe('2024');
  expect(n.tags).toEqual(['gut', '7']);
  expect(n.checklist.map(x => [x.text, !!x.done])).toEqual([['Milch', false], ['12', true]]);
  expect(n.checklist.every(x => typeof x.id === 'string' && x.id)).toBe(true);
});

test('Heile Einträge bleiben beim Öffnen genau gleich', async ({ page }) => {
  const good = [
    { ...REAL, due: '2026-10-01', color: 'blue', pinned: true, pinAt: 3, pos: -1.5, posAt: 4, eigenes: { bleibt: [1] } },
    { id: 'c1', kind: 'counter', title: 'Sport', date: '2026-09-01', mode: 'since', note: '', goal: 30, best: 5, restarts: 1, history: [{ from: '2026-01-01', to: '2026-01-06', days: 5 }] },
    { id: 'd1', kind: 'dream', title: '', date: '2026-09-02', text: 'Text', symbols: ['Meer'], mood: 'good', lucid: true },
    { id: 'k1', kind: 'contract', title: 'Handy', provider: '', cat: '', cost: '', interval: 'month', start: '', minTerm: 0, renewal: 'monthly', extendM: 12, noticeN: 1, noticeU: 'months', note: '', number: '' },
    { id: 'k2', kind: 'contract', title: 'Strom', cost: 24.9, start: '2025-01-31', endDate: '', deletedAt: new Date('2026-09-29T10:00:00Z').getTime(), updatedAt: 9 },
  ];
  await seed(page, good);
  await page.locator('.cpin').first().click();
  const s = await stored(page);
  for (const g of good) {
    const want = { updatedAt: 1, ...g }, got = { ...s[g.id] };
    if (g.id === 'real') for (const k of ['pinned', 'pinAt']) { delete want[k]; delete got[k]; }
    expect(got).toEqual(want);
  }
});

// Jedes Feld mit jedem falschen Inhalt: einmal alle Felder zusammen, dann jedes einzeln
const FIELDS = ['title', 'body', 'html', 'note', 'text', 'provider', 'number', 'cat', 'interval', 'renewal', 'noticeU', 'mode', 'mood', 'color', 'folderId',
  'updatedAt', 'folderAt', 'pinAt', 'posAt', 'archAt', 'pos', 'best', 'restarts', 'goal', 'minTerm', 'extendM', 'noticeN', 'cost',
  'date', 'start', 'endDate', 'due', 'tags', 'symbols', 'checklist', 'history', 'pinned', 'cancelled'];
const VALUES = [5, -1e300, 9e14, true, 'abc', XSS, {}, [], [null], [5], [[]], [{}], [XSS], [{ id: XSS, text: XSS, from: XSS, to: XSS, days: XSS }]];
const BASE = { counter: { mode: 'since' }, dream: {}, note: {}, contract: { start: '2025-01-31', minTerm: 1 } };
const allBad = kind => VALUES.map((v, i) => ({ ...BASE[kind], ...Object.fromEntries(FIELDS.map(f => [f, v])), id: kind + '-alle-' + i, kind }));
const oneBad = (kind, values) => values.flatMap((v, i) => FIELDS.map(f => ({ title: kind, ...BASE[kind], [f]: v, id: [kind, f, i].join('-'), kind })));

test.describe('Jedes Feld mit falschem Inhalt, auch Schadcode', () => {
  for (const how of ['Sicherung', 'Speicher']) {
    test('Alle Bereiche und die Suche bleiben benutzbar (' + how + ')', async ({ page }) => {
      // Über 2000 Karten, zweimal durch alle Bereiche: allein schon gut 24 Sekunden. Bei voller Auslastung reichten 30 nicht.
      test.slow();
      const bad = AREAS.flatMap(([kind]) => [...allBad(kind), ...oneBad(kind, VALUES)]);
      if (how === 'Sicherung') {
        await seed(page, [REAL]);
        await load(page, bad);
      } else await seed(page, [REAL, ...bad]);
      for (let i = 0; i < 2; i++) {
        for (const [kind, name] of AREAS) {
          await tab(page, name).click();
          // Bis ans Ende scrollen, damit wirklich jede Karte gezeichnet wird
          await expect.poll(async () => {
            await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
            return page.locator('#main .item').count();
          }, { timeout: 15000 }).toBe(VALUES.length * (FIELDS.length + 1) + (kind === 'note' ? 1 : 0));
          expect(await page.evaluate(() => document.documentElement.scrollWidth), name).toBeLessThanOrEqual(412);
        }
        await tab(page, 'Notizen').click();
        await expect.poll(async () => {
          await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
          return card(page, 'real').count();
        }, { timeout: 15000 }).toBe(1);
        await expect(card(page, 'real')).toContainText('Echte Notiz');
        await page.locator('#q').fill('Echte');
        await expect(page.locator('#sub')).toContainText('Treffer');
        await expect(card(page, 'real')).toBeVisible();
        await page.locator('#q').fill('');
        await page.reload();
      }
      expect(await page.evaluate(() => window.__boom)).toBeUndefined();
    });
  }

  for (const [kind, name] of AREAS) {
    test(name + ' lassen sich öffnen und schließen', async ({ page }) => {
      const bad = [...allBad(kind), ...oneBad(kind, [XSS])];
      await seed(page, bad);
      await tab(page, name).click();
      for (const { id } of bad) {
        // Direkt in der Seite öffnen, sonst dauert das Hinscrollen zu lange.
        await card(page, id).locator('h3').evaluate(e => e.click());
        await expect(page.locator('#editor')).toHaveClass(/\bopen\b/);
        await page.locator('#save').evaluate(e => e.click());
        await expect(page.locator('#editor')).not.toHaveClass(/\bopen\b/);
      }
      expect(await page.evaluate(() => window.__boom)).toBeUndefined();
    });
  }
});

test('Schadcode in Kosten und „Neu gestartet“ wird nicht ausgeführt', async ({ page }) => {
  await seed(page, [REAL]);
  await load(page, [{ id: 'k1', kind: 'contract', title: 'K', cost: XSS }, { id: 'c1', kind: 'counter', title: 'C', date: '2026-01-01', mode: 'since', restarts: XSS }]);
  for (const [name, id] of [['Verträge', 'k1'], ['Zähler', 'c1']]) {
    await tab(page, name).click();
    await card(page, id).locator('h3').click();
    await expect(page.locator('#pv .item')).toBeVisible();
    await expect(page.locator('#efields img')).toHaveCount(0);
    await page.locator('#save').click();
  }
  expect(await page.evaluate(() => window.__boom)).toBeUndefined();
});

test('Kaputter Speicher: leere Einträge und falsche Kennungen stören nicht', async ({ page }) => {
  await page.goto('./');
  await page.evaluate(real => localStorage.setItem('kladde.v1', JSON.stringify({ savedAt: Date.now(), items: {
    real, a: null, b: 5, c: [], d: { id: 'anders', kind: 'note', title: 'Andere Kennung', updatedAt: 2 }, e: { id: 'e', kind: 'note', title: 'Weg', deletedAt: true },
  } })), { ...REAL, updatedAt: 1 });
  await page.reload();
  await expect(page.locator('#main .item')).toHaveCount(2);
  await expect(card(page, 'd')).toContainText('Andere Kennung');
  // Gelöschtes bleibt im Papierkorb und wird nicht sofort entfernt.
  await page.locator('#folders [data-trash]').click();
  await expect(card(page, 'e')).toContainText('Weg');
});

test('Sicherung: Unbrauchbare Kennungen werden ausgelassen', async ({ page }) => {
  await seed(page, [REAL]);
  const n = id => ({ id, kind: 'note', title: 'Kennung ' + id, html: 'x', updatedAt: 9 });
  const text = JSON.stringify([n('ok'), n(''), n('constructor'), n('PROTO'), null, 5, []]).replaceAll('PROTO', '__proto__');
  await tab(page, 'Einstellungen').click();
  await page.locator('#file').setInputFiles({ name: 's.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await expect(page.locator('.dlg p')).toContainText('Gefunden: 1 Notiz.');
  await page.locator('.dlg .yes').click();
  await tab(page, 'Notizen').click();
  await expect(page.locator('#main .item')).toHaveCount(2);
});

test('Eine kaputte automatische Kopie legt nach dem Wiederherstellen nichts lahm', async ({ page }) => {
  await seed(page, [REAL]);
  const put = (id, data) => page.evaluate(([i, d]) => new Promise((res, rej) => {
    const r = indexedDB.open('kladde');
    r.onerror = () => rej(r.error);
    r.onsuccess = () => {
      const t = r.result.transaction('snaps', 'readwrite');
      t.objectStore('snaps').put({ id: i, ts: i === 'x-1' ? 1 : 2, reason: 'import', counts: {}, data: d });
      t.oncomplete = () => { r.result.close(); res(); };
    };
  }), [id, data]);
  await put('x-1', '5');
  await put('x-2', JSON.stringify({ real: { ...REAL, updatedAt: 1 }, n9: { id: 'n9', kind: 'note', title: 2024, tags: 'abc' }, x: null }));
  await tab(page, 'Einstellungen').click();
  await page.locator('[data-grp="backup"]').click();
  await page.locator('[data-snap="x-1"]').click();
  await page.locator('.dlg .yes').click();
  await expect(page.locator('.toast')).toContainText('beschädigt');
  await page.locator('[data-snap="x-2"]').click();
  await page.locator('.dlg .yes').click();
  await expect(page.locator('.toast')).toContainText('Stand wiederhergestellt');
  await tab(page, 'Notizen').click();
  await expect(card(page, 'real')).toBeVisible();
  await expect(card(page, 'n9')).toContainText('2024');
});

test('Verschlüsselte Datei mit riesigem Rechenaufwand wird sofort abgelehnt', async ({ page }) => {
  await seed(page, [REAL]);
  await tab(page, 'Einstellungen').click();
  for (const iter of [2000001, 5e7, 2e9, -1, 1.5]) {
    await page.locator('#file').setInputFiles({ name: 's.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'kladde', enc: 1, iter, salt: 'AAAA', iv: 'AAAA', data: 'AAAA' })) });
    await expect(page.locator('.toast')).toContainText('beschädigt');
    await expect(page.locator('.dlg')).toHaveCount(0);
    await page.evaluate(() => document.querySelector('.toast').remove());
  }
  // Bis zur Grenze fragt die App normal nach dem Passwort.
  await page.locator('#file').setInputFiles({ name: 's.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'kladde', enc: 1, iter: 2000000, salt: 'AAAA', iv: 'AAAA', data: 'AAAA' })) });
  await expect(page.locator('#pw1')).toBeVisible();
});
