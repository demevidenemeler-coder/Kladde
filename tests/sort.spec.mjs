// Anpinnen mit der Nadel auf der Karte, Ordner sortieren, Notizen sortieren.
import { test, expect, seed, tab, TODAY } from './helpers.mjs';

const OLD = new Date('2026-03-05T10:00:00+01:00').getTime();
const note = (id, title, extra = {}) => ({ id, kind: 'note', title, body: 'Text', html: '<div>Text</div>', tags: [], checklist: [], updatedAt: OLD, ...extra });
const folder = (id, name) => ({ id, kind: 'folder', sec: 'notes', name });
const FOUR = [note('n1', 'Delta', { updatedAt: OLD + 4 }), note('n2', 'Alpha', { updatedAt: OLD + 3 }), note('n3', 'Charlie', { updatedAt: OLD + 2 }), note('n4', 'Bravo', { updatedAt: OLD + 1 })];
const card = (page, id) => page.locator(`#main .item[data-id="${id}"]`);
const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem('kladde.v1')).items);
const ids = page => page.locator('#main .item').evaluateAll(l => l.map(e => e.dataset.id).join(' '));
const order = page => expect.poll(() => ids(page));
// Nach dem Loslassen werden Klicks kurz ignoriert, damit sich keine Karte öffnet.
const settle = page => page.waitForTimeout(450);

async function setSort(page, mode) {
  await page.locator('#sortb').click();
  await page.locator(`.dlg [data-sort="${mode}"]`).click();
  await expect(page.locator('.dlg')).toHaveCount(0);
}
async function hold(page, id) {
  await card(page, id).scrollIntoViewIfNeeded();
  const b = await card(page, id).boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(600);
  await expect(page.locator('#selbar')).toBeVisible();
}
// Kacheln stehen nebeneinander: links heißt davor, rechts danach. In der Liste zählt oben oder unten.
async function over(page, id, where) {
  const b = await card(page, id).boundingBox(), p = where === 'after' ? 0.85 : 0.15;
  const list = await page.evaluate(() => document.documentElement.dataset.view === 'list');
  await page.mouse.move(b.x + b.width * (list ? 0.5 : p), b.y + b.height * (list ? p : 0.5), { steps: 8 });
}

test.beforeEach(async ({ page }) => {
  // Frische Sicherung, damit die Erinnerung beim Öffnen nicht davorliegt.
  await page.addInitScript(t => localStorage.setItem('kladde.lastBackup', String(t)), TODAY.getTime());
});

const pin = (page, id) => card(page, id).locator('.cpin');

test.describe('Anpinnen mit der Nadel auf der Karte', () => {
  const DREAM = { id: 'd1', kind: 'dream', title: 'Fliegen', date: '2026-09-01', text: '', symbols: [] };
  const CONTRACT = { id: 'k1', kind: 'contract', title: 'Handy', cost: '10', interval: 'month', cat: 'phone', start: '2025-02-01', minTerm: 24, renewal: 'monthly', noticeN: 1, noticeU: 'months' };
  const counter = (id, title, extra = {}) => ({ id, kind: 'counter', title, date: '2026-12-01', mode: 'until', note: '', ...extra });

  test('Anpinnen, rückgängig machen und lösen: Karte bleibt zu, Datum bleibt, auch nach dem Neuladen', async ({ page }) => {
    await seed(page, FOUR);
    await expect(pin(page, 'n3')).toHaveAttribute('aria-pressed', 'false');
    await pin(page, 'n3').click();
    await expect(page.locator('.toast')).toContainText('Angepinnt');
    await expect(page.locator('#editor')).not.toHaveClass(/\bopen\b/);
    await order(page).toBe('n3 n1 n2 n4');
    await expect(pin(page, 'n3')).toHaveAttribute('aria-pressed', 'true');
    expect((await stored(page)).n3).toMatchObject({ pinned: true, updatedAt: OLD + 2 });
    await page.locator('.toast').getByText('Rückgängig').click();
    await order(page).toBe('n1 n2 n3 n4');

    await pin(page, 'n4').click();
    await order(page).toBe('n4 n1 n2 n3');
    await page.reload();
    await order(page).toBe('n4 n1 n2 n3');
    await pin(page, 'n4').click();
    await expect(page.locator('.toast')).toContainText('Nicht mehr angepinnt');
    await order(page).toBe('n1 n2 n3 n4');
    await page.locator('.toast').getByText('Rückgängig').click();
    await order(page).toBe('n4 n1 n2 n3');
    expect((await stored(page)).n4.updatedAt).toBe(OLD + 1);
  });

  test('Eigene Reihenfolge, Liste und Tastatur: Nach dem Lösen steht die Karte wieder an ihrem Platz', async ({ page }) => {
    await seed(page, FOUR);
    await setSort(page, 'manual');
    await page.locator('#vt').click();
    await pin(page, 'n3').focus();
    await page.keyboard.press('Enter');
    await order(page).toBe('n3 n1 n2 n4');
    await expect(page.locator('#editor')).not.toHaveClass(/\bopen\b/);
    await pin(page, 'n3').click();
    await order(page).toBe('n1 n2 n3 n4');
  });

  test('Zähler haben die Nadel auch, Träume und Verträge nicht', async ({ page }) => {
    await seed(page, [counter('c1', 'Urlaub'), counter('c2', 'Prüfung', { date: '2026-11-01' }), DREAM, CONTRACT]);
    await tab(page, 'Zähler').click();
    await order(page).toBe('c2 c1');
    await pin(page, 'c1').click();
    await order(page).toBe('c1 c2');
    await expect(page.locator('#main .group').first()).toHaveText('Angepinnt');
    // Die Vorschau im Zähler zeigt das Zeichen, aber keinen Knopf.
    await card(page, 'c1').locator('h3').click();
    await expect(page.locator('#pv .pin')).toBeVisible();
    await expect(page.locator('#pv .cpin')).toHaveCount(0);
    await page.locator('#save').click();
    for (const [name, id] of [['Träume', 'd1'], ['Verträge', 'k1']]) {
      await tab(page, name).click();
      await expect(card(page, id)).toBeVisible();
      await expect(page.locator('.cpin')).toHaveCount(0);
    }
  });

  test('Beim Auswählen: kein „Pinnen“ in der Leiste, ein Tipp auf die Nadel wählt nur die Karte aus', async ({ page }) => {
    for (const view of ['tiles', 'list']) {
      await seed(page, FOUR.map(n => (n.id === 'n1' ? { ...n, pinned: true } : n)));
      if (view === 'list') await page.locator('#vt').click();
      await hold(page, 'n2');
      await page.mouse.up();
      await settle(page);
      await expect(page.locator('#selbar [data-sa="pin"]')).toHaveCount(0);
      await expect(pin(page, 'n1')).toBeVisible();
      await expect(pin(page, 'n3')).toBeHidden();
      for (const [id, n] of [['n1', '2'], ['n3', '3']]) {
        const r = await card(page, id).boundingBox();
        await page.mouse.click(r.x + r.width - 22, r.y + r.height - 22);
        await expect(page.locator('#selbar .cnt')).toHaveText(n);
      }
      const s = await stored(page);
      expect([!!s.n1.pinned, !!s.n2.pinned, !!s.n3.pinned]).toEqual([true, false, false]);
      await page.locator('#selbar [data-sa="x"]').click();
      await expect(pin(page, 'n3')).toBeVisible();
    }
  });

  test('Gedrückt halten auf der Nadel startet die Auswahl und pinnt nicht an', async ({ page }) => {
    await seed(page, FOUR);
    const r = await pin(page, 'n2').boundingBox();
    await page.mouse.move(r.x + 22, r.y + 22);
    await page.mouse.down();
    await expect(page.locator('#selbar')).toBeVisible();
    await page.mouse.up();
    await settle(page);
    await expect(page.locator('#selbar .cnt')).toHaveText('1');
    expect((await stored(page)).n2.pinned).toBeFalsy();
  });

  test('Die Nadel verdeckt nichts, auch auf schmalen Handys und mit großer Schrift', async ({ page }) => {
    const long = 'Ein längerer Beispieltext, der bis an den rechten Rand reicht und mehrere Zeilen braucht. '.repeat(4);
    await seed(page, [
      note('n1', 'Nur Titel', { body: '', html: '' }),
      note('n2', 'Langer Text', { body: long, html: '<div>' + long + '</div>' }),
      note('n3', 'Ein langer Titel über mehrere Zeilen, der auch etwas Platz braucht', { body: '', html: '', pinned: true }),
      note('n4', 'Alles', { color: 'blue', due: '2026-12-24', folderId: 'f1', tags: ['Wohnung', 'Wichtig', 'Donaudampfschifffahrt'], checklist: [1, 2, 3, 4, 5, 6].map(k => ({ id: 'p' + k, text: 'Ein Punkt mit etwas mehr Text ' + k, done: k > 4 })) }),
      folder('f1', 'Ein ziemlich langer Ordnername'),
      counter('c1', 'Geburt', { date: '1960-05-01', mode: 'since', color: 'pink' }),
      counter('c2', 'Nichtraucher', { date: '2024-03-01', mode: 'since', goal: 2000, note: long }),
      counter('c3', 'Kurz', { date: '2026-10-01', pinned: true }),
      counter('c4', 'Hochzeitstag', { date: '2015-06-20', mode: 'yearly' }),
    ]);
    const check = () => page.evaluate(() => {
      const out = [];
      for (const c of document.querySelectorAll('#main .haspin')) {
        const btn = c.querySelector('.cpin'), p = btn.querySelector('svg').getBoundingClientRect(), full = btn.getBoundingClientRect();
        if (full.width < 44 || full.height < 44) out.push(c.dataset.id + ' zu klein');
        const hit = r => r.width > 0 && r.height > 0 && r.left < p.right && r.right > p.left && r.top < p.bottom && r.bottom > p.top;
        const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
        while (w.nextNode()) {
          const n = w.currentNode, el = n.parentElement;
          if (!n.textContent.trim() || btn.contains(n)) continue;
          // Abgeschnittener Text zählt nur so weit, wie er zu sehen ist. Bei der großen Zahl zählt die Zeilenhöhe,
          // weil Ziffern nicht unter die Grundlinie reichen.
          let clip = el;
          while (clip !== c && getComputedStyle(clip).overflow === 'visible') clip = clip.parentElement;
          const k = clip.getBoundingClientRect(), g = document.createRange();
          g.selectNodeContents(n);
          for (const r of g.getClientRects()) {
            const v = new DOMRect(r.left, r.top, Math.min(r.right, k.right) - r.left, Math.min(r.bottom, k.bottom, el.matches('.num b') ? el.getBoundingClientRect().bottom : Infinity) - r.top);
            if (hit(v)) out.push(c.dataset.id + ': ' + n.textContent.trim().slice(0, 25));
          }
        }
        for (const e of c.querySelectorAll('.cli .ck,.tag,.gbar,.badge')) if (e.offsetParent && hit(e.getBoundingClientRect())) out.push(c.dataset.id + ' ' + e.className);
      }
      if (document.documentElement.scrollWidth > innerWidth) out.push('Seite zu breit ' + document.documentElement.scrollWidth);
      return out;
    });
    for (const view of ['tiles', 'list']) {
      for (const name of ['Notizen', 'Zähler']) {
        await tab(page, name).click();
        for (const width of [320, 360, 412]) {
          await page.setViewportSize({ width, height: 740 });
          for (const fs of ['1', '1.3']) {
            await page.evaluate(v => document.documentElement.style.setProperty('--fs', v), fs);
            expect(await page.locator('#main .haspin').count()).toBe(4);
            expect(await check(), [view, name, width, fs].join(' ')).toEqual([]);
          }
        }
      }
      if (view === 'tiles') await page.locator('#vt').click();
    }
  });
});

test('Ordner sortieren: verschieben, abbrechen, Alphabet, neue hinten', async ({ page }) => {
  await seed(page, [folder('f1', 'Anna'), folder('f2', 'Berta'), folder('f3', 'Cäsar')]);
  const order3 = () => expect.poll(() => page.locator('#folders [data-folder]').evaluateAll(l => l.map(e => e.dataset.folder).filter(Boolean).join(' ')));
  const open = async () => {
    const c = page.locator('#folders [data-folder="f1"]');
    if (await c.getAttribute('aria-pressed') !== 'true') await c.click();
    await page.locator('[data-fedit="f1"]').click();
    await page.locator('[data-fsort]').click();
    await expect(page.locator('.dlg [data-az]')).toBeVisible();
  };
  await open();
  await page.getByRole('button', { name: 'Cäsar nach vorn' }).click();
  await page.getByRole('button', { name: 'Cäsar nach vorn' }).click();
  await expect(page.getByRole('button', { name: 'Cäsar nach vorn' })).toBeDisabled();
  await page.locator('.dlg .no').click();
  await order3().toBe('f1 f2 f3');

  await open();
  await page.locator('.dlg [data-mv="1"][data-i="0"]').click();
  await page.locator('.dlg .yes').click();
  await order3().toBe('f2 f1 f3');
  await page.locator('[data-fnew]').click();
  await page.locator('#fn').fill('Aaa');
  await page.locator('#fn').press('Enter');
  await expect(page.locator('#folders')).toContainText('Aaa');
  const neu = Object.values(await stored(page)).find(i => i.name === 'Aaa').id;
  await order3().toBe(`f2 f1 f3 ${neu}`);
  await page.reload();
  await order3().toBe(`f2 f1 f3 ${neu}`);
  await open();
  await page.locator('[data-az]').click();
  await page.locator('.dlg .yes').click();
  await order3().toBe(`${neu} f1 f2 f3`);
});

test.describe('Notizen sortieren', () => {
  test('Nach Titel und zurück, bleibt nach dem Neuladen, gilt nur für Notizen', async ({ page }) => {
    await seed(page, FOUR);
    await order(page).toBe('n1 n2 n3 n4');
    await setSort(page, 'title');
    await order(page).toBe('n2 n4 n3 n1');
    await page.reload();
    await order(page).toBe('n2 n4 n3 n1');
    // Die eigene Reihenfolge beginnt so, wie die Notizen gerade stehen.
    await setSort(page, 'manual');
    await order(page).toBe('n2 n4 n3 n1');
    await setSort(page, 'updated');
    await order(page).toBe('n1 n2 n3 n4');
    await tab(page, 'Zähler').click();
    await expect(page.locator('#sortb')).toHaveText('Automatisch');
    await tab(page, 'Einstellungen').click();
    await expect(page.locator('#sortb')).toBeHidden();
  });

  test('Ziehen sortiert um: Datum bleibt, Rückgängig und Neuladen gehen', async ({ page }) => {
    await seed(page, FOUR);
    await setSort(page, 'manual');
    await hold(page, 'n4');
    await over(page, 'n1', 'before');
    await expect(card(page, 'n1')).toHaveClass(/\binsb\b/);
    await expect(page.locator('#ghost')).toHaveText('Hierhin');
    await page.mouse.up();
    await order(page).toBe('n4 n1 n2 n3');
    await expect(page.locator('#selbar')).toHaveCount(0);
    await expect(page.locator('#editor')).not.toHaveClass(/\bopen\b/);
    expect((await stored(page)).n4.updatedAt).toBe(OLD + 1);
    await page.locator('.toast').getByText('Rückgängig').click();
    await order(page).toBe('n1 n2 n3 n4');
    await settle(page);

    await hold(page, 'n1');
    await over(page, 'n3', 'after');
    await expect(card(page, 'n3')).toHaveClass(/\binsa\b/);
    await page.mouse.up();
    await order(page).toBe('n2 n3 n1 n4');
    await page.reload();
    await order(page).toBe('n2 n3 n1 n4');
    // Bearbeiten ändert den Platz nicht, eine neue Notiz kommt nach oben.
    await card(page, 'n1').click();
    await page.locator('#nt').fill('Geändert');
    await page.locator('#save').click();
    await order(page).toBe('n2 n3 n1 n4');
    await page.locator('#fab').click();
    await page.locator('#nt').fill('Ganz neu');
    await page.locator('#save').click();
    await expect(page.locator('#main .item').first()).toContainText('Ganz neu');
  });

  test('Angepinnte lassen sich untereinander sortieren und bleiben oben', async ({ page }) => {
    await seed(page, FOUR.map(n => (n.id === 'n1' || n.id === 'n2' ? { ...n, pinned: true } : n)));
    await setSort(page, 'manual');
    await hold(page, 'n2');
    await over(page, 'n1', 'before');
    await page.mouse.up();
    await order(page).toBe('n2 n1 n3 n4');
    await settle(page);

    await hold(page, 'n4');
    await over(page, 'n2', 'before');
    await expect(page.locator('#ghost')).toHaveText('Angepinnte bleiben oben');
    await expect(page.locator('.insa, .insb')).toHaveCount(0);
    await page.mouse.up();
    await order(page).toBe('n2 n1 n3 n4');
  });

  test('Mehrere zusammen umsortieren, in einen Ordner ziehen geht weiterhin', async ({ page }) => {
    await seed(page, [folder('f1', 'Arbeit'), ...FOUR]);
    await setSort(page, 'manual');
    await hold(page, 'n1');
    await page.mouse.up();
    await settle(page);
    await card(page, 'n2').click();
    await expect(page.locator('#selbar .cnt')).toHaveText('2');
    await hold(page, 'n2');
    await over(page, 'n4', 'after');
    await page.mouse.up();
    await order(page).toBe('n3 n4 n1 n2');
    await settle(page);

    await hold(page, 'n3');
    const b = await page.locator('#folders [data-folder="f1"]').boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
    await expect(page.locator('#ghost')).toHaveText('In „Arbeit“');
    await page.mouse.up();
    await expect.poll(async () => (await stored(page)).n3.folderId).toBe('f1');
    await order(page).toBe('n3 n4 n1 n2');
  });

  test('Im Ordner sortieren lässt die Reihenfolge der anderen Notizen unverändert', async ({ page }) => {
    await seed(page, [folder('f1', 'Arbeit'), ...FOUR.map(n => (n.id === 'n1' || n.id === 'n3' ? { ...n, folderId: 'f1' } : n))]);
    await setSort(page, 'manual');
    await page.locator('#folders [data-folder="f1"]').click();
    await order(page).toBe('n1 n3');
    await hold(page, 'n3');
    await over(page, 'n1', 'before');
    await page.mouse.up();
    await order(page).toBe('n3 n1');
    await settle(page);
    await page.locator('#folders [data-folder=""]').click();
    const all = (await ids(page)).split(' ');
    expect(all.indexOf('n3')).toBeLessThan(all.indexOf('n1'));
    expect(all.indexOf('n2')).toBeLessThan(all.indexOf('n4'));
    expect(all).toHaveLength(4);
  });

  test('Kacheln: Die Karte bleibt genau dort liegen, wo sie abgelegt wird', async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 1100 });
    const long = { body: 'Langer Text '.repeat(30), html: '<div>' + 'Langer Text '.repeat(30) + '</div>' };
    await seed(page, [...FOUR.slice(0, 1).map(n => ({ ...n, ...long })), ...FOUR.slice(1), note('n5', 'Echo', { updatedAt: OLD }), note('n6', 'Foxtrott', { updatedAt: OLD - 1 })]);
    await setSort(page, 'manual');
    await order(page).toBe('n1 n2 n3 n4 n5 n6');
    const spot = await card(page, 'n2').boundingBox();
    await hold(page, 'n5');
    await over(page, 'n2', 'before');
    await page.mouse.up();
    await order(page).toBe('n1 n5 n2 n3 n4 n6');
    const now = await card(page, 'n5').boundingBox();
    expect(Math.abs(now.x - spot.x)).toBeLessThan(2);
    expect(Math.abs(now.y - spot.y)).toBeLessThan(2);
    // In den anderen Sortierungen bleibt die bisherige Anordnung.
    await settle(page);
    await setSort(page, 'updated');
    await expect(page.locator('#main .list.man')).toHaveCount(0);
  });

  test('Liste: Ziehen sortiert nach oben und unten', async ({ page }) => {
    await seed(page, FOUR);
    await page.locator('#vt').click();
    await setSort(page, 'manual');
    await hold(page, 'n1');
    await over(page, 'n3', 'after');
    await expect(card(page, 'n3')).toHaveClass(/\binsa\b/);
    await page.mouse.up();
    await order(page).toBe('n2 n3 n1 n4');
  });

  test('Ohne „Eigene Reihenfolge“ sortiert Ziehen nichts um', async ({ page }) => {
    await seed(page, FOUR);
    await hold(page, 'n4');
    await over(page, 'n1', 'before');
    await expect(page.locator('#ghost')).toHaveText('Bravo');
    await expect(page.locator('.insa, .insb')).toHaveCount(0);
    await page.mouse.up();
    await order(page).toBe('n1 n2 n3 n4');
  });

  for (const view of ['Kacheln', 'Liste']) {
    test(`Mit dem Finger sortieren, am unteren Rand läuft die Seite weiter (${view})`, async ({ page }) => {
      await seed(page, Array.from({ length: 40 }, (_, i) => note('m' + i, 'Notiz ' + i, { updatedAt: OLD - i })));
      if (view === 'Liste') await page.locator('#vt').click();
      await setSort(page, 'manual');
      const cdp = await page.context().newCDPSession(page);
      const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
      const scrolled = () => page.evaluate(() => scrollY);
      const b = await card(page, 'm1').boundingBox();
      const x = b.x + b.width / 2, y = b.y + b.height / 2;
      const h = await page.evaluate(() => innerHeight);
      const move = async (from, to, n) => {
        for (let i = 1; i <= n; i++) { await send('touchMove', [{ x, y: from + (to - from) * i / n }]); await page.waitForTimeout(16); }
      };
      await send('touchStart', [{ x, y }]);
      await expect(page.locator('#selbar')).toBeVisible();
      await page.waitForTimeout(150);
      await move(y, h - 40, 12);
      await expect.poll(scrolled).toBeGreaterThan(150);
      // Zurück in die Mitte: Das Weiterlaufen hört auf.
      await move(h - 40, h / 2, 8);
      const target = page.locator('#main .insa, #main .insb');
      for (let i = 1; i < 10 && !(await target.count()); i++) { await send('touchMove', [{ x, y: h / 2 - 8 * i }]); await page.waitForTimeout(80); }
      await expect(target).toHaveCount(1);
      const at = await scrolled();
      await page.waitForTimeout(500);
      expect(await scrolled()).toBe(at);
      const id = await target.getAttribute('data-id');
      const after = await target.evaluate(e => e.classList.contains('insa'));
      await send('touchEnd', []);
      await expect(page.locator('.toast')).toContainText('Reihenfolge geändert');
      const all = (await ids(page)).split(' ');
      expect(all.indexOf('m1')).toBe(all.indexOf(id) + (after ? 1 : -1));
      expect(all).toHaveLength(40);
    });
  }
});

test('Sicherung laden: letzte Reihenfolge und letztes Anpinnen gelten, Ungültiges schadet nicht', async ({ page }) => {
  await seed(page, [
    note('n1', 'Eins', { updatedAt: 9000, pos: 0, posAt: 1000, pinned: true, pinAt: 1000 }),
    note('n2', 'Zwei', { updatedAt: 9000, pos: 1, posAt: 1000, pinned: false, pinAt: 5000 }),
    note('n3', 'Drei', { updatedAt: 1000, pinned: true }),
  ]);
  await setSort(page, 'manual');
  await tab(page, 'Einstellungen').click();
  const items = [
    note('n1', 'Alt', { updatedAt: 8000, pos: 7, posAt: 2000, pinned: false, pinAt: 2000 }),
    note('n2', 'Alt', { updatedAt: 8000, pos: 3, posAt: 2000, pinned: true, pinAt: 4000 }),
    note('n3', 'Drei neu', { updatedAt: 2000 }),
    note('n4', 'Kaputt', { updatedAt: 1, pos: 'quatsch', posAt: 3000 }),
  ];
  await page.locator('#file').setInputFiles({ name: 's.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'kladde', items })) });
  await expect(page.locator('.dlg h3')).toHaveText('Sicherung laden?');
  await page.locator('.dlg .yes').click();
  await expect(page.locator('.toast')).toContainText('übernommen');
  const s = await stored(page);
  expect(s.n1).toMatchObject({ title: 'Eins', pos: 7 });
  expect(!!s.n1.pinned).toBe(false);
  expect(s.n2).toMatchObject({ title: 'Zwei', pos: 3 });
  expect(!!s.n2.pinned).toBe(false);
  // Ohne Zeitpunkt (ältere Sicherungen) gilt wie bisher die neuere Fassung.
  expect(s.n3.title).toBe('Drei neu');
  expect(!!s.n3.pinned).toBe(false);
  await tab(page, 'Notizen').click();
  await expect(page.locator('#main .item')).toHaveCount(4);
  const all = (await ids(page)).split(' ');
  expect(all.indexOf('n2')).toBeLessThan(all.indexOf('n1'));
});
