import { test, expect, openUI, mockDef, editField } from '../testutils';

const two = [mockDef({ comment: 'first' }), mockDef({ comment: 'second', urlpart: '/api/second', payload: { b: 2 } })];

test.describe('mock editing tests', () => {
  test('should add a new mock on top and keep the others', async ({ page }) => {
    const ui = await openUI(page, { mocks: two });

    await page.locator('button[onclick="addMock()"]').click();

    await expect.poll(() => ui.mocks.posted.length).toBe(1);
    const saved = ui.mocks.saved();
    expect(saved.map((m) => m.comment)).toEqual([undefined, 'first', 'second']);
    expect(saved[0]).toMatchObject({ active: true, method: 'GET', statuscode: 200, payload: { response: 'abc123' } });
    expect(saved[2].payload).toEqual({ b: 2 });
    await expect(page.locator('#urlpart_mock_0')).toHaveValue('/api/whatever/someendpoint');
    await expect(page.locator('#comment_mock_2')).toHaveValue('second');
  });

  test('should remove the clicked mock and save the rest', async ({ page }) => {
    const ui = await openUI(page, { mocks: two });

    await page.locator('#mock-content-container #x_btn_0').click();

    await expect.poll(() => ui.mocks.posted.length).toBe(1);
    expect(ui.mocks.saved().map((m) => m.comment)).toEqual(['second']);
    await expect(page.locator('#comment_mock_0')).toHaveValue('second');
    await expect(page.locator('#comment_mock_1')).toHaveCount(0);
  });

  for (const [field, selector, value, expected] of [
    ['comment', '#comment_mock_1', 'renamed', 'renamed'],
    ['urlpart', '#urlpart_mock_1', '/api/.*/regex', '/api/.*/regex'],
    ['statuscode', '#statuscode_1', '404', 404],
    ['freezetimems', '#freezetimems_1', '1500', 1500],
  ] as const) {
    test(`should save an edited ${field} on the right mock only`, async ({ page }) => {
      const ui = await openUI(page, { mocks: two });

      await editField(page, selector, value);

      await expect.poll(() => ui.mocks.posted.length).toBe(1);
      const saved = ui.mocks.saved();
      expect(saved[1][field]).toEqual(expected);
      expect(saved[0]).toEqual(two[0]);
    });
  }

  test('should save the method and active toggle', async ({ page }) => {
    const ui = await openUI(page, { mocks: two });

    await page.locator('#method_1').selectOption('DELETE');
    await expect.poll(() => ui.mocks.posted.length).toBe(1);
    expect(ui.mocks.saved()[1].method).toBe('DELETE');

    await page.locator('#active_mock_0').click();
    await expect.poll(() => ui.mocks.posted.length).toBe(2);
    expect(ui.mocks.saved()[0].active).toBe(false);
    expect(ui.mocks.saved()[1].method).toBe('DELETE');
  });

  for (const [input, shown, saved] of [
    ['0', '200', 200],
    ['', '200', 200],
    ['-404', '404', 404],
  ] as const) {
    test(`should normalize statuscode "${input}" to ${saved}`, async ({ page }) => {
      const ui = await openUI(page);

      await editField(page, '#statuscode_0', input);

      await expect.poll(() => ui.mocks.posted.length).toBe(1);
      expect(ui.mocks.saved()[0].statuscode).toBe(saved);
      await expect(page.locator('#statuscode_0')).toHaveValue(shown);
    });
  }

  test('should make a negative freezetimems positive', async ({ page }) => {
    const ui = await openUI(page);

    await editField(page, '#freezetimems_0', '-250');

    await expect.poll(() => ui.mocks.posted.length).toBe(1);
    expect(ui.mocks.saved()[0].freezetimems).toBe(250);
  });

  test('should save an edited payload as JSON, not as a string', async ({ page }) => {
    const ui = await openUI(page, { mocks: two });

    await editField(page, '#payload_1', '{\n  "list": [1, 2.50, {"x": null}],\n  "s": "a  b"\n}');

    await expect.poll(() => ui.mocks.posted.length).toBe(1);
    expect(ui.mocks.posted[0]).toContain('"payload":{"list":[1,2.50,{"x":null}],"s":"a  b"}');
    expect(ui.mocks.saved()[0].payload).toEqual({ test: 123 });
  });

  for (const [input, expected] of [
    ['42', 42],
    ['null', null],
    ['false', false],
    ['plain text', 'plain text'],
  ] as const) {
    test(`should save a "${input}" payload as ${JSON.stringify(expected)}`, async ({ page }) => {
      const ui = await openUI(page);

      await editField(page, '#payload_0', input);

      await expect.poll(() => ui.mocks.posted.length).toBe(1);
      expect(ui.mocks.saved()[0].payload).toEqual(expected);
    });
  }

  test('should keep an invalid JSON payload as text and report it', async ({ page }) => {
    const ui = await openUI(page);

    await editField(page, '#payload_0', '{"a": 1,');

    await expect(page.locator('#footer-log')).toContainText('Could not parse json');
    await expect.poll(() => ui.mocks.posted.length).toBe(1);
    expect(ui.mocks.saved()[0].payload).toBe('{"a": 1,');
    await expect(page.locator('#payload_0')).toHaveValue('{"a": 1,');
  });

  test('should refuse a payloadFromFile path starting with ~', async ({ page }) => {
    const ui = await openUI(page);
    const dialogs: string[] = [];
    page.on('dialog', (dialog) => {
      dialogs.push(dialog.message());
      dialog.accept();
    });

    await editField(page, '#payloadFromFile_0', '~/payloads/a.json');
    await expect.poll(() => dialogs).toEqual(['Absolute path cannot start with ~']);

    await editField(page, '#payloadFromFile_0', '/home/me/payloads/a.json');
    await expect.poll(() => ui.mocks.posted.length).toBe(1);
    expect(ui.mocks.saved()[0].payloadFromFile).toBe('/home/me/payloads/a.json');
    expect(ui.mocks.posted.join()).not.toContain('~/');
  });
  for (const source of ['1.10', '12345678901234567890', '-2.5e10']) {
    test(`should save a typed ${source} payload exactly as typed`, async ({ page }) => {
      const ui = await openUI(page);

      await editField(page, '#payload_0', ` ${source}\n`);

      await expect.poll(() => ui.mocks.posted.length).toBe(1);
      expect(ui.mocks.posted[0]).toContain(`"payload":${source}}`);
    });
  }

  test('should keep a numeric payload from disk unchanged when another field is saved', async ({ page }) => {
    const disk = '[{"active":true,"comment":"n","method":"GET","urlpart":"/api/n","statuscode":200,"freezetimems":0,"payload":12345678901234567890.10,"payloadFromFile":""}]';
    const ui = await openUI(page, { mocks: disk });
    await expect(page.locator('#payload_0')).toHaveValue('12345678901234567890.10');

    await editField(page, '#comment_mock_0', 'changed');

    await expect.poll(() => ui.mocks.posted.length).toBe(1);
    expect(ui.mocks.posted[0]).toContain('"payload":12345678901234567890.10}');
    expect(ui.mocks.posted[0]).not.toContain('payloadIsNumber');
  });

  test('should save text that only looks numeric as a string', async ({ page }) => {
    const ui = await openUI(page);

    await editField(page, '#payload_0', '0x1F');

    await expect.poll(() => ui.mocks.posted.length).toBe(1);
    expect(ui.mocks.saved()[0].payload).toBe('0x1F');
  });

  test('should show a method outside the list instead of GET and keep it', async ({ page }) => {
    const ui = await openUI(page, { mocks: [mockDef({ method: 'HEAD' })] });

    await expect(page.locator('#method_0')).toHaveValue('HEAD');

    await editField(page, '#comment_mock_0', 'changed');
    await expect.poll(() => ui.mocks.posted.length).toBe(1);
    expect(ui.mocks.saved()[0].method).toBe('HEAD');

    await page.locator('#method_0').selectOption('GET');
    await expect.poll(() => ui.mocks.posted.length).toBe(2);
    expect(ui.mocks.saved()[0].method).toBe('GET');
  });

  test('should render every element id once with both mocks and proxies', async ({ page }) => {
    await openUI(page, { mocks: two, proxies: [{ active: true, urlpart: '/api', target: 'http://localhost:8080', verbose: false }] });
    await expect(page.locator('#comment_proxy_0')).toBeVisible();

    const duplicates = await page.evaluate(() => {
      const ids = [...document.querySelectorAll('[id]')].map((el) => el.id);
      return ids.filter((id, i) => ids.indexOf(id) !== i);
    });

    expect(duplicates).toEqual([]);
  });
});
