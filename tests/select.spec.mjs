// Mehrfachauswahl: Karte gedrückt halten, weitere antippen, dann Farbe oder Löschen.
import { test, expect, seed, tab, TODAY } from './helpers.mjs';

const note = (id, title) => ({ id, kind: 'note', title, body: 'Text', tags: [], checklist: [] });
const card = (page, id) => page.locator(`#main .item[data-id="${id}"]`);

async function longPress(page, locator) {
  await locator.scrollIntoViewIfNeeded();
  const b = await locator.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await expect(page.locator('#selbar')).toBeVisible();
  await page.mouse.up();
}

test.beforeEach(async ({ page }) => {
  // Frische Sicherung, damit die Erinnerung beim Öffnen nicht davorliegt.
  await page.addInitScript(t => localStorage.setItem('kladde.lastBackup', String(t)), TODAY.getTime());
  await seed(page, [
    note('n1', 'Eins'), note('n2', 'Zwei'), note('n3', 'Drei'),
    { id: 'c1', kind: 'counter', title: 'Urlaub', date: '2026-12-01', mode: 'until', note: '' },
    { id: 'd1', kind: 'dream', title: 'Fliegen', date: '2026-09-01', text: '', symbols: [] },
    { id: 'k1', kind: 'contract', title: 'Handy', cost: '10', interval: 'month', cat: 'phone', start: '2025-02-01', minTerm: 24, renewal: 'monthly', noticeN: 1, noticeU: 'months' },
  ]);
});

test('Gedrückt halten startet die Auswahl, ohne die Notiz zu öffnen', async ({ page }) => {
  await longPress(page, card(page, 'n1'));
  await expect(page.locator('#selbar .cnt')).toHaveText('1');
  await expect(card(page, 'n1')).toHaveClass(/\bsel\b/);
  await expect(page.locator('#editor')).not.toHaveClass(/\bopen\b/);

  await card(page, 'n2').click();
  await expect(page.locator('#selbar .cnt')).toHaveText('2');
  await expect(page.locator('#selall')).toHaveText('Alle auswählen');
  await page.locator('#selall').click();
  await expect(page.locator('#selbar .cnt')).toHaveText('3');
  await expect(page.locator('#selall')).toHaveText('Alle abwählen');
  await page.locator('#selbar [data-sa="x"]').click();
  await expect(page.locator('#selbar')).toHaveCount(0);
});

test('Mehrere löschen und rückgängig machen', async ({ page }) => {
  await longPress(page, card(page, 'n1'));
  await card(page, 'n2').click();
  await page.locator('#selbar [data-sa="del"]').click();
  await expect(card(page, 'n1')).toHaveCount(0);
  await expect(card(page, 'n2')).toHaveCount(0);
  await expect(card(page, 'n3')).toBeVisible();
  await expect(page.locator('#selbar')).toHaveCount(0);

  await page.locator('.toast').getByText('Rückgängig').click();
  await expect(card(page, 'n1')).toBeVisible();
  await expect(card(page, 'n2')).toBeVisible();
});

test('Farbe für mehrere setzen bleibt nach dem Neuladen', async ({ page }) => {
  await longPress(page, card(page, 'n1'));
  await card(page, 'n2').click();
  await page.locator('#selbar [data-sa="col"]').click();
  const pick = page.locator('.dlg .pick[data-col]:not([data-col=""])').first();
  const color = await pick.getAttribute('data-col');
  await pick.click();
  await expect(page.locator('#selbar')).toHaveCount(0);

  await page.reload();
  await expect(card(page, 'n1')).toBeVisible();
  const colors = await page.evaluate(() => {
    const items = JSON.parse(localStorage.getItem('kladde.v1')).items;
    return ['n1', 'n2', 'n3'].map(id => items[id].color || '');
  });
  expect(colors).toEqual([color, color, '']);
});

test('Bereich wechseln beendet die Auswahl', async ({ page }) => {
  await longPress(page, card(page, 'n1'));
  // Die Auswahlleiste liegt über der Navigation, deshalb wird der Tipp direkt ausgelöst.
  await tab(page, 'Zähler').dispatchEvent('click');
  await expect(page.locator('#selbar')).toHaveCount(0);
  await expect(page.locator('body')).not.toHaveClass(/selmode/);
});

for (const width of [320, 360, 412]) {
  test(`„Alle auswählen“ steht oben statt in der Leiste, und die Karten springen nicht (${width} px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await page.reload();
    await tab(page, 'Notizen').click();
    for (const [name, id] of [['Notizen', 'n1'], ['Zähler', 'c1'], ['Träume', 'd1'], ['Verträge', 'k1']]) {
      await tab(page, name).click();
      await expect(page.locator('#selall')).toBeHidden();
      await expect(page.locator('#sortb')).toBeVisible();
      await card(page, id).scrollIntoViewIfNeeded();
      const y = (await card(page, id).boundingBox()).y;
      await longPress(page, card(page, id));
      expect((await card(page, id).boundingBox()).y, name + ' ' + width).toBe(y);
      await expect(page.locator('#sortb')).toBeHidden();
      await expect(page.locator('#selbar [data-sa="all"]')).toHaveCount(0);
      for (const b of await page.locator('#selall,#selbar button:visible').all()) await expect(b).toBeInViewport({ ratio: 1 });
      // Kein Knopf ist zu schmal für seine Beschriftung.
      expect(await page.locator('#selbar button:visible').evaluateAll(l => l.filter(e => e.scrollWidth > e.clientWidth).map(e => e.textContent))).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      if (id === 'n1') await page.locator('#selall').click();
      // Alles gewählt: Der Knopf hebt die Auswahl wieder auf.
      await expect(page.locator('#selall')).toHaveText('Alle abwählen');
      await page.locator('#selall').click();
      await expect(page.locator('#selbar')).toHaveCount(0);
      await expect(page.locator('#selall')).toBeHidden();
      await expect(page.locator('#sortb')).toBeVisible();
    }
  });
}
