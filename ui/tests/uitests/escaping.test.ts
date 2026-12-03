import type { Page } from '@playwright/test';
import { test, expect, openUI, mockDef, proxyDef } from '../testutils';

const XSS = '<img src=x onerror="window.__xss = true">';
const ATTR_XSS = `x');window.__xss=true;('`;

const expectNoXSS = async (page: Page, scope = 'body') => {
  await expect(page.locator(scope + ' img')).toHaveCount(0);
  expect(await page.evaluate('window.__xss')).toBeUndefined();
};

test.describe('escaping tests', () => {
  test('should show log messages as text instead of running them as HTML', async ({ page }) => {
    const ui = await openUI(page, { ws: true });
    const ws = await ui.connectWS();
    const timestamp = '2026-11-26 10:00:00';

    ws.send(JSON.stringify({ type: 'wsmock', message: XSS, timestamp }));
    ws.send(JSON.stringify({ type: 'error', message: XSS, timestamp: XSS }));
    ws.send(JSON.stringify({ type: 'mock', message: XSS, timestamp }));
    ws.send(JSON.stringify({
      type: 'proxy',
      message: '/api/x  ➔  http://localhost:8089/api/x',
      timestamp,
      extras: { httpMethod: XSS, headers: 'X-Test: ' + XSS, body: XSS + ATTR_XSS },
    }));

    const log = page.locator('#footer-log');
    await expect(log.locator('.log-entry')).toHaveCount(4);
    await expect(log.locator('.log-entry').first()).toContainText('X-Test: ' + XSS);
    await expect(log.locator('.log-entry').nth(3)).toContainText(XSS);
    await expectNoXSS(page);

    await log.locator('.log-entry').first().locator('.square').click();

    await expect(page.locator('#curl-dialog-content')).toContainText(`--header 'X-Test: ${XSS}'`);
    await expectNoXSS(page);
  });

  test('should keep quotes and markup in mock values intact', async ({ page }) => {
    const comment = '"quoted" </textarea><b>bold</b>';
    await openUI(page, {
      mocks: [mockDef({ comment, urlpart: '/api/"x"' + XSS, payload: { html: '</textarea><b>x</b>' }, payloadFromFile: '</textarea>' + XSS })],
    });

    await expect(page.locator('#comment_mock_0')).toHaveValue(comment);
    await expect(page.locator('#urlpart_mock_0')).toHaveValue('/api/"x"' + XSS);
    await expect(page.locator('#payload_0')).toHaveValue(/<\/textarea><b>x<\/b>/);
    await expect(page.locator('#payloadFromFile_0')).toHaveValue('</textarea>' + XSS);
    await expect(page.locator('#mock-content-container b:not(label > b)')).toHaveCount(0);
    await expectNoXSS(page);
  });

  test('should keep quotes and markup in proxy values intact', async ({ page }) => {
    await openUI(page, { proxies: [proxyDef({ comment: '"' + XSS, target: 'http://"x"' + XSS, urlpart: "/'" + XSS })] });

    await expect(page.locator('#comment_proxy_0')).toHaveValue('"' + XSS);
    await expect(page.locator('#target_0')).toHaveValue('http://"x"' + XSS);
    await expect(page.locator('#urlpart_proxy_0')).toHaveValue("/'" + XSS);
    await expectNoXSS(page);
  });

  test('should show settings values as text', async ({ page }) => {
    await openUI(page, { settings: { version: XSS, defaultRoute: XSS, port: XSS } });

    await expect(page.locator('#header-version')).toHaveText('v' + XSS);
    await expect(page.locator('#header-route')).toHaveText(XSS);
    await expect(page.locator('#header-port')).toHaveText(XSS);
    await expectNoXSS(page);
  });

  test('should show a settings error as text', async ({ page }) => {
    await openUI(page);
    await page.route('**/moxyadminui/settings', (route) => route.fulfill({ status: 500, body: XSS }));
    await page.reload();

    await expect(page.locator('#footer-log')).toContainText(XSS);
    await expectNoXSS(page);
  });

  test('should list hostile payload file names and paths as text', async ({ page }) => {
    const names = [XSS + '.json', ATTR_XSS + '.json'];
    await openUI(page, { settings: { payloadPath: '/tmp/' + XSS + '/', payloadFiles: names } });
    const requested: string[] = [];
    await page.route(/\/moxyadminui\/editpayloadfile/, async (route) => {
      requested.push(route.request().url());
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });

    await page.getByRole('button', { name: 'Payload files' }).click();

    await expect(page.locator('#payloadFilesPath')).toContainText('/tmp/' + XSS);
    await expect(page.locator('#payloadFilesContent')).toContainText(names[0]);
    await expect(page.locator('#payloadFilesContent')).toContainText(names[1]);

    await page.getByRole('button', { name: 'Edit file' }).nth(1).click();

    await expect(page.locator('#editfiletitle')).toHaveText(names[1]);
    await expect(page.locator('#payloadedit')).toBeEnabled();
    expect(requested).toHaveLength(1);
    await expectNoXSS(page);
  });

  test('should set a hostile payload file path with Use this as text', async ({ page }) => {
    const name = ATTR_XSS + '.json';
    const ui = await openUI(page, { settings: { payloadPath: '/tmp/' + XSS + '/', payloadFiles: [name] } });
    await page.route(/\/moxyadminui\/editpayloadfile/, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));

    await page.locator('#mock_file_edit_0').click();
    await page.getByRole('button', { name: 'Use this' }).click();

    await expect.poll(() => ui.mocks.posted.length).toBe(1);
    expect(ui.mocks.saved()[0].payloadFromFile).toBe('/tmp/' + XSS + '/' + name);
    await expectNoXSS(page);
  });
});
