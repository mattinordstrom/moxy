import { test, expect, openUI, mockDef, proxyDef, editField } from '../testutils';

const two = [proxyDef({ comment: 'first' }), proxyDef({ comment: 'second', target: 'https://second.example', urlpart: '/second' })];

test.describe('proxy editing tests', () => {
  test('should add a new proxy on top and keep the others', async ({ page }) => {
    const ui = await openUI(page, { proxies: two });

    await page.locator('button[onclick="addProxy()"]').click();

    await expect.poll(() => ui.proxies.posted.length).toBe(1);
    const saved = ui.proxies.saved();
    expect(saved).toHaveLength(3);
    expect(saved[0]).toEqual({ active: true, target: 'http://localhost:8080', urlpart: '/api/test123', verbose: false });
    expect(saved.slice(1)).toEqual(two);
    expect(ui.mocks.posted).toHaveLength(0);
  });

  test('should remove the clicked proxy and not the mock with the same index', async ({ page }) => {
    const ui = await openUI(page, { mocks: [mockDef()], proxies: two });

    await page.locator('#proxy-content-container #x_btn_1').click();

    await expect.poll(() => ui.proxies.posted.length).toBe(1);
    expect(ui.proxies.saved()).toEqual([two[0]]);
    await expect(page.locator('#comment_proxy_1')).toHaveCount(0);
    await expect(page.locator('#comment_mock_0')).toHaveValue('test123 mock');
    expect(ui.mocks.posted).toHaveLength(0);
  });

  for (const [field, selector, value] of [
    ['comment', '#comment_proxy_1', 'renamed'],
    ['target', '#target_1', 'http://localhost:3000'],
    ['urlpart', '#urlpart_proxy_1', '/api/v2'],
  ] as const) {
    test(`should save an edited ${field} on the right proxy only`, async ({ page }) => {
      const ui = await openUI(page, { proxies: two });

      await editField(page, selector, value);

      await expect.poll(() => ui.proxies.posted.length).toBe(1);
      expect(ui.proxies.saved()).toEqual([two[0], { ...two[1], [field]: value }]);
    });
  }

  test('should save the active and verbose toggles', async ({ page }) => {
    const ui = await openUI(page, { proxies: two });

    await page.locator('#verbose_0').click();
    await expect.poll(() => ui.proxies.posted.length).toBe(1);
    expect(ui.proxies.saved()[0].verbose).toBe(true);

    await page.locator('#active_proxy_1').click();
    await expect.poll(() => ui.proxies.posted.length).toBe(2);
    expect(ui.proxies.saved()[1].active).toBe(false);
    expect(ui.proxies.saved()[0].verbose).toBe(true);
  });

  test('should apply a proxy edit on top of a change made on disk', async ({ page }) => {
    const ui = await openUI(page, { proxies: two });

    ui.proxies.setDisk(JSON.stringify([two[0], two[1], proxyDef({ comment: 'added elsewhere' })]));
    await editField(page, '#target_0', 'http://edited');

    await expect.poll(() => ui.proxies.posted.length).toBe(1);
    expect(ui.proxies.saved().map((p) => p.comment)).toEqual(['first', 'second', 'added elsewhere']);
    expect(ui.proxies.saved()[0].target).toBe('http://edited');
    await expect(page.locator('#footer-log')).toContainText('your edit was applied on top of it');
  });
});
