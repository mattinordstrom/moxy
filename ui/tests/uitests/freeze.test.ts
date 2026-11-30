import { test, expect } from '../testutils';

test.describe('freezetimems tests', () => {
  test('should clamp freezetimems to the max the server allows', async ({ mockedPage: page }) => {
    const posted: string[] = [];
    await page.route('**/moxyadminui/mockdef', async (route) => {
      if (route.request().method() === 'POST') {
        posted.push(route.request().postData() ?? '');
        await route.fulfill({ status: 200, body: '' });
        return;
      }
      await route.fallback();
    });

    await page.locator('#freezetimems_0').fill('600000');
    await page.locator('#freezetimems_0').blur();

    await expect(page.locator('#freezetimems_0')).toHaveValue('295000');
    await expect(page.locator('#footer-log')).toContainText('set to the max 295000');
    await expect.poll(() => posted.length).toBe(1);
    expect(JSON.parse(posted[0])[0].freezetimems).toBe(295000);
  });

  test('should keep a freezetimems within the max', async ({ mockedPage: page }) => {
    await page.locator('#freezetimems_0').fill('120000');
    await page.locator('#freezetimems_0').blur();

    await expect(page.locator('#freezetimems_0')).toHaveValue('120000');
    await expect(page.locator('#footer-log')).not.toContainText('set to the max');
  });
});
