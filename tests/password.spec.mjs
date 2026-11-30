import { readFileSync } from 'node:fs';
import { webcrypto as wc } from 'node:crypto';
import { test as base } from '@playwright/test';
import { test, expect, seed, tab, group, TODAY } from './helpers.mjs';

// Passwörter (schwache ablehnen, Stärkeanzeige), Rundenzahl der Sicherungen und „Gesperrt“ bei Leerlauf schließen.
const PW = 'kleine Wörter tanzen';
// Aus der Prüfung von Version 34: Diese muss die App ablehnen …
const WEAK = ['Hund1234', 'Katze1234', 'abc12345', 'Zuhause1', 'Familie123', 'Mama1234', 'Papa12345', 'Galatasaray1905', 'Fenerbahce1907', 'Besiktas1903', 'Istanbul34', 'Ankara06',
  'Yasemin1990', 'Elif2010!', 'Kevin1999', 'Merhaba123', 'Seni seviyorum', 'Weihnachten1', 'Ostern2025', 'Muster123', 'Schule123', 'Arbeit2024', 'Sonne123', 'Blume123', 'Pferd1234',
  'Marie2015', 'Emma2018', 'Mia12345', 'Ben2016!', 'Frankfurt1', 'Gott ist gross', 'einszweidrei', 'eins zwei drei vier', 'dasisteintest',
  'Sommer2024!', 'P@ssw0rd!', 'Michael1985', 'Schalke04', '2020Schatz', 'Mama-1234', 'm.a.m.a.1.2.3.4'];
// … und diese annehmen
const STRONG = ['Tulpe Kran Mondlicht Ziegel', 'blauer-Kran-trinkt-Mondlicht', 'Ziegel7Wolke!Kompass', 'Fensterbank Regenschirm Turm', 'Kartoffel Saturn Geige 42',
  'Mein Fahrrad steht seit Dienstag im Keller neben der Waschmaschine'];
// Weitere Tricks: getauschte und eingestreute Zeichen, türkische Buchstaben, nur bekannte Wörter, Wiederholungen, kein Leerzeichen
const TRICKS = ['G4l4t4s4r4y1905', 'Beşiktaş1903!', 'Fenerbahçe 1907', 'İstanbul34!!', 'Fenerb@hce Gal@tasaray', 'fener bah ce gala tasa ray', '!!!2020Schatz!!!', 'M1a2m3a4P5a6p7a8',
  'GaLaTaSaRaY1905!!', 'WeIhNaChTsMaNn24', 'W3ihn4cht3n2024!', 'Fr4nkfurt4mM4in1!', 'fenst3rbr3tt', 'frank7furt', 'galatasaray42fenerbahce', 'qwertz asdfgh yxcvbn',
  'Montag Dienstag Mittwoch Donnerstag', 'Ocak Şubat Mart Nisan', 'bir iki üç dört beş altı', 'einundzwanzig zweiundzwanzig dreiundzwanzig', 'Passwort Geheim Hallo Schatz',
  'Lampe lampe LAMPE Boot', 'drei kleine Wörter', 'TulpeKranMondlicht', 'Weihnachtsmann24'];
const NOTE = { id: 'n1', kind: 'note', title: 'Geheimplan', body: 'Streng vertraulich', html: 'Streng vertraulich', tags: [], checklist: [] };
const OPEN = { id: 'n2', kind: 'note', title: 'Einkauf', body: 'Milch', html: 'Milch', tags: [], checklist: [] };
const card = (page, id) => page.locator(`#main .item[data-id="${id}"]`);
const chip = page => page.locator('#folders [data-lock]');
const field = (page, k) => page.locator(`.dlg [data-vf="${k}"]`);
const yes = page => page.locator('.dlg .yes').last();
const strength = page => page.locator('.dlg .pwm span');
const noReminder = page => page.addInitScript(t => { try { localStorage.setItem('kladde.lastBackup', String(t)); } catch { /* leere Seite */ } }, TODAY.getTime());

async function hold(page, id) {
  await card(page, id).hover({ position: { x: 20, y: 20 } });
  await page.mouse.down();
  await expect(page.locator('#selbar')).toBeVisible();
  await page.mouse.up();
}

test.describe('Neue Passwörter', () => {
  test.beforeEach(async ({ page }) => { await noReminder(page); });

  test('Leicht zu erratende werden abgelehnt, gute nicht', async ({ page }) => {
    await seed(page, [NOTE]);
    await hold(page, 'n1');
    await page.waitForTimeout(450);
    await page.locator('#sellock').click();
    const weak = ['Passwort1', 'P@ssw0rt1', 'passwort123!', '12345678', '30.09.2026', '1990-01-01', 'aaaaaaaa', 'abababab', 'abcdabcd', 'xkqpzxkqpz', 'qwertz123', 'asdfghjkl', '1q2w3e4r',
      'abcdefgh', '87654321', 'kladde2026', 'MeineKladde', 'tropfen9', 'Kladde-Passwort', 'Geheim-1234', 'Sommer2026!', 'Frühling2026', 'Schalke04', 'Michael1985', 'Fußball11', 'hallohallo', 'Iloveyou1'];
    for (const p of weak) {
      await field(page, 'a').fill(p);
      await expect(strength(page), p).toHaveText('Passwort: Zu leicht zu erraten');
      await field(page, 'b').fill(p);
      await yes(page).click();
      await expect(page.locator('.dlg .err'), p).toContainText(/leicht zu erraten|gleiche Zeichen|wiederholt sich/);
      await expect(page.locator('div.vcode')).toHaveCount(0);
    }
    await field(page, 'a').fill(PW);
    await expect(page.locator('.dlg .err')).toHaveText('');
    for (const [p, t] of [['kurz', 'Zu leicht zu erraten'], ['rote lampe tanzt', 'Schwach'], [PW, 'Mittel'], ['schnee29flocken', 'Mittel'], ['Zweig Italien Elfenbein', 'Mittel'],
      ['rote lampe tanzt nie im regen', 'Gut'], ['x7#Kp!9vQz$2mW', 'Gut'], ['lampe lampe lampe lampe lampe', 'Zu leicht zu erraten'], ['lampe boot lampe boot lampe', 'Schwach']]) {
      await field(page, 'a').fill(p);
      await expect(strength(page), p).toHaveText('Passwort: ' + t);
    }
    await field(page, 'a').fill('');
    await expect(strength(page)).toHaveText('');
    // Auch sehr lange Eingaben bremsen nicht
    await field(page, 'a').fill('wort mit qwertz und passwort '.repeat(3000));
    await expect(strength(page)).not.toHaveText('');
  });

  test('Ein Wort mit Anhang, zu wenige oder nur bekannte Wörter werden abgelehnt und nie „Mittel“ oder „Gut“ genannt', async ({ page }) => {
    await seed(page, [NOTE]);
    await hold(page, 'n1');
    await page.waitForTimeout(450);
    await page.locator('#sellock').click();
    for (const p of [...WEAK, ...TRICKS]) {
      await field(page, 'a').fill(p);
      await expect(strength(page), p).toHaveText(/^Passwort: (Zu leicht zu erraten|Schwach)$/);
      await field(page, 'b').fill(p);
      await yes(page).click();
      await expect(page.locator('.dlg .err'), p).toContainText('Nimm vier Wörter');
    }
    await expect(page.locator('div.vcode')).toHaveCount(0);
  });

  for (const p of STRONG) {
    test(`Wird angenommen: ${p}`, async ({ page }) => {
      await seed(page, [NOTE]);
      await hold(page, 'n1');
      await page.waitForTimeout(450);
      await page.locator('#sellock').click();
      await field(page, 'a').fill(p);
      await expect(strength(page)).toHaveText(/^Passwort: (Mittel|Gut)$/);
      await field(page, 'b').fill(p);
      await yes(page).click();
      await expect(page.locator('div.vcode')).toBeVisible({ timeout: 20000 });
    });
  }

  test('Der Vorschlag wechselt, würde selbst angenommen und passt auf schmale Handys', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 520 });
    await seed(page, [NOTE]);
    await hold(page, 'n1');
    await page.waitForTimeout(450);
    await page.locator('#sellock').click();
    const ideas = new Set();
    for (let i = 0; i < 6; i++) {
      await field(page, 'a').fill('Seni seviyorum');
      await yes(page).click();
      // Die ganze Meldung ist zu sehen, ohne selbst zu scrollen
      await expect(page.locator('.dlg .err')).toBeInViewport({ ratio: 1 });
      const idea = (await page.locator('.dlg .err').innerText()).match(/„(.+)“/)[1];
      ideas.add(idea);
      expect(new Set(idea.split(' ')).size).toBe(4);
      const box = await page.locator('.dlg .box').evaluate(e => [e.scrollWidth - e.clientWidth, e.getBoundingClientRect().bottom, e.getBoundingClientRect().top]);
      expect(box[0]).toBeLessThanOrEqual(1);
      expect(box[1]).toBeLessThanOrEqual(520);
      expect(box[2]).toBeGreaterThanOrEqual(0);
      await yes(page).scrollIntoViewIfNeeded();
      await expect(yes(page)).toBeInViewport();
      await field(page, 'a').fill(idea);
      await expect(strength(page), idea).toHaveText('Passwort: Gut');
    }
    expect(ideas.size).toBeGreaterThan(1);
  });

  test('Die Anzeige steht nur bei neuen Passwörtern, und das Fenster passt auf schmale Handys', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 520 });
    await seed(page, [NOTE]);
    await hold(page, 'n1');
    await page.waitForTimeout(450);
    await page.locator('#sellock').click();
    await field(page, 'a').fill(PW);
    await field(page, 'b').fill(PW);
    const box = await page.locator('.dlg .box').evaluate(e => [e.scrollWidth - e.clientWidth, e.getBoundingClientRect().bottom, e.getBoundingClientRect().top]);
    expect(box[0]).toBeLessThanOrEqual(1);
    expect(box[1]).toBeLessThanOrEqual(520);
    expect(box[2]).toBeGreaterThanOrEqual(0);
    await yes(page).click();
    await expect(page.locator('div.vcode')).toBeVisible({ timeout: 20000 });
    await yes(page).click();
    await expect(card(page, 'n1')).toHaveCount(0);
    await page.reload();
    await chip(page).click();
    await expect(field(page, 'a')).toBeVisible();
    await expect(page.locator('.dlg .pwm')).toHaveCount(0);
  });
});

// Ein Bereich, wie ihn ältere Versionen mit einem heute zu schwachen Passwort eingerichtet haben
async function oldVault(pw, code) {
  const b64 = x => Buffer.from(x).toString('base64'), utf8 = x => new TextEncoder().encode(x), rnd = n => wc.getRandomValues(new Uint8Array(n));
  const vid = 'talt1', raw = rnd(32);
  const wrap = async (secret, tag) => {
    const salt = rnd(16), iv = rnd(12);
    const k = await wc.subtle.importKey('raw', utf8(secret), 'PBKDF2', false, ['deriveKey']);
    const key = await wc.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
    return { iter: 600000, salt: b64(salt), iv: b64(iv), data: b64(await wc.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(vid + ':' + tag) }, key, raw)) };
  };
  const iv = rnd(12), key = await wc.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
  const data = b64(await wc.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(vid + ':n1') }, key, utf8(JSON.stringify({ ...NOTE, updatedAt: 5 }))));
  return [{ id: 'vault', kind: 'vault', vid, pw: await wrap(pw, 'pw'), rc: await wrap(code, 'rc') }, { id: 'n1', kind: 'locked', vid, iv: b64(iv), data }];
}

test.describe('Ein vorhandenes schwaches Passwort gilt weiter', () => {
  const OLD = 'Galatasaray1905', CODE = 'ABCDEFGHJKLMNPQRSTUV';
  test.beforeEach(async ({ page }) => { await noReminder(page); await seed(page, await oldVault(OLD, CODE)); await chip(page).click(); });

  test('„Gesperrt“ öffnet sich damit. Beim Ändern braucht es ein gutes neues', async ({ page }) => {
    await field(page, 'a').fill(OLD);
    await yes(page).click();
    await expect(card(page, 'n1')).toContainText('Geheimplan', { timeout: 20000 });
    await page.locator('#vpw').click();
    await field(page, 'o').fill(OLD);
    await field(page, 'a').fill('Istanbul34');
    await field(page, 'b').fill('Istanbul34');
    await yes(page).click();
    await expect(page.locator('.dlg .err')).toContainText('Nimm vier Wörter');
    await field(page, 'a').fill(PW);
    await field(page, 'b').fill(PW);
    await yes(page).click();
    await expect(page.locator('.toast')).toContainText('Neues Passwort gespeichert', { timeout: 20000 });
  });

  test('Der Notfall-Code geht auch weiter. Das neue Passwort dazu muss gut sein', async ({ page }) => {
    await page.locator('.vextra').click();
    await field(page, 'c').fill(CODE);
    await field(page, 'a').fill('Istanbul34');
    await field(page, 'b').fill('Istanbul34');
    await yes(page).click();
    await expect(page.locator('.dlg .err')).toContainText('Nimm vier Wörter');
    await field(page, 'a').fill(PW);
    await field(page, 'b').fill(PW);
    await yes(page).click();
    await expect(card(page, 'n1')).toContainText('Geheimplan', { timeout: 20000 });
  });
});

test.describe('Sicherungen mit Passwort', () => {
  test.beforeEach(async ({ page }) => { await noReminder(page); });

  async function pick(page, text) {
    await tab(page, 'Einstellungen').click();
    await page.locator('#file').setInputFiles({ name: 's.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  }
  // Eine Datei, wie ältere Versionen sie geschrieben haben
  async function oldFile(pw, iter, drop) {
    const b64 = x => Buffer.from(x).toString('base64');
    const salt = wc.getRandomValues(new Uint8Array(16)), iv = wc.getRandomValues(new Uint8Array(12));
    const k = await wc.subtle.importKey('raw', new TextEncoder().encode(pw.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
    const key = await wc.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
    const data = await wc.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify({ app: 'kladde', items: [{ ...NOTE, updatedAt: 5 }] })));
    return JSON.stringify({ app: 'kladde', enc: 1, kdf: 'PBKDF2-SHA256', ...(drop ? {} : { iter }), salt: b64(salt), iv: b64(iv), data: b64(data) });
  }

  for (const [name, iter, drop] of [['mit 250.000 Runden', 250000], ['ohne Angabe der Runden', 250000, true], ['mit 600.000 Runden', 600000]]) {
    test(`Datei ${name} lässt sich laden, auch mit einem schwachen alten Passwort`, async ({ page }) => {
      await page.goto('./');
      await pick(page, await oldFile('Galatasaray1905', iter, drop));
      await expect(page.locator('.dlg .pwm')).toHaveCount(0);
      await page.locator('#pw1').fill('Galatasaray1905');
      await page.locator('.dlg .yes').click();
      await expect(page.locator('.dlg h3')).toHaveText('Sicherung laden?', { timeout: 20000 });
      await page.locator('.dlg .yes').click();
      await tab(page, 'Notizen').click();
      await expect(card(page, 'n1')).toContainText('Geheimplan');
    });
  }

  test('Neue Dateien haben 600.000 Runden, schwache Passwörter werden abgelehnt, und der Schutz bleibt freiwillig', async ({ page }) => {
    await seed(page, [OPEN]);
    await tab(page, 'Einstellungen').click();
    await group(page, 'backup');
    const flag = page.locator('[data-flag="backupEncrypt"]');
    await expect(flag).toHaveAttribute('aria-checked', 'false');
    await flag.click();
    await page.locator('#bsave').click();
    await page.locator('#pw1').fill('Passwort1');
    await page.locator('#pw2').fill('Passwort1');
    await expect(strength(page)).toHaveText('Passwort: Zu leicht zu erraten');
    await page.locator('.dlg .yes').click();
    await expect(page.locator('#pwe')).toContainText('zu leicht zu erraten');
    await page.locator('#pw1').fill('Seni seviyorum');
    await page.locator('#pw2').fill('Seni seviyorum');
    await page.locator('.dlg .yes').click();
    await expect(page.locator('#pwe')).toContainText('Nimm vier Wörter');
    await page.locator('#pw1').fill(PW);
    await expect(page.locator('#pwe')).toHaveText('');
    await page.locator('#pw2').fill(PW + 'x');
    await page.locator('.dlg .yes').click();
    await expect(page.locator('#pwe')).toContainText('nicht gleich');
    await page.locator('#pw2').fill(PW);
    const wait = page.waitForEvent('download');
    await page.locator('.dlg .yes').click();
    const text = readFileSync(await (await wait).path(), 'utf8');
    expect(JSON.parse(text).iter).toBe(600000);
    expect(text).not.toContain('Einkauf');
    await pick(page, text);
    await page.locator('#pw1').fill(PW);
    await page.locator('.dlg .yes').click();
    await expect(page.locator('.dlg h3')).toHaveText('Sicherung laden?', { timeout: 20000 });
  });
});

// Hier wird die Uhr vorgespult. Die feste Uhr aus helpers.mjs kann das nicht.
const idle = base.extend({
  page: async ({ page }, use) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await noReminder(page);
    await page.addInitScript(() => { try { localStorage.setItem('kladde.intro', '1'); } catch { /* leere Seite */ } });
    await page.clock.install({ time: TODAY });
    await use(page);
    expect(errors, 'JavaScript-Fehler in der App').toEqual([]);
  },
});

idle.describe('„Gesperrt“ schließt sich bei Leerlauf', () => {
  const SECRET = /Geheim|vertraulich/;
  const min = (page, n) => page.clock.fastForward(n * 60000);
  const closed = page => expect(chip(page)).toHaveAttribute('aria-label', 'Gesperrt, geschlossen');
  const open = page => expect(chip(page)).toHaveAttribute('aria-label', 'Gesperrt, offen');

  async function ready(page) {
    await seed(page, [NOTE, OPEN]);
    await hold(page, 'n1');
    await page.waitForTimeout(450);
    await page.locator('#sellock').click();
    await field(page, 'a').fill(PW);
    await field(page, 'b').fill(PW);
    await yes(page).click();
    await expect(page.locator('div.vcode')).toBeVisible({ timeout: 20000 });
    await yes(page).click();
    await expect(page.locator('.toast')).toContainText('1 Eintrag gesperrt', { timeout: 20000 });
    await chip(page).click();
    await expect(card(page, 'n1')).toContainText('Geheimplan');
  }
  async function unlock(page) {
    await chip(page).click();
    await field(page, 'a').fill(PW);
    await yes(page).click();
    await expect(card(page, 'n1')).toBeVisible({ timeout: 20000 });
  }

  idle('Nach 5 Minuten ist alles zu, und nichts Gesperrtes steht mehr in der Seite', async ({ page }) => {
    await ready(page);
    await expect(page.locator('.vbar')).toContainText('nach 5 Minuten ohne Eingabe');
    await min(page, 4.5);
    await open(page);
    await min(page, 0.6);
    await closed(page);
    await expect(page.locator('.toast')).toContainText('hat sich von selbst geschlossen');
    expect(await page.content()).not.toMatch(SECRET);
    await expect(card(page, 'n2')).toBeVisible();
  });

  idle('Ein offener Entwurf wird vorher verschlüsselt gespeichert, auch mit offenem Fenster', async ({ page }) => {
    await ready(page);
    await card(page, 'n1').locator('.ttl').click();
    await page.locator('#nt').fill('Geheim zuletzt getippt');
    await page.locator('#nbar [data-nb="more"]').click();
    await expect(page.locator('.dlg')).toHaveCount(1);
    await min(page, 5.1);
    await closed(page);
    await expect(page.locator('#editor')).not.toHaveClass(/open/);
    await expect(page.locator('.dlg')).toHaveCount(0);
    expect(await page.content()).not.toMatch(SECRET);
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toMatch(SECRET);
    await unlock(page);
    await expect(card(page, 'n1')).toContainText('Geheim zuletzt getippt');
  });

  for (const [name, act] of [
    ['Antippen', p => p.locator('#h1').click()],
    ['Tippen', p => p.keyboard.press('Shift')],
    ['Scrollen', p => p.mouse.wheel(0, 50)],
  ]) {
    idle(`${name} verlängert die Zeit`, async ({ page }) => {
      await ready(page);
      for (let i = 0; i < 3; i++) {
        await min(page, 4);
        await act(page);
        await page.waitForTimeout(100);
        await open(page);
      }
      await min(page, 5.1);
      await closed(page);
    });
  }

  idle('Auch wenn nur die normale Ansicht zu sehen ist. Eine normale Notiz bleibt dabei offen', async ({ page }) => {
    await ready(page);
    await page.locator('#folders [data-folder=""]').click();
    await card(page, 'n2').locator('.ttl').click();
    await page.locator('#nt').fill('Einkauf neu');
    await min(page, 5.1);
    await closed(page);
    await expect(page.locator('#editor')).toHaveClass(/open/);
    await expect(page.locator('#nt')).toHaveValue('Einkauf neu');
  });

  idle('Nach dem Ruhezustand verlängert die erste Berührung nichts', async ({ page }) => {
    await ready(page);
    // Die Uhr springt, ohne dass ein Timer läuft
    await page.evaluate(() => { const t = Date.now() + 6 * 60000; Date.now = () => t; });
    await page.keyboard.press('Shift');
    await closed(page);
    expect(await page.content()).not.toMatch(SECRET);
  });

  idle('Eine zurückgestellte Uhr schließt sofort', async ({ page }) => {
    await ready(page);
    await page.evaluate(() => { const t = Date.now() - 36e5; Date.now = () => t; });
    await page.keyboard.press('Shift');
    await closed(page);
  });

  idle('Die Zeit lässt sich einstellen und gilt auch nach dem Neuladen. Unsinnige Werte zählen als 5 Minuten', async ({ page }) => {
    await ready(page);
    await page.locator('[data-set="lockIdle"][data-val="10"]').click();
    await expect(page.locator('[data-set="lockIdle"][data-val="10"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.vbar')).toContainText('nach 10 Minuten');
    await min(page, 9);
    await open(page);
    await min(page, 1.1);
    await closed(page);
    await page.reload();
    await unlock(page);
    await expect(page.locator('.vbar')).toContainText('nach 10 Minuten');
    for (const v of [0, -1, 1e9, '<img src=x>', null]) {
      await page.evaluate(x => { const s = JSON.parse(localStorage.getItem('kladde.settings')); s.lockIdle = x; localStorage.setItem('kladde.settings', JSON.stringify(s)); }, v);
      await page.reload();
      await unlock(page);
      await expect(page.locator('.vbar')).toContainText('nach 5 Minuten');
    }
  });

  idle('Schließt er sich beim Anzeigen eines neuen Notfall-Codes, sagt die App, dass der alte weiter gilt', async ({ page }) => {
    await ready(page);
    const vault = () => page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('kladde.v1')).items.vault));
    const before = await vault();
    await page.locator('#vcode').click();
    await field(page, 'a').fill(PW);
    await yes(page).click();
    await expect(page.locator('div.vcode')).toBeVisible({ timeout: 20000 });
    await min(page, 5.1);
    await closed(page);
    await expect(page.locator('div.vcode')).toHaveCount(0);
    await expect(page.locator('.dlg')).toContainText('Es gilt weiter der alte Code');
    expect(await vault()).toBe(before);
  });
});
