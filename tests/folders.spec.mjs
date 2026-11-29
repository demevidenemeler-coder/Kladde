// Ordner: anlegen, umbenennen, löschen, verschieben, Suche, Papierkorb, Sicherung.
import { readFile } from 'node:fs/promises';
import { test, expect, seed, tab, TODAY, tool, group } from './helpers.mjs';

const OLD = new Date('2026-03-05T10:00:00+01:00').getTime();
const note = (id, title, extra = {}) => ({ id, kind: 'note', title, body: 'Text', html: '<div>Text</div>', tags: [], checklist: [], updatedAt: OLD, ...extra });
const folder = (id, name, extra = {}) => ({ id, kind: 'folder', sec: 'notes', name, ...extra });
const card = (page, id) => page.locator(`#main .item[data-id="${id}"]`);
const chip = (page, id) => page.locator(`#folders [data-folder="${id}"]`);
const chipByName = (page, name) => page.locator('#folders [data-folder]').filter({ hasText: name });
const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem('kladde.v1')).items);

async function hold(page, locator, result) {
  await locator.scrollIntoViewIfNeeded();
  const b = await locator.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await expect(result).toBeVisible();
  await page.mouse.up();
}
const selectCard = (page, id) => hold(page, card(page, id), page.locator('#selbar'));

async function importBackup(page, items) {
  await tab(page, 'Einstellungen').click();
  await page.locator('#file').setInputFiles({ name: 's.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'kladde', items })) });
  await expect(page.locator('.dlg h3')).toHaveText('Sicherung laden?');
}

test.beforeEach(async ({ page }) => {
  // Frische Sicherung, damit die Erinnerung beim Öffnen nicht davorliegt.
  await page.addInitScript(t => localStorage.setItem('kladde.lastBackup', String(t)), TODAY.getTime());
});

test.describe('Anlegen, bearbeiten, löschen', () => {
  test('Neuer Ordner wird gewählt, neue Notizen landen darin', async ({ page }) => {
    await seed(page, [note('n1', 'Alte Notiz')]);
    await expect(chip(page, '')).toHaveText('Alle Notizen');
    await page.locator('[data-fnew]').click();
    await page.locator('#fn').fill('  Arbeit  ');
    await page.locator('.dlg .pick[data-col="green"]').click();
    await page.locator('.dlg .yes').click();

    await expect(chipByName(page, 'Arbeit')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#main')).toContainText('Dieser Ordner ist leer');
    await page.locator('#fab').click();
    await page.locator('#nt').fill('Besprechung');
    await page.locator('#save').click();
    await expect(page.locator('#main')).toContainText('Besprechung');
    await expect(card(page, 'n1')).toHaveCount(0);

    await page.reload();
    await expect(page.locator('#main')).toContainText('Alte Notiz');
    await chipByName(page, 'Arbeit').click();
    await expect(page.locator('#main .item')).toHaveCount(1);
    await expect(page.locator('#main')).toContainText('Besprechung');
    const f = Object.values(await stored(page)).find(i => i.kind === 'folder');
    expect(f).toMatchObject({ name: 'Arbeit', color: 'green', sec: 'notes' });
  });

  test('Viele Ordner: der neue ist in der Zeile zu sehen', async ({ page }) => {
    await seed(page, Array.from({ length: 12 }, (_, i) => folder('f' + i, 'Ordner Nummer ' + i)));
    await page.locator('[data-fnew]').click();
    await page.locator('#fn').fill('Zuletzt');
    await page.locator('#fn').press('Enter');
    await expect(chipByName(page, 'Zuletzt')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('[data-fedit]')).toBeInViewport({ ratio: 1 });
  });

  test('Ordner ohne Farbe übernimmt nicht die Farbe der Karte', async ({ page }) => {
    await seed(page, [folder('f1', 'Arbeit'), note('n1', 'Rot', { folderId: 'f1', color: 'red' })]);
    const [icon, muted] = await card(page, 'n1').locator('.ftag').evaluate(el =>
      [getComputedStyle(el.querySelector('svg')).color, getComputedStyle(el).color]);
    expect(icon).toBe(muted);
  });

  test('Leerer und doppelter Name werden abgelehnt', async ({ page }) => {
    await seed(page, [folder('f1', 'Arbeit')]);
    await page.locator('[data-fnew]').click();
    await page.locator('#fn').fill('   ');
    await page.locator('#fn').press('Enter');
    await expect(page.locator('#fne')).toContainText('Bitte gib einen Namen ein');
    await page.locator('#fn').fill('arbeit');
    await page.locator('#fn').press('Enter');
    await expect(page.locator('#fne')).toContainText('gibt es hier schon');
    await page.keyboard.press('Escape');
    await expect(page.locator('.dlg')).toHaveCount(0);
    await expect(page.locator('#folders [data-folder]')).toHaveCount(2);
  });

  test('Gedrückt halten: umbenennen', async ({ page }) => {
    await seed(page, [folder('f1', 'Arbeit'), note('n1', 'Eins', { folderId: 'f1' })]);
    await hold(page, chip(page, 'f1'), page.locator('#fn'));
    await expect(page.locator('.dlg h3')).toHaveText('Ordner bearbeiten');
    await page.locator('#fn').fill('Büro');
    await page.locator('.dlg .yes').click();
    await expect(chip(page, 'f1')).toContainText('Büro');
    // Das Loslassen darf den Ordner nicht zusätzlich auswählen.
    await expect(chip(page, '')).toHaveAttribute('aria-pressed', 'true');
    await chip(page, 'f1').click();
    await expect(card(page, 'n1')).toBeVisible();
  });

  test('Löschen behält den Inhalt, Rückgängig bringt den Ordner zurück', async ({ page }) => {
    await seed(page, [folder('f1', 'Arbeit'), note('n1', 'Eins', { folderId: 'f1' }), note('n2', 'Zwei')]);
    await chip(page, 'f1').click();
    await expect(card(page, 'n2')).toHaveCount(0);
    await page.locator('[data-fedit="f1"]').click();
    await page.locator('[data-fdel]').click();
    await expect(page.locator('.dlg p')).toContainText('1 Eintrag darin bleibt erhalten');
    await page.locator('.dlg .yes').click();

    await expect(chip(page, 'f1')).toHaveCount(0);
    await expect(card(page, 'n1')).toBeVisible();
    await expect(card(page, 'n2')).toBeVisible();
    await expect(page.locator('#main .ftag')).toHaveCount(0);

    await page.locator('.toast').getByText('Rückgängig').click();
    await chip(page, 'f1').click();
    await expect(card(page, 'n1')).toBeVisible();
    await expect(card(page, 'n2')).toHaveCount(0);
  });

  test('Ordner gelten nur in ihrem Bereich, auch bei Träumen und Verträgen', async ({ page }) => {
    await seed(page, [
      folder('f1', 'Nur Notizen'),
      folder('f2', 'Nächte', { sec: 'dreams' }),
      folder('f3', 'Haus', { sec: 'contracts' }),
      { id: 'd1', kind: 'dream', title: 'Fliegen', date: '2026-09-01', text: '', symbols: [], folderId: 'f2' },
      { id: 'd2', kind: 'dream', title: 'Wasser', date: '2026-09-02', text: '', symbols: [] },
      { id: 'k1', kind: 'contract', title: 'Strom', cost: 10, interval: 'month', folderId: 'f3' },
      { id: 'k2', kind: 'contract', title: 'Handy', cost: 20, interval: 'month' },
    ]);
    await expect(chip(page, 'f1')).toBeVisible();
    await expect(chip(page, 'f2')).toHaveCount(0);
    await tab(page, 'Träume').click();
    await expect(chip(page, 'f1')).toHaveCount(0);
    await chip(page, 'f2').click();
    await expect(card(page, 'd1')).toBeVisible();
    await expect(card(page, 'd2')).toHaveCount(0);
    await tab(page, 'Verträge').click();
    await expect(chip(page, '')).toHaveAttribute('aria-pressed', 'true');
    await chip(page, 'f3').click();
    await expect(card(page, 'k1')).toBeVisible();
    await expect(card(page, 'k2')).toHaveCount(0);
    await tab(page, 'Einstellungen').click();
    await expect(page.locator('#folders')).toBeHidden();
  });
});

test.describe('Verschieben', () => {
  test('Mehrfachauswahl: verschieben ändert das Datum nicht, Rückgängig geht', async ({ page }) => {
    await seed(page, [folder('f1', 'Arbeit'), note('n1', 'Eins'), note('n2', 'Zwei'), note('n3', 'Drei')]);
    await selectCard(page, 'n1');
    await card(page, 'n2').click();
    await page.locator('#selbar [data-sa="fol"]').click();
    await expect(page.locator('.dlg h3')).toHaveText('2 Einträge verschieben');
    await page.locator('.dlg [data-pf="f1"]').click();
    await expect(page.locator('.toast')).toContainText('2 Einträge in „Arbeit“ verschoben');
    await expect(page.locator('#selbar')).toHaveCount(0);
    await expect(card(page, 'n1').locator('.ftag')).toHaveText('Arbeit');
    await expect(card(page, 'n1').locator('.date')).toContainText('5. März');

    let s = await stored(page);
    expect([s.n1, s.n2, s.n3].map(i => i.folderId)).toEqual(['f1', 'f1', undefined]);
    expect([s.n1, s.n2, s.n3].map(i => i.updatedAt)).toEqual([OLD, OLD, OLD]);

    await page.locator('.toast').getByText('Rückgängig').click();
    s = await stored(page);
    expect([s.n1, s.n2].map(i => i.folderId)).toEqual([undefined, undefined]);
  });

  test('Aus dem Ordner nehmen und beim Verschieben neuen Ordner anlegen', async ({ page }) => {
    await seed(page, [folder('f1', 'Arbeit'), note('n1', 'Eins', { folderId: 'f1' }), note('n2', 'Zwei')]);
    await selectCard(page, 'n1');
    await page.locator('#selbar [data-sa="fol"]').click();
    await expect(page.locator('.dlg [data-pf="f1"]')).toHaveAttribute('aria-checked', 'true');
    await page.locator('.dlg [data-pf=""]').click();
    expect((await stored(page)).n1.folderId).toBeUndefined();

    await selectCard(page, 'n2');
    await page.locator('#selbar [data-sa="fol"]').click();
    await page.locator('[data-pnew]').click();
    await page.locator('#fn').fill('Privat');
    await page.locator('#fn').press('Enter');
    await expect(page.locator('.toast')).toContainText('1 Eintrag in „Privat“ verschoben');
    await expect(page.locator('.dlg')).toHaveCount(0);
    await chipByName(page, 'Privat').click();
    await expect(card(page, 'n2')).toBeVisible();
    await expect(card(page, 'n1')).toHaveCount(0);
  });

  test('Im Editor: nur verschieben behält das Datum, Text ändern nicht', async ({ page }) => {
    await seed(page, [folder('f1', 'Arbeit'), note('n1', 'Eins')]);
    await card(page, 'n1').click();
    await expect(page.locator('#nsum')).toBeHidden();
    await tool(page, 'folder');
    await expect(page.locator('.dlg [data-pf=""]')).toHaveAttribute('aria-checked', 'true');
    await page.locator('.dlg [data-pf="f1"]').click();
    await expect(page.locator('#nsum')).toHaveText('Arbeit');
    await expect(page.locator('#estat')).toHaveText('Automatisch gespeichert');
    await page.locator('#save').click();
    let s = await stored(page);
    expect(s.n1.folderId).toBe('f1');
    expect(s.n1.updatedAt).toBe(OLD);

    await card(page, 'n1').click();
    await page.locator('#nt').fill('Eins neu');
    await page.locator('#save').click();
    s = await stored(page);
    expect(s.n1).toMatchObject({ title: 'Eins neu', folderId: 'f1' });
    expect(s.n1.updatedAt).toBe(TODAY.getTime());
  });

  test('Ordner lassen sich in allen Bereichen im Editor wählen', async ({ page }) => {
    await seed(page, []);
    for (const name of ['Notizen', 'Zähler', 'Träume', 'Verträge']) {
      await tab(page, name).click();
      await page.locator('#fab').click();
      if (name === 'Notizen') await expect(page.locator('#nbar [data-nb="folder"]')).toBeVisible();
      else {
        await expect(page.locator('#fo')).toHaveText('Kein Ordner');
        await expect(page.locator('#nbar')).toBeHidden();
      }
      await page.locator('#cancel').click();
      await expect(page.locator('#editor')).not.toHaveClass(/\bopen\b/);
    }
  });
});

test.describe('Zusammenspiel', () => {
  test('Suche findet auch Einträge in anderen Ordnern', async ({ page }) => {
    await seed(page, [folder('f1', 'Arbeit'), folder('f2', 'Privat'), note('n1', 'Auto Werkstatt', { folderId: 'f2' }), note('n2', 'Bericht', { folderId: 'f1' })]);
    await chip(page, 'f1').click();
    await page.locator('#q').fill('werkstatt');
    await expect(page.locator('#folders')).toBeHidden();
    await expect(card(page, 'n1')).toBeVisible();
    await expect(card(page, 'n1').locator('.ftag')).toHaveText('Privat');
    await page.locator('#q').fill('');
    await expect(chip(page, 'f1')).toHaveAttribute('aria-pressed', 'true');
    await expect(card(page, 'n2')).toBeVisible();
    await expect(card(page, 'n1')).toHaveCount(0);
  });

  test('Filterzeile zeigt nur, was im Ordner vorkommt', async ({ page }) => {
    await seed(page, [
      folder('f1', 'Arbeit'),
      note('n1', 'Eins', { folderId: 'f1', color: 'red', tags: ['Büro'] }),
      note('n2', 'Zwei', { color: 'blue', tags: ['Zuhause'] }),
    ]);
    await expect(page.locator('#colors')).toContainText('#Zuhause');
    await chip(page, 'f1').click();
    await expect(page.locator('#colors')).toContainText('#Büro');
    await expect(page.locator('#colors')).not.toContainText('#Zuhause');
    await expect(page.locator('#colors .cdot[data-cf="blue"]')).toHaveCount(0);
  });

  test('Ordner zählen nicht als Einträge und stehen nicht im Papierkorb', async ({ page }) => {
    await seed(page, [
      folder('f1', 'Arbeit'), folder('f2', 'Gelöschter Ordner', { deletedAt: TODAY.getTime() - 1000 }),
      note('n1', 'Eins', { folderId: 'f1' }),
    ]);
    await expect(page.locator('#sub')).toHaveText('1 Notiz');
    await expect(page.locator('#top .today')).toHaveCount(0);
    await tab(page, 'Einstellungen').click();
    await expect(page.locator('#main')).toContainText('Der Papierkorb ist leer.');
    await expect(page.locator('#main')).not.toContainText('Gelöschter Ordner');
  });

  test('Notiz aus dem Papierkorb kommt in ihren Ordner zurück', async ({ page }) => {
    await seed(page, [folder('f1', 'Arbeit'), note('n1', 'Eins', { folderId: 'f1', deletedAt: TODAY.getTime() - 1000 })]);
    await expect(chip(page, 'f1')).toContainText('0');
    await tab(page, 'Einstellungen').click();
    await group(page, 'trash');
    await page.locator('[data-restore="n1"]').click();
    await tab(page, 'Notizen').click();
    await chip(page, 'f1').click();
    await expect(card(page, 'n1')).toBeVisible();
  });

  test('Verweis auf einen fehlenden Ordner: Notiz bleibt sichtbar', async ({ page }) => {
    await seed(page, [folder('f9', 'Träume', { sec: 'dreams' }), note('n1', 'Eins', { folderId: 'weg' }), note('n2', 'Zwei', { folderId: 'f9' })]);
    await expect(card(page, 'n1')).toBeVisible();
    await expect(card(page, 'n2')).toBeVisible();
    await expect.poll(async () => { const s = await stored(page); return [s.n1.folderId, s.n2.folderId]; }).toEqual([undefined, undefined]);
  });
});

test.describe('Sicherung', () => {
  for (const pw of ['', 'geheim-1234']) {
    test(`Ordner überstehen Sichern und Laden${pw ? ' mit Passwort' : ''}`, async ({ page, browser }) => {
      await seed(page, [folder('f1', 'Arbeit', { color: 'teal' }), note('n1', 'Eins', { folderId: 'f1' }), note('n2', 'Zwei')]);
      await tab(page, 'Einstellungen').click();
      await group(page, 'backup');
      if (pw) await page.locator('[data-flag="backupEncrypt"]').click();
      const download = page.waitForEvent('download');
      await page.locator('#bsave').click();
      if (pw) {
        await page.locator('#pw1').fill(pw);
        await page.locator('#pw2').fill(pw);
        await page.locator('.dlg .yes').click();
      }
      const text = await readFile(await (await download).path(), 'utf8');
      if (pw) expect(text).not.toContain('Arbeit');

      const ctx = await browser.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin' });
      const fresh = await ctx.newPage();
      await fresh.goto('./');
      await tab(fresh, 'Einstellungen').click();
      await fresh.locator('#file').setInputFiles({ name: 's.json', mimeType: 'application/json', buffer: Buffer.from(text) });
      if (pw) {
        await fresh.locator('#pw1').fill(pw);
        await fresh.locator('.dlg .yes').click();
      }
      await expect(fresh.locator('.dlg p')).toContainText('2 Notizen, 1 Ordner');
      await fresh.locator('.dlg .yes').click();
      await expect(fresh.locator('.toast')).toContainText('2 Einträge und 1 Ordner übernommen');
      await tab(fresh, 'Notizen').click();
      await chip(fresh, 'f1').click();
      await expect(card(fresh, 'n1')).toBeVisible();
      await expect(card(fresh, 'n2')).toHaveCount(0);
      await ctx.close();
    });
  }

  test('Alte Sicherung bringt einen gelöschten Ordner nicht zurück', async ({ page }) => {
    await seed(page, [folder('f1', 'Arbeit', { updatedAt: 1000 }), note('n1', 'Eins', { folderId: 'f1' })]);
    await chip(page, 'f1').click();
    await page.locator('[data-fedit="f1"]').click();
    await page.locator('[data-fdel]').click();
    await page.locator('.dlg .yes').click();
    await importBackup(page, [folder('f1', 'Arbeit', { updatedAt: 1000 }), note('n1', 'Eins', { folderId: 'f1' })]);
    await page.locator('.dlg .yes').click();
    await tab(page, 'Notizen').click();
    await expect(card(page, 'n1')).toBeVisible();
    await expect(chip(page, 'f1')).toHaveCount(0);
  });

  test('Beim Laden zählen Inhalt und letzter Ordner getrennt', async ({ page }) => {
    await seed(page, [
      folder('f1', 'Arbeit'), folder('f2', 'Privat'),
      note('n1', 'Alt', { updatedAt: 1000, folderId: 'f1', folderAt: 5000 }),
      note('n2', 'Aktuell', { updatedAt: 9000, folderId: 'f1', folderAt: 1000 }),
      note('n3', 'Raus', { updatedAt: 9000, folderId: 'f1', folderAt: 1000 }),
    ]);
    await importBackup(page, [
      note('n1', 'Neu', { updatedAt: 2000, folderId: 'f2', folderAt: 4000 }),
      note('n2', 'Veraltet', { updatedAt: 8000, folderId: 'f2', folderAt: 2000 }),
      note('n3', 'Veraltet', { updatedAt: 8000, folderAt: 2000 }),
    ]);
    await page.locator('.dlg .yes').click();
    await expect(page.locator('.toast')).toContainText('3 Einträge übernommen');
    const s = await stored(page);
    expect(s.n1).toMatchObject({ title: 'Neu', folderId: 'f1' });
    expect(s.n2).toMatchObject({ title: 'Aktuell', folderId: 'f2' });
    expect(s.n3.title).toBe('Raus');
    expect(s.n3.folderId).toBeUndefined();
  });

  test('Schadcode und ungültige Angaben in Ordnern richten nichts an', async ({ page }) => {
    await page.goto('./');
    await importBackup(page, [
      folder('f1', '<img src=x onerror="window.__boom=1">', { color: 'red);background:url(x)', updatedAt: 5 }),
      folder('f2"><img src=x onerror="window.__boom=2">', 'Zwei', { updatedAt: 5 }),
      folder('f3', { a: 1 }, { updatedAt: 5 }),
      folder('f4', 'Falscher Bereich', { sec: 'gibtsnicht', updatedAt: 5 }),
      note('n1', 'Eins', { folderId: 'f1' }),
    ]);
    await page.locator('.dlg .yes').click();
    await tab(page, 'Notizen').click();
    await expect(page.locator('#folders [data-folder]')).toHaveCount(3);
    await expect(page.locator('#folders img, #main img')).toHaveCount(0);
    await card(page, 'n1').click();
    await tool(page, 'folder');
    await expect(page.locator('.dlg [data-pf]')).toHaveCount(3);
    await expect(page.locator('.dlg img, #efields img')).toHaveCount(0);
    expect(await page.evaluate(() => window.__boom)).toBeUndefined();
    expect((await stored(page)).f1.color).toBeUndefined();
  });
});
