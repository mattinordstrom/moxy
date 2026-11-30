import { test, expect, openUI, proxyDef } from '../testutils';

test.describe('insecure proxy tests', () => {
  test('should show and toggle insecure on a proxy', async ({ page }) => {
    const ui = await openUI(page, { proxies: [proxyDef({ target: 'https://dev.example', insecure: true })] });

    await expect(page.locator('#insecure_0')).toBeChecked();

    await page.locator('#insecure_0').click();

    await expect.poll(() => ui.proxies.posted.length).toBe(1);
    expect(ui.proxies.saved()[0].insecure).toBe(false);
  });

  test('should mark an insecure default route in the header', async ({ page }) => {
    await openUI(page, { settings: { defaultRoute: 'https://dev.example', defaultInsecure: true } });

    await expect(page.locator('#header-route')).toHaveText('https://dev.example (insecure TLS)');
  });
});
