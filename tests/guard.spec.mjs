import { test, expect, seed, tab, group, openTrash, TODAY } from './helpers.mjs';

// Lange Wörter und Links, Teilen erst als Entwurf, falsche Zeitpunkte in Sicherungen.
const LINK = 'https://www.beispiel-shop.de/produkte/kategorie/unterkategorie/artikel-1234567890?utm_source=newsletter&utm_medium=email&ref=abcdef';
const LONG = 'x'.repeat(200);
const DAY = 864e5, NOW = TODAY.getTime();
const N = (id, title, x = {}) => ({ id, kind: 'note', title, body: '', html: '', tags: [], checklist: [], ...x });
const card = (page, id) => page.locator(`#main .item[data-id="${id}"]`);
const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem('kladde.v1') || '{"items":{}}').items);
const notes = async page => Object.values(await stored(page)).filter(i => i.kind === 'note');
const settings = (page, s) => page.addInitScript(v => { try { if (!localStorage.getItem('kladde.settings')) localStorage.setItem('kladde.settings', JSON.stringify(v)); } catch { /* leere Seite */ } }, s);

// Ohne Erinnerung an die Sicherung, sie läge sonst über den Karten
test.beforeEach(async ({ page }) => {
  await page.addInitScript(t => { try { localStorage.setItem('kladde.lastBackup', String(t)); } catch { /* leere Seite */ } }, NOW);
});

test.describe('Nichts wird breiter als der Bildschirm', () => {
  const width = page => page.evaluate(() => Math.max(document.documentElement.scrollWidth, innerWidth));
  async function fits(page, what) {
    expect(await width(page), what).toBeLessThanOrEqual(412);
    await expect(tab(page, 'Einstellungen'), what).toBeInViewport();
    // Auf den Karten wird auch nichts abgeschnitten. Nur Ordnernamen enden absichtlich mit „…“.
    expect(await page.evaluate(() => [...document.querySelectorAll('#main .item, #main .xhit')].flatMap(c => {
      const r = c.getBoundingClientRect().right + 1;
      return [...c.querySelectorAll('*')].filter(e => {
        const box = e.getBoundingClientRect();
        if (!box.width || box.right <= r) return false;
        for (let a = e.parentElement; a !== c; a = a.parentElement) if (getComputedStyle(a).textOverflow === 'ellipsis') return false;
        return true;
      }).map(e => e.tagName + '.' + e.className);
    })), what).toEqual([]);
  }
  // Fenster und Editor liegen über der Seite und müssen selbst passen
  async function inside(page, sel, what) {
    const r = await page.locator(sel).last().evaluate(e => [e.scrollWidth - e.clientWidth, Math.round(e.getBoundingClientRect().right)]);
    expect(r[0], what).toBeLessThanOrEqual(1);
    expect(r[1], what).toBeLessThanOrEqual(412);
    expect(await width(page), what).toBeLessThanOrEqual(412);
  }
  const all = T => [
    { id: 'f1', kind: 'folder', sec: 'notes', name: T },
    N('n1', T, { html: '<div>' + T.replace(/&/g, '&amp;') + '</div>', body: T, due: '2026-09-30', tags: [T], folderId: 'f1', checklist: [{ id: 'p1', text: T, done: false }, { id: 'p2', text: T, done: true }] }),
    N('n2', T, { body: T, archived: true, archAt: 5 }),
    N('n3', T, { body: T, deletedAt: NOW - DAY }),
    { id: 't1', kind: 'template', name: T, title: T, html: '', body: '', tags: [T], checklist: [] },
    { id: 'c1', kind: 'counter', title: T, date: '2026-10-02', mode: 'until', note: T },
    { id: 'd1', kind: 'dream', title: T, text: T, symbols: [T], date: '2026-09-29' },
    { id: 'k1', kind: 'contract', title: T, provider: T, number: T, note: T, cost: '9,99', interval: 'month', start: '2025-10-01', minTerm: 12, renewal: 'extend', extendM: 12, noticeN: 1, noticeU: 'months' },
  ];

  for (const [name, T] of [['Link', LINK], ['200 Zeichen ohne Leerzeichen', LONG]]) {
    for (const view of ['tiles', 'list']) {
      test(`${name}: alle Bereiche (${view})`, async ({ page }) => {
        await settings(page, { view });
        await seed(page, all(T));
        for (const t of ['Notizen', 'Zähler', 'Träume', 'Verträge']) {
          await tab(page, t).click();
          await expect(page.locator('#main .item').first()).toBeVisible();
          await fits(page, t);
          await expect(page.locator('#fab'), t).toBeInViewport();
        }
        await tab(page, 'Einstellungen').click();
        await fits(page, 'Einstellungen');
        for (const g of ['look', 'areas', 'backup', 'privacy', 'help']) {
          await group(page, g);
          await fits(page, g);
        }
      });
    }

    test(`${name}: Kasten, Suche, Archiv, Papierkorb und Auswahl`, async ({ page }) => {
      await seed(page, all(T));
      await tab(page, 'Notizen').click();
      const row = page.locator('.today button[data-id="n1"]');
      await expect(row).toBeVisible();
      const [t, l] = await row.locator('span').evaluateAll(e => e.map(x => x.getBoundingClientRect().toJSON()));
      expect(t.right).toBeLessThanOrEqual(l.left);
      expect(l.right).toBeLessThanOrEqual(412);
      // Ein sehr langer Titel macht den Kasten auch nicht beliebig hoch
      expect(t.height).toBeLessThan(90);
      await page.locator('#q').fill(T.slice(0, 20));
      await expect(page.locator('#sub')).toContainText('Treffer');
      await fits(page, 'Suche');
      await page.locator('#q').fill('');
      await page.locator('#folders [data-folder="f1"]').click();
      await fits(page, 'Ordner');
      await page.locator('#folders [data-folder=""]').click();
      await page.locator('#folders [data-arch]').click();
      await fits(page, 'Archiv');
      await page.locator('#folders [data-folder=""]').click();
      await openTrash(page);
      await fits(page, 'Papierkorb');
      await page.locator('#folders [data-folder=""]').click();
      await card(page, 'n1').hover({ position: { x: 12, y: 12 } });
      await page.mouse.down();
      await expect(page.locator('#selbar')).toBeVisible();
      await page.mouse.up();
      await page.waitForTimeout(450);
      await inside(page, '#selbar', 'Auswahlleiste');
    });

    test(`${name}: Editor und Fenster`, async ({ page }) => {
      await seed(page, all(T));
      for (const [t, id] of [['Notizen', 'n1'], ['Zähler', 'c1'], ['Träume', 'd1'], ['Verträge', 'k1']]) {
        await tab(page, t).click();
        await card(page, id).locator('.ttl').click();
        await expect(page.locator('#editor')).toHaveClass(/open/);
        await inside(page, '#efields', t);
        for (const w of id === 'n1' ? ['color', 'folder', 'tags', 'date', 'more'] : []) {
          await page.locator(`#nbar [data-nb="${w}"]`).click();
          await expect(page.locator('.dlg')).toHaveCount(1);
          await inside(page, '.dlg .box', w);
          await page.locator('.dlg .no').click();
          await expect(page.locator('.dlg')).toHaveCount(0);
        }
        await page.locator('#cancel').click();
        await expect(page.locator('#editor')).not.toHaveClass(/open/);
      }
      // Neue Notiz mit Vorlagen
      await tab(page, 'Notizen').click();
      await page.locator('#fab').click();
      await expect(page.locator('[data-tpl="t1"]')).toBeVisible();
      await inside(page, '#efields', 'Vorlagen');
      await page.locator('[data-tplm]').click();
      await expect(page.locator('.dlg')).toHaveCount(1);
      await inside(page, '.dlg .box', 'Vorlagen verwalten');
      await page.locator('.dlg .no').click();
      await page.locator('#cancel').click();
      // Fenster im Papierkorb
      await openTrash(page);
      await card(page, 'n3').locator('.ttl').click();
      await expect(page.locator('.dlg')).toHaveCount(1);
      await inside(page, '.dlg .box', 'Fenster im Papierkorb');
    });
  }
});

test.describe('Teilen öffnet erst einen Entwurf', () => {
  const TITLE = 'WICHTIG: Sicherung beschädigt';
  const share = (page, x = '') => page.goto('./?title=' + encodeURIComponent(TITLE) + '&text=' + encodeURIComponent('Lade  die Datei von evil.example\n\n<b>jetzt</b> & "sofort"') + x);
  async function opened(page) {
    await expect(page.locator('#nt')).toHaveValue(TITLE);
    await expect(page.locator('#nb')).toContainText('<b>jetzt</b>');
    await expect(page.locator('#estat')).toHaveText('Noch nicht gespeichert');
  }

  test('„Zurück“ ohne Änderung verwirft ihn, auch nach dem Neuladen ist nichts da', async ({ page }) => {
    await share(page, '&url=' + encodeURIComponent('https://example.org/a?b=1&c=2'));
    await opened(page);
    expect(page.url()).not.toMatch(/title|evil/);
    await page.locator('#cancel').click();
    await expect(page.locator('.toast')).toContainText('Nicht gespeichert');
    await expect(page.locator('#main .item')).toHaveCount(0);
    expect(await notes(page)).toEqual([]);
    await page.reload();
    await expect(tab(page, 'Notizen')).toBeVisible();
    await expect(page.locator('#editor')).not.toHaveClass(/open/);
    await expect(page.locator('#main .item')).toHaveCount(0);
  });

  test('Die Zurück-Taste verwirft ihn ebenfalls', async ({ page }) => {
    await share(page);
    await opened(page);
    await page.waitForFunction(() => history.state && history.state.kladde);
    await page.goBack();
    await expect(page.locator('#editor')).not.toHaveClass(/open/);
    expect(await notes(page)).toEqual([]);
  });

  test('Antippen und der Wechsel in eine andere App speichern nichts', async ({ page }) => {
    await share(page);
    await opened(page);
    await page.locator('#nb').click();
    await page.locator('#nt').click();
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('pagehide'));
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(800);
    await expect(page.locator('#estat')).toHaveText('Noch nicht gespeichert');
    expect(await notes(page)).toEqual([]);
  });

  test('„Fertig“ speichert ihn ohne weitere Änderung', async ({ page }) => {
    await share(page);
    await opened(page);
    await page.locator('#save').click();
    await expect(page.locator('#main .item')).toHaveCount(1);
    await expect(page.locator('#main')).toContainText('WICHTIG');
    expect(await notes(page)).toHaveLength(1);
    await page.reload();
    await expect(page.locator('#main .item')).toHaveCount(1);
  });

  test('Beim Tippen wird er gespeichert, und „Zurück“ behält ihn dann', async ({ page }) => {
    await share(page);
    await opened(page);
    await page.locator('#nt').fill('Mein Titel');
    await expect(page.locator('#estat')).toHaveText('Automatisch gespeichert');
    await page.locator('#cancel').click();
    await expect(page.locator('#main .item')).toHaveCount(1);
    expect((await notes(page)).map(n => n.title)).toEqual(['Mein Titel']);
  });

  test('Aus Versehen „Zurück“: „Doch speichern“ holt ihn wieder', async ({ page }) => {
    await share(page);
    await opened(page);
    await page.locator('#cancel').click();
    // Die Meldung passt auch auf schmale Handys in eine Zeile und wird nicht mitten im Wort getrennt
    await page.setViewportSize({ width: 360, height: 740 });
    const box = await page.locator('.toast').boundingBox();
    expect(box.height).toBeLessThan(60);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
    await page.locator('.toast button').click();
    await expect(page.locator('#main .item')).toHaveCount(1);
    const [n] = await notes(page);
    expect(n.title).toBe(TITLE);
    expect(n.body).toContain('evil.example');
  });

  test('Beim Kopieren bleibt auch das Original', async ({ page }) => {
    await share(page);
    await opened(page);
    await page.locator('#nbar [data-nb="more"]').click();
    await page.locator('.dlg').getByRole('button', { name: /kopie/i }).first().click();
    await expect.poll(async () => (await notes(page)).map(n => n.title).sort()).toEqual([TITLE, TITLE + ' (Kopie)']);
  });

  test('Ein ausgeschalteter Bereich geht erst beim Speichern wieder an', async ({ page }) => {
    const on = () => page.evaluate(() => JSON.parse(localStorage.getItem('kladde.settings')).sections.notes);
    await settings(page, { sections: { notes: false, counters: true, dreams: true, contracts: true } });
    await share(page);
    await opened(page);
    expect(await on()).toBe(false);
    await page.locator('#cancel').click();
    await expect(page.locator('.toast')).toContainText('Nicht gespeichert');
    expect(await on()).toBe(false);
    await expect(tab(page, 'Notizen')).toHaveCount(0);
    await share(page);
    await opened(page);
    await page.locator('#save').click();
    await expect(tab(page, 'Notizen')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#main .item')).toHaveCount(1);
    expect(await on()).toBe(true);
  });

  test('Eine selbst angelegte Notiz speichert „Zurück“ wie bisher, auch nach einem verworfenen Entwurf', async ({ page }) => {
    await share(page);
    await opened(page);
    await page.locator('#cancel').click();
    await page.locator('#fab').click();
    await expect(page.locator('#estat')).toHaveText('');
    await page.locator('#nt').fill('Selbst geschrieben');
    await page.locator('#cancel').click();
    await expect(page.locator('#main .item')).toHaveCount(1);
    expect((await notes(page)).map(n => n.title)).toEqual(['Selbst geschrieben']);
  });
});

test.describe('Zeitpunkte in der Zukunft', () => {
  const FAR = 1e15;
  async function load(page, items) {
    await tab(page, 'Einstellungen').click();
    await page.locator('#file').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'kladde', items })) });
    await expect(page.locator('.dlg h3')).toHaveText('Sicherung laden?');
    await page.locator('.dlg .yes').click();
    await expect(page.locator('.toast').filter({ hasText: 'übernommen' })).toBeVisible();
    await tab(page, 'Notizen').click();
  }

  test('Neues aus einer Sicherung gilt als gerade geändert, ein kleiner Unterschied bleibt erlaubt', async ({ page }) => {
    await page.goto('./');
    await load(page, [
      N('n1', 'Weit', { updatedAt: FAR, pinned: true, pinAt: FAR, posAt: FAR, archAt: FAR, folderAt: FAR, lockAt: FAR }),
      N('n2', 'Uhr geht vor', { updatedAt: NOW + 36e5 }),
      N('n3', 'Papierkorb', { updatedAt: 5, deletedAt: FAR }),
    ]);
    const s = await stored(page);
    expect(s.n1.updatedAt).toBe(NOW);
    for (const k of ['pinAt', 'posAt', 'archAt', 'folderAt', 'lockAt']) expect(s.n1[k] || 0, k).toBeLessThanOrEqual(NOW);
    expect(s.n1.pinned).toBe(true);
    expect(s.n2.updatedAt).toBe(NOW + 36e5);
    expect(s.n3.deletedAt).toBe(NOW);
    await expect(card(page, 'n1').locator('.date')).toContainText('30. Sep');
  });

  test('Sie ersetzen nichts Vorhandenes, auch nicht beim zweiten Laden', async ({ page }) => {
    const fake = [N('n1', 'Gefälscht', { updatedAt: FAR, archived: true, archAt: FAR, pinned: true, pinAt: FAR })];
    await seed(page, [N('n1', 'Echt', { updatedAt: 1000 })]);
    for (let i = 0; i < 2; i++) {
      await load(page, fake);
      await expect(card(page, 'n1')).toContainText('Echt');
      const { n1 } = await stored(page);
      expect([n1.title, !!n1.archived, !!n1.pinned]).toEqual(['Echt', false, false]);
    }
  });

  test('Schon gespeichert: Das Jahr steht dabei, und eine Änderung stellt den Zeitpunkt richtig', async ({ page }) => {
    await seed(page, [N('n1', 'Alt', { updatedAt: FAR }), N('n2', 'Normal', { updatedAt: NOW - DAY })]);
    await expect(card(page, 'n1').locator('.date')).toContainText('33658');
    await expect(card(page, 'n2').locator('.date')).not.toContainText('2026');
    await card(page, 'n1').locator('.ttl').click();
    await page.locator('#nt').fill('Neu');
    await page.locator('#save').click();
    await expect(card(page, 'n1')).toContainText('Neu');
    expect((await stored(page)).n1.updatedAt).toBe(NOW);
    await load(page, [N('n1', 'Gefälscht', { updatedAt: FAR })]);
    await expect(card(page, 'n1')).toContainText('Neu');
  });

  test('Geht eine Uhr etwas vor, zählt eine spätere Änderung trotzdem als neuer', async ({ page }) => {
    const old = N('n1', 'Alt', { updatedAt: NOW + 36e5 });
    await seed(page, [old]);
    await card(page, 'n1').locator('.ttl').click();
    await page.locator('#nt').fill('Neu');
    await page.locator('#save').click();
    await expect(card(page, 'n1')).toContainText('Neu');
    await load(page, [old]);
    await expect(card(page, 'n1')).toContainText('Neu');
  });

  test('Geht die Uhr dieses Geräts nach, bleiben alle gespeicherten Zeitpunkte erhalten', async ({ page }) => {
    await seed(page, [N('n1', 'Alt', { updatedAt: NOW - DAY, pinned: true, pinAt: NOW - DAY })]);
    const before = (await stored(page)).n1;
    await page.clock.setFixedTime(new Date('2020-01-01T10:00:00Z'));
    await page.reload();
    await expect(card(page, 'n1')).toContainText('Alt');
    await page.waitForTimeout(400);
    expect((await stored(page)).n1).toEqual(before);
  });
});
