import { test, expect, openUI, mockDef, proxyDef } from '../testutils';

const mocks = [mockDef({ comment: 'one' }), mockDef({ comment: 'two' })];
const proxies = [proxyDef()];

test.describe('view and ui settings tests', () => {
  test('should hide details in the compact mock list and keep it after reload and re-render', async ({ page }) => {
    const ui = await openUI(page, { mocks, proxies });

    await page.getByRole('button', { name: 'Compact list' }).first().click();

    await expect(page.locator('#payload_1')).toBeHidden();
    await expect(page.locator('#statuscode_0')).toBeHidden();
    await expect(page.locator('#urlpart_mock_0')).toBeVisible();
    await expect(page.locator('#active_mock_0')).toBeVisible();
    await expect(page.locator('#target_0')).toBeVisible();

    await page.locator('button[onclick="addMock()"]').click();
    await expect.poll(() => ui.mocks.posted.length).toBe(1);
    await expect(page.locator('#comment_mock_2')).toHaveValue('two');
    await expect(page.locator('#payload_0')).toBeHidden();

    await page.reload();
    await expect(page.locator('#comment_mock_0')).toBeVisible();
    await expect(page.locator('#payload_0')).toBeHidden();

    await page.getByRole('button', { name: 'Compact list' }).first().click();
    await expect(page.locator('#payload_0')).toBeVisible();
  });

  test('should hide details in the compact proxy list', async ({ page }) => {
    await openUI(page, { mocks, proxies });

    await page.getByRole('button', { name: 'Compact list' }).nth(1).click();

    await expect(page.locator('#target_0')).toBeHidden();
    await expect(page.locator('#verbose_0')).toBeHidden();
    await expect(page.locator('#urlpart_proxy_0')).toBeVisible();
    await expect(page.locator('#payload_0')).toBeVisible();

    await page.reload();
    await expect(page.locator('#urlpart_proxy_0')).toBeVisible();
    await expect(page.locator('#target_0')).toBeHidden();
  });

  test('should toggle show only mocks and remember it', async ({ page }) => {
    await openUI(page, { mocks, proxies });
    const button = page.getByRole('button', { name: 'Show only mocks' });

    await button.click();
    await expect(page.locator('.right')).toBeHidden();
    await expect(page.locator('#toggle_only_mocks_bullet')).toHaveClass(/action-btn-bullet-active/);

    await page.reload();
    await expect(page.locator('#comment_mock_0')).toBeVisible();
    await expect(page.locator('.right')).toBeHidden();
    await expect(page.locator('#toggle_only_mocks_bullet')).toHaveClass(/action-btn-bullet-active/);

    await button.click();
    await expect(page.locator('.right')).toBeVisible();
    await expect(page.locator('#toggle_only_mocks_bullet')).not.toHaveClass(/action-btn-bullet-active/);
  });

  test('should save dark mode off and load it from ui settings', async ({ page }) => {
    const ui = await openUI(page);
    await expect(page.locator('#darkModeStylesheet')).toHaveCount(1);

    await page.locator('#toggleDarkMode').click();

    await expect(page.locator('#darkModeStylesheet')).toHaveCount(0);
    await expect.poll(() => ui.uiSettingsPosted.length).toBe(1);
    expect(JSON.parse(ui.uiSettingsPosted[0])).toEqual({ darkMode: false, useHotkeys: true });
  });

  test('should start in light mode when ui settings say so', async ({ page }) => {
    await openUI(page, { uiSettings: { darkMode: false, useHotkeys: true } });

    await expect(page.locator('#darkModeStylesheet')).toHaveCount(0);
    await expect(page.locator('#toggleDarkMode_bullet')).not.toHaveClass(/toggle-btn-bullet-active/);
  });

  test('should run hot keys only while they are turned on', async ({ page }) => {
    const ui = await openUI(page, { mocks, proxies });
    const footer = page.locator('footer');

    await page.keyboard.press('Control+Space');
    await expect(footer).toHaveClass(/expanded/);
    await page.keyboard.press('Control+Space');
    await expect(footer).not.toHaveClass(/expanded/);

    await page.keyboard.press('Control+Alt+KeyC');
    await expect(page.locator('#payload_0')).toBeHidden();
    await expect(page.locator('#target_0')).toBeHidden();

    await page.keyboard.press('Control+Alt+KeyF');
    await expect(page.locator('#payloadFiles')).toBeVisible();
    await page.keyboard.press('Control+Alt+KeyF');
    await expect(page.locator('#payloadFiles')).toBeHidden();

    await page.keyboard.press('Control+Alt+KeyS');
    await expect(page.locator('.right')).toBeHidden();

    await page.locator('#toggleHotKeys').click();
    await expect.poll(() => ui.uiSettingsPosted.length).toBe(1);
    expect(JSON.parse(ui.uiSettingsPosted[0]).useHotkeys).toBe(false);
    await expect(page.locator('.hotkeys-info')).toBeHidden();
    // Space on the still focused button would click it and turn hot keys back on
    await page.locator('#toggleHotKeys').blur();

    await page.keyboard.press('Control+Space');
    await page.keyboard.press('Control+Alt+KeyS');
    await expect(footer).not.toHaveClass(/expanded/);
    await expect(page.locator('.right')).toBeHidden();
  });

  test('should keep hot keys off when ui settings say so', async ({ page }) => {
    await openUI(page, { uiSettings: { darkMode: true, useHotkeys: false } });

    await expect(page.locator('.hotkeys-info')).toBeHidden();
    await page.keyboard.press('Control+Space');
    await page.getByRole('button', { name: 'Fullscreen log' }).click();
    await expect(page.locator('footer')).toHaveClass(/expanded/);
  });
});
