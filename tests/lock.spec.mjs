import { readFileSync } from 'node:fs';
import { test, expect, seed, tab, tool, group, TODAY } from './helpers.mjs';

// „Gesperrt“: ausgewählte Einträge werden verschlüsselt. Geprüft wird vor allem, dass danach nichts Lesbares übrig bleibt.
const PW = 'drei kleine Wörter', PW2 = 'ganz anderes Passwort';
const NOTE = { id: 'n1', kind: 'note', title: 'Geheimplan', body: 'Streng vertraulich', html: 'Streng vertraulich', tags: ['tresor'], checklist: [{ id: 'p1', text: 'Goldpunkt', done: false }], due: '2026-09-30' };
const OPEN = { id: 'n2', kind: 'note', title: 'Einkauf', body: 'Milch', html: 'Milch', tags: [], checklist: [] };
const KINDS = [NOTE, OPEN,
  { id: 'c1', kind: 'counter', title: 'Geheimzähler', date: '2026-10-01', mode: 'until', note: '' },
  { id: 'd1', kind: 'dream', title: 'Geheimtraum', text: 'Nachts', date: '2026-09-29', symbols: ['Wasser'] },
  { id: 'k1', kind: 'contract', title: 'Geheimvertrag', cost: 10, interval: 'month', start: '2026-01-01', minTerm: 12, renewal: 'monthly', noticeN: 1, noticeU: 'months' }];
const SECRET = /Geheim|vertraulich|Goldpunkt|tresor/;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(t => { try { localStorage.setItem('kladde.lastBackup', String(t)); } catch { /* leere Seite */ } }, TODAY.getTime());
});

const card = (page, id) => page.locator(`#main .item[data-id="${id}"]`);
const chip = page => page.locator('#folders [data-lock]');
const field = (page, k) => page.locator(`.dlg [data-vf="${k}"]`);
const yes = page => page.locator('.dlg .yes').last();

// Die App legt ihren Zurück-Schritt erst kurz nach dem Öffnen an. Vorher würde „Zurück“ noch nichts schließen.
async function goBack(page) {
  await expect.poll(() => page.evaluate(() => (history.state && history.state.kladde) || 0)).toBe(1);
  await page.goBack();
}
async function hold(page, id) {
  await card(page, id).hover({ position: { x: 20, y: 20 } });
  await page.mouse.down();
  await expect(page.locator('#selbar')).toBeVisible();
  await page.mouse.up();
  await page.waitForTimeout(450);
}
// Richtet „Gesperrt“ ein und gibt den Notfall-Code zurück. Das erste Fenster muss schon offen sein.
async function setup(page) {
  await field(page, 'a').fill(PW);
  await field(page, 'b').fill(PW);
  await yes(page).click();
  await expect(page.locator('div.vcode')).toBeVisible({ timeout: 20000 });
  const code = await page.locator('div.vcode').innerText();
  await yes(page).click();
  return code.replace(/\s/g, '');
}
async function lock(page, id) {
  await hold(page, id);
  await page.locator('#sellock').click();
}
async function enter(page, pw = PW) {
  await field(page, 'a').fill(pw);
  await yes(page).click();
  await expect(page.locator('.dlg')).toHaveCount(0, { timeout: 20000 });
}
async function openLock(page, pw = PW) {
  await chip(page).click();
  await enter(page, pw);
  await expect(chip(page)).toHaveAttribute('aria-pressed', 'true');
}
// Alles, was die App auf dem Gerät gespeichert hat
const stored = page => page.evaluate(async () => {
  const db = await new Promise((ok, no) => { const r = indexedDB.open('kladde'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const all = s => new Promise(ok => { const r = db.transaction(s).objectStore(s).getAll(); r.onsuccess = () => ok(r.result); });
  const out = JSON.stringify([await all('data'), await all('snaps'), { ...localStorage }]);
  db.close();
  return out;
});
const main = async page => JSON.parse(await page.evaluate(() => localStorage.getItem('kladde.v1'))).items;
async function backup(page) {
  await tab(page, 'Einstellungen').click();
  await group(page, 'backup');
  const wait = page.waitForEvent('download');
  await page.locator('#bsave').click();
  return readFileSync(await (await wait).path(), 'utf8');
}
async function load(page, text) {
  await page.locator('#file').setInputFiles({ name: 'k.json', mimeType: 'application/json', buffer: Buffer.from(typeof text === 'string' ? text : JSON.stringify(text)) });
  await expect(page.locator('.dlg h3')).toHaveText('Sicherung laden?');
  await yes(page).click();
}
async function ready(page, items = [NOTE, OPEN]) {
  await seed(page, items);
  await lock(page, 'n1');
  const code = await setup(page);
  await expect(page.locator('.toast')).toContainText('1 Eintrag gesperrt');
  await expect(card(page, 'n1')).toHaveCount(0);
  return code;
}

test('Sperren: weder im Speicher noch in den Kopien oder der Sicherung bleibt etwas Lesbares', async ({ page }) => {
  await seed(page, [NOTE, OPEN]);
  // Vorher steht der Eintrag auch in einer automatischen Kopie, sonst prüft der Test nichts
  await expect.poll(async () => JSON.parse(await stored(page))[1].some(s => s.data.includes('Geheimplan'))).toBe(true);
  await lock(page, 'n1');
  const code = await setup(page);
  expect(code).toMatch(/^([A-HJ-NP-Z2-9]{4}-){4}[A-HJ-NP-Z2-9]{4}$/);
  await expect(card(page, 'n1')).toHaveCount(0);
  await expect.poll(() => stored(page)).not.toMatch(SECRET);
  const all = await stored(page);
  expect(all).toContain('Einkauf');
  expect(all).not.toContain(PW);
  expect(all).not.toContain(code.replace(/-/g, ''));
  expect(all).not.toContain(code);
  const file = await backup(page);
  expect(file).not.toMatch(SECRET);
  expect(JSON.parse(file).items.find(i => i.id === 'n1').kind).toBe('locked');
});

test('Geschlossen ist nichts zu sehen, offen alles, und nach dem Neuladen ist es wieder zu', async ({ page }) => {
  await ready(page, KINDS);
  for (const [t, id] of [['Zähler', 'c1'], ['Träume', 'd1'], ['Verträge', 'k1']]) {
    await tab(page, t).click();
    await lock(page, id);
    await expect(card(page, id)).toHaveCount(0);
  }
  await expect(page.locator('#main')).not.toContainText('10,00');
  await page.waitForTimeout(300);
  await page.reload();
  for (const t of ['Notizen', 'Zähler', 'Träume', 'Verträge', 'Einstellungen']) {
    await tab(page, t).click();
    expect(await page.content()).not.toMatch(SECRET);
  }
  await tab(page, 'Notizen').click();
  await page.locator('#q').fill('geheim');
  await expect(page.locator('#sub')).toHaveText('0 Treffer insgesamt');
  await page.locator('#q').fill('');
  await openLock(page);
  await expect(card(page, 'n1')).toContainText('Geheimplan');
  for (const [t, id] of [['Zähler', 'c1'], ['Träume', 'd1'], ['Verträge', 'k1']]) {
    await tab(page, t).click();
    await expect(card(page, id)).toHaveCount(0);
    await chip(page).click();
    await expect(card(page, id)).toBeVisible();
  }
  // Auch offen taucht Gesperrtes nicht in der Suche und nicht bei „Heute“ auf
  await tab(page, 'Notizen').click();
  await expect(page.locator('#top')).not.toContainText('Geheim');
  await page.locator('#q').fill('geheim');
  await expect(page.locator('#sub')).toHaveText('0 Treffer insgesamt');
});

test('Falsches Passwort, Abbrechen und zu kurze oder ungleiche Passwörter', async ({ page }) => {
  await seed(page, [NOTE]);
  await lock(page, 'n1');
  await field(page, 'a').fill('kurz');
  await yes(page).click();
  await expect(page.locator('.dlg .err')).toHaveText('Mindestens 8 Zeichen.');
  await field(page, 'a').fill(PW);
  await field(page, 'b').fill(PW2);
  await yes(page).click();
  await expect(page.locator('.dlg .err')).toContainText('nicht gleich');
  // Ohne bestätigten Notfall-Code wird nichts eingerichtet
  await field(page, 'b').fill(PW);
  await yes(page).click();
  await expect(page.locator('div.vcode')).toBeVisible({ timeout: 20000 });
  await page.locator('.dlg .no').click();
  await expect(card(page, 'n1')).toBeVisible();
  expect((await main(page)).vault).toBeUndefined();
  await page.locator('#sellock').click();
  await setup(page);
  await expect(card(page, 'n1')).toHaveCount(0);
  await page.waitForTimeout(300);
  await page.reload();
  await chip(page).click();
  await field(page, 'a').fill('falsches Passwort');
  await yes(page).click();
  await expect(page.locator('.dlg .err')).toHaveText('Das Passwort stimmt nicht.', { timeout: 20000 });
  await goBack(page);
  await expect(page.locator('.dlg')).toHaveCount(0);
  await expect(chip(page)).toHaveAttribute('aria-pressed', 'false');
});

test('Offen: bearbeiten, abhaken, kopieren und neu anlegen bleibt verschlüsselt', async ({ page }) => {
  await ready(page);
  await chip(page).click();
  await card(page, 'n1').locator('[data-check]').click();
  await card(page, 'n1').locator('h3').click();
  await expect(page.locator('#estat')).toHaveText('Gesperrt');
  await page.locator('#nt').fill('Geheimplan neu');
  await expect(page.locator('#estat')).toHaveText('Automatisch gespeichert');
  await expect.poll(() => stored(page)).not.toMatch(SECRET);
  await tool(page, 'more');
  await expect(page.locator('#ntpl')).toHaveCount(0);
  await expect(page.locator('#earch')).toHaveCount(0);
  await page.locator('#ncopy').click();
  await page.locator('#save').click();
  await page.locator('#fab').click();
  await page.locator('#nt').fill('Geheimnotiz direkt');
  await page.locator('#save').click();
  await expect(page.locator('#main .item')).toHaveCount(3);
  await page.waitForTimeout(400);
  expect(await stored(page)).not.toMatch(SECRET);
  await page.reload();
  await expect(page.locator('#main .item')).toHaveCount(1);
  await openLock(page);
  await expect(page.locator('#main .item')).toHaveCount(3);
  await expect(page.locator('#main')).toContainText('Geheimplan neu (Kopie)');
  await expect(page.locator('#main')).toContainText('Geheimnotiz direkt');
  await expect(card(page, 'n1')).toContainText('1 von 1 erledigt');
});

test('„Rückgängig“ nach dem Bearbeiten speichert nichts Lesbares', async ({ page }) => {
  await ready(page);
  await chip(page).click();
  await card(page, 'n1').locator('h3').click();
  await page.locator('#nt').fill('Geheim geändert');
  await page.locator('#save').click();
  await page.locator('.toast button').click();
  await expect(card(page, 'n1')).toContainText('Geheimplan');
  await page.waitForTimeout(300);
  expect(await stored(page)).not.toMatch(SECRET);
});

test('Entsperren bringt den Eintrag unverändert zurück, auch aus dem Editor heraus', async ({ page }) => {
  await ready(page, [{ ...NOTE, updatedAt: 1234567 }, OPEN]);
  await chip(page).click();
  await hold(page, 'n1');
  await expect(page.locator('#sellock')).toBeHidden();
  await expect(page.locator('#selbar button:visible')).toHaveCount(3);
  await page.locator('[data-sa="open"]').click();
  await expect(page.locator('.toast')).toContainText('1 Eintrag entsperrt');
  await page.locator('#folders [data-folder=""]').click();
  await expect(card(page, 'n1')).toBeVisible();
  const { lockAt, ...rest } = (await main(page)).n1;
  expect(lockAt).toBeGreaterThan(0);
  expect(rest).toEqual({ ...NOTE, updatedAt: 1234567 });
  // Der Bereich ist noch offen, darum kommt keine Frage nach dem Passwort
  await card(page, 'n1').locator('h3').click();
  await tool(page, 'more');
  await page.locator('#elock').click();
  await expect(page.locator('.toast')).toContainText('1 Eintrag gesperrt');
  await expect(card(page, 'n1')).toHaveCount(0);
  await expect.poll(() => stored(page)).not.toMatch(SECRET);
});

test('Löschen fragt nach und geht nicht in den Papierkorb', async ({ page }) => {
  await ready(page);
  await chip(page).click();
  await hold(page, 'n1');
  await page.locator('[data-sa="del"]').click();
  await expect(page.locator('.dlg')).toContainText('nicht in den Papierkorb');
  await page.locator('.dlg .no').click();
  await expect(card(page, 'n1')).toBeVisible();
  await page.locator('[data-sa="del"]').click();
  await page.locator('.dlg .yes').click();
  await expect(card(page, 'n1')).toHaveCount(0);
  await expect.poll(async () => 'n1' in (await main(page))).toBe(false);
  await page.locator('#folders [data-trash]').click();
  await expect(page.locator('#main')).toContainText('Der Papierkorb ist leer');
});

async function hide(page, on) {
  await page.evaluate(h => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    document.dispatchEvent(new Event('visibilitychange'));
  }, on);
}
test('Schließt sich nach einer Minute in einer anderen App und speichert vorher', async ({ page }) => {
  await ready(page);
  await chip(page).click();
  await card(page, 'n1').locator('h3').click();
  await page.locator('#nt').fill('Geheim kurz vorher');
  await hide(page, true);
  await expect(page.locator('html')).toHaveClass(/veil/);
  await page.clock.setFixedTime(new Date(TODAY.getTime() + 59000));
  await hide(page, false);
  await expect(page.locator('html')).not.toHaveClass(/veil/);
  await expect(page.locator('#editor')).toHaveClass(/open/);
  await tool(page, 'more');
  await hide(page, true);
  await page.clock.setFixedTime(new Date(TODAY.getTime() + 59000 + 60000));
  await hide(page, false);
  await expect(page.locator('#editor')).not.toHaveClass(/open/);
  await expect(page.locator('.dlg')).toHaveCount(0);
  await expect(chip(page)).toHaveAttribute('aria-label', 'Gesperrt, geschlossen');
  expect(await page.content()).not.toMatch(SECRET);
  await openLock(page);
  await expect(card(page, 'n1')).toContainText('Geheim kurz vorher');
});

test('Selbst schließen, und Zurück verlässt nur die Ansicht', async ({ page }) => {
  await ready(page);
  await chip(page).click();
  await expect(card(page, 'n1')).toBeVisible();
  await goBack(page);
  await expect(card(page, 'n2')).toBeVisible();
  await expect(chip(page)).toHaveAttribute('aria-label', 'Gesperrt, offen');
  await chip(page).click();
  await page.locator('[data-vclose]').click();
  await expect(chip(page)).toHaveAttribute('aria-label', 'Gesperrt, geschlossen');
  await expect(card(page, 'n2')).toBeVisible();
  expect(await page.content()).not.toMatch(SECRET);
});

test('Notfall-Code: neues Passwort, das alte gilt auch in den Kopien nicht mehr', async ({ page }) => {
  const code = await ready(page);
  await page.reload();
  await chip(page).click();
  await page.locator('.vextra').click();
  await field(page, 'c').fill('AAAA-AAAA-AAAA-AAAA-AAAA');
  await field(page, 'a').fill(PW2);
  await field(page, 'b').fill(PW2);
  await yes(page).click();
  await expect(page.locator('.dlg .err')).toHaveText('Der Notfall-Code stimmt nicht.', { timeout: 20000 });
  await field(page, 'c').fill(' ' + code.toLowerCase().replace(/-/g, ' '));
  await yes(page).click();
  await expect(page.locator('.dlg')).toHaveCount(0, { timeout: 20000 });
  await expect(card(page, 'n1')).toBeVisible();
  const now = (await main(page)).vault;
  await expect.poll(async () => JSON.parse(await stored(page))[1].map(s => JSON.parse(s.data).vault).filter(Boolean)
    .every(v => JSON.stringify(v) === JSON.stringify(now))).toBe(true);
  await page.waitForTimeout(300);
  await page.reload();
  await chip(page).click();
  await field(page, 'a').fill(PW);
  await yes(page).click();
  await expect(page.locator('.dlg .err')).toHaveText('Das Passwort stimmt nicht.', { timeout: 20000 });
  await enter(page, PW2);
  await expect(card(page, 'n1')).toBeVisible();
});

test('Passwort und Notfall-Code ändern', async ({ page }) => {
  const code = await ready(page);
  await chip(page).click();
  await page.locator('#vpw').click();
  await field(page, 'o').fill('falsches Passwort');
  await field(page, 'a').fill(PW2);
  await field(page, 'b').fill(PW2);
  await yes(page).click();
  await expect(page.locator('.dlg .err')).toContainText('Das jetzige Passwort stimmt nicht.', { timeout: 20000 });
  await field(page, 'o').fill(PW);
  await yes(page).click();
  await expect(page.locator('.toast')).toContainText('Neues Passwort gespeichert', { timeout: 20000 });
  await page.locator('button#vcode').click();
  await field(page, 'a').fill(PW2);
  await yes(page).click();
  await expect(page.locator('div.vcode')).toBeVisible({ timeout: 20000 });
  const next = (await page.locator('div.vcode').innerText()).replace(/\s/g, '');
  expect(next).not.toBe(code);
  await yes(page).click();
  await expect(page.locator('.toast')).toContainText('Der neue Notfall-Code gilt');
  await page.waitForTimeout(300);
  await page.reload();
  await chip(page).click();
  await page.locator('.vextra').click();
  await field(page, 'a').fill(PW);
  await field(page, 'b').fill(PW);
  await field(page, 'c').fill(code);
  await yes(page).click();
  await expect(page.locator('.dlg .err')).toHaveText('Der Notfall-Code stimmt nicht.', { timeout: 20000 });
  await field(page, 'c').fill(next);
  await yes(page).click();
  await expect(card(page, 'n1')).toBeVisible({ timeout: 20000 });
});

test('Passwort und Code verloren: Zurücksetzen löscht nur Gesperrtes und erst nach Rückfrage', async ({ page }) => {
  await ready(page);
  await page.reload();
  const reset = async () => {
    await chip(page).click();
    await page.locator('.vextra').click();
    await expect(page.locator('.dlg h3')).toHaveText('Passwort vergessen');
    await page.locator('.vextra').click();
    await expect(page.locator('.dlg')).toContainText('1 Eintrag wird endgültig gelöscht');
  };
  await reset();
  await page.locator('.dlg .no').click();
  expect((await main(page)).n1.kind).toBe('locked');
  await reset();
  await page.locator('.dlg .yes').click();
  await expect(page.locator('.toast')).toContainText('zurückgesetzt');
  const now = await main(page);
  expect(now.n1).toBeUndefined();
  expect(now.vault).toBeUndefined();
  await expect(card(page, 'n2')).toBeVisible();
});

test('Automatische Kopie von vor dem Sperren: der Eintrag bleibt beim Wiederherstellen gesperrt', async ({ page }) => {
  await seed(page, [NOTE, OPEN]);
  await expect.poll(async () => JSON.parse(await stored(page))[1].length).toBeGreaterThan(0);
  await lock(page, 'n1');
  await setup(page);
  await expect(card(page, 'n1')).toHaveCount(0);
  await expect.poll(() => stored(page)).not.toMatch(SECRET);
  await tab(page, 'Einstellungen').click();
  await group(page, 'backup');
  await page.locator('[data-snap]').last().click();
  await page.locator('.dlg .yes').click();
  await expect(page.locator('.toast')).toContainText('Stand wiederhergestellt');
  expect(await stored(page)).not.toMatch(SECRET);
  await tab(page, 'Notizen').click();
  await expect(card(page, 'n1')).toHaveCount(0);
  await openLock(page);
  await expect(card(page, 'n1')).toContainText('Geheimplan');
});

test('Neues Handy: gesperrte Einträge kommen mit und öffnen sich mit demselben Passwort', async ({ page, browser }) => {
  await ready(page);
  const file = await backup(page);
  const ctx = await browser.newContext({ locale: 'de-DE', serviceWorkers: 'block' });
  const p = await ctx.newPage();
  await p.addInitScript(() => { try { localStorage.setItem('kladde.intro', '1'); } catch { /* leere Seite */ } });
  await p.goto(page.url());
  await expect(p.locator('#fab')).toBeVisible();
  await load(p, file);
  await expect(p.locator('.toast')).toContainText('2 Einträge übernommen');
  await expect(card(p, 'n1')).toHaveCount(0);
  expect(await stored(p)).not.toMatch(SECRET);
  await openLock(p);
  await expect(card(p, 'n1')).toContainText('Geheimplan');
  await ctx.close();
});

test('Alte Sicherung mit lesbarer Fassung hebt die Sperre nicht auf', async ({ page }) => {
  await ready(page);
  await page.waitForTimeout(300);
  await page.reload();
  const old = { app: 'kladde', items: [{ ...NOTE, title: 'Geheim aus Datei', updatedAt: TODAY.getTime() + 5000 }, { ...OPEN, title: 'Einkauf neu', updatedAt: TODAY.getTime() + 5000 }] };
  // Ohne Passwort bleibt der gesperrte Eintrag unberührt, der andere wird geladen
  await load(page, old);
  await expect(page.locator('.dlg')).toContainText('hier gesperrt');
  await page.locator('.dlg .no').click();
  await expect(page.locator('#main')).toContainText('Einkauf neu');
  expect(await stored(page)).not.toMatch(SECRET);
  // Mit Passwort kommt der neuere Inhalt dazu, bleibt aber gesperrt
  await load(page, old);
  await enter(page);
  await expect(card(page, 'n1')).toHaveCount(0);
  await chip(page).click();
  await expect(card(page, 'n1')).toContainText('Geheim aus Datei');
  await expect.poll(() => stored(page)).not.toMatch(SECRET);
});

test('Sicherung mit anderem Passwort: beide Passwörter nötig, danach gilt das hiesige', async ({ page, browser }) => {
  await ready(page);
  const file = await backup(page);
  const ctx = await browser.newContext({ locale: 'de-DE', serviceWorkers: 'block' });
  const p = await ctx.newPage();
  await p.addInitScript(() => { try { localStorage.setItem('kladde.intro', '1'); } catch { /* leere Seite */ } });
  await p.goto(page.url());
  await chip(p).click();
  await field(p, 'a').fill(PW2);
  await field(p, 'b').fill(PW2);
  await yes(p).click();
  await expect(p.locator('div.vcode')).toBeVisible({ timeout: 20000 });
  await yes(p).click();
  await expect(p.locator('[data-vclose]')).toBeVisible();
  const own = (await main(p)).vault;
  // Abbrechen lädt nur die anderen Einträge
  await load(p, file);
  await expect(p.locator('.dlg h3')).toHaveText('Gesperrte Einträge laden');
  await p.locator('.dlg .no').click();
  await expect(p.locator('.toast')).toContainText('1 gesperrte nicht');
  await load(p, file);
  await enter(p, PW);
  await expect(card(p, 'n1')).toContainText('Geheimplan');
  expect((await main(p)).vault).toEqual(own);
  expect(await stored(p)).not.toMatch(SECRET);
  await p.waitForTimeout(300);
  await p.reload();
  await openLock(p, PW2);
  await expect(card(p, 'n1')).toContainText('Geheimplan');
  await ctx.close();
});

test('Manipulierte Sicherung kann Schlüssel und gesperrte Einträge nicht ersetzen', async ({ page }) => {
  await ready(page);
  const file = JSON.parse(await backup(page));
  await page.waitForTimeout(300);
  await page.reload();
  const before = await main(page);
  const far = TODAY.getTime() + 1e9;
  const bad = file.items.map(i => i.kind === 'vault' ? { ...i, pw: { ...i.pw, data: 'AAAA' }, updatedAt: far } : i.kind === 'locked' ? { ...i, data: 'AAAA', updatedAt: far } : i);
  await load(page, { app: 'kladde', items: [...bad, { id: 'n1', kind: 'folder', sec: 'notes', name: 'Ordner n1', updatedAt: far }] });
  await enter(page);
  await expect(page.locator('.toast')).toContainText('1 gesperrte nicht');
  await load(page, { app: 'kladde', items: [{ id: 'vault', kind: 'note', title: 'Kein Schlüssel', updatedAt: far }, { ...OPEN, id: 'n9' }] });
  await expect(page.locator('.toast')).toContainText('1 Einträge übernommen');
  const after = await main(page);
  expect(after.vault).toEqual(before.vault);
  expect(after.n1).toEqual(before.n1);
  await page.waitForTimeout(300);
  await page.reload();
  await tab(page, 'Notizen').click();
  await openLock(page);
  await expect(card(page, 'n1')).toContainText('Geheimplan');
});

test('Beschädigter Eintrag oder Schlüssel: Hinweis statt Absturz, nichts wird gelöscht', async ({ page }) => {
  await ready(page);
  const items = await main(page);
  const put = async list => { await page.waitForTimeout(300); await page.evaluate(o => localStorage.setItem('kladde.v1', JSON.stringify({ savedAt: Date.now() + 1000 + Math.random() * 1000, items: o })), list); };
  await put({ ...items, n1: { ...items.n1, data: 'AAAA' } });
  await page.reload();
  await openLock(page);
  await expect(page.locator('.tkeep .warn')).toContainText('1 Eintrag in „Gesperrt“ ist beschädigt');
  await page.clock.setFixedTime(new Date(TODAY.getTime() + 10000));
  await put({ ...items, vault: { ...items.vault, pw: null } });
  await page.reload();
  await chip(page).click();
  await expect(page.locator('.dlg')).toContainText('Es wurde nichts gelöscht');
  await page.locator('.dlg .no').click();
  expect((await main(page)).n1.kind).toBe('locked');
});

for (const width of [320, 360, 412]) {
  test(`Schmale Handys: Knöpfe und Fenster passen (${width} px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 640 });
    await seed(page, [NOTE, OPEN]);
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    await hold(page, 'n1');
    for (const b of [page.locator('#sellock'), page.locator('#selall'), page.locator('#sub')]) await expect(b).toBeInViewport({ ratio: 1 });
    expect(await fits()).toBe(true);
    await page.locator('#sellock').click();
    await field(page, 'a').fill(PW);
    await field(page, 'b').fill(PW);
    await yes(page).click();
    await expect(page.locator('div.vcode')).toBeVisible({ timeout: 20000 });
    const ok = await page.locator('.dlg .box').evaluate(e => e.scrollWidth <= e.clientWidth);
    expect(ok).toBe(true);
    await yes(page).scrollIntoViewIfNeeded();
    await yes(page).click();
    await expect(card(page, 'n1')).toHaveCount(0);
    await chip(page).click();
    await expect(page.locator('[data-vclose]')).toBeInViewport({ ratio: 1 });
    expect(await fits()).toBe(true);
  });
}
