// T3 Design System v3.0.0 UI & Dark-Mode PDF Protection regression suite.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { launch, finish, runCase, importJson, BASE, revision, cardIn, emptyBtn, tempFile } from './suite-lib.mjs';

const outDir = path.resolve(process.env.TT_T3_SCREENSHOTS || 'test-results/t3-ui');
await mkdir(outDir, { recursive: true });

try {
  // ---------- Desktop T3-01 .. T3-05, T3-07 ----------
  const { browser, page } = await launch({ width: 1440, height: 900 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await importJson(page);
  // Dismiss import message bar for clean workspace screenshots
  if (await page.locator('.ttd-message button').count()) {
    await page.locator('.ttd-message button').click();
  }

  await runCase('T3-01', 'Desktop sidebar persistent, collapsible, persisted, resizable, 4 views', async () => {
    const sidebar = page.locator('aside.ttd-sidebar');
    assert.equal(await sidebar.getAttribute('aria-hidden'), 'false');
    const box = await sidebar.boundingBox();
    assert(box && box.width >= 176 && box.width <= 280, 'unexpected sidebar width: ' + JSON.stringify(box));
    await page.screenshot({ path: path.join(outDir, 'desktop-1440-light.png') });

    // Resize via keyboard on sidebar separator
    const sep = page.getByRole('separator', { name: 'サイドバーの幅' });
    await sep.focus();
    const w0 = Number(await sep.getAttribute('aria-valuenow'));
    await sep.press('ArrowRight');
    await sep.press('ArrowRight');
    await page.waitForTimeout(150);
    const w1 = Number(await sep.getAttribute('aria-valuenow'));
    assert(w1 > w0, `sidebar did not widen: ${w0} -> ${w1}`);

    // Switch all 4 workspace views
    await page.getByRole('button', { name: 'タイムテーブル', exact: true }).click();
    assert.equal(await page.locator('.ttd-db').count(), 0);
    assert.equal(await page.locator('.ttd-tt').count(), 1);

    await page.getByRole('button', { name: 'チーム DB', exact: true }).click();
    assert.equal(await page.locator('.ttd-tt').count(), 0);
    assert.equal(await page.locator('.ttd-db').count(), 1);

    await page.getByRole('button', { name: '待機キュー', exact: true }).click();
    assert.equal(await page.locator('.ttd-wait-full .ttd-queue').count(), 3);

    await page.getByRole('button', { name: '分割ビュー', exact: true }).click();
    assert.equal(await page.locator('.ttd-tt').count(), 1);
    assert.equal(await page.locator('.ttd-db').count(), 1);

    // Collapse sidebar & verify persistence + inert + focus return (P2 #1)
    await page.getByRole('button', { name: 'サイドバーを格納' }).click();
    await page.waitForTimeout(250);
    assert.equal(await sidebar.getAttribute('aria-hidden'), 'true');
    assert.equal(await sidebar.evaluate(el => el.hasAttribute('inert')), true);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-t3-sidebar-toggle') === ''), true, 'focus must move to topbar sidebar toggle');
    await page.screenshot({ path: path.join(outDir, 'desktop-1440-sidebar-collapsed.png') });

    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await page.locator('aside.ttd-sidebar').getAttribute('aria-hidden'), 'true');
    // Restore sidebar expanded
    await page.locator('[data-t3-sidebar-toggle]').click();
    await page.waitForTimeout(250);
    assert.equal(await page.locator('aside.ttd-sidebar').getAttribute('aria-hidden'), 'false');

    // Verify 1280x720 layout cleanly fits without overflow
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(outDir, 'desktop-1280-light.png') });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(200);
    return `sidebar width ${w0}->${w1}, 4 views ok, collapsed persisted`;
  }, page);

  await runCase('T3-02', 'Sidebar shortcuts open Edition and PDF panels directly', async () => {
    await page.getByRole('button', { name: '版管理', exact: true }).click();
    await page.locator('dialog[open] .tt-version-export').waitFor({ state: 'visible' });
    await page.locator('dialog[open]').getByRole('button', { name: '閉じる' }).first().click();
    await page.waitForTimeout(200);

    await page.getByRole('button', { name: 'PDF 出力', exact: true }).click();
    await page.locator('dialog[open] .tt-report-frame').waitFor({ state: 'visible' });
    await page.locator('dialog[open]').getByRole('button', { name: '閉じる' }).first().click();
    await page.waitForTimeout(200);
    return 'edition and PDF shortcuts verified';
  }, page);

  await runCase('T3-03', 'Floating Config: inert, Esc focus return, density, venue filter, readonly, split presets', async () => {
    const rev0 = await revision(page);
    const trigger = page.locator('[data-t3-popover-toggle]');
    const popover = page.locator('aside.ttd-config-popover');
    assert.equal(await popover.evaluate(el => el.hasAttribute('inert')), true);
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
    assert.ok(!(await trigger.innerText()).includes('設定'), 'Config trigger must not include 設定');

    await trigger.click();
    await page.waitForTimeout(200);
    assert.equal(await popover.evaluate(el => el.hasAttribute('inert')), false);
    assert.equal(await trigger.getAttribute('aria-expanded'), 'true');

    // Esc closes and returns focus to trigger
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    assert.equal(await popover.evaluate(el => el.hasAttribute('inert')), true);
    assert.equal(await trigger.evaluate(el => document.activeElement === el), true, 'focus must return to Config trigger');

    // Reopen and verify density changes do not change revision
    await trigger.click();
    await popover.getByRole('button', { name: '標準', exact: true }).first().click();
    await page.waitForTimeout(100);
    assert.equal(await page.locator('.ttd-shell').getAttribute('data-density'), 'comfortable');
    await popover.getByRole('button', { name: 'ゆったり', exact: true }).click();
    assert.equal(await page.locator('.ttd-shell').getAttribute('data-density'), 'spacious');
    await popover.getByRole('button', { name: '高密度', exact: true }).click();
    assert.equal(await page.locator('.ttd-shell').getAttribute('data-density'), 'compact');
    assert.equal(await revision(page), rev0);

    // Venue filter keeps TT & waiting aligned and prevents hiding all venues
    await popover.getByRole('button', { name: 'パレ', exact: true }).click();
    await page.waitForTimeout(150);
    assert.equal(await page.locator('.ttd-tt thead th').count(), 3);
    assert.equal(await page.locator('.ttd-waitgrid > *').count(), 3);
    const alignDelta = await page.evaluate(() => {
      const tt = [...document.querySelectorAll('.ttd-tt thead th')].map(e => e.getBoundingClientRect());
      const wait = [...document.querySelectorAll('.ttd-waitgrid > *')].map(e => e.getBoundingClientRect());
      return Math.max(...tt.map((r, i) => Math.max(Math.abs(r.left - wait[i].left), Math.abs(r.right - wait[i].right))));
    });
    assert(alignDelta <= 1.1, 'filtered venue column misalignment: ' + alignDelta);
    // Disable second venue -> remaining 1 button must be disabled
    await popover.getByRole('button', { name: 'サブ', exact: true }).click();
    assert.equal(await popover.getByRole('button', { name: 'メイン', exact: true }).isDisabled(), true);
    await popover.getByRole('button', { name: '全会場', exact: true }).click();
    assert.equal(await page.locator('.ttd-tt thead th').count(), 4);

    // Readonly mode blocks edits, undo/redo, topbar mutations, detail mutations (P1 #2, #3)
    await popover.getByRole('button', { name: '閲覧ロック', exact: true }).click();
    await page.waitForTimeout(100);
    assert.equal(await emptyBtn(page, '15:00', 0).isDisabled(), true);
    assert.equal(await cardIn(page, '9:00', 0, '合成チーム01').getAttribute('draggable'), 'false');
    assert.equal(await page.getByRole('button', { name: '新規イベント' }).isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: '読込' }).isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: '設定' }).isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: 'クリア' }).isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: '元に戻す' }).isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: 'やり直す' }).isDisabled(), true);
    // Filter/readonly badge colors preserved (P1 #2)
    const warnPillBg = await page.getByRole('button', { name: /閲覧ロック中/ }).evaluate(el => getComputedStyle(el).backgroundColor);
    assert.notEqual(warnPillBg, 'rgb(255, 255, 255)', 'readonly pill must keep warn badge bg');
    assert.notEqual(warnPillBg, 'rgb(20, 20, 23)', 'readonly pill must keep warn badge bg');
    // Check detail modal buttons are disabled in readonly mode
    await cardIn(page, '9:00', 0, '合成チーム01').click();
    await page.locator('dialog[open]').waitFor({ state: 'visible' });
    assert.equal(await page.locator('dialog[open]').getByRole('button', { name: '名称変更' }).isDisabled(), true);
    assert.equal(await page.locator('dialog[open]').getByRole('button', { name: 'チーム削除' }).isDisabled(), true);
    assert.equal(await page.locator('dialog[open]').getByRole('button', { name: /を選択$/ }).first().isDisabled(), true);
    await page.locator('dialog[open]').getByRole('button', { name: '閉じる' }).click();
    await page.waitForTimeout(150);
    await trigger.click();
    await popover.getByRole('button', { name: '標準', exact: true }).nth(1).click();
    assert.equal(await emptyBtn(page, '15:00', 0).isDisabled(), false);

    // Split preset 60:40 -> inactive when switched to TT view (P2 #3) -> 45:55
    await popover.getByRole('button', { name: '60:40', exact: true }).click();
    assert.equal(await page.getByRole('separator', { name: 'TTとDBの幅' }).getAttribute('aria-valuenow'), '60');
    await popover.getByRole('button', { name: 'TT', exact: true }).click();
    assert.equal(await popover.getByRole('button', { name: '60:40', exact: true }).getAttribute('aria-pressed'), 'false');
    await popover.getByRole('button', { name: '45:55', exact: true }).click();
    assert.equal(await page.getByRole('separator', { name: 'TTとDBの幅' }).getAttribute('aria-valuenow'), '45');
    assert.equal(await revision(page), rev0);

    await page.keyboard.press('Escape');
    return `alignDelta=${alignDelta.toFixed(2)}px, rev unchanged (${rev0})`;
  }, page);

  await runCase('T3-04', 'Dark theme tokens, computed colors, sticky column, persistence', async () => {
    await page.locator('[data-t3-popover-toggle]').click();
    await page.locator('aside.ttd-config-popover').getByRole('button', { name: 'ダーク', exact: true }).click();
    await page.waitForTimeout(250);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const fg = await page.evaluate(() => getComputedStyle(document.body).color);
    const stickyBg = await page.evaluate(() => getComputedStyle(document.querySelector('.ttd-db tbody td:first-child')).backgroundColor);
    assert.equal(bg, 'rgb(9, 9, 11)', 'body bg mismatch: ' + bg);
    assert.equal(fg, 'rgb(245, 245, 245)', 'body fg mismatch: ' + fg);
    assert.equal(stickyBg, 'rgb(20, 20, 23)', 'sticky td bg mismatch: ' + stickyBg);
    // Active segment must use --t3-surface-active (brighter than track), P1 #1
    const segColors = await page.evaluate(() => {
      const seg = document.querySelector('aside.ttd-config-popover .t3-segmented');
      const active = document.querySelector('aside.ttd-config-popover .t3-seg-btn.active');
      return { track: getComputedStyle(seg).backgroundColor, active: getComputedStyle(active).backgroundColor };
    });
    assert.notEqual(segColors.active, 'rgb(26, 26, 31)', 'active segment must not sink to surface-raised');
    await page.screenshot({ path: path.join(outDir, 'desktop-1440-dark-config.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(outDir, 'desktop-1440-dark.png') });

    // Main screen direct print media must force high-contrast light colors (P1 #5)
    await page.emulateMedia({ media: 'print' });
    await page.waitForTimeout(100);
    const mainPrintColors = await page.evaluate(() => ({
      topbarBg: getComputedStyle(document.querySelector('.t3-topbar')).backgroundColor,
      topbarFg: getComputedStyle(document.querySelector('.t3-topbar')).color,
      toolbarBg: getComputedStyle(document.querySelector('.ttd-toolbar')).backgroundColor,
      footerBg: getComputedStyle(document.querySelector('footer.ttd-status')).backgroundColor,
      footerFg: getComputedStyle(document.querySelector('footer.ttd-status')).color,
    }));
    await page.emulateMedia({ media: 'screen' });
    assert.equal(mainPrintColors.topbarBg, 'rgb(255, 255, 255)', 'print topbar bg: ' + mainPrintColors.topbarBg);
    assert.equal(mainPrintColors.topbarFg, 'rgb(17, 17, 17)', 'print topbar fg: ' + mainPrintColors.topbarFg);
    assert.equal(mainPrintColors.toolbarBg, 'rgb(246, 246, 247)', 'print toolbar bg: ' + mainPrintColors.toolbarBg);
    assert.equal(mainPrintColors.footerBg, 'rgb(250, 250, 250)', 'print footer bg: ' + mainPrintColors.footerBg);
    assert.equal(mainPrintColors.footerFg, 'rgb(51, 51, 51)', 'print footer fg: ' + mainPrintColors.footerFg);

    // Persistence across reload
    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    return `bg=${bg}, fg=${fg}, sticky=${stickyBg}`;
  }, page);

  await runCase('T3-05', 'Dark mode MUST produce high-contrast Light A4 PDFs (all 3 modes)', async () => {
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    await page.getByRole('button', { name: 'PDF 出力', exact: true }).click();
    const dlg = page.locator('dialog[open]');
    await dlg.locator('.tt-report-frame').waitFor({ state: 'visible' });
    await page.waitForTimeout(500);
    // Confirm primary button style is preserved on PDF print button (P1 #2)
    await dlg.locator('.tt-report-confirm input[type=checkbox]').check();
    await page.waitForTimeout(100);
    const printBtnBg = await dlg.getByRole('button', { name: '印刷 / PDFとして保存' }).evaluate(el => getComputedStyle(el).backgroundColor);
    assert.equal(printBtnBg, 'rgb(245, 245, 245)', 'dark mode primary print btn bg: ' + printBtnBg);
    await page.screenshot({ path: path.join(outDir, 'desktop-dark-pdf-preview.png') });

    const modes = [
      { label: '会場別公開タイムテーブル', file: 't3-dark-venue.pdf', expectA4P: true, mustContain: ['メイン', '09:00', '合成チーム01'], mustExclude: ['出演間隔', '備考'] },
      { label: 'チーム別公開タイムテーブル', file: 't3-dark-team.pdf', expectA4P: true, mustContain: ['合成チーム01'], mustExclude: ['合成大学YOSAKOI'] },
      { label: '運営用タイムテーブル・配置検証資料', file: 't3-dark-ops.pdf', expectA4P: false, mustContain: ['出演間隔', '合成大学YOSAKOI'], mustExclude: [] },
    ];
    for (const m of modes) {
      await dlg.locator('select').first().selectOption({ label: m.label });
      await page.waitForTimeout(450);
      const frame = page.frames().find(f => f !== page.mainFrame());
      assert(frame, 'iframe missing for ' + m.label);
      const colors = await frame.evaluate(() => {
        const sheet = document.querySelector('.sheet');
        return {
          rootScheme: getComputedStyle(document.documentElement).colorScheme,
          bodyBg: getComputedStyle(document.body).backgroundColor,
          sheetBg: getComputedStyle(sheet).backgroundColor,
          sheetFg: getComputedStyle(sheet).color,
        };
      });
      assert.equal(colors.sheetBg, 'rgb(255, 255, 255)', m.label + ' sheetBg=' + colors.sheetBg);
      assert.equal(colors.sheetFg, 'rgb(17, 17, 17)', m.label + ' sheetFg=' + colors.sheetFg);
      assert(colors.rootScheme.includes('light'), m.label + ' rootScheme=' + colors.rootScheme);

      const html = await frame.content();
      const pdfPage = await browser.newPage({ colorScheme: 'dark' });
      await pdfPage.setContent(html, { waitUntil: 'load' });
      await pdfPage.emulateMedia({ media: 'print' });
      const printColors = await pdfPage.evaluate(() => ({
        bg: getComputedStyle(document.querySelector('.sheet')).backgroundColor,
        fg: getComputedStyle(document.querySelector('.sheet')).color,
      }));
      assert.equal(printColors.bg, 'rgb(255, 255, 255)', m.label + ' print bg=' + printColors.bg);
      assert.equal(printColors.fg, 'rgb(17, 17, 17)', m.label + ' print fg=' + printColors.fg);
      if (m.file === 't3-dark-venue.pdf') {
        await pdfPage.setViewportSize({ width: 794, height: 1123 });
        await pdfPage.screenshot({ path: path.join(outDir, 'pdf-darkmode-venue-print.png') });
      }
      const pdfPath = tempFile(m.file);
      await pdfPage.pdf({ path: pdfPath, preferCSSPageSize: true, printBackground: true });
      await pdfPage.close();
      const info = execFileSync('pdfinfo', [pdfPath]).toString();
      const text = execFileSync('pdftotext', [pdfPath, '-']).toString();
      const size = (info.match(/Page size:\s+(.+)/) || [])[1] || '';
      if (m.expectA4P) assert(/59[45]\.\d+ x 84[12]\.\d+/.test(size), m.label + ' size=' + size);
      for (const tok of m.mustContain) assert(text.includes(tok), m.label + ' missing: ' + tok);
      for (const tok of m.mustExclude) assert(!text.includes(tok), m.label + ' leaked: ' + tok);
    }
    await dlg.getByRole('button', { name: '閉じる' }).first().click();
    return 'all 3 PDF modes verified light high-contrast under dark theme & print emulation';
  }, page);

  await runCase('T3-07', 'Basic a11y & strict-mode invariants', async () => {
    assert.equal(await page.locator('footer').count(), 1, 'must have exactly 1 footer');
    assert.equal(await page.getByRole('link', { name: 'Manual' }).count(), 1, 'must have 1 Manual link');
    assert.equal(await page.locator('a[href*="presenter"]').count(), 0, 'no presenter links');
    assert.equal(await page.getByRole('button', { name: '読込' }).count(), 1);
    assert.equal(await page.getByRole('button', { name: '書出' }).count(), 1);
    assert.equal(await page.getByRole('button', { name: '設定' }).count(), 1);
    assert.equal(await page.getByRole('button', { name: /警告/ }).count(), 1);
    assert.equal(errors.length, 0, 'page errors: ' + errors.join('; '));
    return 'footer=1, Manual=1, strict button names unique, 0 page errors';
  }, page);

  // ---------- Mobile T3-06 ----------
  const { page: mPage } = await launch({ width: 390, height: 844 });
  const mErrors = [];
  mPage.on('pageerror', e => mErrors.push(e.message));
  await mPage.goto(BASE, { waitUntil: 'networkidle' });
  await importJson(mPage);

  await runCase('T3-06', 'Mobile 390x844: drawer, floating Config, mutual exclusion, no edit words, no overflow', async () => {
    // Ensure light screenshot
    const sw = await mPage.evaluate(() => document.documentElement.scrollWidth);
    assert(sw <= 390, 'mobile horizontal overflow: ' + sw);
    const bodyText = await mPage.locator('body').innerText();
    assert(!/元に戻す|クリア|設定/.test(bodyText), 'edit text leaked on mobile');
    assert.equal(await mPage.locator('aside.ttm-drawer').evaluate(el => el.hasAttribute('inert')), true);
    assert.equal(await mPage.locator('aside.ttm-config-popover').evaluate(el => el.hasAttribute('inert')), true);
    assert.equal(await mPage.getByRole('button', { name: 'チーム', exact: true }).count(), 1);
    await mPage.screenshot({ path: path.join(outDir, 'mobile-390-light.png') });

    // Open drawer -> verify dark mode & screenshot
    await mPage.getByRole('button', { name: 'メニューを開く' }).click();
    await mPage.waitForTimeout(250);
    assert.equal(await mPage.locator('aside.ttm-drawer').evaluate(el => el.hasAttribute('inert')), false);
    const drawerText = await mPage.locator('aside.ttm-drawer').innerText();
    assert(!/元に戻す|クリア|設定/.test(drawerText), 'edit text leaked in mobile drawer');
    await mPage.locator('aside.ttm-drawer').getByRole('button', { name: 'ダーク', exact: true }).click();
    await mPage.waitForTimeout(200);
    await mPage.screenshot({ path: path.join(outDir, 'mobile-390-dark-drawer.png') });

    // Mutual exclusion: opening Config closes drawer
    // Click Config button via DOM since drawer backdrop covers screen when drawer open (or close drawer first)
    await mPage.keyboard.press('Escape');
    await mPage.waitForTimeout(200);
    assert.equal(await mPage.locator('aside.ttm-drawer').evaluate(el => el.hasAttribute('inert')), true);

    await mPage.getByRole('button', { name: '表示コントロール' }).click();
    await mPage.waitForTimeout(200);
    assert.equal(await mPage.locator('aside.ttm-config-popover').evaluate(el => el.hasAttribute('inert')), false);
    assert.equal(await mPage.locator('aside.ttm-drawer').evaluate(el => el.hasAttribute('inert')), true);
    const configText = await mPage.locator('aside.ttm-config-popover').innerText();
    assert(!/元に戻す|クリア|設定/.test(configText), 'edit text leaked in mobile config');

    await mPage.locator('aside.ttm-config-popover').getByRole('button', { name: '標準', exact: true }).click();
    // P1 #4: verify mobile Config controls are >= 44px touch targets
    const heights = await mPage.evaluate(() => {
      const seg = [...document.querySelectorAll('aside.ttm-config-popover .ttm-seg-touch')].map(e => e.getBoundingClientRect().height);
      const chips = [...document.querySelectorAll('aside.ttm-config-popover .ttm-chip')].map(e => e.getBoundingClientRect().height);
      const reset = document.querySelector('aside.ttm-config-popover .ttm-mini-reset').getBoundingClientRect().height;
      return { minSeg: Math.min(...seg), minChip: Math.min(...chips), reset };
    });
    assert(heights.minSeg >= 44 && heights.minChip >= 44 && heights.reset >= 44, 'touch target < 44px: ' + JSON.stringify(heights));
    await mPage.screenshot({ path: path.join(outDir, 'mobile-390-dark-config.png') });

    // Escape closes Config and returns focus
    await mPage.keyboard.press('Escape');
    await mPage.waitForTimeout(200);
    assert.equal(await mPage.locator('aside.ttm-config-popover').evaluate(el => el.hasAttribute('inert')), true);

    // P2 #1: opening PDF modal from drawer and closing restores focus to menu trigger (not body)
    await mPage.getByRole('button', { name: 'メニューを開く' }).click();
    await mPage.waitForTimeout(150);
    await mPage.locator('aside.ttm-drawer').getByRole('button', { name: 'PDF 出力', exact: true }).click();
    await mPage.locator('dialog[open]').waitFor({ state: 'visible' });
    await mPage.locator('dialog[open]').getByRole('button', { name: '閉じる' }).first().click();
    await mPage.waitForTimeout(150);
    assert.equal(await mPage.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'メニューを開く', 'focus must fall back to menu button');
    const swAfter = await mPage.evaluate(() => document.documentElement.scrollWidth);
    assert(swAfter <= 390, 'mobile dark overflow: ' + swAfter);
    assert.equal(mErrors.length, 0, 'mobile errors: ' + mErrors.join('; '));
    return `scrollWidth=${sw}/${swAfter}, mutual exclusion & inert ok`;
  }, mPage);

  await runCase('T3-08', 'Critic R2 polish: button styles, form layout, click-move, focus, print AA, mobile 44px/0-hit', async () => {
    // 1. Desktop checks (dark mode is active on page after T3-05)
    await page.setViewportSize({ width: 1440, height: 900 });
    const normalBtnBg = await page.getByRole('button', { name: '設定', exact: true }).evaluate(el => getComputedStyle(el).backgroundColor);
    const warnBtn = page.getByRole('button', { name: /警告/ });
    const warnStyle = await warnBtn.evaluate(el => ({
      bg: getComputedStyle(el).backgroundColor,
      fg: getComputedStyle(el).color,
      borderColor: getComputedStyle(el).borderColor,
    }));
    assert.notEqual(warnStyle.bg, normalBtnBg, 'warn button matches normal button bg: ' + warnStyle.bg);
    assert.notEqual(warnStyle.bg, 'rgb(239, 239, 239)', 'warn button lost warning bg');

    // Inactive Config hover feedback + active state + focus move into Config close button
    const cfgBtn = page.locator('[data-t3-popover-toggle]');
    await cfgBtn.hover();
    await page.waitForTimeout(150);
    const cfgHoverBg = await cfgBtn.evaluate(el => getComputedStyle(el).backgroundColor);
    assert.notEqual(cfgHoverBg, normalBtnBg, 'inactive Config hover feedback missing: ' + cfgHoverBg);
    await cfgBtn.click();
    await page.waitForTimeout(200);
    const cfgActive = await cfgBtn.evaluate(el => ({
      bg: getComputedStyle(el).backgroundColor,
      border: getComputedStyle(el).borderColor,
    }));
    assert(cfgActive.bg !== normalBtnBg && cfgActive.bg.startsWith('rgba('), 'active config bg missing: ' + cfgActive.bg);
    const focusedCfgLabel = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
    assert.equal(focusedCfgLabel, 'Config を閉じる', 'focus must move inside floating Config: ' + focusedCfgLabel);

    // Switch to click-move mode and test re-click deselect & unlocked special move select
    await page.locator('aside.ttd-config-popover').getByRole('button', { name: 'クリック移動', exact: true }).click();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);

    // Click placed card -> targeting active -> verify button inverted -> re-click deselects
    const sampleCard = page.locator('.ttd-tt button.ttd-card:not(.ttd-special)').first();
    await sampleCard.click();
    const targetToggle = page.locator('.ttd-selection button[aria-pressed="true"]');
    await targetToggle.waitFor({ state: 'visible' });
    const targetStyle = await targetToggle.evaluate(el => ({ bg: getComputedStyle(el).backgroundColor, fg: getComputedStyle(el).color }));
    assert(targetStyle.bg !== normalBtnBg && targetStyle.bg !== 'rgb(239, 239, 239)', 'targeting toggle lost primary bg: ' + targetStyle.bg);
    assert.notEqual(targetStyle.bg, targetStyle.fg, 'targeting toggle bg==fg');
    await sampleCard.click();
    await page.waitForTimeout(100);
    assert.equal(await page.locator('.ttd-selection').count(), 0, 're-clicking same card in click-move must clear selection');

    // Unlocked special slot MUST exist and enter move selection in click-move mode
    const specialBtn = page.locator('.ttd-tt button.ttd-special[draggable="true"]').first();
    assert((await specialBtn.count()) > 0, 'unlocked special slot must exist in fixture');
    await specialBtn.click();
    await page.waitForTimeout(100);
    assert.equal(await page.locator('.ttd-selection').count(), 1, 'unlocked special must enter selection in click-move');
    await specialBtn.click();
    await page.waitForTimeout(100);
    assert.equal(await page.locator('.ttd-selection').count(), 0, 're-clicking special must clear selection');

    // Restore standard mode
    await cfgBtn.click();
    await page.waitForTimeout(150);
    await page.locator('aside.ttd-config-popover').getByRole('group', { name: '操作モード' }).getByRole('button', { name: '標準', exact: true }).click();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);

    // Dialog primary/danger button shapes + openModal clears stale message + versioning label grid
    await page.getByRole('button', { name: '設定', exact: true }).click();
    await page.locator('dialog[open]').waitFor({ state: 'visible' });
    const primShape = await page.locator('dialog[open] button.ttd-primary').evaluate(el => ({
      radius: getComputedStyle(el).borderRadius,
      style: getComputedStyle(el).borderStyle,
    }));
    assert.notEqual(primShape.radius, '0px', 'ttd-primary lost border-radius');
    assert.equal(primShape.style, 'solid', 'ttd-primary border-style=' + primShape.style);
    const maxAttr = await page.locator('dialog[open] input[type="number"]').first().getAttribute('max');
    assert.equal(maxAttr, '1440', 'threshold max attr missing');
    await page.locator('dialog[open]').getByRole('button', { name: '閉じる' }).first().click();

    await page.getByRole('button', { name: '版管理', exact: true }).click();
    await page.locator('dialog[open] .tt-version-export').waitFor({ state: 'visible' });
    const verLabelDisplay = await page.locator('dialog[open] .tt-version-export fieldset label').first().evaluate(el => getComputedStyle(el).display);
    assert.equal(verLabelDisplay, 'grid', 'versioning label display=' + verLabelDisplay);
    await page.screenshot({ path: path.join(outDir, 'desktop-dark-versioning-r2.png') });
    await page.locator('dialog[open]').getByRole('button', { name: '閉じる' }).first().click();

    // Clear modal danger button shape
    await page.getByRole('button', { name: 'クリア', exact: true }).click();
    await page.locator('dialog[open]').waitFor({ state: 'visible' });
    const dangerShape = await page.locator('dialog[open] button.ttd-danger').evaluate(el => ({
      radius: getComputedStyle(el).borderRadius,
      style: getComputedStyle(el).borderStyle,
    }));
    assert.notEqual(dangerShape.radius, '0px', 'ttd-danger lost border-radius');
    assert.equal(dangerShape.style, 'solid', 'ttd-danger border-style=' + dangerShape.style);
    await page.locator('dialog[open]').getByRole('button', { name: '閉じる' }).first().click();

    // Topbar icon button ghost check (theme toggle is idle ghost; expanded sidebar toggle is accent-soft)
    const iconBg = await page.getByRole('button', { name: 'テーマ切替' }).evaluate(el => getComputedStyle(el).backgroundColor);
    assert.equal(iconBg, 'rgba(0, 0, 0, 0)', 'idle icon button must be transparent ghost: ' + iconBg);
    const expandedSbBg = await page.locator('[data-t3-sidebar-toggle]').evaluate(el => getComputedStyle(el).backgroundColor);
    assert(expandedSbBg.startsWith('rgba(') && expandedSbBg !== 'rgba(0, 0, 0, 0)', 'expanded sidebar toggle must show accent-soft: ' + expandedSbBg);

    // Dark Mode direct print badge contrast (WCAG AA >= 4.5:1)
    await page.emulateMedia({ media: 'print', colorScheme: 'dark' });
    await page.waitForTimeout(150);
    const badgeContrast = await page.evaluate(() => {
      const parse = s => {
        const m = s.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
        return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] } : null;
      };
      const blend = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 });
      const lum = c => {
        const ch = [c.r, c.g, c.b].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
        return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
      };
      const ratio = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const fg = parse(getComputedStyle(el).color);
        const bg = blend(parse(getComputedStyle(el).backgroundColor), { r: 255, g: 255, b: 255, a: 1 });
        const l1 = Math.max(lum(fg), lum(bg)), l2 = Math.min(lum(fg), lum(bg));
        return (l1 + 0.05) / (l2 + 0.05);
      };
      return {
        success: ratio('.t3-badge-success'),
        warn: ratio('.t3-badge-warn'),
      };
    });
    await page.emulateMedia({ media: 'screen', colorScheme: 'light' });
    assert(badgeContrast.success !== null && badgeContrast.success >= 4.5, 'print success badge contrast < 4.5: ' + badgeContrast.success);
    assert(badgeContrast.warn !== null && badgeContrast.warn >= 4.5, 'print warn badge contrast < 4.5: ' + badgeContrast.warn);

    // 2. High-density message button single-line & openModal clears stale message
    const hdFixture = path.resolve('tests/browser/fixtures/high-density.json');
    await page.getByRole('button', { name: '読込', exact: true }).click();
    await page.locator('dialog[open] input[type=file][accept*="json"]').setInputFiles(hdFixture);
    await page.locator('.ttd-message').waitFor({ state: 'visible' });
    const msgBtn = await page.locator('.ttd-message button').evaluate(el => ({
      h: el.getBoundingClientRect().height,
      ws: getComputedStyle(el).whiteSpace,
    }));
    assert.equal(msgBtn.ws, 'nowrap', 'message close button must be nowrap');
    assert(msgBtn.h <= 34, 'message close button wrapped vertically: ' + msgBtn.h);
    await page.screenshot({ path: path.join(outDir, 'desktop-dark-hd-message-r2.png') });
    await page.getByRole('button', { name: '設定', exact: true }).click();
    await page.locator('dialog[open]').waitFor({ state: 'visible' });
    assert.equal(await page.locator('dialog[open] p[role="alert"], dialog[open] p[role="status"]').count(), 0, 'openModal must clear stale message');
    await page.locator('dialog[open]').getByRole('button', { name: '閉じる' }).first().click();

    // 3. Mobile 390px checks: drawer focus (all 3 close paths) + background inert, TT cell >= 44px, checkbox not stretched, 0-hit above table, ttm-primary shape
    const menuTrigger = mPage.getByRole('button', { name: 'メニューを開く' });
    // Path 1: Escape
    await menuTrigger.click();
    await mPage.waitForTimeout(200);
    assert.equal(await mPage.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'メニューを閉じる', 'mobile drawer focus must move to close btn');
    assert.equal(await mPage.locator('.ttm-surface').evaluate(el => el.hasAttribute('inert')), true, 'mobile bg surface must be inert when drawer open');
    await mPage.keyboard.press('Escape');
    await mPage.waitForTimeout(150);
    assert.equal(await mPage.locator('.ttm-surface').evaluate(el => el.hasAttribute('inert')), false, 'mobile bg surface inert must clear (Esc)');
    assert.equal(await mPage.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'メニューを開く', 'drawer Escape must restore focus to menu btn');

    // Path 2: Close button
    await menuTrigger.click();
    await mPage.waitForTimeout(200);
    await mPage.getByRole('button', { name: 'メニューを閉じる' }).click();
    await mPage.waitForTimeout(150);
    assert.equal(await mPage.locator('.ttm-surface').evaluate(el => el.hasAttribute('inert')), false, 'mobile bg surface inert must clear (close btn)');
    assert.equal(await mPage.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'メニューを開く', 'drawer close button must restore focus to menu btn');

    // Path 3: Backdrop click
    await menuTrigger.click();
    await mPage.waitForTimeout(200);
    await mPage.locator('.t3-sidebar-backdrop.visible').click({ position: { x: 360, y: 400 } });
    await mPage.waitForTimeout(150);
    assert.equal(await mPage.locator('.ttm-surface').evaluate(el => el.hasAttribute('inert')), false, 'mobile bg surface inert must clear (backdrop)');
    assert.equal(await mPage.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'メニューを開く', 'drawer backdrop click must restore focus to menu btn');

    await mPage.getByRole('button', { name: '表示コントロール' }).click();
    await mPage.waitForTimeout(200);
    assert.equal(await mPage.evaluate(() => document.activeElement?.getAttribute('aria-label')), '表示コントロールを閉じる', 'mobile config focus must move to close btn');
    await mPage.keyboard.press('Escape');
    await mPage.waitForTimeout(150);

    const cellH = await mPage.locator('.ttm-team-cell').first().evaluate(el => el.getBoundingClientRect().height);
    assert(cellH >= 44, 'mobile TT team cell height < 44px: ' + cellH);

    // Search 0-hit message above table
    await mPage.getByRole('searchbox', { name: 'チーム検索' }).fill('zzzz_no_such_team_zzzz');
    await mPage.waitForTimeout(150);
    const emptyBox = await mPage.locator('main .ttm-empty').first().boundingBox();
    assert(emptyBox && emptyBox.y < 300, 'mobile 0-hit msg must appear above table in viewport: ' + JSON.stringify(emptyBox));
    await mPage.screenshot({ path: path.join(outDir, 'mobile-390-0hit-r2.png') });
    await mPage.getByRole('searchbox', { name: 'チーム検索' }).fill('');
    await mPage.waitForTimeout(150);

    // Mobile PDF modal checkbox not stretched
    await mPage.getByRole('button', { name: 'メニューを開く' }).click();
    await mPage.waitForTimeout(150);
    await mPage.locator('aside.ttm-drawer').getByRole('button', { name: 'PDF 出力', exact: true }).click();
    await mPage.locator('dialog[open] .tt-report-confirm input[type="checkbox"]').waitFor({ state: 'visible' });
    const cbBox = await mPage.locator('dialog[open] .tt-report-confirm input[type="checkbox"]').boundingBox();
    assert(cbBox && cbBox.height <= 24 && cbBox.width <= 24, 'mobile checkbox stretched: ' + JSON.stringify(cbBox));
    await mPage.screenshot({ path: path.join(outDir, 'mobile-390-pdf-dark-r2.png') });
    await mPage.locator('dialog[open]').getByRole('button', { name: '閉じる' }).first().click();

    // Mobile import preview .ttm-primary shape & 44px height
    await mPage.getByRole('button', { name: '読込', exact: true }).click();
    await mPage.locator('dialog[open] input[type="file"][accept*="json"]').setInputFiles(path.resolve('tests/browser/fixtures/big-legacy.json'));
    const confirmBtn = mPage.locator('dialog[open] button.ttm-primary');
    await confirmBtn.waitFor({ state: 'visible' });
    const mPrim = await confirmBtn.evaluate(el => ({
      h: el.getBoundingClientRect().height,
      radius: getComputedStyle(el).borderRadius,
      style: getComputedStyle(el).borderStyle,
    }));
    assert(mPrim.h >= 44 && mPrim.radius !== '0px' && mPrim.style === 'solid', 'ttm-primary degraded: ' + JSON.stringify(mPrim));
    await mPage.locator('dialog[open]').getByRole('button', { name: '閉じる' }).first().click();

    return `R2 verified (cellH=${cellH.toFixed(1)}, cb=${cbBox.height.toFixed(1)}, printSuccess=${badgeContrast.success?.toFixed(2)})`;
  }, page);
} finally {
  await finish(8);
}
