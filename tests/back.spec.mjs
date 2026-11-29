// Zurück-Taste: schließt immer nur den obersten Schritt.
import { test, expect, seed, tab, TODAY } from './helpers.mjs';

const note = (id, title, extra = {}) => ({ id, kind: 'note', title, body: 'Text', html: '<div>Text</div>', tags: [], checklist: [], ...extra });
const BASE = [{ id: 'f1', kind: 'folder', sec: 'notes', name: 'Arbeit' }, note('n1', 'Eins', { folderId: 'f1' }), note('n2', 'Zwei', { folderId: 'f1' }), note('n3', 'Drei')];
const card = (page, id) => page.locator(`#main .item[data-id="${id}"]`);
const chip = (page, id) => page.locator(`#folders [data-folder="${id}"]`);
const depth = page => page.evaluate(() => (history.state && history.state.kladde) || 0);
// Anzahl der angelegten Zurück-Schritte: 0 heißt, das nächste „Zurück“ verlässt die App.
const steps = page => expect.poll(() => depth(page));
const back = page => page.evaluate(() => history.back());

async function hold(page, id) {
  const b = await card(page, id).boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await expect(page.locator('#selbar')).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  // Frische Sicherung, damit die Erinnerung beim Öffnen nicht davorliegt.
  await page.addInitScript(t => localStorage.setItem('kladde.lastBackup', String(t)), TODAY.getTime());
  await seed(page, BASE);
});

test('Auswahl: Zurück hebt nur die Auswahl auf, der Ordner bleibt offen', async ({ page }) => {
  await chip(page, 'f1').click();
  await steps(page).toBe(1);
  await hold(page, 'n1');
  await page.waitForTimeout(150);
  // Solange der Finger noch liegt, entsteht kein Schritt (Chrome würde ihn überspringen).
  expect(await depth(page)).toBe(1);
  await page.mouse.up();
  await steps(page).toBe(2);
  await page.waitForTimeout(400);
  await card(page, 'n2').click();
  await expect(page.locator('#selbar .cnt')).toHaveText('2');
  await back(page);
  await expect(page.locator('#selbar')).toHaveCount(0);
  await expect(chip(page, 'f1')).toHaveAttribute('aria-pressed', 'true');
  await expect(card(page, 'n1')).toBeVisible();
  await steps(page).toBe(1);
  await back(page);
  await expect(chip(page, '')).toHaveAttribute('aria-pressed', 'true');
  await expect(card(page, 'n3')).toBeVisible();
  await steps(page).toBe(0);
});

test('Fenster über der Notiz: erst das Fenster, dann die Notiz', async ({ page }) => {
  await card(page, 'n3').click();
  await page.locator('#nt').fill('Drei neu');
  await page.locator('#nbar [data-nb="folder"]').click();
  await page.locator('[data-pnew]').click();
  await expect(page.locator('#fn')).toBeVisible();
  await steps(page).toBe(3);
  await back(page);
  await expect(page.locator('#fn')).toHaveCount(0);
  await expect(page.locator('.dlg')).toHaveCount(1);
  await expect(page.locator('[data-pnew]')).toBeVisible();
  await steps(page).toBe(2);
  await back(page);
  await expect(page.locator('.dlg')).toHaveCount(0);
  await expect(page.locator('#editor')).toHaveClass(/\bopen\b/);
  await steps(page).toBe(1);
  await back(page);
  await expect(page.locator('#editor')).not.toHaveClass(/\bopen\b/);
  await expect(page.locator('#main')).toContainText('Drei neu');
  await steps(page).toBe(0);
});

test('Auswahl und Verschieben-Fenster: erst das Fenster, dann die Auswahl', async ({ page }) => {
  await hold(page, 'n3');
  await page.mouse.up();
  await page.locator('#selbar [data-sa="fol"]').click();
  await steps(page).toBe(2);
  await back(page);
  await expect(page.locator('.dlg')).toHaveCount(0);
  await expect(page.locator('#selbar .cnt')).toHaveText('1');
  await steps(page).toBe(1);
  await back(page);
  await expect(page.locator('#selbar')).toHaveCount(0);
  await steps(page).toBe(0);
});

test('Suche: Zurück leert sie, der Ordner darunter bleibt', async ({ page }) => {
  await chip(page, 'f1').click();
  await steps(page).toBe(1);
  await page.locator('#q').fill('drei');
  await steps(page).toBe(2);
  await back(page);
  await expect(page.locator('#q')).toHaveValue('');
  await expect(chip(page, 'f1')).toHaveAttribute('aria-pressed', 'true');
  await steps(page).toBe(1);
});

test('Mit Knöpfen schließen lässt keine Schritte übrig', async ({ page }) => {
  await chip(page, 'f1').click();
  await hold(page, 'n1');
  await page.mouse.up();
  await steps(page).toBe(2);
  await page.locator('#selbar [data-sa="fol"]').click();
  await steps(page).toBe(3);
  await page.locator('.dlg [data-pf=""]').click();
  await steps(page).toBe(1);
  await card(page, 'n2').click();
  await steps(page).toBe(2);
  await page.locator('#save').click();
  await steps(page).toBe(1);
  await tab(page, 'Zähler').click();
  await steps(page).toBe(0);
  // Schnell hintereinander öffnen und schließen
  await tab(page, 'Notizen').click();
  for (let i = 0; i < 4; i++) {
    await page.locator('#fab').click();
    await page.locator('#cancel').click();
  }
  await steps(page).toBe(0);
  await page.waitForTimeout(1200);
  expect(await depth(page)).toBe(0);
});

test('Nach dem Neuladen bleiben keine alten Schritte übrig', async ({ page }) => {
  await chip(page, 'f1').click();
  await card(page, 'n1').click();
  await steps(page).toBe(2);
  await page.reload();
  await expect(card(page, 'n3')).toBeVisible();
  await steps(page).toBe(0);
  await chip(page, 'f1').click();
  await steps(page).toBe(1);
  await back(page);
  await expect(chip(page, '')).toHaveAttribute('aria-pressed', 'true');
});

test('Zurück springt nicht in der Liste und „Vorwärts“ öffnet nichts', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 400 });
  await card(page, 'n3').evaluate(e => e.scrollIntoView({ block: 'center' }));
  const y = await page.evaluate(() => scrollY);
  expect(y).toBeGreaterThan(0);
  await hold(page, 'n3');
  await page.mouse.up();
  await steps(page).toBe(1);
  await back(page);
  await expect(page.locator('#selbar')).toHaveCount(0);
  expect(await page.evaluate(() => scrollY)).toBe(y);
  await page.evaluate(() => history.forward());
  await page.waitForTimeout(300);
  await steps(page).toBe(0);
  await expect(page.locator('#selbar')).toHaveCount(0);
});
