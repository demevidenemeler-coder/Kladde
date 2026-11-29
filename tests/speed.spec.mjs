import { test, expect, seed, tab, TODAY } from './helpers.mjs';

// Viele Einträge, nur das Kästchen hakt ab, und Bedienung mit Tastatur und Vorlesefunktion.
const N = (id, title, x = {}) => ({ id, kind: 'note', title, body: '', html: '', tags: [], checklist: [], ...x });
const many = (n, f = () => ({})) => Array.from({ length: n }, (_, k) => N('n' + k, 'Notiz ' + k, { updatedAt: 1e6 - k, ...f(k) }));
const cards = page => page.locator('#main .item[data-id]');
const card = (page, id) => page.locator(`#main .item[data-id="${id}"]`);
const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem('kladde.v1')).items);
const end = page => page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
const settings = (page, s) => page.addInitScript(v => { try { localStorage.setItem('kladde.settings', JSON.stringify(v)); } catch { /* leere Seite */ } }, s);
async function hold(page, id) {
  await card(page, id).hover({ position: { x: 20, y: 20 } });
  await page.mouse.down();
  await expect(page.locator('#selbar')).toBeVisible();
  await page.mouse.up();
  await page.waitForTimeout(450);
}

// Ohne Erinnerung an die Sicherung, sie läge sonst über den Karten
test.beforeEach(async ({ page }) => {
  await page.addInitScript(t => { try { localStorage.setItem('kladde.lastBackup', String(t)); } catch { /* leere Seite */ } }, TODAY.getTime());
});

test.describe('Viele Einträge', () => {
  for (const view of ['tiles', 'list']) {
    test('Beim Scrollen kommen weitere Karten dazu, und die vorhandenen bleiben stehen: ' + view, async ({ page }) => {
      await settings(page, { view, showToday: false });
      await seed(page, many(350, k => ({ body: 'Text '.repeat(k % 7 * 5) })));
      await expect(cards(page)).toHaveCount(100);
      await expect(page.locator('#sub')).toHaveText('350 Notizen');
      const spots = () => page.evaluate(() => [...document.querySelectorAll('#main .item[data-id]')].slice(0, 100).map(e => {
        const r = e.getBoundingClientRect();
        return [e.dataset.id, Math.round(r.left), Math.round(r.top + scrollY)].join();
      }));
      const before = await spots();
      await end(page);
      await expect.poll(() => cards(page).count()).toBeGreaterThan(100);
      expect(await spots()).toEqual(before);
      await expect.poll(async () => { await end(page); return cards(page).count(); }).toBe(350);
      expect(await cards(page).evaluateAll(l => l.map(e => e.dataset.id))).toEqual(many(350).map(n => n.id));
      await expect(page.locator('#more')).toHaveCount(0);
    });
  }

  test('Nach einer Änderung weiter unten bleibt die Stelle erhalten, eine neue Suche fängt wieder klein an', async ({ page }) => {
    await seed(page, many(650));
    await expect.poll(async () => { await end(page); return cards(page).count(); }).toBeGreaterThanOrEqual(400);
    const n = await cards(page).count();
    await card(page, 'n250').scrollIntoViewIfNeeded();
    const y = await page.evaluate(() => scrollY);
    await card(page, 'n250').locator('[data-pin]').click();
    await expect(page.locator('.toast')).toContainText('Angepinnt');
    expect(await cards(page).count()).toBeGreaterThanOrEqual(n);
    expect(Math.abs(await page.evaluate(() => scrollY) - y)).toBeLessThan(5);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('#q').fill('Notiz');
    await expect(page.locator('#sub')).toHaveText('650 Treffer insgesamt');
    await expect(cards(page)).toHaveCount(100);
    // Treffer sind auch in nachgeladenen Karten markiert, aber nie doppelt
    await end(page);
    await expect.poll(() => cards(page).count()).toBeGreaterThan(100);
    expect(await page.evaluate(() => [...document.querySelectorAll('#main .item h3')].every(h => h.querySelectorAll('mark').length === 1))).toBe(true);
  });

  test('„Alle auswählen“ nimmt auch Karten mit, die noch nicht geladen sind', async ({ page }) => {
    await seed(page, many(250));
    await hold(page, 'n0');
    await page.locator('#selall').click();
    await expect(page.locator('#selbar .cnt')).toHaveText('250');
    await expect(page.locator('#selall')).toContainText('Alle abwählen');
    await expect.poll(async () => { await end(page); return cards(page).count(); }).toBe(250);
    await expect(page.locator('#main .item.sel')).toHaveCount(250);
    await page.locator('[data-sa="del"]').click();
    await expect.poll(async () => Object.values(await stored(page)).filter(i => i.deletedAt).length).toBe(250);
  });

  test('Gruppen, eigene Reihenfolge und Papierkorb laden auch schrittweise', async ({ page }) => {
    await settings(page, { showToday: false, noteSort: 'manual' });
    const dreams = Array.from({ length: 230 }, (_, k) => ({ id: 'd' + k, kind: 'dream', title: 'Traum ' + k, text: '', symbols: [], date: k < 150 ? '2026-09-10' : '2026-08-10', updatedAt: 1e6 - k }));
    await seed(page, [...dreams, ...many(130), ...many(120).map(n => ({ ...n, id: 'x' + n.id, deletedAt: Date.parse('2026-09-29') }))]);
    await expect(cards(page)).toHaveCount(100);
    await expect.poll(async () => { await end(page); return cards(page).count(); }).toBe(130);
    await expect(page.locator('#main ul.man')).toHaveCount(2);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('#folders [data-trash]').click();
    await expect.poll(async () => { await end(page); return cards(page).count(); }).toBe(120);
    // Unter allen Karten steht weiterhin „Papierkorb leeren“
    expect(await page.evaluate(() => [...document.querySelectorAll('#main .item')].pop().compareDocumentPosition(document.querySelector('#empty')) & 4)).toBe(4);
    await tab(page, 'Träume').click();
    await expect.poll(async () => { await end(page); return cards(page).count(); }).toBe(230);
    await expect(page.locator('#main h2.group')).toHaveText(['September 2026', 'August 2026']);
  });

  test('Die Suche wartet auf eine Tipp-Pause, ein leeres Feld gilt sofort', async ({ page }) => {
    await seed(page, [N('n1', 'Apfel'), N('n2', 'Birne')]);
    await page.evaluate(async () => {
      window.__draws = 0;
      new MutationObserver(() => { window.__draws++; }).observe(document.querySelector('#sub'), { childList: true });
      const el = document.querySelector('#q');
      for (const t of ['a', 'ap', 'apf', 'apfe', 'apfel']) { el.value = t; el.dispatchEvent(new Event('input')); await new Promise(r => setTimeout(r, 5)); }
    });
    await expect(cards(page)).toHaveCount(1);
    await expect(card(page, 'n1')).toBeVisible();
    expect(await page.evaluate(() => window.__draws)).toBe(1);
    expect(await page.evaluate(() => {
      const el = document.querySelector('#q');
      el.value = ''; el.dispatchEvent(new Event('input'));
      return document.querySelectorAll('#main .item').length;
    })).toBe(2);
    // Wer sofort wieder leert, bekommt die alte Suche nicht nachträglich
    await page.evaluate(() => {
      const el = document.querySelector('#q');
      el.value = 'birne'; el.dispatchEvent(new Event('input'));
      el.value = ''; el.dispatchEvent(new Event('input'));
    });
    await page.waitForTimeout(300);
    await expect(cards(page)).toHaveCount(2);
    // Die Eingabetaste sucht sofort
    expect(await page.evaluate(() => {
      const el = document.querySelector('#q');
      el.value = 'birne'; el.dispatchEvent(new Event('input'));
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      return document.querySelectorAll('#main .item').length;
    })).toBe(1);
  });
});

test.describe('Checkliste auf der Karte', () => {
  const LIST = N('n1', 'Einkauf', { updatedAt: 1000, checklist: [{ id: 'a', text: 'Milch', done: false }, { id: 'b', text: 'Brot und Butter vom Markt', done: false }] });
  for (const view of ['tiles', 'list']) {
    test('Ein Tipp auf den Text öffnet die Notiz, nur das Kästchen hakt ab: ' + view, async ({ page }) => {
      await settings(page, { view });
      await seed(page, [LIST]);
      await card(page, 'n1').locator('.cli .t').first().click();
      await expect(page.locator('#nt')).toHaveValue('Einkauf');
      await page.locator('#save').click();
      await expect(page.locator('#editor')).not.toHaveClass(/open/);
      expect((await stored(page)).n1).toMatchObject({ updatedAt: 1000, checklist: [{ done: false }, { done: false }] });
      // Die größere Tippfläche liegt nirgends über dem Text
      expect(await page.evaluate(() => [...document.querySelectorAll('.cli .t')].every(t => {
        const r = document.createRange();
        r.selectNodeContents(t);
        return [...r.getClientRects()].every(x => document.elementFromPoint(x.left + 1, x.top + x.height / 2).closest('.t') === t);
      }))).toBe(true);
      // Auch knapp neben dem Kästchen zählt der Tipp, so ist es auf dem Handy gut zu treffen
      const box = card(page, 'n1').locator('[data-check="a"]'), b = await box.boundingBox();
      await page.mouse.click(b.x - 5, b.y + b.height / 2);
      await expect(box).toHaveAttribute('aria-checked', 'true');
      await expect(page.locator('#editor')).not.toHaveClass(/open/);
      expect((await stored(page)).n1.checklist[0].done).toBe(true);
    });
  }
});

test.describe('Bedienbarkeit', () => {
  const KINDS = [
    ...['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'].map((c, k) => N('f' + k, 'Farbe ' + c, { color: c, body: 'Wort '.repeat(30), tags: ['Arbeit'], checklist: [{ id: 'a', text: 'Offen', done: false }, { id: 'b', text: 'Fertig', done: true }] })),
    N('plain', 'Ohne Farbe', { tags: ['Haus'] }),
    { id: 'c1', kind: 'counter', title: 'Geburtstag', date: '2026-01-01', mode: 'since', note: 'Text', color: 'red' },
    { id: 'd1', kind: 'dream', title: 'Eins', text: 'Text', date: '2026-09-29', symbols: ['Wasser'], mood: 'nightmare' },
    { id: 'd2', kind: 'dream', title: 'Zwei', text: 'Text', date: '2026-09-28', symbols: ['Wasser'] },
    { id: 'd3', kind: 'dream', title: 'Drei', text: 'Text', date: '2026-09-27', symbols: [] },
    { id: 'k1', kind: 'contract', title: 'Handy', cost: 10, interval: 'month', start: '2026-01-01', minTerm: 12, renewal: 'monthly', noticeN: 1, noticeU: 'months' }];

  test('Überall: kein Knopf im Knopf, Überschriften der Reihe nach, alles in main oder nav', async ({ page }) => {
    await seed(page, KINDS);
    for (const t of ['Notizen', 'Zähler', 'Träume', 'Verträge', 'Einstellungen']) {
      await tab(page, t).click();
      const bad = await page.evaluate(() => {
        const out = [], all = s => [...document.querySelectorAll(s)], seen = e => e.getClientRects().length && !e.closest('#editor');
        for (const e of all('button,[role="button"],[role="checkbox"]')) if (e.querySelector('button,a,input,[tabindex],[role="button"]')) out.push('verschachtelt: ' + e.outerHTML.slice(0, 80));
        for (const a of ['aria-pressed', 'aria-checked']) for (const e of all(`[${a}]`)) if (!/^(true|false)$/.test(e.getAttribute(a))) out.push(a + '=' + e.getAttribute(a));
        let last = 0;
        for (const h of all('h1,h2,h3,h4').filter(seen)) {
          if (+h.tagName[1] > last + 1) out.push('Überschrift: ' + h.textContent);
          last = +h.tagName[1];
        }
        for (const e of all('button,input,h1,h2,h3').filter(seen)) if (!e.closest('main,nav')) out.push('außerhalb: ' + e.outerHTML.slice(0, 80));
        if (all('main').length !== 1) out.push('main');
        return out;
      });
      expect(bad, t).toEqual([]);
    }
    await tab(page, 'Notizen').click();
    await page.locator('#colors [data-tag]').first().click();
    expect((await page.locator('#colors [data-tag]').evaluateAll(l => l.map(e => e.getAttribute('aria-pressed')))).sort()).toEqual(['false', 'true']);
  });

  for (const colorScheme of ['light', 'dark']) for (const view of ['tiles', 'list']) {
    test(`Datum und Vorschau sind auf jeder Farbe gut lesbar: ${colorScheme}, ${view}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await settings(page, { view });
      await seed(page, KINDS);
      const r = await page.evaluate(() => {
        const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        const lum = c => {
          cv.clearRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1);
          const [r, g, b] = [...cv.getImageData(0, 0, 1, 1).data].map(x => { x /= 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const low = [];
        let n = 0;
        for (const el of document.querySelectorAll('#main .item')) {
          const bg = lum(getComputedStyle(el).backgroundColor);
          for (const e of el.querySelectorAll('.date,.date small,.preview,.cli.done .t')) {
            const f = lum(getComputedStyle(e).color), k = (Math.max(f, bg) + 0.05) / (Math.min(f, bg) + 0.05);
            n++;
            if (k < 4.5) low.push(el.dataset.id + ' ' + e.className + ' ' + k.toFixed(2));
          }
        }
        return { n, low };
      });
      expect(r.n).toBeGreaterThan(30);
      expect(r.low).toEqual([]);
    });
  }

  test('Mit der Tastatur öffnen, abhaken und auswählen', async ({ page }) => {
    await seed(page, [N('n1', 'Eins', { checklist: [{ id: 'a', text: 'Milch', done: false }] })]);
    const title = card(page, 'n1').getByRole('button', { name: 'Eins', exact: true });
    for (const key of ['Enter', 'Space']) {
      await title.focus();
      await page.keyboard.press(key);
      await expect(page.locator('#nt')).toHaveValue('Eins');
      await page.locator('#save').click();
      await expect(page.locator('#editor')).not.toHaveClass(/open/);
    }
    const box = page.getByRole('checkbox', { name: 'Milch' });
    await title.focus();
    await page.keyboard.press('Tab');
    await expect(box).toBeFocused();
    await page.keyboard.press('Space');
    await expect(box).toHaveAttribute('aria-checked', 'true');
    await hold(page, 'n1');
    await expect(title).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('region', { name: 'Auswahl' })).toBeVisible();
    await title.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#selbar')).toHaveCount(0);
    expect(await title.getAttribute('aria-pressed')).toBe(null);
  });
});
