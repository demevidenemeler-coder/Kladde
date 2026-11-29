// Papierkorb: ganz hinten in der Ordnerzeile, für jeden Bereich getrennt.
import { test, expect, seed, tab, openTrash, TODAY } from './helpers.mjs';

const DAY = 864e5;
const gone = days => ({ deletedAt: TODAY.getTime() - days * DAY });
const note = (id, title, extra = {}) => ({ id, kind: 'note', title, body: 'Text', html: '<div>Text</div>', tags: [], checklist: [], ...extra });
const counter = (id, title, extra = {}) => ({ id, kind: 'counter', title, date: '2026-12-01', mode: 'until', note: '', ...extra });
const dream = (id, title, extra = {}) => ({ id, kind: 'dream', title, date: '2026-09-01', text: '', symbols: [], ...extra });
const contract = (id, title, extra = {}) => ({ id, kind: 'contract', title, cost: '10', interval: 'month', cat: 'phone', start: '2025-02-01', minTerm: 24, renewal: 'monthly', noticeN: 1, noticeU: 'months', ...extra });
const folder = (id, name) => ({ id, kind: 'folder', sec: 'notes', name });
const bin = page => page.locator('#folders [data-trash]');
const all = page => page.locator('#folders [data-folder=""]');
const item = (page, id) => page.locator(`#main .item[data-id="${id}"]`);
const rows = page => expect.poll(() => page.locator('#main .item h3').allTextContents());
const EMPTY = 'Der Papierkorb ist leer';
async function hold(page, id) {
  await item(page, id).scrollIntoViewIfNeeded();
  const b = await item(page, id).boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + 20);
  await page.mouse.down();
  await expect(page.locator('#selbar')).toBeVisible();
  await page.mouse.up();
  // Nach dem Loslassen werden Klicks kurz ignoriert.
  await page.waitForTimeout(450);
}
const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem('kladde.v1')).items);
const steps = page => expect.poll(() => page.evaluate(() => (history.state && history.state.kladde) || 0));

test.beforeEach(async ({ page }) => {
  await page.addInitScript(t => localStorage.setItem('kladde.lastBackup', String(t)), TODAY.getTime());
});

test('Steht immer ganz hinten, auch leer, nach Ordnern und Archiv', async ({ page }) => {
  await seed(page, [folder('f1', 'Arbeit'), note('n1', 'Eins'), note('n2', 'Zwei', { archived: true }), note('n3', 'Drei', gone(1))]);
  const last = () => page.locator('#folders > *').evaluateAll(l => l.slice(-3).map(e => e.textContent));
  expect(await last()).toEqual(['Archiv1', 'Gesperrt', 'Papierkorb1']);
  await expect(bin(page)).toHaveAttribute('aria-label', 'Papierkorb, 1 Eintrag');
  for (const name of ['Zähler', 'Träume', 'Verträge']) {
    await tab(page, name).click();
    expect((await last())[2]).toBe('Papierkorb');
    await openTrash(page);
    await expect(page.locator('#main')).toContainText('Der Papierkorb ist leer');
    await expect(page.locator('[data-set="trashDays"]')).toHaveCount(3);
    await expect(page.locator('#empty')).toHaveCount(0);
  }
  await tab(page, 'Einstellungen').click();
  await expect(page.locator('#folders')).toBeHidden();
  await expect(page.locator('#main')).not.toContainText('Papierkorb');
});

test('Jeder Bereich zeigt und leert nur seinen eigenen Papierkorb', async ({ page }) => {
  await seed(page, [
    note('n1', 'Bleibt'), note('n2', 'Alte Notiz', { ...gone(5), updatedAt: 1 }), note('n3', 'Neue Notiz', { ...gone(1), updatedAt: 2 }),
    counter('c1', 'Alter Zähler', gone(2)), dream('d1', 'Alter Traum', gone(2)), contract('k1', 'Alter Vertrag', gone(2)),
  ]);
  await openTrash(page);
  await expect(page.locator('#sub')).toHaveText('2 im Papierkorb');
  await rows(page).toEqual(['Neue Notiz', 'Alte Notiz']);
  await expect(page.locator('#fab')).toBeHidden();
  for (const [name, title] of [['Zähler', 'Alter Zähler'], ['Träume', 'Alter Traum'], ['Verträge', 'Alter Vertrag']]) {
    await tab(page, name).click();
    await openTrash(page);
    await rows(page).toEqual([title]);
  }

  await tab(page, 'Notizen').click();
  await openTrash(page);
  // Abbrechen löscht nichts.
  await page.locator('#empty').click();
  await expect(page.locator('.dlg p')).toContainText('2 Notizen werden endgültig gelöscht');
  await page.locator('.dlg .no').click();
  await rows(page).toEqual(['Neue Notiz', 'Alte Notiz']);
  await page.locator('#empty').click();
  await page.locator('.dlg .yes').click();
  await expect(page.locator('#main')).toContainText('Der Papierkorb ist leer');
  await expect.poll(async () => Object.keys(await stored(page)).sort()).toEqual(['c1', 'd1', 'k1', 'n1']);
  await page.reload();
  await tab(page, 'Träume').click();
  await openTrash(page);
  await rows(page).toEqual(['Alter Traum']);
});

test('Löschen, wiederherstellen und einzeln endgültig löschen in jedem Bereich', async ({ page }) => {
  const list = [['Notizen', note, 'n'], ['Zähler', counter, 'c'], ['Träume', dream, 'd'], ['Verträge', contract, 'k']];
  await seed(page, list.flatMap(([, make, p]) => [make(p + '1', 'Behalten'), make(p + '2', 'Weg', gone(2))]));
  for (const [name, , p] of list) {
    const item = page.locator(`#main .item[data-id="${p}1"]`);
    await tab(page, name).click();
    await item.locator('h3').click();
    await expect(page.locator('#editor')).toHaveClass(/\bopen\b/);
    if (p === 'n') await page.locator('#nbar [data-nb="more"]').click();
    await page.locator('#del').click();
    await expect(page.locator('#editor')).not.toHaveClass(/\bopen\b/);
    await openTrash(page);
    await expect(page.locator('#main .item')).toHaveCount(2);
    // Der Knopf auf der Karte, mit „Rückgängig“
    const back = item.locator('[data-restore]');
    await expect(back).toHaveAttribute('aria-label', 'Wiederherstellen');
    await back.click();
    await rows(page).toEqual(['Weg']);
    await page.locator('.toast').getByText('Rückgängig').click();
    await expect(page.locator('#main .item')).toHaveCount(2);
    await back.click();
    await rows(page).toEqual(['Weg']);
    // Antippen öffnet nicht den Eintrag, sondern die Auswahl. Abbrechen ändert nichts.
    const other = page.locator(`#main .item[data-id="${p}2"] h3`);
    await other.click();
    await expect(page.locator('#editor')).not.toHaveClass(/\bopen\b/);
    await expect(page.locator('.dlg p')).toContainText('in 28 Tagen');
    await page.locator('.dlg .no').click();
    await other.click();
    await page.locator('[data-tdel]').click();
    await page.locator('.dlg .no').click();
    await rows(page).toEqual(['Weg']);
    await other.click();
    await page.locator('[data-tdel]').click();
    await page.locator('.dlg .yes').click();
    await expect(page.locator('#main')).toContainText(EMPTY);
    await all(page).click();
    await expect(item).toBeVisible();
  }
  await expect.poll(async () => Object.keys(await stored(page)).sort()).toEqual(['c1', 'd1', 'k1', 'n1']);
});

test('Zurück-Taste, Ordner, Archiv und Bereichswechsel verlassen den Papierkorb', async ({ page }) => {
  await seed(page, [folder('f1', 'Arbeit'), note('n1', 'Eins', { folderId: 'f1' }), note('n2', 'Zwei', { archived: true }), note('n3', 'Drei', gone(1))]);
  await openTrash(page);
  await steps(page).toBe(1);
  // Das Fenster ist ein eigener Schritt: „Zurück“ schließt erst das Fenster, dann den Papierkorb.
  await item(page, 'n3').locator('h3').click();
  await steps(page).toBe(2);
  await page.evaluate(() => history.back());
  await expect(page.locator('.dlg')).toHaveCount(0);
  await expect(item(page, 'n3')).toBeVisible();
  await steps(page).toBe(1);
  await page.evaluate(() => history.back());
  await expect(item(page, 'n1')).toBeVisible();
  await expect(all(page)).toHaveAttribute('aria-pressed', 'true');
  await steps(page).toBe(0);

  for (const [sel, id] of [['[data-folder="f1"]', 'n1'], ['[data-arch]', 'n2'], ['[data-folder=""]', 'n1']]) {
    await openTrash(page);
    await expect(page.locator('#folders [aria-pressed="true"]')).toHaveCount(1);
    await page.locator('#folders ' + sel).click();
    await expect(item(page, id)).toBeVisible();
    await expect(bin(page)).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#folders [aria-pressed="true"]')).toHaveCount(1);
  }
  // Vom Papierkorb aus einen neuen Ordner anlegen
  await openTrash(page);
  await page.locator('#folders [data-fnew]').click();
  await page.locator('#fn').fill('Neu');
  await page.locator('.dlg .yes').click();
  await expect(bin(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#main')).toContainText('Dieser Ordner ist leer');

  await openTrash(page);
  await tab(page, 'Zähler').click();
  await tab(page, 'Notizen').click();
  await expect(item(page, 'n1')).toBeVisible();
});

test('Suchen im Papierkorb findet nur Vorhandenes, danach ist der Papierkorb wieder da', async ({ page }) => {
  await seed(page, [note('n1', 'Urlaub planen'), note('n2', 'Urlaub alt', gone(1))]);
  await openTrash(page);
  await page.locator('#q').fill('Urlaub');
  await expect(page.locator('#main .item')).toHaveCount(1);
  await expect(page.locator('#main')).toContainText('Urlaub planen');
  await expect(page.locator('#main')).not.toContainText('Urlaub alt');
  await page.locator('#q').fill('');
  await rows(page).toEqual(['Urlaub alt']);
});

test('Sind alle anderen archiviert, öffnet sich trotzdem der Papierkorb', async ({ page }) => {
  await seed(page, [note('n1', 'Eins', { archived: true }), note('n2', 'Zwei', { archived: true, ...gone(1) })]);
  await openTrash(page);
  await rows(page).toEqual(['Zwei']);
  await page.locator('[data-restore="n2"]').click();
  await expect(page.locator('.toast')).toContainText('liegt im Archiv');
  await expect(page.locator('#main')).toContainText('Der Papierkorb ist leer');
  await expect(page.locator('#folders [data-arch] small')).toHaveText('2');
});

test('Aufbewahrung gilt für alle Bereiche und bleibt nach dem Neuladen', async ({ page }) => {
  await seed(page, [note('n1', 'Eins', gone(3)), dream('d1', 'Traum', gone(3))]);
  await openTrash(page);
  await expect(page.locator('#main')).toContainText('Gilt für alle Bereiche');
  await page.locator('[data-set="trashDays"][data-val="90"]').click();
  await item(page, 'n1').locator('h3').click();
  await expect(page.locator('.dlg p')).toContainText('in 87 Tagen');
  await page.locator('.dlg .no').click();
  await expect(bin(page)).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await tab(page, 'Träume').click();
  await openTrash(page);
  await item(page, 'd1').locator('h3').click();
  await expect(page.locator('.dlg p')).toContainText('in 87 Tagen');
  await page.locator('.dlg .no').click();
  await expect(page.locator('[data-set="trashDays"][data-val="90"]')).toHaveAttribute('aria-pressed', 'true');
});

test('Schmale Handys und fremder Inhalt: nichts ist zu breit, nichts wird ausgeführt', async ({ page }) => {
  const bad = '<img src=x onerror="window.__x=1">';
  await seed(page, [note('n1', bad, gone(1)), note('n2', 'Donaudampfschifffahrtsgesellschaftskapitänsmütze'.repeat(2), gone(1))]);
  for (const width of [320, 360, 412]) {
    await page.setViewportSize({ width, height: 640 });
    await openTrash(page);
    await expect(bin(page)).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    for (const id of ['n1', 'n2']) {
      await item(page, id).locator('h3').click();
      for (const b of await page.locator('.dlg button').all()) await expect(b).toBeInViewport({ ratio: 1 });
      expect(await page.locator('.dlg .box').evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
      await page.locator('.dlg .no').click();
    }
    expect(await page.locator('#main button').evaluateAll(l => l.filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent))).toEqual([]);
    await all(page).click();
  }
  await openTrash(page);
  await expect(page.locator('#main')).toContainText(bad);
  await item(page, 'n1').locator('h3').click();
  await expect(page.locator('.dlg h3')).toHaveText(bad);
  await expect(page.locator('#main img, .dlg img')).toHaveCount(0);
  expect(await page.evaluate(() => window.__x)).toBeUndefined();
});

test('Karten sehen aus wie sonst: Farbe, Checkliste, Filter, Ansicht, Sortierung, nur der Knopf ist anders', async ({ page }) => {
  const full = { color: 'blue', tags: ['Reise'], folderId: 'f1', due: '2026-12-24', checklist: [{ id: 'a', text: 'Offen', done: false }, { id: 'b', text: 'Fertig', done: true }] };
  await seed(page, [folder('f1', 'Arbeit'), note('n1', 'Gleich', full), note('n2', 'Gleich', { ...full, ...gone(1) }), note('n3', 'Andere', { color: 'red', pinned: true, ...gone(1) })]);
  const html = id => item(page, id).evaluate(e => {
    const c = e.cloneNode(true);
    c.querySelector('.cpin').remove();
    return c.outerHTML.replaceAll(e.dataset.id, 'ID');
  });
  for (const view of ['tiles', 'list']) {
    await all(page).click();
    const before = await html('n1'), w = (await item(page, 'n1').boundingBox()).width;
    await openTrash(page);
    expect(await html('n2'), view).toBe(before);
    expect((await item(page, 'n2').boundingBox()).width).toBe(w);
    await expect(page.locator('#main [data-pin]')).toHaveCount(0);
    await expect(page.locator('#main [data-restore]')).toHaveCount(2);
    for (const s of ['#sortb', '#vt', '#colors']) await expect(page.locator(s), s).toBeVisible();
    // Angepinnt bleibt erkennbar.
    await expect(item(page, 'n3').locator('h3 .pin')).toBeVisible();
    await page.locator('#colors [data-cf="blue"]').click();
    await rows(page).toEqual(['Gleich']);
    await page.locator('#colors [data-cf=""]').click();
    if (view === 'tiles') await page.locator('#vt').click();
  }
});

test('Im Papierkorb ändert sich nichts aus Versehen: Häkchen, Wischen, Ziehen, Tastatur', async ({ page }) => {
  await seed(page, [
    folder('f1', 'Arbeit'),
    note('n1', 'Liste', { ...gone(2), pos: 0, posAt: 1, checklist: [{ id: 'a', text: 'Offen', done: false }] }), note('n2', 'Zwei', { ...gone(2), pos: 1, posAt: 1 }),
  ]);
  await page.locator('#sortb').click();
  await page.locator('.dlg [data-sort="manual"]').click();
  await page.locator('#vt').click();
  await openTrash(page);
  await expect(page.locator('#main .swipe')).toHaveCount(0);
  await expect.poll(async () => (await stored(page)).n1.pos).toBe(0);
  const before = JSON.stringify([(await stored(page)).n1, (await stored(page)).n2]);

  await item(page, 'n1').locator('[data-check]').click();
  await expect(page.locator('.dlg')).toHaveCount(1);
  await page.locator('.dlg .no').click();
  await item(page, 'n1').locator('.ttl').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.dlg')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.dlg')).toHaveCount(0);

  const r = await item(page, 'n1').boundingBox();
  await page.mouse.move(r.x + r.width - 80, r.y + 20);
  await page.mouse.down();
  await page.mouse.move(r.x + 10, r.y + 20, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(450);
  while (await page.locator('.dlg').count()) await page.locator('.dlg .no').click();

  await page.mouse.move(r.x + 40, r.y + 20);
  await page.mouse.down();
  await expect(page.locator('#selbar')).toBeVisible();
  const f = await page.locator('#folders').boundingBox();
  await page.mouse.move(f.x + 60, f.y + f.height / 2, { steps: 8 });
  await expect(page.locator('#ghost')).toHaveCount(0);
  await page.mouse.up();
  await expect(page.locator('#main .item')).toHaveCount(2);
  expect(JSON.stringify([(await stored(page)).n1, (await stored(page)).n2])).toBe(before);
});

test('Mehrere auswählen: wiederherstellen mit „Rückgängig“ und endgültig löschen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await seed(page, [note('n0', 'Bleibt'), note('n1', 'Eins', gone(3)), note('n2', 'Zwei', { ...gone(2), archived: true }), note('n3', 'Drei', gone(1))]);
  const del = async () => { const s = await stored(page); return ['n1', 'n2', 'n3'].map(i => (s[i] ? s[i].deletedAt || 0 : 'weg')); };
  const at = await del();
  await openTrash(page);
  await hold(page, 'n1');
  await expect(page.locator('#selbar button:visible')).toHaveCount(3);
  await expect(page.locator('#selbar [data-sa="back"]')).toHaveText('Wiederherstellen');
  for (const b of await page.locator('#selbar button:visible').all()) await expect(b).toBeInViewport({ ratio: 1 });
  await expect(item(page, 'n3').locator('.cback')).toBeHidden();
  await item(page, 'n2').click();
  await page.locator('#selbar [data-sa="back"]').click();
  await expect(page.locator('.toast')).toContainText('2 Einträge wiederhergestellt, 1 davon im Archiv');
  await rows(page).toEqual(['Drei']);
  await page.locator('.toast').getByText('Rückgängig').click();
  await expect(page.locator('#main .item')).toHaveCount(3);
  // Die Frist läuft danach weiter wie vorher.
  expect(await del()).toEqual(at);

  await hold(page, 'n1');
  await page.locator('#selall').click();
  await page.locator('#selbar [data-sa="del"]').click();
  await expect(page.locator('.dlg p')).toContainText('3 Einträge werden gelöscht');
  await page.locator('.dlg .no').click();
  await expect(page.locator('#selbar .cnt')).toHaveText('3');
  expect(await del()).toEqual(at);
  await page.locator('#selbar [data-sa="del"]').click();
  await page.locator('.dlg .yes').click();
  await expect(page.locator('#main')).toContainText(EMPTY);
  await expect(page.locator('#selbar')).toHaveCount(0);
  await expect.poll(del).toEqual(['weg', 'weg', 'weg']);

  // Außerhalb des Papierkorbs sind die gewohnten Knöpfe wieder da.
  await all(page).click();
  await hold(page, 'n0');
  await expect(page.locator('#selbar [data-sa="back"]')).toBeHidden();
  for (const k of ['col', 'fol', 'arch', 'del']) await expect(page.locator(`#selbar [data-sa="${k}"]`), k).toBeVisible();
});

test('Der Knopf verdeckt in keinem Bereich etwas, und Summen fehlen im Papierkorb', async ({ page }) => {
  const long = 'Ein längerer Beispieltext, der bis an den rechten Rand reicht und mehrere Zeilen braucht. '.repeat(3);
  await seed(page, [
    note('n1', 'Text', { body: long, html: '<div>' + long + '</div>', tags: ['Wohnung', 'Wichtig'], ...gone(1) }), note('n2', 'Kurz', { body: '', html: '', ...gone(1) }),
    counter('c1', 'Geburt', { date: '1960-05-01', mode: 'since', ...gone(1) }), counter('c2', 'Kurz', gone(1)),
    dream('d1', 'Fliegen', { text: long, mood: 'good', symbols: ['Himmel', 'Donaudampfschifffahrt'], ...gone(1) }), dream('d2', 'Kurz', gone(1)), dream('d3', 'Auch kurz', { text: long, ...gone(1) }),
    contract('k1', 'Handy', gone(1)), contract('k2', 'Ein Vertrag ohne Kosten und mit langem Namen', { cost: '', start: '', minTerm: 0, ...gone(1) }),
  ]);
  for (const view of ['tiles', 'list']) {
    for (const [name, n] of [['Notizen', 2], ['Zähler', 2], ['Träume', 3], ['Verträge', 2]]) {
      await tab(page, name).click();
      await openTrash(page);
      await expect(page.locator('#main .cback')).toHaveCount(n);
      await expect(page.locator('#main .stats, #main .sumcard')).toHaveCount(0);
      for (const width of [320, 360, 412]) {
        await page.setViewportSize({ width, height: 740 });
        const bad = await page.evaluate(() => {
          const out = [];
          for (const c of document.querySelectorAll('#main .item')) {
            const btn = c.querySelector('.cback'), full = btn.getBoundingClientRect(), p = btn.querySelector('svg').getBoundingClientRect();
            if (full.width < 44 || full.height < 44) out.push(c.dataset.id + ' zu klein');
            const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
            while (w.nextNode()) {
              const t = w.currentNode, el = t.parentElement;
              if (!t.textContent.trim()) continue;
              // Abgeschnittener Text zählt nur so weit, wie er zu sehen ist. Ziffern reichen nicht unter die Grundlinie.
              let clip = el;
              while (clip !== c && getComputedStyle(clip).overflow === 'visible') clip = clip.parentElement;
              const k = clip.getBoundingClientRect(), g = document.createRange();
              const end = el.matches('.num b') ? el.getBoundingClientRect().bottom : k.bottom;
              g.selectNodeContents(t);
              for (const r of g.getClientRects()) if (r.left < p.right && Math.min(r.right, k.right) > p.left && r.top < p.bottom && Math.min(r.bottom, end) > p.top) out.push(c.dataset.id + ': ' + t.textContent.trim().slice(0, 25));
            }
            for (const e of c.querySelectorAll('.tag,.pill,.gbar')) { const r = e.getBoundingClientRect(); if (r.width && r.left < p.right && r.right > p.left && r.top < p.bottom && r.bottom > p.top) out.push(c.dataset.id + ' ' + e.className); }
          }
          if (document.documentElement.scrollWidth > innerWidth) out.push('Seite zu breit');
          return out;
        });
        expect(bad, [view, name, width].join(' ')).toEqual([]);
      }
    }
    if (view === 'tiles') await page.locator('#vt').click();
  }
});
