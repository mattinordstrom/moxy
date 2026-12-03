import type { Page } from '@playwright/test';
import { test, expect, openUI, mockDef, editField, PAYLOAD_PATH } from '../testutils';

const routeFiles = async (page: Page, files: Record<string, string>, postStatus = 200) => {
  const requested: string[] = [];
  const posted: string[] = [];
  await page.route(/\/moxyadminui\/editpayloadfile/, async (route) => {
    if (route.request().method() === 'POST') {
      posted.push(route.request().postData() ?? '');
      await route.fulfill({ status: postStatus, body: postStatus === 200 ? '' : 'disk full' });
      return;
    }
    const name = new URL(route.request().url()).searchParams.get('file') ?? '';
    requested.push(name);
    await route.fulfill({ status: 200, contentType: 'application/json', body: files[name] ?? '' });
  });
  return { requested, posted };
};

const fileMock = (file: string) => mockDef({ payload: null, payloadFromFile: PAYLOAD_PATH + file, usePayloadFromFile: true });

test.describe('payload files tests', () => {
  test('should list the archive path and files and toggle the modal', async ({ page }) => {
    await openUI(page, { settings: { payloadFiles: ['a.json', 'b.json'] } });
    const button = page.getByRole('button', { name: 'Payload files' });

    await button.click();

    await expect(page.locator('#payloadFiles')).toBeVisible();
    await expect(page.locator('#payloadFilesPath')).toHaveText(PAYLOAD_PATH);
    await expect(page.locator('#payloadFilesContent')).toContainText('a.json');
    await expect(page.getByRole('button', { name: 'Edit file' })).toHaveCount(2);
    await expect(page.locator('#payload_files_btn_bullet')).toHaveClass(/action-btn-bullet-active/);

    await button.click();
    await expect(page.locator('#payloadFiles')).toBeHidden();
    await expect(page.locator('#payload_files_btn_bullet')).not.toHaveClass(/action-btn-bullet-active/);

    await button.click();
    await page.locator('#close-list-payloadfiles').click();
    await expect(page.locator('#payloadFiles')).toBeHidden();
    await expect(page.locator('#payload_files_btn_bullet')).not.toHaveClass(/action-btn-bullet-active/);
  });

  test('should open the file of a mock from its pen button', async ({ page }) => {
    await openUI(page, { mocks: [fileMock('example.json')] });
    const files = await routeFiles(page, { 'example.json': '{"from":"file"}' });

    await page.locator('#mock_file_edit_0').click();

    await expect(page.locator('#payloadFiles')).toBeVisible();
    await expect(page.locator('#editfiletitle')).toHaveText('example.json');
    await expect(page.locator('#payloadedit')).toBeEnabled();
    await expect(page.locator('#payloadedit')).toHaveValue('{\n  "from": "file"\n}');
    expect(files.requested).toEqual(['example.json']);
  });

  test('should not open a file that is not in the archive', async ({ page }) => {
    await openUI(page, { mocks: [fileMock('missing.json')] });
    const files = await routeFiles(page, {});

    await page.locator('#mock_file_edit_0').click();

    await expect(page.locator('#payloadFiles')).toBeVisible();
    await expect(page.locator('#editfiletitle')).toHaveText('---');
    await expect(page.locator('#payloadedit')).toBeDisabled();
    expect(files.requested).toEqual([]);
  });

  test('should save an edited file with its full path', async ({ page }) => {
    await openUI(page);
    const files = await routeFiles(page, { 'example.json': '{"a":1}' });

    await page.getByRole('button', { name: 'Payload files' }).click();
    await page.getByRole('button', { name: 'Edit file' }).click();
    await expect(page.locator('#payloadedit')).toBeEnabled();
    await editField(page, '#payloadedit', '{"a": [1, 2], "b": "x"}');

    await expect.poll(() => files.posted.length).toBe(1);
    expect(JSON.parse(files.posted[0])).toEqual({ file: PAYLOAD_PATH + 'example.json', payload: { a: [1, 2], b: 'x' } });
  });

  test('should not save a file with invalid JSON', async ({ page }) => {
    await openUI(page);
    const files = await routeFiles(page, { 'example.json': '{"a":1}' });

    await page.getByRole('button', { name: 'Payload files' }).click();
    await page.getByRole('button', { name: 'Edit file' }).click();
    await expect(page.locator('#payloadedit')).toBeEnabled();
    await editField(page, '#payloadedit', '{"a": ');

    await expect(page.locator('#footer-log')).toContainText('Not saved, example.json is not valid JSON');
    expect(files.posted).toHaveLength(0);
  });

  test('should report a failed file save', async ({ page }) => {
    await openUI(page);
    await routeFiles(page, { 'example.json': '{"a":1}' }, 500);

    await page.getByRole('button', { name: 'Payload files' }).click();
    await page.getByRole('button', { name: 'Edit file' }).click();
    await expect(page.locator('#payloadedit')).toBeEnabled();
    await editField(page, '#payloadedit', '{"a": 2}');

    await expect(page.locator('#footer-log')).toContainText('Saving example.json failed (500): disk full');
  });

  test('should open a file whose name needs URL encoding', async ({ page }) => {
    await openUI(page, { settings: { payloadFiles: ['a+b&c.json'] } });
    const files = await routeFiles(page, { 'a+b&c.json': '{"a":1}' });

    await page.getByRole('button', { name: 'Payload files' }).click();
    await page.getByRole('button', { name: 'Edit file' }).click();

    await expect(page.locator('#payloadedit')).toHaveValue('{\n  "a": 1\n}');
    expect(files.requested).toEqual(['a+b&c.json']);
  });

  test('should open a file added to the archive after the page loaded', async ({ page }) => {
    const ui = await openUI(page, { mocks: [fileMock('new.json')] });
    await routeFiles(page, { 'new.json': '{"a":1}' });
    await page.route('**/moxyadminui/settings', (route) => route.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify({ payloadFiles: ['example.json', 'new.json'], payloadPath: PAYLOAD_PATH }),
    }));

    await page.locator('#mock_file_edit_0').click();

    await expect(page.locator('#editfiletitle')).toHaveText('new.json');
    expect(ui.mocks.posted).toHaveLength(0);
  });

  test('should work when the payload archive is empty', async ({ page }) => {
    // Older moxy versions send null for an empty archive
    const ui = await openUI(page, { settings: { payloadFiles: null } });

    await editField(page, '#freezetimems_0', '600000');
    await expect.poll(() => ui.mocks.posted.length).toBe(1);
    expect(ui.mocks.saved()[0].freezetimems).toBe(295000);

    await page.getByRole('button', { name: 'Payload files' }).click();
    await expect(page.locator('#payloadFiles')).toBeVisible();
  });
  test('should set a mock to use a file from the archive with Use this', async ({ page }) => {
    const ui = await openUI(page, {
      mocks: [mockDef({ payload: { inline: true }, payloadFromFile: '', usePayloadFromFile: false })],
      settings: { payloadFiles: ['a.json', 'b.json'] },
    });
    const files = await routeFiles(page, { 'b.json': '{"b":1}' });

    await page.locator('#mock_file_edit_0').click();
    await expect(page.getByRole('button', { name: 'Use this' })).toHaveCount(2);

    await page.getByRole('button', { name: 'Use this' }).nth(1).click();

    await expect.poll(() => ui.mocks.posted.length).toBe(1);
    const saved = ui.mocks.saved()[0];
    expect(saved.payloadFromFile).toBe(PAYLOAD_PATH + 'b.json');
    expect(saved.usePayloadFromFile).toBe(true);
    expect(saved.payload).toEqual({ inline: true });

    await expect(page.locator('#payloadFromFile_0')).toHaveValue(PAYLOAD_PATH + 'b.json');
    await expect(page.locator('#payloadsource_file_0')).toBeChecked();
    await expect(page.locator('#editfiletitle')).toHaveText('b.json');
    expect(files.requested).toEqual(['b.json']);
  });

  test('should not offer Use this when opened from the header', async ({ page }) => {
    await openUI(page, { settings: { payloadFiles: ['a.json'] } });

    await page.getByRole('button', { name: 'Payload files' }).click();

    await expect(page.getByRole('button', { name: 'Edit file' })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Use this' })).toHaveCount(0);
  });

  test('should forget the mock once the modal is closed', async ({ page }) => {
    await openUI(page, { mocks: [fileMock('a.json')], settings: { payloadFiles: ['a.json'] } });
    await routeFiles(page, { 'a.json': '{}' });

    await page.locator('#mock_file_edit_0').click();
    await expect(page.getByRole('button', { name: 'Use this' })).toHaveCount(1);
    await page.locator('#close-list-payloadfiles').click();

    await page.getByRole('button', { name: 'Payload files' }).click();

    await expect(page.getByRole('button', { name: 'Edit file' })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Use this' })).toHaveCount(0);
  });
});
