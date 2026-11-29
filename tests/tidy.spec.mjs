// Aufgeräumte Notiz (Checklisten-Knopf, Leiste unten) und Optionen in Gruppen. Es darf keine Funktion fehlen.
import { test, expect, seed, tab, TODAY, tool, closeTool, group, openTrash } from './helpers.mjs';

const OLD = new Date('2026-03-05T10:00:00+01:00').getTime();
const note = (id, title, extra = {}) => ({ id, kind: 'note', title, body: 'Text', html: '<div>Text</div>', tags: [], checklist: [], updatedAt: OLD, ...extra });
const FULL = note('n1', 'Alles drin', { color: 'blue', tags: ['Arbeit', 'Eilig'], folderId: 'f1', pinned: true, due: '2026-10-01', checklist: [{ id: 'a', text: 'Offen', done: false }, { id: 'b', text: 'Fertig', done: true }] });
const FOLDER = { id: 'f1', kind: 'folder', sec: 'notes', name: 'Büro' };
const card = (page, id) => page.locator(`#main .item[data-id="${id}"]`);
const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem('kladde.v1')).items);
const steps = page => expect.poll(() => page.evaluate(() => (history.state && history.state.kladde) || 0));
const back = page => page.evaluate(() => history.back());

async function openCard(page, id) {
  await card(page, id).locator('h3').click();
  await page.locator('#save').click({ trial: true });
}

test.beforeEach(async ({ page }) => {
  // Frische Sicherung, damit die Erinnerung beim Öffnen nicht davorliegt.
  await page.addInitScript(t => localStorage.setItem('kladde.lastBackup', String(t)), TODAY.getTime());
});

test.describe('Notiz', () => {
  test('Jede Funktion ist noch erreichbar', async ({ page }) => {
    await seed(page, [FOLDER, FULL]);
    await openCard(page, 'n1');
    for (const s of ['#nt', '#nb', '#wc', '#clw input', '#cladd', '#cld input', '#clre', '#clrm']) await expect(page.locator(s), s).toBeVisible();
    for (const s of ['bold', 'h3', 'ul', 'ol']) await expect(page.locator(`.rtbar [data-cmd="${s}"]`), s).toBeVisible();
    for (const s of ['[data-cl]', '[data-fs="-1"]', '[data-fs="1"]']) await expect(page.locator('.rtbar ' + s), s).toBeVisible();
    const windows = { color: ['#picker'], folder: ['[data-pf="f1"]', '[data-pnew]'], tags: ['#ti', '#tadd', '#chosen'], date: ['#nd', '#ndx', '#ical'], more: ['#pinsw', '#ncopy', '#ntpl', '#earch', '#del'] };
    for (const [k, list] of Object.entries(windows)) {
      await tool(page, k);
      for (const s of list) await expect(page.locator('.dlg ' + s), k + ' ' + s).toBeVisible();
      if (k === 'color') await expect(page.locator('.dlg .pick')).toHaveCount(9);
      await closeTool(page);
    }
    // Nur ansehen ändert nichts.
    await page.locator('#save').click();
    await expect(page.locator('#editor')).not.toHaveClass(/\bopen\b/);
    expect((await stored(page)).n1).toEqual(FULL);
  });

  test('Einstellungen stehen kurz unter dem Text und öffnen das passende Fenster', async ({ page }) => {
    await seed(page, [FOLDER, FULL, note('n2', 'Schlicht')]);
    await openCard(page, 'n1');
    await expect(page.locator('#nsum button')).toHaveText(['Angepinnt', 'Morgen', 'Blau', 'Büro', '#Arbeit', '#Eilig']);
    for (const [k, s] of [['more', '#pinsw'], ['date', '#nd'], ['color', '#picker'], ['folder', '[data-pf]'], ['tags', '#ti']]) {
      await page.locator(`#nsum [data-nb="${k}"]`).first().click();
      await expect(page.locator('.dlg ' + s).first()).toBeVisible();
      await closeTool(page);
    }
    await page.locator('#save').click();
    await openCard(page, 'n2');
    await expect(page.locator('#nsum')).toBeHidden();
    await expect(page.locator('#clbox')).toBeHidden();
    await expect(page.locator('#nbar .on')).toHaveCount(0);
  });

  test('Farbe, Tags und Anpinnen werden gespeichert, ein getipptes Tag geht nicht verloren', async ({ page }) => {
    await seed(page, [note('n1', 'Eins', { tags: ['Alt'] }), note('n2', 'Zwei', { tags: ['Bekannt'] })]);
    await openCard(page, 'n1');
    await tool(page, 'color');
    await page.locator('.dlg [data-col="green"]').click();
    await closeTool(page);
    await expect(page.locator('#nsum')).toContainText('Grün');

    await tool(page, 'tags');
    await page.locator('#ti').fill('Neu');
    await page.locator('#ti').press('Enter');
    await page.locator('.dlg [data-s="Bekannt"]').click();
    await page.locator('#chosen [data-rm="0"]').click();
    await expect(page.locator('.dlg')).toHaveCount(1);
    // Ohne „Hinzufügen“, nur mit der Zurück-Taste
    await page.locator('#ti').fill('Getippt');
    await steps(page).toBe(2);
    await back(page);
    await expect(page.locator('.dlg')).toHaveCount(0);
    await expect(page.locator('#editor')).toHaveClass(/\bopen\b/);
    await expect(page.locator('#nsum')).toContainText('#Getippt');

    await tool(page, 'more');
    await page.locator('#pinsw').click();
    await expect(page.locator('#pinsw')).toHaveAttribute('aria-checked', 'true');
    // Schon mit offenem Fenster wird automatisch gespeichert.
    await expect.poll(async () => (await stored(page)).n1.pinned).toBe(true);
    await closeTool(page);
    await page.reload();
    const n = (await stored(page)).n1;
    expect(n).toMatchObject({ color: 'green', pinned: true, tags: ['Neu', 'Bekannt', 'Getippt'] });
  });

  test('Löschen und Archivieren aus „Mehr“: alles geht zu, Rückgängig bleibt', async ({ page }) => {
    await seed(page, [note('n1', 'Eins'), note('n2', 'Zwei')]);
    await openCard(page, 'n1');
    await tool(page, 'more');
    await page.locator('#del').click();
    await expect(page.locator('.dlg')).toHaveCount(0);
    await expect(page.locator('#editor')).not.toHaveClass(/\bopen\b/);
    await expect(card(page, 'n1')).toHaveCount(0);
    await page.locator('.toast button').click();
    await expect(card(page, 'n1')).toBeVisible();
    await openCard(page, 'n1');
    await tool(page, 'more');
    await page.locator('#earch').click();
    await expect(page.locator('#editor')).not.toHaveClass(/\bopen\b/);
    await expect.poll(async () => (await stored(page)).n1.archived).toBe(true);
    await steps(page).toBe(0);
  });

  test('Checklisten-Knopf: legt Punkte an, der Text bleibt, leere Punkte stapeln sich nicht', async ({ page }) => {
    await page.goto('./');
    await page.locator('#fab').click();
    await page.locator('#nt').fill('Einkauf');
    await page.locator('#nb').fill('Für Samstag');
    await expect(page.locator('#clbox')).toBeHidden();
    const add = page.locator('.rtbar [data-cl]');
    await add.click();
    await expect(page.locator('#clbox')).toBeVisible();
    await expect(page.locator('#clw input')).toBeFocused();
    await expect(page.locator('#clw input')).toBeInViewport();
    await add.click();
    await expect(page.locator('#clw input')).toHaveCount(1);
    await page.keyboard.type('Milch');
    await add.click();
    await page.keyboard.type('Brot');
    await page.locator('#cladd').click();
    await page.keyboard.type('Eier');
    await page.locator('#save').click();
    const n = Object.values(await stored(page))[0];
    expect(n.body).toBe('Für Samstag');
    expect(n.checklist.map(x => x.text)).toEqual(['Milch', 'Brot', 'Eier']);
    // Wird der letzte Punkt gelöscht, verschwindet der leere Abschnitt.
    await page.locator('#main .item h3').click();
    for (let i = 3; i > 0; i--) { await page.locator('#clw .x').first().click(); await expect(page.locator('#clw input')).toHaveCount(i - 1); }
    await expect(page.locator('#clbox')).toBeHidden();
  });

  test('Schmale Handys: nichts ist abgeschnitten, die Leiste bleibt unten', async ({ page }) => {
    for (const width of [320, 360, 412]) {
      await page.setViewportSize({ width, height: 640 });
      await seed(page, [{ ...FOLDER, name: 'Ein ziemlich langer Ordnername hier' }, { ...FULL, tags: ['Donaudampfschifffahrtsgesellschaftskapitän'] }]);
      await openCard(page, 'n1');
      const r = await page.evaluate(() => {
        const bar = document.querySelector('#nbar').getBoundingClientRect(), out = [];
        for (const s of ['.rtbar', '#nsum', '#nbar', '#efields']) { const e = document.querySelector(s); if (e.scrollWidth > e.clientWidth + 1) out.push(`${s} ${e.scrollWidth}/${e.clientWidth}`); }
        document.querySelectorAll('.rtbar button,#nbar button,#nsum button').forEach(e => { const b = e.getBoundingClientRect(); if (b.left < 0 || b.right > innerWidth + 0.5) out.push(e.textContent); });
        return { out, bottom: Math.round(bar.bottom), h: innerHeight };
      });
      expect(r.out, width + ' px').toEqual([]);
      expect(r.bottom).toBe(r.h);
      await tool(page, 'more');
      await expect(page.locator('#del')).toBeInViewport();
      await closeTool(page);
      await page.locator('#save').click();
    }
  });

  test('Schadcode in Ordner und Tags wird nur als Text gezeigt', async ({ page }) => {
    const bad = '<img src=x onerror=window.__x=1>';
    await seed(page, [{ ...FOLDER, name: bad.slice(0, 40) }, { ...FULL, tags: [bad], color: '"><img src=x>' }]);
    await openCard(page, 'n1');
    await expect(page.locator('#nsum')).toContainText('#' + bad);
    for (const k of ['color', 'folder', 'tags', 'date', 'more']) { await tool(page, k); await closeTool(page); }
    await expect(page.locator('#editor img, .dlg img')).toHaveCount(0);
    expect(await page.evaluate(() => window.__x)).toBeUndefined();
  });
});

test.describe('Optionen in Gruppen', () => {
  test('Jede Einstellung ist noch erreichbar', async ({ page }) => {
    await seed(page, [note('n1', 'Gelöscht', { deletedAt: TODAY.getTime() - 1000 })]);
    await tab(page, 'Einstellungen').click();
    await expect(page.locator('[data-grp] strong')).toHaveText(['Aussehen', 'Bereiche und Start', 'Sicherung', 'Datenschutz', 'Anleitung']);
    await expect(page.locator('.gbody:visible')).toHaveCount(0);
    await expect(page.locator('[data-grp="backup"] small')).toHaveText('Letzte Sicherungsdatei heute');
    const all = {
      look: ['view', 'theme', 'fontSize', 'previewLines'].map(k => `[data-set="${k}"]`),
      areas: ['notes', 'counters', 'dreams', 'contracts'].map(k => `[data-sec="${k}"]`).concat('#startsel', '[data-flag="showToday"]'),
      backup: ['#bsave', '#bload', '[data-flag="backupEncrypt"]', '[data-set="backupDays"]', '#snaps', '.stat'],
      privacy: ['#pnet', '#ppers', '#pchk', '.setrow'],
      help: ['.guide ol', '.guide p'],
    };
    for (const [g, list] of Object.entries(all)) {
      await group(page, g);
      for (const s of list) await expect(page.locator(`#g-${g} ${s}`).first(), g + ' ' + s).toBeVisible();
    }
    await expect(page.locator('#g-backup')).toContainText('Automatische Kopien');
    await expect(page.locator('.ver')).toBeVisible();
    // Alles aus dem Papierkorb steht jetzt beim Bereich selbst.
    await tab(page, 'Notizen').click();
    await openTrash(page);
    for (const s of ['[data-set="trashDays"]', '[data-restore="n1"]', '#empty']) await expect(page.locator('#main ' + s).first(), s).toBeVisible();
    await page.locator('#main .item h3').click();
    for (const s of ['[data-tback]', '[data-tdel]']) await expect(page.locator('.dlg ' + s), s).toBeVisible();
  });

  test('Gruppen bleiben nach einer Änderung offen und lassen sich wieder schließen', async ({ page }) => {
    await page.goto('./');
    await tab(page, 'Einstellungen').click();
    await group(page, 'look');
    await page.locator('[data-set="fontSize"][data-val="l"]').click();
    await expect(page.locator('#g-look')).toBeVisible();
    await tab(page, 'Notizen').click();
    await tab(page, 'Einstellungen').click();
    await expect(page.locator('#g-look')).toBeVisible();
    await page.locator('[data-grp="look"]').click();
    await expect(page.locator('#g-look')).toBeHidden();
    await expect(page.locator('[data-grp="look"]')).toHaveAttribute('aria-expanded', 'false');
  });
});

test('Überfällige Sicherung ist auch bei zugeklappter Gruppe rot', async ({ page }) => {
  await page.addInitScript(() => localStorage.removeItem('kladde.lastBackup'));
  await page.goto('./');
  await tab(page, 'Einstellungen').click();
  await expect(page.locator('[data-grp="backup"] small')).toHaveText('Noch keine Sicherungsdatei');
  await expect(page.locator('[data-grp="backup"] small')).toHaveClass(/warn/);
});

test.describe('Checkliste läuft beim Schreiben mit', () => {
  // Nachgestellte Tastatur: Sie verdeckt den unteren Teil der Seite, die Seite selbst bleibt gleich groß (wie auf vielen Handys).
  const fakeKeyboard = page => page.addInitScript(() => {
    const vv = new EventTarget();
    let kb = 0;
    Object.defineProperties(vv, { height: { get: () => innerHeight - kb }, width: { get: () => innerWidth }, offsetTop: { get: () => 0 }, offsetLeft: { get: () => 0 }, scale: { get: () => 1 } });
    Object.defineProperty(window, 'visualViewport', { get: () => vv });
    window.__keyboard = px => { kb = px; vv.dispatchEvent(new Event('resize')); };
  });
  const list = n => Array.from({ length: n }, (_, k) => ({ id: 'p' + k, text: 'Punkt ' + k, done: false }));
  // Das Feld, in dem geschrieben wird, und auf Wunsch der Knopf sind ganz zu sehen.
  const inView = (page, kb, withAdd) => expect.poll(() => page.evaluate(([kb, withAdd]) => {
    const r = document.activeElement.closest('.clrow').getBoundingClientRect();
    const top = document.querySelector('.rtbar').getBoundingClientRect().bottom;
    const end = Math.min(innerHeight - kb, document.querySelector('#nbar').getBoundingClientRect().top);
    const low = withAdd ? document.querySelector('#cladd').getBoundingClientRect().bottom : r.bottom;
    return r.top >= top && low <= end;
  }, [kb, withAdd])).toBe(true);

  for (const kb of [0, 320]) {
    test(kb ? 'mit Tastatur über der Seite' : 'ohne Tastatur', async ({ page }) => {
      await fakeKeyboard(page);
      await page.setViewportSize({ width: 360, height: 740 });
      await page.goto('./');
      await page.locator('#fab').click();
      await page.locator('#nt').fill('Einkauf');
      await page.locator('.rtbar [data-cl]').click();
      await page.evaluate(px => window.__keyboard(px), kb);
      await inView(page, kb, true);
      for (let k = 0; k < 14; k++) {
        await page.keyboard.type('Punkt ' + k);
        // Abwechselnd mit dem Knopf und mit der Eingabetaste. Der Tipp geht genau auf die sichtbare Stelle, ohne vorher zu scrollen.
        if (k % 2) await page.keyboard.press('Enter');
        else {
          const b = await page.locator('#cladd').boundingBox();
          await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
        }
        await expect(page.locator('#clw input')).toHaveCount(k + 2);
        await expect(page.locator('#clw input').last()).toBeFocused();
        await inView(page, kb, true);
      }
      // Tastatur zu: Der zusätzliche Platz unten ist wieder weg.
      await page.evaluate(() => window.__keyboard(0));
      expect(await page.locator('#efields').evaluate(e => e.style.getPropertyValue('--kb'))).toBe('0px');
    });
  }

  test('Tastatur geht am letzten Punkt auf, Einfügen in der Mitte, erledigte Punkte darunter', async ({ page }) => {
    await fakeKeyboard(page);
    await page.setViewportSize({ width: 360, height: 740 });
    await seed(page, [{ ...FULL, checklist: [...list(25), { id: 'z', text: 'Fertig', done: true }] }]);
    await openCard(page, 'n1');
    await page.locator('#clw input').last().click();
    await page.evaluate(() => window.__keyboard(320));
    await inView(page, 320, true);

    await page.locator('#clw input').nth(10).click();
    for (let k = 0; k < 8; k++) {
      await page.keyboard.press('Enter');
      await expect(page.locator('#clw input').nth(11 + k)).toBeFocused();
      await inView(page, 320, false);
      await page.keyboard.type('Neu ' + k);
    }
    for (let k = 0; k < 8; k++) {
      for (let c = 0; c < 5; c++) await page.keyboard.press('Backspace');
      await page.keyboard.press('Backspace');
      await inView(page, 320, false);
    }
    await expect(page.locator('#clw input')).toHaveCount(25);

    // Wer selbst weggescrollt hat, bleibt beim Zuklappen der Tastatur dort.
    await page.locator('#efields').evaluate(e => { e.scrollTop = 0; });
    await page.evaluate(() => window.__keyboard(0));
    expect(await page.locator('#efields').evaluate(e => e.scrollTop)).toBe(0);
  });
});
