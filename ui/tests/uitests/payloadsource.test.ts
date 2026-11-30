import { test, expect, openUI } from '../testutils';

const mock = (extra: object) => ({
  active: true, freezetimems: 0, method: 'GET', payload: null,
  payloadFromFile: '/tmp/a.json', statuscode: 200, urlpart: '/api/a', ...extra,
});

test.describe('payload source tests', () => {
  test('should show and switch which payload a mock uses', async ({ page }) => {
    const ui = await openUI(page, { mocks: [mock({ usePayloadFromFile: false })] });

    await expect(page.locator('#payloadsource_payload_0')).toBeChecked();
    await expect(page.locator('#payloadfromfileobj_0')).toHaveClass(/payload-unused/);

    await page.locator('#payloadsource_file_0').check();

    await expect(page.locator('#payloadobj_0')).toHaveClass(/payload-unused/);
    await expect(page.locator('#payloadfromfileobj_0')).not.toHaveClass(/payload-unused/);
    await expect.poll(() => ui.mocks.posted.length).toBe(1);
    expect(ui.mocks.saved()[0].usePayloadFromFile).toBe(true);
    expect(ui.mocks.saved()[0].payload).toBeNull();
  });

  test('should pin a mock without the toggle to the source it was shown with', async ({ page }) => {
    const ui = await openUI(page, { mocks: [mock({})] });

    await expect(page.locator('#payloadsource_file_0')).toBeChecked();

    await page.locator('#payload_0').fill('{"a":1}');
    await page.locator('#payload_0').blur();

    await expect.poll(() => ui.mocks.posted.length).toBe(1);
    expect(ui.mocks.saved()[0].usePayloadFromFile).toBe(true);
    expect(ui.mocks.saved()[0].payload).toEqual({ a: 1 });
  });

  test('should default new mocks to payload', async ({ page }) => {
    const ui = await openUI(page, { mocks: [] });

    await page.locator('button[onclick="addMock()"]').click();

    await expect.poll(() => ui.mocks.posted.length).toBe(1);
    expect(ui.mocks.saved()[0].usePayloadFromFile).toBe(false);
    await expect(page.locator('#payloadsource_payload_0')).toBeChecked();
  });
});
