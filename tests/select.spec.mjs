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
  await seed(page, [note('n1', 'Eins'), note('n2', 'Zwei'), note('n3', 'Drei')]);
});

test('Gedrückt halten startet die Auswahl, ohne die Notiz zu öffnen', async ({ page }) => {
  await longPress(page, card(page, 'n1'));
  await expect(page.locator('#selbar .cnt')).toHaveText('1');
  await expect(card(page, 'n1')).toHaveClass(/\bsel\b/);
  await expect(page.locator('#editor')).not.toHaveClass(/\bopen\b/);

  await card(page, 'n2').click();
  await expect(page.locator('#selbar .cnt')).toHaveText('2');
  await page.locator('#selbar [data-sa="all"]').click();
  await expect(page.locator('#selbar .cnt')).toHaveText('3');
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
