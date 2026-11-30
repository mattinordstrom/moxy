import { test, expect, openUI, editField } from '../testutils';

test.describe('freezetimems tests', () => {
  test('should clamp freezetimems to the max the server allows', async ({ page }) => {
    const ui = await openUI(page);

    await editField(page, '#freezetimems_0', '600000');

    await expect(page.locator('#freezetimems_0')).toHaveValue('295000');
    await expect(page.locator('#footer-log')).toContainText('set to the max 295000');
    await expect.poll(() => ui.mocks.posted.length).toBe(1);
    expect(ui.mocks.saved()[0].freezetimems).toBe(295000);
  });

  test('should keep a freezetimems within the max', async ({ page }) => {
    const ui = await openUI(page);

    await editField(page, '#freezetimems_0', '120000');

    await expect.poll(() => ui.mocks.posted.length).toBe(1);
    expect(ui.mocks.saved()[0].freezetimems).toBe(120000);
    await expect(page.locator('#freezetimems_0')).toHaveValue('120000');
    await expect(page.locator('#footer-log')).not.toContainText('set to the max');
  });

  test('should not clamp when the server sends no max', async ({ page }) => {
    const ui = await openUI(page, { settings: { maxFreezeTimeMs: null } });

    await editField(page, '#freezetimems_0', '600000');

    await expect.poll(() => ui.mocks.posted.length).toBe(1);
    expect(ui.mocks.saved()[0].freezetimems).toBe(600000);
  });
});
