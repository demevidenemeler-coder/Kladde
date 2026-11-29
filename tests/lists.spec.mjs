// Checklisten (verschieben, erledigte unten), Notizen kopieren, Vorlagen, Ziele bei Zählern.
import { test, expect, seed, tab, TODAY, tool, openTrash } from './helpers.mjs';

const pt = (id, text, done = false) => ({ id, text, done });
const note = (id, title, extra = {}) => ({ id, kind: 'note', title, body: '', html: '', tags: [], checklist: [], ...extra });
const card = (page, id) => page.locator(`#main .item[data-id="${id}"]`);
const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem('kladde.v1')).items);
const texts = async (page, id) => (await stored(page))[id].checklist.map(x => x.text + (x.done ? '*' : '')).join(' ');
const open = page => expect.poll(() => page.locator('#clw input').evaluateAll(l => l.map(e => e.value).join(' ')));
const done = page => expect.poll(() => page.locator('#cld input').evaluateAll(l => l.map(e => e.value).join(' ')));
const ABC = [pt('a', 'A'), pt('b', 'B', true), pt('c', 'C'), pt('d', 'D'), pt('e', 'E', true)];

async function importFile(page, items) {
  await tab(page, 'Einstellungen').click();
  await page.locator('#file').setInputFiles({ name: 's.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'kladde', items })) });
  await expect(page.locator('.dlg h3')).toHaveText('Sicherung laden?');
}
async function saveTpl(page, name) {
  await tool(page, 'more');
  await page.locator('#ntpl').click();
  await page.locator('#tn').fill(name);
  await page.locator('#tn').press('Enter');
}

test.beforeEach(async ({ page }) => {
  // Frische Sicherung, damit die Erinnerung beim Öffnen nicht davorliegt.
  await page.addInitScript(t => localStorage.setItem('kladde.lastBackup', String(t)), TODAY.getTime());
});

test.describe('Checkliste', () => {
  test('Erledigte stehen unten, ohne Häkchen kommt der Punkt an seinen alten Platz', async ({ page }) => {
    await seed(page, [note('n1', 'Einkauf', { checklist: ABC })]);
    await expect(card(page, 'n1').locator('.cli .t')).toHaveText(['A', 'C', 'D', 'B', 'E']);
    await card(page, 'n1').locator('h3').click();
    await open(page).toBe('A C D');
    await done(page).toBe('B E');
    await expect(page.locator('.cldh')).toHaveText('Erledigt (2)');
    await page.locator('#cld .cb').first().click();
    await open(page).toBe('A B C D');
    await page.locator('#clw .cb').first().click();
    await open(page).toBe('B C D');
    await done(page).toBe('A E');
    await page.locator('#save').click();
    expect(await texts(page, 'n1')).toBe('A* B C D E*');
  });

  test('Alle öffnen und alle löschen, jeweils mit Rückgängig', async ({ page }) => {
    await seed(page, [note('n1', 'Einkauf', { checklist: ABC })]);
    await card(page, 'n1').locator('h3').click();
    await page.locator('#clre').click();
    await open(page).toBe('A B C D E');
    await expect(page.locator('#cld input')).toHaveCount(0);
    await page.locator('.toast').getByText('Rückgängig').click();
    await done(page).toBe('B E');
    await page.locator('#clrm').click();
    await expect(page.locator('.toast')).toContainText('2 Punkte gelöscht');
    await open(page).toBe('A C D');
    await page.locator('.toast').getByText('Rückgängig').click();
    await done(page).toBe('B E');
    await page.locator('#save').click();
    expect(await texts(page, 'n1')).toBe('A B* C D E*');
  });

  test('Rückgängig wird auch ohne weitere Eingabe gespeichert', async ({ page }) => {
    await seed(page, [note('n1', 'Einkauf', { checklist: ABC })]);
    await card(page, 'n1').locator('h3').click();
    await page.locator('#clrm').click();
    await expect.poll(() => texts(page, 'n1')).toBe('A C D');
    await page.locator('.toast').getByText('Rückgängig').click();
    await expect.poll(() => texts(page, 'n1')).toBe('A B* C D E*');
  });

  test('Mit der Maus und den Pfeiltasten verschieben', async ({ page }) => {
    await seed(page, [note('n1', 'Einkauf', { checklist: ABC })]);
    await card(page, 'n1').locator('h3').click();
    const grips = page.locator('#clw .grip');
    await grips.first().click({ trial: true });
    const a = await grips.nth(0).boundingBox(), d = await grips.nth(2).boundingBox();
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(d.x + d.width / 2, d.y + d.height / 2, { steps: 8 });
    await expect(page.locator('.clrow.drag')).toHaveCount(1);
    await page.mouse.up();
    await open(page).toBe('C D A');
    await done(page).toBe('B E');
    await grips.nth(2).focus();
    await page.keyboard.press('ArrowUp');
    await open(page).toBe('C A D');
    await expect(grips.nth(1)).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await open(page).toBe('A C D');
    await page.keyboard.press('ArrowUp');
    await open(page).toBe('A C D');
    await page.keyboard.press('ArrowDown');
    await page.locator('#save').click();
    expect(await texts(page, 'n1')).toBe('C B* A D E*');
  });

  test('Mit dem Finger verschieben, lange Listen laufen am Rand weiter', async ({ page }) => {
    await seed(page, [note('n1', 'Lang', { checklist: Array.from({ length: 30 }, (_, i) => pt('p' + i, 'P' + i)) })]);
    await card(page, 'n1').locator('h3').click();
    const g = page.locator('#clw .grip').first();
    await g.evaluate(e => e.scrollIntoView({ block: 'center' }));
    // Wartet, bis sich die Notiz fertig geöffnet hat und nichts mehr verrutscht.
    await g.click({ trial: true });
    const b = await g.boundingBox(), h = await page.evaluate(() => innerHeight);
    const cdp = await page.context().newCDPSession(page);
    const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await send('touchStart', [{ x, y }]);
    for (let i = 1; i <= 10; i++) { await send('touchMove', [{ x, y: y + (h - 25 - y) * i / 10 }]); await page.waitForTimeout(16); }
    // Bis ganz nach unten laufen lassen
    await expect(page.locator('#clw .clrow').last()).toHaveAttribute('style', /translateY\(-/, { timeout: 15000 });
    await send('touchEnd', []);
    await expect(page.locator('#clw input').last()).toHaveValue('P0');
    await expect(page.locator('#clw input').first()).toHaveValue('P1');
    await expect(page.locator('.clrow.drag')).toHaveCount(0);
    await page.locator('#save').click();
    expect((await stored(page)).n1.checklist).toHaveLength(30);
  });

  test('Nach ganz oben ziehen: Die Seite läuft unter der Formatleiste weiter', async ({ page }) => {
    await seed(page, [note('n1', 'Lang', { checklist: Array.from({ length: 30 }, (_, i) => pt('p' + i, 'P' + i)) })]);
    await card(page, 'n1').locator('h3').click();
    const g = page.locator('#clw .grip').last();
    await g.evaluate(e => e.scrollIntoView({ block: 'center' }));
    await g.click({ trial: true });
    const b = await g.boundingBox(), bar = await page.locator('.rtbar').boundingBox();
    const x = b.x + b.width / 2;
    await page.mouse.move(x, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, bar.y + bar.height + 35, { steps: 10 });
    await expect(page.locator('#clw .clrow').first()).toHaveAttribute('style', /translateY\([1-9]/, { timeout: 15000 });
    // Die gezogene Zeile ist sichtbar und liegt nicht unter der Leiste.
    const drag = await page.locator('.clrow.drag').boundingBox();
    expect(drag.y + drag.height / 2).toBeGreaterThan(bar.y + bar.height);
    await page.mouse.up();
    await expect(page.locator('#clw input').first()).toHaveValue('P29');
    await expect(page.locator('#clw input').nth(1)).toHaveValue('P0');
  });

  test('Enter und Löschen-Taste bleiben bei den offenen Punkten', async ({ page }) => {
    await seed(page, [note('n1', 'Einkauf', { checklist: ABC })]);
    await card(page, 'n1').locator('h3').click();
    await page.locator('#clw input').first().focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#clw input').nth(1)).toBeFocused();
    await page.keyboard.type('Neu');
    await open(page).toBe('A Neu C D');
    await page.locator('#clw input').nth(2).fill('');
    await page.keyboard.press('Backspace');
    await open(page).toBe('A Neu D');
    await expect(page.locator('#clw input').nth(1)).toBeFocused();
  });
});

test.describe('Kopieren und Vorlagen', () => {
  const PACK = note('n1', 'Packliste', { body: 'Für Reisen', html: '<div>Für <b>Reisen</b></div>', tags: ['Urlaub'], color: 'blue', pinned: true, folderId: 'f1', checklist: [pt('a', 'Pass', true), pt('b', 'Kabel')] });
  const FOLDER = { id: 'f1', kind: 'folder', sec: 'notes', name: 'Reisen' };

  test('Kopie ist eigenständig und öffnet sich, das Original bleibt', async ({ page }) => {
    await seed(page, [FOLDER, PACK]);
    await card(page, 'n1').locator('h3').click();
    await tool(page, 'more');
    await page.locator('#ncopy').click();
    await expect(page.locator('#nt')).toHaveValue('Packliste (Kopie)');
    await page.locator('#nt').fill('Packliste Italien');
    await page.locator('#clw .cb').first().click();
    await page.locator('#save').click();
    await expect(page.locator('#main .item')).toHaveCount(2);
    const s = await stored(page);
    const copy = Object.values(s).find(i => i.title === 'Packliste Italien');
    expect(copy).toMatchObject({ kind: 'note', color: 'blue', folderId: 'f1', tags: ['Urlaub'], body: 'Für Reisen' });
    expect(copy.pinned).toBeFalsy();
    expect(copy.checklist.map(x => x.done)).toEqual([true, true]);
    expect(copy.checklist.map(x => x.id)).not.toContain('a');
    expect(s.n1).toMatchObject({ title: 'Packliste', pinned: true });
    expect(s.n1.checklist.map(x => x.done)).toEqual([true, false]);
    // Zurück-Schritte sind danach aufgeräumt
    await expect.poll(() => page.evaluate(() => (history.state && history.state.kladde) || 0)).toBe(0);
  });

  test('Leere Notiz lässt sich weder kopieren noch als Vorlage speichern', async ({ page }) => {
    await page.goto('./');
    await page.locator('#fab').click();
    await tool(page, 'more');
    await page.locator('#ncopy').click();
    await expect(page.locator('.toast')).toContainText('noch leer');
    await tool(page, 'more');
    await page.locator('#ntpl').click();
    await expect(page.locator('.dlg')).toHaveCount(0);
  });

  test('Vorlage speichern und benutzen: ohne Häkchen, nicht in Liste, Suche oder Papierkorb', async ({ page }) => {
    await seed(page, [FOLDER, PACK]);
    await card(page, 'n1').locator('h3').click();
    await saveTpl(page, 'Reise');
    await expect(page.locator('.toast')).toContainText('Vorlage gespeichert');
    await page.locator('#save').click();
    await expect(page.locator('#main .item')).toHaveCount(1);
    await expect(page.locator('#sub')).toHaveText('1 Notiz');
    await page.locator('#q').fill('reisen');
    await expect(page.locator('#main .item, #main .xhit')).toHaveCount(1);
    await page.locator('#q').fill('');

    await page.reload();
    await page.locator('#fab').click();
    await page.locator('[data-tpl]', { hasText: 'Reise' }).click();
    await expect(page.locator('#nt')).toHaveValue('Packliste');
    await expect(page.locator('#nb b')).toHaveText('Reisen');
    await open(page).toBe('Pass Kabel');
    await expect(page.locator('[data-tpl]')).toHaveCount(0);
    await page.locator('#save').click();
    await expect(page.locator('#main .item')).toHaveCount(2);
    const made = Object.values(await stored(page)).find(i => i.kind === 'note' && i.id !== 'n1');
    expect(made).toMatchObject({ tags: ['Urlaub'], color: 'blue' });
    expect(made.pinned).toBeFalsy();
  });

  test('Schon Geschriebenes wird nur nach Rückfrage ersetzt', async ({ page }) => {
    await seed(page, [{ id: 'v1', kind: 'template', name: 'Brief', title: 'Vorlagentitel', html: '<div>Hallo</div>', tags: [], checklist: [] }]);
    await page.locator('#fab').click();
    await page.locator('#nt').fill('Meins');
    await page.locator('[data-tpl="v1"]').click();
    await page.locator('.dlg .no').click();
    await expect(page.locator('#nt')).toHaveValue('Meins');
    await page.locator('[data-tpl="v1"]').click();
    await page.locator('.dlg .yes').click();
    await expect(page.locator('#nt')).toHaveValue('Vorlagentitel');
  });

  test('Gleicher Name ersetzt nach Rückfrage, Löschen bleibt auch nach alter Sicherung gelöscht', async ({ page }) => {
    const old = { id: 'v1', kind: 'template', name: 'Reise', title: 'Alt', html: '<div>geheim</div>', tags: [], checklist: [], updatedAt: 1000 };
    await seed(page, [PACK, old]);
    await card(page, 'n1').locator('h3').click();
    await saveTpl(page, 'reise');
    await expect(page.locator('.dlg h3')).toHaveText('Vorlage ersetzen?');
    await page.locator('.dlg .yes').click();
    await expect(page.locator('.toast')).toContainText('Vorlage gespeichert');
    expect((await stored(page)).v1.title).toBe('Packliste');
    expect(Object.values(await stored(page)).filter(i => i.kind === 'template')).toHaveLength(1);
    await page.locator('#save').click();

    await page.locator('#fab').click();
    await page.locator('[data-tplm]').click();
    await page.locator('[data-tdel="v1"]').click();
    await page.locator('.dlg .yes').last().click();
    await expect(page.locator('.dlg')).toHaveCount(0);
    await expect(page.locator('[data-tpl]')).toHaveCount(0);
    // Vom Inhalt bleibt nichts übrig
    const mark = (await stored(page)).v1;
    expect(mark.deletedAt).toBeGreaterThan(0);
    expect(JSON.stringify(mark)).not.toContain('Packliste');
    await page.locator('#cancel').click();

    await importFile(page, [old]);
    await expect(page.locator('.dlg p')).toContainText('1 Vorlage');
    await page.locator('.dlg .yes').click();
    await expect(page.locator('.toast')).toContainText('0 Einträge');
    await tab(page, 'Notizen').click();
    await openTrash(page);
    await expect(page.locator('#main')).toContainText('Der Papierkorb ist leer');
    await page.locator('#folders [data-folder=""]').click();
    await page.locator('#fab').click();
    await expect(page.locator('[data-tpl]')).toHaveCount(0);
  });

  test('Sicherung bringt Vorlagen mit, Schadcode und Unsinn richten nichts an', async ({ page }) => {
    await seed(page, [note('n1', 'Eins')]);
    const evil = '<img src=x onerror="window.__pwned=1">';
    await importFile(page, [
      { id: 'v1', kind: 'template', name: evil, title: evil, html: evil + '<div>Text</div>', tags: [5, evil], color: 'x" onclick="1', checklist: [{ id: evil, text: evil, done: true }, null, 7], updatedAt: 5 },
      { id: 'v2', kind: 'template', name: 'Kaputt', html: 5, tags: 'x', checklist: 'quatsch', updatedAt: 5 },
      { id: 'v3', kind: 'template', name: '   ', updatedAt: 5 },
    ]);
    await expect(page.locator('.dlg p')).toContainText('2 Vorlagen');
    await page.locator('.dlg .yes').click();
    await tab(page, 'Notizen').click();
    await page.locator('#fab').click();
    await expect(page.locator('[data-tpl]')).toHaveCount(2);
    await page.locator('[data-tpl="v1"]').click();
    await expect(page.locator('#clw input')).toHaveCount(1);
    await expect(page.locator('#cld input')).toHaveCount(0);
    await expect(page.locator('#editor img')).toHaveCount(0);
    await page.locator('#save').click();
    await page.locator('#fab').click();
    await page.locator('[data-tpl="v2"]').click();
    await page.locator('#nt').fill('Geht');
    await page.locator('#save').click();
    await expect(page.locator('#main')).toContainText('Geht');
    expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
  });
});

test.describe('Ziele bei Zählern', () => {
  const counter = (id, title, date, goal, extra = {}) => ({ id, kind: 'counter', title, date, mode: 'since', note: '', goal, ...extra });

  test('Ziel eingeben, ändern und entfernen', async ({ page }) => {
    await seed(page, [counter('c1', 'Rauchfrei', '2026-09-01')]);
    await tab(page, 'Zähler').click();
    await expect(page.locator('#main .goal')).toHaveCount(0);
    await card(page, 'c1').click();
    await page.locator('[data-goal="100"]').click();
    await expect(page.locator('#cg')).toHaveValue('100');
    await expect(page.locator('[data-goal][aria-pressed="true"]')).toHaveText('100 Tage');
    await expect(page.locator('#pv .goal')).toContainText('Ziel: 29 von 100 Tagen');
    // Nur „Tage seit“ kennt Ziele
    await page.locator('[data-m="until"]').click();
    await expect(page.locator('#cg')).toBeHidden();
    await expect(page.locator('#pv .goal')).toHaveCount(0);
    await page.locator('[data-m="since"]').click();
    await page.locator('#save').click();
    await expect(card(page, 'c1').locator('.gbar i')).toHaveAttribute('style', 'width:29%');
    await page.reload();
    await card(page, 'c1').click();
    await page.locator('#cg').fill('');
    await page.locator('#save').click();
    await expect(page.locator('#main .goal')).toHaveCount(0);
    expect((await stored(page)).c1.goal).toBeUndefined();
  });

  test('Heute erreicht, geschafft, bald so weit, noch nicht gestartet', async ({ page }) => {
    await seed(page, [
      counter('c1', 'Heute', '2026-09-01', 29),
      counter('c2', 'Vorbei', '2026-09-01', 10),
      counter('c3', 'Bald', '2026-09-01', 31),
      counter('c4', 'Später', '2026-10-05', 10),
      counter('c5', 'Quatsch', '2026-09-01', '<b>x</b>'),
      counter('c6', 'Minus', '2026-09-01', -5),
    ]);
    const today = page.locator('.today');
    await expect(today.locator('[data-id="c1"]')).toContainText('Ziel erreicht');
    await expect(today.locator('[data-id="c3"]')).toContainText('Ziel in 2 Tagen');
    await tab(page, 'Zähler').click();
    await expect(card(page, 'c1').locator('.badge')).toHaveText('🎯 Heute Ziel erreicht: 29 Tage');
    await expect(card(page, 'c1').locator('.gbar i')).toHaveAttribute('style', 'width:100%');
    await expect(card(page, 'c2').locator('.goal')).toContainText('Ziel geschafft: 10 Tage');
    for (const id of ['c4', 'c5', 'c6']) await expect(card(page, id).locator('.goal')).toHaveCount(0);
  });

  test('Nach dem Neustart zählt das Ziel wieder von vorn', async ({ page }) => {
    await seed(page, [counter('c1', 'Rauchfrei', '2026-09-01', 100)]);
    await tab(page, 'Zähler').click();
    await card(page, 'c1').click();
    await page.locator('#restart').click();
    await page.locator('.dlg .yes').click();
    await expect(card(page, 'c1').locator('.goal')).toContainText('Ziel: 0 von 100 Tagen');
  });
});
