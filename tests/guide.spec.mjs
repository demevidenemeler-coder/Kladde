// Anleitung beim ersten Öffnen und in den Optionen, Hinweis fürs iPhone, Vertrag auf schmalen Handys.
import { test, expect, seed, tab, group } from './helpers.mjs';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const NOTE = { id: 'n1', kind: 'note', title: 'Notiz', body: 'x', html: 'x', tags: [], checklist: [] };
const asApp = page => page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
const banner = page => page.locator('#top [data-ios]');

test.describe('Erstes Öffnen', () => {
  test.use({ intro: true });

  test('Android: Anleitung kommt einmal und verdeckt danach nichts mehr', async ({ page }) => {
    await page.goto('./');
    const g = page.locator('.dlg .guide');
    await expect(g).toContainText('Willkommen');
    await expect(g).toContainText('Auf Android');
    await expect(g).not.toContainText('iPhone');
    await expect(g).toContainText('nur auf deinem Gerät');
    // Ungelesen geschlossen: Sie kommt wieder.
    await page.reload();
    await expect(g).toBeVisible();
    await g.locator('.no').click();
    await expect(g).toHaveCount(0);
    await page.reload();
    await expect(page.locator('#fab')).toBeVisible();
    await expect(g).toHaveCount(0);
    await expect(banner(page)).toHaveCount(0);
  });

  test('Die Zurück-Taste schließt die Anleitung', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('.dlg .guide')).toBeVisible();
    // Chrome legt den Zurück-Schritt erst nach einer Berührung verlässlich an.
    await page.locator('.dlg .guide h3').click();
    await expect.poll(() => page.evaluate(() => history.state && history.state.kladde)).toBe(1);
    await page.evaluate(() => history.back());
    await expect(page.locator('.dlg')).toHaveCount(0);
    await page.reload();
    await expect(page.locator('#fab')).toBeVisible();
    await expect(page.locator('.dlg')).toHaveCount(0);
  });

  test('Wer schon Einträge hat, sieht sie nicht', async ({ page }) => {
    await page.goto('./');
    await page.locator('.dlg .no').click();
    await page.evaluate(() => localStorage.removeItem('kladde.intro'));
    await seed(page, [NOTE]);
    await expect(page.locator('.dlg')).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('kladde.intro'))).toBe('1');
  });

  test('Geteilter Text geht vor', async ({ page }) => {
    await page.goto('./?text=Hallo');
    await expect(page.locator('#nt')).toBeVisible();
    await expect(page.locator('.dlg')).toHaveCount(0);
  });

  test.describe('iPhone', () => {
    test.use({ userAgent: IPHONE });

    test('In Safari zuerst zum Home-Bildschirm', async ({ page }) => {
      await page.goto('./');
      const g = page.locator('.dlg .guide');
      await expect(g).toContainText('Füge die Kladde erst zum Home-Bildschirm hinzu');
      await expect(g).not.toContainText('Auf Android');
      await g.locator('.no').click();
      await expect(banner(page)).toBeVisible();
    });

    test('In der App ohne den Teil zum Hinzufügen', async ({ page }) => {
      await asApp(page);
      await page.goto('./');
      await expect(page.locator('.dlg .guide')).toContainText('Sichern ist wichtig');
      await expect(page.locator('.dlg .guide')).not.toContainText('Home-Bildschirm');
      await page.locator('.dlg .no').click();
      await expect(banner(page)).toHaveCount(0);
    });
  });
});

test.describe('iPhone-Hinweis', () => {
  test.use({ userAgent: IPHONE });

  test('Steht in Safari in jedem Bereich und erklärt, wie Einträge mitkommen', async ({ page }) => {
    await page.goto('./');
    await banner(page).click();
    await expect(page.locator('.dlg .guide')).toContainText('eigenen Speicher');
    await expect(page.locator('.dlg .guide')).not.toContainText('schon Einträge');
    await page.locator('.dlg .no').click();
    await seed(page, [NOTE]);
    for (const n of ['Notizen', 'Zähler', 'Träume', 'Verträge']) {
      await tab(page, n).click();
      await expect(banner(page)).toBeVisible();
    }
    await banner(page).click();
    await expect(page.locator('.dlg .guide')).toContainText('Du hast hier schon Einträge?');
    await page.locator('.dlg .no').click();
    await tab(page, 'Einstellungen').click();
    await group(page, 'help');
    await expect(page.locator('#g-help')).toContainText('Du hast hier schon Einträge?');
  });

  test('Die Optionen sagen, was auf dem iPhone nicht geht', async ({ page }) => {
    await page.addInitScript(() => { navigator.canShare = () => true; });
    await asApp(page);
    await seed(page, [NOTE]);
    await tab(page, 'Einstellungen').click();
    await group(page, 'help');
    await expect(page.locator('#g-help')).toContainText('Was auf dem iPhone und iPad nicht geht');
    await expect(page.locator('#g-help')).toContainText('Kurzbefehle');
    await group(page, 'privacy');
    await expect(page.locator('#g-privacy')).toContainText('Das geht auf dem iPhone und iPad nicht.');
    await expect(page.locator('#g-privacy')).not.toContainText('kommt nur auf deinem Handy an');
    await group(page, 'backup');
    await expect(page.locator('#g-backup')).toContainText('In Dateien sichern');
    await expect(page.locator('#g-backup')).not.toContainText('Android');
  });

  test('Fehlt in der App', async ({ page }) => {
    await asApp(page);
    await seed(page, [NOTE]);
    await expect(page.locator('#main .item')).toBeVisible();
    await expect(banner(page)).toHaveCount(0);
  });
});

for (const [name, touch, want] of [['iPad, das sich als Mac ausgibt', 5, 1], ['Mac ohne Touchscreen', 0, 0]]) {
  test('Hinweis: ' + name, async ({ page }) => {
    await page.addInitScript(t => {
      Object.defineProperty(navigator, 'platform', { value: 'MacIntel' });
      Object.defineProperty(navigator, 'maxTouchPoints', { value: t });
    }, touch);
    await seed(page, [NOTE]);
    await expect(page.locator('#main .item')).toBeVisible();
    await expect(banner(page)).toHaveCount(want);
  });
}

test('Optionen: Die Anleitung erklärt beide Handys, Sichern und Handywechsel', async ({ page }) => {
  await seed(page, [NOTE]);
  await tab(page, 'Einstellungen').click();
  await group(page, 'help');
  for (const t of ['Auf dem iPhone', 'Auf Android', 'Deine Einträge', 'Sichern ist wichtig', 'Neues Handy']) await expect(page.locator('#g-help')).toContainText(t);
  await expect(page.locator('#g-help')).not.toContainText('Du hast hier schon Einträge?');
  await expect(page.locator('#g-help')).not.toContainText('nicht geht');
  await group(page, 'privacy');
  await expect(page.locator('#g-privacy')).toContainText('kommt nur auf deinem Handy an');
});

for (const width of [320, 360, 412]) {
  test.describe('Breite ' + width, () => {
    test.use({ viewport: { width, height: 568 } });

    test('Vertrag: Auswahlfelder zeigen ihren Text ganz, Meldungen verdecken keine Felder', async ({ page }) => {
      await page.goto('./');
      await tab(page, 'Verträge').click();
      await page.locator('#fab').click();
      for (const id of ['kiv', 'km', 'ku']) {
        const r = await page.locator('#' + id).evaluate(e => {
          const s = getComputedStyle(e), x = document.createElement('canvas').getContext('2d');
          x.font = s.font;
          // 20 px bleiben für den Pfeil frei.
          return e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) - Math.max(...[...e.options].map(o => x.measureText(o.text).width));
        });
        expect(r, id).toBeGreaterThanOrEqual(id === 'ku' ? 20 : 0);
      }
      await page.locator('#kcat [data-cat="phone"]').click();
      await expect(page.locator('#ktyp')).toHaveText('Typische Werte für Handy & Internet eingesetzt – bitte prüfen');
      await expect(page.locator('#km')).toHaveValue('24');
      await expect(page.locator('.toast')).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

      // „Gespeichert“ bleibt in der Liste stehen, aber nicht über dem nächsten Eintrag.
      await page.locator('#kt').fill('Handy');
      await page.locator('#save').click();
      await expect(page.locator('.toast')).toContainText('Gespeichert');
      await page.locator('#main .item h3').click();
      await expect(page.locator('#editor')).toHaveClass(/\bopen\b/);
      await expect(page.locator('.toast')).toHaveCount(0);
    });

    test('Anleitung passt auf das Handy und lässt sich ganz lesen', async ({ browser }) => {
      const ctx = await browser.newContext({ userAgent: IPHONE, viewport: { width, height: 568 }, locale: 'de-DE' });
      const p = await ctx.newPage();
      await p.goto('./');
      const box = p.locator('.dlg .guide');
      const r = await box.boundingBox();
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.y + r.height).toBeLessThanOrEqual(568);
      expect(await box.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
      expect(await box.evaluate(e => e.scrollTop)).toBe(0);
      await box.locator('.no').scrollIntoViewIfNeeded();
      await expect(box.locator('.no')).toBeInViewport({ ratio: 1 });
      await ctx.close();
    });
  });
}
