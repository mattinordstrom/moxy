import { test, expect, openUI } from '../testutils';

test.describe('header tests', () => {
  test('should show the version, port and default route from settings', async ({ mockedPage: page }) => {
    await expect(page.locator('#header-version')).toHaveText('v2.0.0');
    await expect(page.locator('#header-port')).toHaveText('9097');
    await expect(page.locator('#header-route')).toHaveText('http://localhost:8089');
  });

  test('should leave out the version when settings have none', async ({ page }) => {
    await openUI(page, { settings: { version: '' } });

    await expect(page.locator('#header-port')).toHaveText('9097');
    await expect(page.locator('#header-version')).toHaveText('');
  });
});
