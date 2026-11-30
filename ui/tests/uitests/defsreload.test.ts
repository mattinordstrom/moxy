import { test, expect, openUI, mockDef } from '../testutils';

const CHANGED_MOCK = JSON.stringify([
  mockDef({ comment: 'changed on disk', urlpart: '/api/changed', statuscode: 503, payload: { changed: true } }),
]);

test.describe('defs reload tests', () => {
  test('should re-render the mock list when the file changed on disk', async ({ page }) => {
    const ui = await openUI(page);
    await expect(page.locator('#comment_mock_0')).toHaveValue('test123 mock');

    ui.mocks.setDisk(CHANGED_MOCK);
    await page.evaluate("reloadDefsFromDisk('mockdef.json')");

    await expect(page.locator('#comment_mock_0')).toHaveValue('changed on disk');
    await expect(page.locator('#urlpart_mock_0')).toHaveValue('/api/changed');
    await expect(page.locator('#statuscode_0')).toHaveValue('503');
  });

  test('should re-render the proxy list when proxydef.json changed on disk', async ({ page }) => {
    const ui = await openUI(page);

    ui.proxies.setDisk(JSON.stringify([{ active: true, target: 'http://changed', urlpart: '/p', verbose: true }]));
    await page.evaluate("reloadDefsFromDisk('proxydef.json')");

    await expect(page.locator('#target_0')).toHaveValue('http://changed');
    await expect(page.locator('#verbose_0')).toBeChecked();
    await expect(page.locator('#comment_mock_0')).toHaveValue('test123 mock');
  });

  test('should still re-render when a field merely has focus', async ({ page }) => {
    const ui = await openUI(page);

    await page.locator('#urlpart_mock_0').focus();
    ui.mocks.setDisk(CHANGED_MOCK);
    await page.evaluate("reloadDefsFromDisk('mockdef.json')");

    await expect(page.locator('#urlpart_mock_0')).toHaveValue('/api/changed');
  });

  test('should defer the re-render while a field has unsaved keystrokes', async ({ page }) => {
    const ui = await openUI(page);

    await page.locator('#urlpart_mock_0').focus();
    await page.keyboard.type('-half-typed');
    ui.mocks.setDisk(CHANGED_MOCK);

    const result = await page.evaluate("reloadDefsFromDisk('mockdef.json')");

    expect(String(result)).toContain('will reload when you finish editing');
    await expect(page.locator('#urlpart_mock_0')).toHaveValue('-half-typed/api/sometest');
  });

  test('should defer the re-render while the payload has unsaved keystrokes', async ({ page }) => {
    const ui = await openUI(page);

    await page.locator('#payload_0').fill('{"test": 456}');
    ui.mocks.setDisk(CHANGED_MOCK);

    expect(String(await page.evaluate("reloadDefsFromDisk('mockdef.json')"))).toContain('will reload when you finish editing');
    await expect(page.locator('#payload_0')).toHaveValue('{"test": 456}');
  });

  test('should treat a reformatted payload as unchanged and reload', async ({ page }) => {
    const ui = await openUI(page);

    await page.locator('#payload_0').fill('{"test":123}');
    ui.mocks.setDisk(CHANGED_MOCK);
    await page.evaluate("reloadDefsFromDisk('mockdef.json')");

    await expect(page.locator('#payload_0')).toHaveValue('{\n  "changed": true\n}');
  });

  test('should reload once the edited field loses focus', async ({ page }) => {
    const ui = await openUI(page);

    await page.locator('#urlpart_mock_0').focus();
    await page.keyboard.type('-half-typed');
    ui.mocks.setDisk(CHANGED_MOCK);
    await page.evaluate("reloadDefsFromDisk('mockdef.json')");

    // put the field back so blurring does not fire a save that would race the deferred reload
    await page.locator('#urlpart_mock_0').evaluate((el: HTMLInputElement) => { el.value = '/api/sometest'; });
    await page.locator('#urlpart_mock_0').blur();

    await expect(page.locator('#urlpart_mock_0')).toHaveValue('/api/changed');
  });

  test('should do nothing when the file content is unchanged', async ({ page }) => {
    await openUI(page);

    const result = await page.evaluate("reloadDefsFromDisk('mockdef.json')");

    expect(result).toBeNull();
    await expect(page.locator('#comment_mock_0')).toHaveValue('test123 mock');
  });

  test('should keep the list and log an error when the changed file is invalid', async ({ page }) => {
    const ui = await openUI(page);

    ui.mocks.setDisk('[{"broken"');
    await page.evaluate("reloadDefsFromDisk('mockdef.json')");

    await expect(page.locator('#footer-log')).toContainText('mockdef.json changed on disk but could not be loaded');
    await expect(page.locator('#comment_mock_0')).toHaveValue('test123 mock');
  });
});
