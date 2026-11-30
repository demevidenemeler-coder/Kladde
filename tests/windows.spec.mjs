// Mehrere Fenster gleichzeitig. Hier läuft absichtlich die echte Uhr, nicht die feste aus helpers.mjs:
// Mit stehender Uhr hätten alle gespeicherten Stände denselben Zeitpunkt, und Fehler beim Zusammenführen blieben unentdeckt.
import { test as base, expect } from '@playwright/test';

const PW = 'kleine Wörter tanzen', PW2 = 'ganz anderes Fahrrad';
const N = (id, title, x = {}) => ({ id, kind: 'note', title, body: 'Text', html: 'Text', tags: [], checklist: [], updatedAt: 1000, ...x });

// open() öffnet ein weiteres Fenster. Mit { deaf: true } erfährt es nichts von den anderen, wie ein Fenster, das der Browser angehalten hat.
const test = base.extend({
  open: async ({ context }, use) => {
    const errors = [];
    await use(async ({ deaf = false } = {}) => {
      const p = await context.newPage();
      p.on('pageerror', e => errors.push(e.message));
      await p.addInitScript(d => {
        localStorage.setItem('kladde.intro', '1');
        localStorage.setItem('kladde.lastBackup', String(Date.now()));
        if (!d) return;
        window.BroadcastChannel = undefined;
        window.addEventListener('storage', e => e.stopImmediatePropagation(), true);
        document.addEventListener('visibilitychange', e => e.stopImmediatePropagation(), true);
      }, deaf);
      await p.goto('./');
      await expect(p.getByRole('tab', { name: 'Notizen' })).toBeVisible();
      return p;
    });
    expect(errors, 'JavaScript-Fehler in der App').toEqual([]);
  },
});

const card = (p, id) => p.locator(`#main .item[data-id="${id}"]`);
const chip = p => p.locator('#folders [data-lock]');
const yes = p => p.locator('.dlg .yes').last();
const field = (p, k) => p.locator(`.dlg [data-vf="${k}"]`);

async function fill(open, list) {
  const p = await open();
  await p.evaluate(l => {
    const items = {};
    for (const i of l) items[i.id] = i;
    localStorage.setItem('kladde.v1', JSON.stringify({ savedAt: Date.now() + 1, items }));
  }, list);
  await p.reload();
  await expect(p.locator('#main .item')).toHaveCount(list.length);
  await expect.poll(async () => Object.keys(await main(p)).length).toBe(list.length);
  await p.waitForTimeout(300);
  return p;
}
// Der Hauptspeicher, unabhängig davon, was ein Fenster anzeigt
const db = (p, store) => p.evaluate(async s => {
  const d = await new Promise((ok, no) => { const r = indexedDB.open('kladde'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const out = await new Promise(ok => { const r = d.transaction(s).objectStore(s).getAll(); r.onsuccess = () => ok(r.result); });
  d.close();
  return out;
}, store);
const main = async p => { const [x] = await db(p, 'data'); return x ? JSON.parse(x).items : {}; };
const titles = async p => Object.values(await main(p)).filter(i => i.kind === 'note' && !i.deletedAt).map(i => i.title).sort();
// Wirklich alles auf dem Gerät
const stored = async p => JSON.stringify([await db(p, 'data'), await db(p, 'snaps'), await p.evaluate(() => ({ ...localStorage }))]);

async function note(p, title) {
  await p.locator('#fab').click();
  await p.locator('#nt').fill(title);
  await p.locator('#save').click();
  await expect(p.locator('#main')).toContainText(title);
}
async function edit(p, id, title) {
  await card(p, id).locator('h3').click();
  await p.locator('#nt').fill(title);
  await p.locator('#save').click();
  await expect(card(p, id)).toContainText(title);
}
async function hold(p, id) {
  await card(p, id).hover({ position: { x: 20, y: 20 } });
  await p.mouse.down();
  await expect(p.locator('#selbar')).toBeVisible();
  await p.mouse.up();
  await p.waitForTimeout(450);
}
async function act(p, id, what) {
  await hold(p, id);
  await p.locator(`[data-sa="${what}"]`).click();
}
async function setup(p) {
  await field(p, 'a').fill(PW);
  await field(p, 'b').fill(PW);
  await yes(p).click();
  await expect(p.locator('div.vcode')).toBeVisible({ timeout: 20000 });
  await yes(p).click();
}
async function lock(p, id, first) {
  await hold(p, id);
  await p.locator('#sellock').click();
  if (first) await setup(p);
  await expect(p.locator('.toast')).toContainText('1 Eintrag gesperrt');
}
async function openLock(p, pw = PW) {
  await chip(p).click();
  await field(p, 'a').fill(pw);
  await yes(p).click();
  await expect(p.locator('[data-vclose]')).toBeVisible({ timeout: 20000 });
}

test('Zwei sichtbare Fenster: Beide neuen Notizen bleiben, und das andere Fenster zeigt sie sofort', async ({ open }) => {
  const a = await open();
  await note(a, 'Alt');
  const b = await open();
  await note(a, 'B-aus-Tab1');
  await expect(b.locator('#main')).toContainText('B-aus-Tab1');
  await note(b, 'C-aus-Tab2');
  await expect(a.locator('#main')).toContainText('C-aus-Tab2');
  const c = await open();
  for (const t of ['Alt', 'B-aus-Tab1', 'C-aus-Tab2']) await expect(c.locator('#main')).toContainText(t);
});

test('Auch ein Fenster, das nichts von den anderen mitbekommt, überschreibt nichts', async ({ open }) => {
  const a = await fill(open, [N('n1', 'Eins'), N('n2', 'Zwei'), N('n3', 'Drei')]);
  const b = await open({ deaf: true });
  await note(a, 'Neu aus A');
  await edit(a, 'n1', 'Eins geändert');
  await expect.poll(() => titles(a)).toContain('Eins geändert');
  await expect(b.locator('#main')).not.toContainText('Neu aus A');
  await note(b, 'Neu aus B');
  await expect.poll(() => titles(a)).toEqual(['Drei', 'Eins geändert', 'Neu aus A', 'Neu aus B', 'Zwei']);
  // Beim Speichern hat es die fremden Änderungen gleich übernommen
  await expect(b.locator('#main')).toContainText('Neu aus A');
  await expect(card(b, 'n1')).toContainText('Eins geändert');
});

test('Zwei Fenster speichern genau gleichzeitig', async ({ open }) => {
  const a = await open(), b = await open(), c = await open();
  for (const p of [a, b, c]) await p.locator('#fab').click();
  await Promise.all([a, b, c].map((p, i) => p.locator('#nt').fill('Gleich' + i)));
  await Promise.all([a, b, c].map(p => p.locator('#save').click()));
  await expect.poll(() => titles(a)).toEqual(['Gleich0', 'Gleich1', 'Gleich2']);
  for (const p of [a, b, c]) await expect(p.locator('#main .item')).toHaveCount(3);
});

test('Anpinnen, Archiv und Text derselben Notiz aus verschiedenen Fenstern bleiben alle erhalten', async ({ open }) => {
  const a = await fill(open, [N('n1', 'Eins'), N('n2', 'Zwei')]);
  const b = await open({ deaf: true }), c = await open({ deaf: true });
  await a.locator('[data-pin="n1"]').click();
  await expect.poll(async () => (await main(a)).n1.pinned).toBe(true);
  await edit(b, 'n1', 'Eins neu');
  await expect.poll(async () => (await main(a)).n1.title).toBe('Eins neu');
  expect((await main(a)).n1.pinned).toBe(true);
  await act(c, 'n1', 'arch');
  await expect.poll(async () => (await main(a)).n1.archived).toBe(true);
  expect(await main(a)).toMatchObject({ n1: { title: 'Eins neu', pinned: true, archived: true } });
});

test('Endgültig Gelöschtes kommt aus einem alten Fenster nicht zurück', async ({ open }) => {
  const a = await fill(open, [N('n1', 'Weg', { deletedAt: 0 }), N('n2', 'Zwei')]);
  const b = await open({ deaf: true });
  await act(a, 'n1', 'del');
  await expect.poll(async () => !!(await main(a)).n1.deletedAt).toBe(true);
  await a.locator('#folders [data-trash]').click();
  await act(a, 'n1', 'del');
  await yes(a).click();
  await expect.poll(async () => 'n1' in await main(a)).toBe(false);
  await note(b, 'Neu aus B');
  await expect.poll(() => titles(a)).toEqual(['Neu aus B', 'Zwei']);
  expect('n1' in await main(a)).toBe(false);
  await expect(card(b, 'n1')).toHaveCount(0);
});

test('„Gesperrt“: Ein altes Fenster macht nichts wieder lesbar und löscht weder Schlüssel noch Einträge', async ({ open }) => {
  const a = await fill(open, [N('n1', 'GEHEIM'), N('n2', 'Zwei')]);
  const b = await open({ deaf: true });
  await lock(a, 'n1', true);
  await chip(a).click();
  await note(a, 'NURHIER');
  await expect.poll(async () => Object.values(await main(a)).filter(i => i.kind === 'locked').length).toBe(2);
  await expect(card(b, 'n1')).toContainText('GEHEIM');
  await note(b, 'Neu aus B');
  await expect.poll(() => titles(a)).toEqual(['Neu aus B', 'Zwei']);
  const m = await main(a);
  expect(m.vault.kind).toBe('vault');
  expect(Object.values(m).filter(i => i.kind === 'locked')).toHaveLength(2);
  await expect(card(b, 'n1')).toHaveCount(0);
  await expect.poll(() => stored(a)).not.toMatch(/GEHEIM|NURHIER/);
  const c = await open();
  await openLock(c);
  await expect(c.locator('#main')).toContainText('GEHEIM');
  await expect(c.locator('#main')).toContainText('NURHIER');
});

test('„Gesperrt“: Wird ein gesperrter Eintrag in einem alten Fenster bearbeitet, bleibt er gesperrt', async ({ open }) => {
  const a = await fill(open, [N('n1', 'GEHEIM'), N('n2', 'Zwei')]);
  const b = await open({ deaf: true });
  await card(b, 'n1').locator('h3').click();
  await lock(a, 'n1', true);
  await b.locator('#nt').fill('GEHEIM bearbeitet');
  await expect(b.locator('#editor')).not.toHaveClass(/open/);
  await expect(b.locator('.toast')).toContainText('gesperrt');
  await expect(b.locator('#efields')).toBeEmpty();
  await expect(card(b, 'n1')).toHaveCount(0);
  await expect.poll(() => stored(a)).not.toMatch(/GEHEIM/);
  expect((await main(a)).n1.kind).toBe('locked');
});

test('„Gesperrt“: Offene Fenster erfahren sofort vom Sperren, Entsperren und neuen Einträgen', async ({ open }) => {
  const a = await fill(open, [N('n1', 'GEHEIM'), N('n2', 'Zwei')]);
  const b = await open();
  await lock(a, 'n1', true);
  await expect(card(b, 'n1')).toHaveCount(0);
  await openLock(b);
  await expect(card(b, 'n1')).toContainText('GEHEIM');
  await chip(a).click();
  await note(a, 'NURHIER');
  await expect(b.locator('#main')).toContainText('NURHIER');
  await act(b, 'n1', 'open');
  await expect.poll(async () => (await main(a)).n1.kind).toBe('note');
  await expect(card(a, 'n1')).toHaveCount(0);
  await a.locator('[data-folder=""]').click();
  await expect(card(a, 'n1')).toContainText('GEHEIM');
  expect(await stored(a)).not.toContain('NURHIER');
});

test('„Gesperrt“: Das neue Passwort bleibt, auch wenn ein altes Fenster danach speichert', async ({ open }) => {
  const a = await fill(open, [N('n1', 'GEHEIM'), N('n2', 'Zwei')]);
  await lock(a, 'n1', true);
  const b = await open({ deaf: true });
  const old = (await main(a)).vault.pw.data;
  await chip(a).click();
  await a.locator('#vpw').click();
  await field(a, 'o').fill(PW);
  await field(a, 'a').fill(PW2);
  await field(a, 'b').fill(PW2);
  await yes(a).click();
  await expect(a.locator('.toast')).toContainText('Neues Passwort gespeichert', { timeout: 20000 });
  const now = (await main(a)).vault;
  expect(now.pw.data).not.toBe(old);
  await note(b, 'Neu aus B');
  await expect.poll(() => titles(a)).toContain('Neu aus B');
  expect((await main(a)).vault).toEqual(now);
  const c = await open();
  await openLock(c, PW2);
  await expect(card(c, 'n1')).toContainText('GEHEIM');
});

test('„Gesperrt“: Gleichzeitig in zwei Fenstern eingerichtet gilt nur ein Schlüssel', async ({ open }) => {
  const a = await fill(open, [N('n1', 'GEHEIM'), N('n2', 'Zwei')]);
  const b = await open({ deaf: true });
  await hold(b, 'n2');
  await b.locator('#sellock').click();
  await field(b, 'a').fill(PW2);
  await field(b, 'b').fill(PW2);
  await yes(b).click();
  await expect(b.locator('div.vcode')).toBeVisible({ timeout: 20000 });
  await lock(a, 'n1', true);
  const v = (await main(a)).vault;
  await yes(b).click();
  await expect(b.locator('.toast')).toContainText('in einem anderen Fenster eingerichtet');
  const m = await main(a);
  expect(m.vault).toEqual(v);
  expect(m.n1.vid).toBe(v.vid);
  expect(m.n2.kind).toBe('note');
});

test('„Gesperrt“: Zurücksetzen löscht nichts, was inzwischen in einem anderen Fenster dazukam', async ({ open }) => {
  const a = await fill(open, [N('n1', 'GEHEIM'), N('n2', 'Zwei')]);
  await lock(a, 'n1', true);
  const b = await open({ deaf: true });
  await chip(b).click();
  await b.locator('.vextra').click();
  await b.locator('.vextra').click();
  await expect(b.locator('.dlg h3')).toHaveText('Gesperrte Einträge löschen?');
  await lock(a, 'n2');
  await yes(b).click();
  await expect(b.locator('.toast')).toContainText('Es wurde nichts gelöscht');
  const m = await main(a);
  expect(m.vault.kind).toBe('vault');
  expect([m.n1.kind, m.n2.kind]).toEqual(['locked', 'locked']);
});

test('Eine automatische Kopie aus einem alten Fenster enthält nichts Lesbares von Gesperrtem', async ({ open }) => {
  const a = await fill(open, [N('n1', 'GEHEIM'), N('n2', 'Zwei')]);
  const b = await open({ deaf: true });
  await lock(a, 'n1', true);
  await expect.poll(() => stored(a)).not.toMatch(/GEHEIM/);
  await expect(card(b, 'n1')).toContainText('GEHEIM');
  // Vor dem Laden einer Sicherung macht die App eine Kopie
  await b.locator('#file').setInputFiles({ name: 'k.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ items: [N('n9', 'Geladen')] })) });
  await yes(b).click();
  await expect(b.locator('.toast')).toContainText('übernommen');
  await expect.poll(() => titles(a)).toEqual(['Geladen', 'Zwei']);
  expect((await db(a, 'snaps')).some(s => s.reason === 'import')).toBe(true);
  expect(await stored(a)).not.toMatch(/GEHEIM/);
});

test('Editor: Eine Änderung aus dem anderen Fenster erscheint, und Getipptes geht dabei nicht verloren', async ({ open }) => {
  const a = await fill(open, [N('n1', 'Eins'), N('n2', 'Zwei')]);
  const b = await open();
  await card(b, 'n1').locator('h3').click();
  await edit(a, 'n1', 'Eins aus A');
  await expect(b.locator('#nt')).toHaveValue('Eins aus A');
  await b.locator('#nt').fill('Eins aus B');
  await note(a, 'Andere');
  await expect.poll(() => titles(a)).toEqual(['Andere', 'Eins aus B', 'Zwei']);
  await expect(b.locator('#nt')).toHaveValue('Eins aus B');
  await b.locator('#save').click();
  await expect(card(a, 'n1')).toContainText('Eins aus B');
});

test('Wird die App vor dem Speichern beendet, kommen nur ihre eigenen Änderungen aus dem Spiegel dazu', async ({ open }) => {
  const a = await fill(open, [N('n1', 'Eins'), N('n2', 'Zwei'), N('n3', 'GEHEIM')]);
  await lock(a, 'n3', true);
  await edit(a, 'n1', 'Eins neu');
  await expect.poll(() => titles(a)).toEqual(['Eins neu', 'Zwei']);
  await a.waitForTimeout(300);
  // So sähe der Spiegel eines alten Fensters aus, das nur „Neu“ anlegen wollte und dabei beendet wurde
  await a.evaluate(l => {
    const items = {};
    for (const i of l) items[i.id] = i;
    localStorage.setItem('kladde.v1', JSON.stringify({ ch: ['n9', 'n3'], items, savedAt: Date.now() + 5000 }));
  }, [N('n1', 'Eins'), N('n2', 'Zwei'), N('n3', 'GEHEIM bearbeitet'), N('n9', 'Neu')]);
  await a.reload();
  await expect(card(a, 'n9')).toContainText('Neu');
  await expect(card(a, 'n1')).toContainText('Eins neu');
  await expect.poll(() => titles(a)).toEqual(['Eins neu', 'Neu', 'Zwei']);
  const m = await main(a);
  expect(m.n3.kind).toBe('locked');
  expect(m.vault.kind).toBe('vault');
  await expect.poll(() => stored(a)).not.toMatch(/GEHEIM|"ch"/);
});

test('Zwei Fenster ohne Hauptspeicher gleichen sich über den Spiegel ab', async ({ context, open }) => {
  await context.addInitScript(() => { IDBFactory.prototype.open = () => { throw new Error('gesperrt'); }; });
  const a = await open(), b = await open();
  await note(a, 'Aus A');
  await expect(b.locator('#main')).toContainText('Aus A');
  await note(b, 'Aus B');
  await expect(a.locator('#main')).toContainText('Aus B');
  await a.reload();
  for (const t of ['Aus A', 'Aus B']) await expect(a.locator('#main')).toContainText(t);
});

test('Ein Zeitpunkt weit in der Zukunft verdrängt keine Änderung aus einem anderen Fenster', async ({ open }) => {
  const far = 1e15;
  const a = await fill(open, [N('n1', 'Eins', { updatedAt: far, pinAt: far })]);
  const b = await open({ deaf: true });
  await edit(a, 'n1', 'Wichtige Änderung');
  await expect.poll(() => titles(a)).toEqual(['Wichtige Änderung']);
  // B kennt noch die alte Fassung mit dem falschen Zeitpunkt und pinnt sie nur an
  await card(b, 'n1').locator('[data-pin]').click();
  await expect.poll(async () => !!(await main(b)).n1.pinned).toBe(true);
  expect(await titles(b)).toEqual(['Wichtige Änderung']);
  expect((await main(b)).n1.pinAt).toBeLessThan(far);
});
