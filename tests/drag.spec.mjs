// Ziehen in Ordner: Karte gedrückt halten und auf einen Ordner ziehen. Scrollen, Wischen und Auswahl müssen unverändert bleiben.
import { test, expect, seed, tab, TODAY } from './helpers.mjs';

const OLD = new Date('2026-03-05T10:00:00+01:00').getTime();
const note = (id, title, extra = {}) => ({ id, kind: 'note', title, body: 'Text', html: '<div>Text</div>', tags: [], checklist: [], updatedAt: OLD, ...extra });
const folder = (id, name, extra = {}) => ({ id, kind: 'folder', sec: 'notes', name, ...extra });
const many = (n, extra = {}) => Array.from({ length: n }, (_, i) => note('m' + i, 'Notiz Nummer ' + i, { updatedAt: OLD - i * 1000, ...extra }));
const BASE = [folder('f1', 'Arbeit'), folder('f2', 'Privat'), note('n1', 'Eins'), note('n2', 'Zwei'), note('n3', 'Drei')];

const card = (page, id) => page.locator(`#main .item[data-id="${id}"]`);
const chip = (page, id) => page.locator(`#folders [data-folder="${id}"]`);
const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem('kladde.v1')).items);
const folderIds = async (page, ...ids) => { const s = await stored(page); return ids.map(id => s[id].folderId); };
const scrollY = page => page.evaluate(() => Math.round(window.scrollY));
async function center(locator) {
  const b = await locator.boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/* Maus: halten, bis die Auswahl da ist, dann ein Stück bewegen, damit das Ziehen beginnt */
async function grab(page, id) {
  const p = await center(card(page, id));
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.waitForTimeout(600);
  await expect(page.locator('#selbar')).toBeVisible();
  await page.mouse.move(p.x, p.y - 20, { steps: 4 });
  await expect(page.locator('#ghost')).toBeVisible();
}
async function dragTo(page, target) {
  const p = await center(target);
  await page.mouse.move(p.x, p.y, { steps: 8 });
  await expect(target).toHaveClass(/\bover\b/);
}

/* Finger: geht durch die echte Gestenerkennung des Browsers (Scrollen, Abbruch durch pointercancel) */
async function finger(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  let at = null;
  return {
    down: async p => { at = p; await send('touchStart', [p]); },
    move: async (p, steps = 10) => {
      const from = at;
      for (let i = 1; i <= steps; i++) {
        at = { x: from.x + (p.x - from.x) * i / steps, y: from.y + (p.y - from.y) * i / steps };
        await send('touchMove', [at]);
        await page.waitForTimeout(16);
      }
    },
    up: () => send('touchEnd', []),
  };
}

test.beforeEach(async ({ page }) => {
  // Frische Sicherung, damit die Erinnerung beim Öffnen nicht davorliegt.
  await page.addInitScript(t => localStorage.setItem('kladde.lastBackup', String(t)), TODAY.getTime());
});

test.describe('Maus', () => {
  test('In einen Ordner ziehen: Datum bleibt, Rückgängig geht, Notiz öffnet sich nicht', async ({ page }) => {
    await seed(page, BASE);
    await grab(page, 'n1');
    await expect(page.locator('#ghost')).toHaveText('Eins');
    await dragTo(page, chip(page, 'f1'));
    await expect(page.locator('#ghost')).toHaveText('In „Arbeit“');
    await page.mouse.up();
    await expect(page.locator('.toast')).toContainText('1 Eintrag in „Arbeit“ verschoben');
    await expect(page.locator('#ghost')).toHaveCount(0);
    await expect(page.locator('#selbar')).toHaveCount(0);
    await expect(page.locator('#editor')).not.toHaveClass(/\bopen\b/);
    await expect(chip(page, '')).toHaveAttribute('aria-pressed', 'true');
    const s = await stored(page);
    expect(s.n1).toMatchObject({ folderId: 'f1', updatedAt: OLD });
    expect(s.n2.folderId).toBeUndefined();

    await page.locator('.toast').getByText('Rückgängig').click();
    expect(await folderIds(page, 'n1')).toEqual([undefined]);
    // Danach funktioniert Antippen wieder ganz normal.
    await page.waitForTimeout(400);
    await card(page, 'n1').click();
    await expect(page.locator('#editor')).toHaveClass(/\bopen\b/);
  });

  test('Mehrere ausgewählte Karten zusammen ziehen', async ({ page }) => {
    await seed(page, BASE);
    const p = await center(card(page, 'n1'));
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await expect(page.locator('#selbar')).toBeVisible();
    await page.mouse.up();
    await card(page, 'n2').click();
    await expect(page.locator('#selbar .cnt')).toHaveText('2');
    await grab(page, 'n2');
    await expect(page.locator('#ghost')).toHaveText('2 Einträge');
    await dragTo(page, chip(page, 'f2'));
    await page.mouse.up();
    expect(await folderIds(page, 'n1', 'n2', 'n3')).toEqual(['f2', 'f2', undefined]);
  });

  test('Eine noch nicht ausgewählte Karte kommt beim Ziehen dazu', async ({ page }) => {
    await seed(page, BASE);
    const p = await center(card(page, 'n1'));
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await expect(page.locator('#selbar')).toBeVisible();
    await page.mouse.up();
    await grab(page, 'n3');
    await expect(page.locator('#ghost')).toHaveText('2 Einträge');
    await dragTo(page, chip(page, 'f1'));
    await page.mouse.up();
    expect(await folderIds(page, 'n1', 'n2', 'n3')).toEqual(['f1', undefined, 'f1']);
  });

  test('Daneben loslassen und Escape ändern nichts, die Auswahl bleibt', async ({ page }) => {
    await seed(page, BASE);
    await grab(page, 'n1');
    const p = await center(card(page, 'n2'));
    await page.mouse.move(p.x, p.y, { steps: 5 });
    await page.mouse.up();
    await expect(page.locator('#ghost')).toHaveCount(0);
    await expect(page.locator('#selbar .cnt')).toHaveText('1');
    await page.waitForTimeout(400);

    await grab(page, 'n1');
    await dragTo(page, chip(page, 'f1'));
    await page.keyboard.press('Escape');
    await expect(page.locator('#ghost')).toHaveCount(0);
    await expect(page.locator('body')).not.toHaveClass(/dragging/);
    await page.mouse.up();
    await expect(page.locator('#selbar .cnt')).toHaveText('1');
    await expect(page.locator('#editor')).not.toHaveClass(/\bopen\b/);
    expect(await folderIds(page, 'n1', 'n2', 'n3')).toEqual([undefined, undefined, undefined]);
  });

  test('Auf „Alle Notizen“ ziehen nimmt aus dem Ordner', async ({ page }) => {
    await seed(page, [...BASE, note('n4', 'Vier', { folderId: 'f1' })]);
    await chip(page, 'f1').click();
    await grab(page, 'n4');
    await dragTo(page, chip(page, ''));
    await expect(page.locator('#ghost')).toHaveText('Aus dem Ordner nehmen');
    await page.mouse.up();
    await expect(page.locator('.toast')).toContainText('aus dem Ordner genommen');
    expect(await folderIds(page, 'n4')).toEqual([undefined]);
  });

  test('Auf „+“ ziehen legt einen Ordner an, Abbrechen verschiebt nichts', async ({ page }) => {
    await seed(page, [note('n1', 'Eins')]);
    const plus = page.locator('#folders [data-fnew]');
    await grab(page, 'n1');
    await dragTo(page, plus);
    await page.mouse.up();
    await page.locator('.dlg .no').click();
    expect(await folderIds(page, 'n1')).toEqual([undefined]);
    await page.waitForTimeout(400);

    await grab(page, 'n1');
    await dragTo(page, plus);
    await page.mouse.up();
    await page.locator('#fn').fill('Neu');
    await page.locator('#fn').press('Enter');
    await expect(page.locator('.toast')).toContainText('1 Eintrag in „Neu“ verschoben');
    await expect(card(page, 'n1').locator('.ftag')).toHaveText('Neu');
  });

  test('Viele Ordner: Zeile läuft am Rand von selbst weiter', async ({ page }) => {
    const folders = Array.from({ length: 12 }, (_, i) => folder('f' + i, 'Ordner Nummer ' + i));
    await seed(page, [...folders, note('n1', 'Eins')]);
    await expect(chip(page, 'f11')).not.toBeInViewport();
    await grab(page, 'n1');
    const row = await page.locator('#folders').boundingBox();
    await page.mouse.move(row.x + row.width - 12, row.y + row.height / 2, { steps: 5 });
    // Der ganze Weg dauert schon ohne Last knapp 5 Sekunden.
    await expect(chip(page, 'f11')).toBeInViewport({ ratio: 1, timeout: 15000 });
    await dragTo(page, chip(page, 'f11'));
    await page.mouse.up();
    expect(await folderIds(page, 'n1')).toEqual(['f11']);
  });

  test('Beim Suchen gibt es keine Ordnerzeile, also auch kein Ziehen', async ({ page }) => {
    await seed(page, BASE);
    await page.locator('#q').fill('eins');
    await expect(page.locator('#sub')).toContainText('Treffer');
    const p = await center(card(page, 'n1'));
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await expect(page.locator('#selbar')).toBeVisible();
    await page.mouse.move(p.x + 60, p.y + 60, { steps: 5 });
    await expect(page.locator('#ghost')).toHaveCount(0);
    await page.mouse.up();
  });
});

test.describe('Finger', () => {
  for (const view of ['Kacheln', 'Liste']) {
    test(`Halten und ziehen verschiebt, ohne zu scrollen (${view})`, async ({ page }) => {
      await seed(page, [folder('f1', 'Arbeit'), ...many(30)]);
      if (view === 'Liste') await page.locator('#vt').click();
      const f = await finger(page);
      await f.down(await center(card(page, 'm1')));
      await expect(page.locator('#selbar')).toBeVisible();
      await page.waitForTimeout(100);
      await f.move(await center(chip(page, 'f1')), 20);
      await expect(chip(page, 'f1')).toHaveClass(/\bover\b/);
      expect(await scrollY(page)).toBe(0);
      await f.up();
      await expect(page.locator('.toast')).toContainText('1 Eintrag in „Arbeit“ verschoben');
      await expect(page.locator('#editor')).not.toHaveClass(/\bopen\b/);
      expect(await folderIds(page, 'm1', 'm2')).toEqual(['f1', undefined]);
    });
  }

  test('Weiter unten: Ordnerzeile kommt nach oben, die Karten springen nicht', async ({ page }) => {
    await seed(page, [folder('f1', 'Arbeit'), ...many(40)]);
    await page.evaluate(() => window.scrollTo(0, 900));
    await expect(chip(page, 'f1')).not.toBeInViewport();
    const id = await page.evaluate(() => document.elementFromPoint(100, 450).closest('.item[data-id]')?.dataset.id
      || document.elementFromPoint(100, 480).closest('.item[data-id]').dataset.id);
    const y0 = await scrollY(page);
    const start = await center(card(page, id));
    const f = await finger(page);
    await f.down(start);
    await expect(page.locator('#selbar')).toBeVisible();
    await page.waitForTimeout(100);
    await f.move({ x: start.x, y: start.y - 40 });
    await expect(chip(page, 'f1')).toBeInViewport({ ratio: 1 });
    expect((await center(card(page, id))).y).toBeCloseTo(start.y, 0);
    await f.move(await center(chip(page, 'f1')), 20);
    await expect(chip(page, 'f1')).toHaveClass(/\bover\b/);
    expect(await scrollY(page)).toBe(y0);
    await f.up();
    await expect(page.locator('.toast')).toContainText('verschoben');
    expect(await folderIds(page, id)).toEqual(['f1']);
    await expect(page.locator('#folders')).not.toHaveClass(/float/);
  });

  test('Normales Scrollen geht wie immer und startet nichts', async ({ page }) => {
    await seed(page, [folder('f1', 'Arbeit'), ...many(40)]);
    const f = await finger(page);
    const p = await center(card(page, 'm6'));
    await f.down(p);
    await f.move({ x: p.x, y: p.y - 250 }, 12);
    await f.up();
    await expect.poll(() => scrollY(page)).toBeGreaterThan(100);
    await page.waitForTimeout(600);
    await expect(page.locator('#selbar')).toHaveCount(0);
    await expect(page.locator('#ghost')).toHaveCount(0);
  });

  test('In der Auswahl lässt sich weiter scrollen', async ({ page }) => {
    await seed(page, [folder('f1', 'Arbeit'), ...many(40)]);
    const f = await finger(page);
    await f.down(await center(card(page, 'm1')));
    await expect(page.locator('#selbar')).toBeVisible();
    await f.up();
    await expect(page.locator('#selbar .cnt')).toHaveText('1');
    const p = await center(card(page, 'm6'));
    await f.down(p);
    await f.move({ x: p.x, y: p.y - 250 }, 12);
    await f.up();
    await expect.poll(() => scrollY(page)).toBeGreaterThan(100);
    await expect(page.locator('#selbar .cnt')).toHaveText('1');
    expect(await folderIds(page, 'm1', 'm6')).toEqual([undefined, undefined]);
  });

  test('Wischen zum Löschen in der Liste geht weiter', async ({ page }) => {
    await seed(page, BASE);
    await page.locator('#vt').click();
    const f = await finger(page);
    const p = await center(card(page, 'n1'));
    await f.down({ x: p.x + 130, y: p.y });
    await f.move({ x: p.x - 170, y: p.y }, 15);
    await f.up();
    await expect(page.locator('.toast')).toContainText('Notiz gelöscht');
    await expect(card(page, 'n1')).toHaveCount(0);
    await expect(page.locator('#ghost')).toHaveCount(0);
  });

  for (const sort of ['updated', 'manual']) {
    test('Kachel nach links schieben zeigt die rote Leiste, erst Antippen löscht (' + sort + ')', async ({ page }) => {
      await seed(page, [...BASE, ...many(6)]);
      if (sort === 'manual') {
        await page.locator('#sortb').click();
        await page.locator('.dlg [data-sort="manual"]').click();
      }
      const f = await finger(page);
      const del = id => page.locator(`[data-del="${id}"]`);
      const x = id => card(page, id).evaluate(e => Math.round(new DOMMatrix(getComputedStyle(e).transform).e));
      const swipe = async (id, dx) => {
        // Nach dem Loslassen werden Klicks kurz ignoriert, und die Karte gleitet noch.
        await page.waitForTimeout(450);
        const p = await center(card(page, id));
        await f.down(p);
        await f.move({ x: p.x + dx, y: p.y }, 12);
        await f.up();
      };
      await card(page, 'n1').scrollIntoViewIfNeeded();
      await expect(del('n1')).toBeHidden();

      // Nur ein kleines Stück: Die Kachel geht zurück.
      await swipe('n1', -20);
      await expect.poll(() => x('n1')).toBe(0);
      await expect(del('n1')).toBeHidden();

      // Auch sehr weites Schieben löscht nicht, die Leiste bleibt schmal und ganz zu sehen.
      await swipe('n1', -150);
      await expect.poll(() => x('n1')).toBe(-60);
      await expect(del('n1')).toBeInViewport({ ratio: 1 });
      const b = await del('n1').boundingBox(), li = await page.locator('#main li:has(> .item[data-id="n1"])').boundingBox();
      expect(Math.round(b.width)).toBe(60);
      expect(Math.abs(b.x + b.width - li.x - li.width)).toBeLessThan(1);
      expect(Math.abs(b.height - li.height)).toBeLessThan(1);
      await expect(card(page, 'n1')).toHaveCount(1);
      await expect(page.locator('.toast', { hasText: 'gelöscht' })).toHaveCount(0);
      await expect(page.locator('#selbar')).toHaveCount(0);
      await expect(page.locator('#editor')).not.toHaveClass(/\bopen\b/);

      // Ein Tipp auf die Kachel schließt die Leiste nur, auch auf der Nadel.
      await page.waitForTimeout(450);
      await card(page, 'n1').locator('.cpin').click({ force: true });
      await expect.poll(() => x('n1')).toBe(0);
      await expect(page.locator('#editor')).not.toHaveClass(/\bopen\b/);
      await expect(card(page, 'n1').locator('.cpin')).toHaveAttribute('aria-pressed', 'false');

      // Es ist immer nur eine offen. Zurückschieben geht auch.
      await swipe('n1', -90);
      await expect.poll(() => x('n1')).toBe(-60);
      await swipe('m1', -90);
      await expect.poll(() => x('m1')).toBe(-60);
      await expect.poll(() => x('n1')).toBe(0);
      await swipe('m1', 80);
      await expect.poll(() => x('m1')).toBe(0);

      // Löschen und Rückgängig
      await swipe('n1', -90);
      await expect.poll(() => x('n1')).toBe(-60);
      await page.waitForTimeout(450);
      await del('n1').click();
      await expect(page.locator('.toast')).toContainText('Notiz gelöscht');
      await expect(card(page, 'n1')).toHaveCount(0);
      await expect(page.locator('#folders [data-trash] small')).toHaveText('1');
      await page.locator('.toast').getByText('Rückgängig').click();
      await expect(card(page, 'n1')).toBeVisible();
      await expect.poll(() => x('n1')).toBe(0);
    });
  }

  test('Kacheln schieben geht in allen Bereichen, aber nicht beim Auswählen und nicht im Papierkorb', async ({ page }) => {
    const c = (id, kind, extra) => ({ id, kind, title: id, updatedAt: OLD, ...extra });
    const AREAS = [
      ['Zähler', 'c', 'counter', { date: '2026-09-01', mode: 'since', note: '' }],
      ['Träume', 'd', 'dream', { date: '2026-09-01', text: '', symbols: [] }],
      ['Verträge', 'k', 'contract', { cost: '10', interval: 'month', cat: 'phone', start: '2025-02-01', minTerm: 24, renewal: 'monthly', noticeN: 1, noticeU: 'months' }],
    ];
    await seed(page, AREAS.flatMap(([, p, kind, x]) => [c(p + '1', kind, x), c(p + '2', kind, x)]));
    const f = await finger(page);
    const swipe = async id => {
      await page.waitForTimeout(450);
      const p = await center(card(page, id));
      await f.down(p);
      await f.move({ x: p.x - 90, y: p.y }, 12);
      await f.up();
    };
    for (const [name, p] of AREAS) {
      await tab(page, name).click();
      await swipe(p + '1');
      await expect(page.locator(`[data-del="${p}1"]`)).toBeVisible();
      await page.waitForTimeout(450);
      await page.locator(`[data-del="${p}1"]`).click();
      await expect(card(page, p + '1')).toHaveCount(0);
      // Beim Auswählen bleibt die Kachel stehen.
      await f.down(await center(card(page, p + '2')));
      await expect(page.locator('#selbar')).toBeVisible();
      await f.up();
      await swipe(p + '2');
      await expect(page.locator(`[data-del="${p}2"]`)).toBeHidden();
      await expect(page.locator('#selbar [data-sa="del"]')).toBeVisible();
      await page.locator('#selbar [data-sa="x"]').click();
      await page.locator('#folders [data-trash]').click();
      await expect(card(page, p + '1')).toBeVisible();
      await swipe(p + '1');
      await expect(page.locator('#main [data-del]')).toHaveCount(0);
      await expect(card(page, p + '1')).toBeVisible();
    }
  });

  test('Senkrecht scrollen schiebt keine Kachel, und Scrollen schließt die rote Leiste', async ({ page }) => {
    await seed(page, many(40));
    const f = await finger(page);
    let p = await center(card(page, 'm6'));
    await f.down(p);
    await f.move({ x: p.x - 30, y: p.y - 250 }, 12);
    await f.up();
    await expect.poll(() => scrollY(page)).toBeGreaterThan(100);
    await expect(page.locator('#main .sw')).toHaveCount(0);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(450);
    p = await center(card(page, 'm1'));
    await f.down(p);
    await f.move({ x: p.x - 90, y: p.y }, 12);
    await f.up();
    await expect(page.locator('#main .sw')).toHaveCount(1);
    await page.waitForTimeout(450);
    await page.evaluate(() => window.scrollTo(0, 200));
    await expect(page.locator('#main .sw')).toHaveCount(0);
    await expect(page.locator('#main .item')).toHaveCount(40);
  });

  test('Zähler lassen sich genauso ziehen', async ({ page }) => {
    await seed(page, [
      folder('f5', 'Gesundheit', { sec: 'counters' }),
      { id: 'c1', kind: 'counter', title: 'Sport', date: '2026-09-01', mode: 'since', note: '', updatedAt: OLD },
    ]);
    await tab(page, 'Zähler').click();
    const f = await finger(page);
    await f.down(await center(card(page, 'c1')));
    await expect(page.locator('#selbar')).toBeVisible();
    await page.waitForTimeout(100);
    await f.move(await center(chip(page, 'f5')), 15);
    await f.up();
    await expect(page.locator('.toast')).toContainText('1 Eintrag in „Gesundheit“ verschoben');
    expect(await folderIds(page, 'c1')).toEqual(['f5']);
  });
});

test('Beim Start der Auswahl verrutschen keine Karten', async ({ page }) => {
  await seed(page, many(30));
  const tops = () => page.locator('#main .item').evaluateAll(l => l.map(e => Math.round(e.getBoundingClientRect().top)));
  const before = await tops();
  const p = await center(card(page, 'm0'));
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await expect(page.locator('#selbar')).toBeVisible();
  expect(await tops()).toEqual(before);
  await page.mouse.up();
});
