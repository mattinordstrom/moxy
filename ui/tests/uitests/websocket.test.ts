import { test, expect, openUI, mockDef, proxyDef } from '../testutils';

const timestamp = '2026-11-30 12:00:00';
const proxyEvent = (extras: object) => JSON.stringify({ type: 'proxy', message: '/api/x  ➔  http://localhost:8080/api/x', timestamp, extras });

test.describe('websocket tests', () => {
  test('should show the connection state in the header', async ({ page }) => {
    const ui = await openUI(page, { ws: true });
    const ws = await ui.connectWS();

    await expect(page.locator('#header-ws')).toHaveText('connected');

    await ws.close({ code: 4000, reason: 'ws_takeover' });
    await expect(page.locator('#header-ws')).toHaveText('Taken over by other tab');
  });

  test('should cover the UI and reconnect when the connection drops', async ({ page }) => {
    const ui = await openUI(page, { ws: true });
    const ws = await ui.connectWS();
    await expect(page.locator('#header-ws')).toHaveText('connected');

    await ws.close({ code: 4000, reason: 'gone' });

    await expect(page.locator('#header-ws')).toHaveText('reconnecting...');
    await expect(page.locator('#cover')).toBeVisible();
  });

  test('should reload defs that changed while disconnected when it connects', async ({ page }) => {
    const ui = await openUI(page, { ws: true });

    ui.mocks.setDisk(JSON.stringify([mockDef({ comment: 'changed while away' })]));
    ui.proxies.setDisk(JSON.stringify([proxyDef({ comment: 'proxy changed while away' })]));
    await ui.connectWS();

    await expect(page.locator('#comment_mock_0')).toHaveValue('changed while away');
    await expect(page.locator('#comment_proxy_0')).toHaveValue('proxy changed while away');
  });

  test('should reload the changed file on a defschanged event', async ({ page }) => {
    const ui = await openUI(page, { ws: true });
    const ws = await ui.connectWS();
    await expect(page.locator('#header-ws')).toHaveText('connected');

    ui.proxies.setDisk(JSON.stringify([proxyDef({ target: 'http://from-disk' })]));
    ws.send(JSON.stringify({ type: 'defschanged', timestamp, extras: { file: 'proxydef.json' } }));

    await expect(page.locator('#target_0')).toHaveValue('http://from-disk');
    await expect(page.locator('#footer-log .log-entry').first()).toHaveText(`${timestamp} proxydef.json changed on disk — reloaded`);
    expect(ui.proxies.posted).toHaveLength(0);
  });

  test('should log events newest first with a color per type', async ({ page }) => {
    const ui = await openUI(page, { ws: true });
    const ws = await ui.connectWS();

    ws.send(JSON.stringify({ type: 'mock', message: 'GET /api/mocked', timestamp }));
    ws.send(JSON.stringify({ type: 'wsmock', message: 'ws message', timestamp }));
    ws.send(JSON.stringify({ type: 'error', message: 'proxy failed', timestamp }));
    ws.send(proxyEvent({ httpMethod: '', headers: '', body: '' }));

    const entries = page.locator('#footer-log .log-entry');
    await expect(entries).toHaveCount(4);
    await expect(entries.nth(0)).toContainText('/api/x');
    await expect(entries.nth(0).locator('.square[onclick]')).toHaveCount(0);
    await expect(entries.nth(1).locator('.square-red')).toHaveCount(1);
    await expect(entries.nth(1)).toContainText(timestamp + ' proxy failed');
    await expect(entries.nth(2).locator('.square-yellow')).toHaveCount(1);
    await expect(entries.nth(3).locator('.square-purple')).toHaveCount(1);
    await expect(entries.nth(3)).toContainText('GET /api/mocked');
  });

  test('should open a curl dialog for a verbose proxy event', async ({ page }) => {
    const ui = await openUI(page, { ws: true });
    const ws = await ui.connectWS();

    ws.send(proxyEvent({
      httpMethod: 'PUT',
      headers: 'Content-Type: application/json | Content-Length: 9 | Accept-Encoding: gzip | X-Id: 7',
      body: '{"a":"b"}',
    }));

    const entry = page.locator('#footer-log .log-entry').first();
    await expect(entry).toContainText('PUT /api/x');
    await expect(entry).toContainText('X-Id: 7');

    await entry.locator('.square').click();

    const content = page.locator('#curl-dialog-content');
    await expect(page.locator('#curl-dialog')).toBeVisible();
    await expect(content).toContainText("curl --request 'PUT' --location 'http://localhost:8080/api/x'");
    await expect(content).toContainText("--header 'X-Id: 7'");
    await expect(content).toContainText(`--data '{"a":"b"}'`);
    await expect(content).not.toContainText('Content-Length');
    await expect(content).not.toContainText('Accept-Encoding');

    await page.locator('#close-curl-dialog').click();
    await expect(page.locator('#curl-dialog')).toBeHidden();
  });

  test('should keep only the max number of log entries', async ({ page }) => {
    const ui = await openUI(page, { ws: true, settings: { maxLogEntries: 3 } });
    await expect(page.locator('#max-log-entries-label')).toHaveText('Max log entries: 3');
    const ws = await ui.connectWS();

    for (let i = 1; i <= 5; i++) {
      ws.send(JSON.stringify({ type: 'mock', message: 'request ' + i, timestamp }));
    }

    const entries = page.locator('#footer-log .log-entry');
    await expect(entries.first()).toContainText('request 5');
    await expect(entries).toHaveCount(3);
    await expect(entries.last()).toContainText('request 3');
  });

  test('should clear the log and add empty lines', async ({ page }) => {
    const ui = await openUI(page, { ws: true });
    const ws = await ui.connectWS();
    ws.send(JSON.stringify({ type: 'mock', message: 'GET /api/mocked', timestamp }));
    await expect(page.locator('#footer-log .log-entry')).toHaveCount(1);
    await expect(page.locator('#max-log-entries-label')).toBeHidden();

    await page.locator('#clear-log-button').click();
    await expect(page.locator('#footer-log .log-entry')).toHaveCount(0);

    await page.locator('#add-lines-button').click();
    await expect(page.locator('#footer-log br')).toHaveCount(6);
  });
});
