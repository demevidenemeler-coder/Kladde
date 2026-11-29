// Anpinnen in der Auswahl, Ordner sortieren, Notizen sortieren.
import { test, expect, seed, tab, TODAY } from './helpers.mjs';

const OLD = new Date('2026-03-05T10:00:00+01:00').getTime();
const note = (id, title, extra = {}) => ({ id, kind: 'note', title, body: 'Text', html: '<div>Text</div>', tags: [], checklist: [], updatedAt: OLD, ...extra });
const folder = (id, name) => ({ id, kind: 'folder', sec: 'notes', name });
const FOUR = [note('n1', 'Delta', { updatedAt: OLD + 4 }), note('n2', 'Alpha', { updatedAt: OLD + 3 }), note('n3', 'Charlie', { updatedAt: OLD + 2 }), note('n4', 'Bravo', { updatedAt: OLD + 1 })];
const card = (page, id) => page.locator(`#main .item[data-id="${id}"]`);
const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem('kladde.v1')).items);
const ids = page => page.locator('#main .item').evaluateAll(l => l.map(e => e.dataset.id).join(' '));
const order = page => expect.poll(() => ids(page));
// Nach dem Loslassen werden Klicks kurz ignoriert, damit sich keine Karte öffnet.
const settle = page => page.waitForTimeout(450);

async function setSort(page, mode) {
  await page.locator('#sortb').click();
  await page.locator(`.dlg [data-sort="${mode}"]`).click();
  await expect(page.locator('.dlg')).toHaveCount(0);
}
async function hold(page, id) {
  await card(page, id).scrollIntoViewIfNeeded();
  const b = await card(page, id).boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(600);
  await expect(page.locator('#selbar')).toBeVisible();
}
// Kacheln stehen nebeneinander: links heißt davor, rechts danach. In der Liste zählt oben oder unten.
async function over(page, id, where) {
  const b = await card(page, id).boundingBox(), p = where === 'after' ? 0.85 : 0.15;
  const list = await page.evaluate(() => document.documentElement.dataset.view === 'list');
  await page.mouse.move(b.x + b.width * (list ? 0.5 : p), b.y + b.height * (list ? p : 0.5), { steps: 8 });
}

test.beforeEach(async ({ page }) => {
  // Frische Sicherung, damit die Erinnerung beim Öffnen nicht davorliegt.
  await page.addInitScript(t => localStorage.setItem('kladde.lastBackup', String(t)), TODAY.getTime());
});

test.describe('Anpinnen', () => {
  test('Mehrere anpinnen, rückgängig machen und lösen, Datum bleibt', async ({ page }) => {
    await seed(page, FOUR);
    await hold(page, 'n3');
    await page.mouse.up();
    await settle(page);
    await card(page, 'n4').click();
    await page.locator('#selbar [data-sa="pin"]').click();
    await expect(page.locator('.toast')).toContainText('2 Einträge angepinnt');
    await order(page).toBe('n3 n4 n1 n2');
    expect((await stored(page)).n3).toMatchObject({ pinned: true, updatedAt: OLD + 2 });
    await page.locator('.toast').getByText('Rückgängig').click();
    await order(page).toBe('n1 n2 n3 n4');

    await hold(page, 'n4');
    await page.mouse.up();
    await page.locator('#selbar [data-sa="pin"]').click();
    await order(page).toBe('n4 n1 n2 n3');
    await hold(page, 'n4');
    await page.mouse.up();
    await expect(page.locator('#selbar [data-sa="pin"]')).toHaveText('Lösen');
    await page.locator('#selbar [data-sa="pin"]').click();
    await order(page).toBe('n1 n2 n3 n4');
  });

  test('Nur bei Notizen und Zählern, Leiste passt auf schmale Handys', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await seed(page, [...FOUR, { id: 'd1', kind: 'dream', title: 'Fliegen', date: '2026-09-01', text: '', symbols: [] }]);
    await hold(page, 'n1');
    await page.mouse.up();
    await expect(page.locator('#selbar [data-sa="pin"]')).toBeVisible();
    for (const b of await page.locator('#selbar button').all()) await expect(b).toBeInViewport({ ratio: 1 });
    expect(await page.locator('#selbar .in').evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
    await page.locator('#selbar [data-sa="x"]').click();
    await tab(page, 'Träume').click();
    await hold(page, 'd1');
    await page.mouse.up();
    await expect(page.locator('#selbar [data-sa="pin"]')).toBeHidden();
  });
});

test('Ordner sortieren: verschieben, abbrechen, Alphabet, neue hinten', async ({ page }) => {
  await seed(page, [folder('f1', 'Anna'), folder('f2', 'Berta'), folder('f3', 'Cäsar')]);
  const order3 = () => expect.poll(() => page.locator('#folders [data-folder]').evaluateAll(l => l.map(e => e.dataset.folder).filter(Boolean).join(' ')));
  const open = async () => {
    const c = page.locator('#folders [data-folder="f1"]');
    if (await c.getAttribute('aria-pressed') !== 'true') await c.click();
    await page.locator('[data-fedit="f1"]').click();
    await page.locator('[data-fsort]').click();
    await expect(page.locator('.dlg [data-az]')).toBeVisible();
  };
  await open();
  await page.getByRole('button', { name: 'Cäsar nach vorn' }).click();
  await page.getByRole('button', { name: 'Cäsar nach vorn' }).click();
  await expect(page.getByRole('button', { name: 'Cäsar nach vorn' })).toBeDisabled();
  await page.locator('.dlg .no').click();
  await order3().toBe('f1 f2 f3');

  await open();
  await page.locator('.dlg [data-mv="1"][data-i="0"]').click();
  await page.locator('.dlg .yes').click();
  await order3().toBe('f2 f1 f3');
  await page.locator('[data-fnew]').click();
  await page.locator('#fn').fill('Aaa');
  await page.locator('#fn').press('Enter');
  await expect(page.locator('#folders')).toContainText('Aaa');
  const neu = Object.values(await stored(page)).find(i => i.name === 'Aaa').id;
  await order3().toBe(`f2 f1 f3 ${neu}`);
  await page.reload();
  await order3().toBe(`f2 f1 f3 ${neu}`);
  await open();
  await page.locator('[data-az]').click();
  await page.locator('.dlg .yes').click();
  await order3().toBe(`${neu} f1 f2 f3`);
});

test.describe('Notizen sortieren', () => {
  test('Nach Titel und zurück, bleibt nach dem Neuladen, gilt nur für Notizen', async ({ page }) => {
    await seed(page, FOUR);
    await order(page).toBe('n1 n2 n3 n4');
    await setSort(page, 'title');
    await order(page).toBe('n2 n4 n3 n1');
    await page.reload();
    await order(page).toBe('n2 n4 n3 n1');
    // Die eigene Reihenfolge beginnt so, wie die Notizen gerade stehen.
    await setSort(page, 'manual');
    await order(page).toBe('n2 n4 n3 n1');
    await setSort(page, 'updated');
    await order(page).toBe('n1 n2 n3 n4');
    await tab(page, 'Zähler').click();
    await expect(page.locator('#sortb')).toHaveText('Automatisch');
    await tab(page, 'Einstellungen').click();
    await expect(page.locator('#sortb')).toBeHidden();
  });

  test('Ziehen sortiert um: Datum bleibt, Rückgängig und Neuladen gehen', async ({ page }) => {
    await seed(page, FOUR);
    await setSort(page, 'manual');
    await hold(page, 'n4');
    await over(page, 'n1', 'before');
    await expect(card(page, 'n1')).toHaveClass(/\binsb\b/);
    await expect(page.locator('#ghost')).toHaveText('Hierhin');
    await page.mouse.up();
    await order(page).toBe('n4 n1 n2 n3');
    await expect(page.locator('#selbar')).toHaveCount(0);
    await expect(page.locator('#editor')).not.toHaveClass(/\bopen\b/);
    expect((await stored(page)).n4.updatedAt).toBe(OLD + 1);
    await page.locator('.toast').getByText('Rückgängig').click();
    await order(page).toBe('n1 n2 n3 n4');
    await settle(page);

    await hold(page, 'n1');
    await over(page, 'n3', 'after');
    await expect(card(page, 'n3')).toHaveClass(/\binsa\b/);
    await page.mouse.up();
    await order(page).toBe('n2 n3 n1 n4');
    await page.reload();
    await order(page).toBe('n2 n3 n1 n4');
    // Bearbeiten ändert den Platz nicht, eine neue Notiz kommt nach oben.
    await card(page, 'n1').click();
    await page.locator('#nt').fill('Geändert');
    await page.locator('#save').click();
    await order(page).toBe('n2 n3 n1 n4');
    await page.locator('#fab').click();
    await page.locator('#nt').fill('Ganz neu');
    await page.locator('#save').click();
    await expect(page.locator('#main .item').first()).toContainText('Ganz neu');
  });

  test('Angepinnte lassen sich untereinander sortieren und bleiben oben', async ({ page }) => {
    await seed(page, FOUR.map(n => (n.id === 'n1' || n.id === 'n2' ? { ...n, pinned: true } : n)));
    await setSort(page, 'manual');
    await hold(page, 'n2');
    await over(page, 'n1', 'before');
    await page.mouse.up();
    await order(page).toBe('n2 n1 n3 n4');
    await settle(page);

    await hold(page, 'n4');
    await over(page, 'n2', 'before');
    await expect(page.locator('#ghost')).toHaveText('Angepinnte bleiben oben');
    await expect(page.locator('.insa, .insb')).toHaveCount(0);
    await page.mouse.up();
    await order(page).toBe('n2 n1 n3 n4');
  });

  test('Mehrere zusammen umsortieren, in einen Ordner ziehen geht weiterhin', async ({ page }) => {
    await seed(page, [folder('f1', 'Arbeit'), ...FOUR]);
    await setSort(page, 'manual');
    await hold(page, 'n1');
    await page.mouse.up();
    await settle(page);
    await card(page, 'n2').click();
    await expect(page.locator('#selbar .cnt')).toHaveText('2');
    await hold(page, 'n2');
    await over(page, 'n4', 'after');
    await page.mouse.up();
    await order(page).toBe('n3 n4 n1 n2');
    await settle(page);

    await hold(page, 'n3');
    const b = await page.locator('#folders [data-folder="f1"]').boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
    await expect(page.locator('#ghost')).toHaveText('In „Arbeit“');
    await page.mouse.up();
    await expect.poll(async () => (await stored(page)).n3.folderId).toBe('f1');
    await order(page).toBe('n3 n4 n1 n2');
  });

  test('Im Ordner sortieren lässt die Reihenfolge der anderen Notizen unverändert', async ({ page }) => {
    await seed(page, [folder('f1', 'Arbeit'), ...FOUR.map(n => (n.id === 'n1' || n.id === 'n3' ? { ...n, folderId: 'f1' } : n))]);
    await setSort(page, 'manual');
    await page.locator('#folders [data-folder="f1"]').click();
    await order(page).toBe('n1 n3');
    await hold(page, 'n3');
    await over(page, 'n1', 'before');
    await page.mouse.up();
    await order(page).toBe('n3 n1');
    await settle(page);
    await page.locator('#folders [data-folder=""]').click();
    const all = (await ids(page)).split(' ');
    expect(all.indexOf('n3')).toBeLessThan(all.indexOf('n1'));
    expect(all.indexOf('n2')).toBeLessThan(all.indexOf('n4'));
    expect(all).toHaveLength(4);
  });

  test('Kacheln: Die Karte bleibt genau dort liegen, wo sie abgelegt wird', async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 1100 });
    const long = { body: 'Langer Text '.repeat(30), html: '<div>' + 'Langer Text '.repeat(30) + '</div>' };
    await seed(page, [...FOUR.slice(0, 1).map(n => ({ ...n, ...long })), ...FOUR.slice(1), note('n5', 'Echo', { updatedAt: OLD }), note('n6', 'Foxtrott', { updatedAt: OLD - 1 })]);
    await setSort(page, 'manual');
    await order(page).toBe('n1 n2 n3 n4 n5 n6');
    const spot = await card(page, 'n2').boundingBox();
    await hold(page, 'n5');
    await over(page, 'n2', 'before');
    await page.mouse.up();
    await order(page).toBe('n1 n5 n2 n3 n4 n6');
    const now = await card(page, 'n5').boundingBox();
    expect(Math.abs(now.x - spot.x)).toBeLessThan(2);
    expect(Math.abs(now.y - spot.y)).toBeLessThan(2);
    // In den anderen Sortierungen bleibt die bisherige Anordnung.
    await settle(page);
    await setSort(page, 'updated');
    await expect(page.locator('#main .list.man')).toHaveCount(0);
  });

  test('Liste: Ziehen sortiert nach oben und unten', async ({ page }) => {
    await seed(page, FOUR);
    await page.locator('#vt').click();
    await setSort(page, 'manual');
    await hold(page, 'n1');
    await over(page, 'n3', 'after');
    await expect(card(page, 'n3')).toHaveClass(/\binsa\b/);
    await page.mouse.up();
    await order(page).toBe('n2 n3 n1 n4');
  });

  test('Ohne „Eigene Reihenfolge“ sortiert Ziehen nichts um', async ({ page }) => {
    await seed(page, FOUR);
    await hold(page, 'n4');
    await over(page, 'n1', 'before');
    await expect(page.locator('#ghost')).toHaveText('Bravo');
    await expect(page.locator('.insa, .insb')).toHaveCount(0);
    await page.mouse.up();
    await order(page).toBe('n1 n2 n3 n4');
  });

  for (const view of ['Kacheln', 'Liste']) {
    test(`Mit dem Finger sortieren, am unteren Rand läuft die Seite weiter (${view})`, async ({ page }) => {
      await seed(page, Array.from({ length: 40 }, (_, i) => note('m' + i, 'Notiz ' + i, { updatedAt: OLD - i })));
      if (view === 'Liste') await page.locator('#vt').click();
      await setSort(page, 'manual');
      const cdp = await page.context().newCDPSession(page);
      const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
      const scrolled = () => page.evaluate(() => scrollY);
      const b = await card(page, 'm1').boundingBox();
      const x = b.x + b.width / 2, y = b.y + b.height / 2;
      const h = await page.evaluate(() => innerHeight);
      const move = async (from, to, n) => {
        for (let i = 1; i <= n; i++) { await send('touchMove', [{ x, y: from + (to - from) * i / n }]); await page.waitForTimeout(16); }
      };
      await send('touchStart', [{ x, y }]);
      await expect(page.locator('#selbar')).toBeVisible();
      await page.waitForTimeout(150);
      await move(y, h - 40, 12);
      await expect.poll(scrolled).toBeGreaterThan(150);
      // Zurück in die Mitte: Das Weiterlaufen hört auf.
      await move(h - 40, h / 2, 8);
      const target = page.locator('#main .insa, #main .insb');
      for (let i = 1; i < 10 && !(await target.count()); i++) { await send('touchMove', [{ x, y: h / 2 - 8 * i }]); await page.waitForTimeout(80); }
      await expect(target).toHaveCount(1);
      const at = await scrolled();
      await page.waitForTimeout(500);
      expect(await scrolled()).toBe(at);
      const id = await target.getAttribute('data-id');
      const after = await target.evaluate(e => e.classList.contains('insa'));
      await send('touchEnd', []);
      await expect(page.locator('.toast')).toContainText('Reihenfolge geändert');
      const all = (await ids(page)).split(' ');
      expect(all.indexOf('m1')).toBe(all.indexOf(id) + (after ? 1 : -1));
      expect(all).toHaveLength(40);
    });
  }
});

test('Sicherung laden: letzte Reihenfolge und letztes Anpinnen gelten, Ungültiges schadet nicht', async ({ page }) => {
  await seed(page, [
    note('n1', 'Eins', { updatedAt: 9000, pos: 0, posAt: 1000, pinned: true, pinAt: 1000 }),
    note('n2', 'Zwei', { updatedAt: 9000, pos: 1, posAt: 1000, pinned: false, pinAt: 5000 }),
    note('n3', 'Drei', { updatedAt: 1000, pinned: true }),
  ]);
  await setSort(page, 'manual');
  await tab(page, 'Einstellungen').click();
  const items = [
    note('n1', 'Alt', { updatedAt: 8000, pos: 7, posAt: 2000, pinned: false, pinAt: 2000 }),
    note('n2', 'Alt', { updatedAt: 8000, pos: 3, posAt: 2000, pinned: true, pinAt: 4000 }),
    note('n3', 'Drei neu', { updatedAt: 2000 }),
    note('n4', 'Kaputt', { updatedAt: 1, pos: 'quatsch', posAt: 3000 }),
  ];
  await page.locator('#file').setInputFiles({ name: 's.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'kladde', items })) });
  await expect(page.locator('.dlg h3')).toHaveText('Sicherung laden?');
  await page.locator('.dlg .yes').click();
  await expect(page.locator('.toast')).toContainText('übernommen');
  const s = await stored(page);
  expect(s.n1).toMatchObject({ title: 'Eins', pos: 7 });
  expect(!!s.n1.pinned).toBe(false);
  expect(s.n2).toMatchObject({ title: 'Zwei', pos: 3 });
  expect(!!s.n2.pinned).toBe(false);
  // Ohne Zeitpunkt (ältere Sicherungen) gilt wie bisher die neuere Fassung.
  expect(s.n3.title).toBe('Drei neu');
  expect(!!s.n3.pinned).toBe(false);
  await tab(page, 'Notizen').click();
  await expect(page.locator('#main .item')).toHaveCount(4);
  const all = (await ids(page)).split(' ');
  expect(all.indexOf('n2')).toBeLessThan(all.indexOf('n1'));
});
