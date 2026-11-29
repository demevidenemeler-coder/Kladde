import { test as base, expect } from '@playwright/test';

// Fester „heute“-Tag, damit Zähler und Fristen in jedem Lauf gleich rechnen.
export const TODAY = new Date('2026-09-30T10:00:00+02:00');

// Jeder Test bekommt eine frische App mit festem Datum. Programmfehler auf der Seite lassen den Test scheitern.
// Die Anleitung beim ersten Öffnen erscheint nur mit test.use({ intro: true }).
export const test = base.extend({
  intro: [false, { option: true }],
  page: async ({ page, intro }, use) => {
    if (!intro) await page.addInitScript(() => { try { localStorage.setItem('kladde.intro', '1'); } catch { /* leere Seite */ } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.clock.setFixedTime(TODAY);
    // Beim Schließen räumt die App ihren Zurück-Schritt kurz danach weg. Ein Neuladen oder Öffnen der Seite genau
    // in diesem Moment bricht der Browser ab (ERR_ABORTED). Deshalb vorher warten, bis das erledigt ist.
    await page.addInitScript(() => {
      const go = history.go.bind(history);
      window.__goPending = false;
      history.go = n => { window.__goPending = true; go(n); };
      window.addEventListener('popstate', () => { window.__goPending = false; });
    });
    const backDone = () => page.evaluate(() => new Promise(done => {
      const check = () => (window.__goPending ? setTimeout(check, 10) : done());
      setTimeout(check, 30);
    }));
    const reload = page.reload.bind(page), goto = page.goto.bind(page);
    page.reload = async options => { await backDone(); return reload(options); };
    page.goto = async (url, options) => { await backDone(); return goto(url, options); };
    await use(page);
    expect(errors, 'JavaScript-Fehler in der App').toEqual([]);
  },
});
export { expect };

// Legt Einträge so ab, wie ältere App-Versionen sie gespeichert haben (localStorage), und lädt die App neu.
// Die App übernimmt sie dabei in ihren Hauptspeicher (IndexedDB).
export async function seed(page, items) {
  await page.goto('./');
  await page.evaluate(list => {
    const obj = {};
    for (const i of list) obj[i.id] = { updatedAt: 1, ...i };
    localStorage.setItem('kladde.v1', JSON.stringify({ savedAt: Date.now(), items: obj }));
  }, items);
  await page.reload();
  await expect(page.locator('.tab').first()).toBeVisible();
}

export const tab = (page, name) => page.getByRole('tab', { name });

// Öffnet in der Notiz ein Fenster der unteren Leiste: color, folder, tags, date oder more.
export async function tool(page, name) {
  await page.locator(`#nbar [data-nb="${name}"]`).click();
  await expect(page.locator('.dlg')).toHaveCount(1);
}
export async function closeTool(page) {
  await page.locator('.dlg .no').click();
  await expect(page.locator('.dlg')).toHaveCount(0);
}
// Öffnet den Papierkorb des gezeigten Bereichs, ganz hinten in der Ordnerzeile.
export async function openTrash(page) {
  await page.locator('#folders [data-trash]').click();
  await expect(page.locator('#folders [data-trash]')).toHaveAttribute('aria-pressed', 'true');
}
// Klappt in den Optionen eine Gruppe auf: look, areas, backup, privacy oder help.
export async function group(page, name) {
  const b = page.locator(`[data-grp="${name}"]`);
  if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click();
  await expect(page.locator('#g-' + name)).toBeVisible();
}

export async function newNote(page, title, body) {
  await tab(page, 'Notizen').click();
  await page.locator('#fab').click();
  await page.locator('#nt').fill(title);
  await page.locator('#nb').fill(body);
  await page.locator('#save').click();
  await expect(page.locator('#main')).toContainText(title);
}
