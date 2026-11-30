import type { Page } from '@playwright/test';
import { test, expect, openUI, mockDef, proxyDef } from '../testutils';

const mocks = ['a', 'b', 'c', 'd'].map((name) => mockDef({ comment: name, urlpart: '/api/' + name, payload: { name } }));
const proxies = ['a', 'b', 'c'].map((name) => proxyDef({ comment: name, urlpart: '/api/' + name }));
const comments = (defs: { comment: string }[]) => defs.map((d) => d.comment);

// a click while a move is still in progress is ignored on purpose, so wait for it to finish
const moveDone = (page: Page, type: 'mock' | 'proxy') => expect.poll(() => page.evaluate(`moving.${type}`)).toBe(false);

test.describe('move tests', () => {
  for (const [button, expected] of [
    ['movemock_first_btn_2', ['c', 'a', 'b', 'd']],
    ['movemock_up_btn_2', ['a', 'c', 'b', 'd']],
    ['movemock_down_btn_1', ['a', 'c', 'b', 'd']],
    ['movemock_last_btn_1', ['a', 'c', 'd', 'b']],
  ] as const) {
    test(`should save the mock order after ${button}`, async ({ page }) => {
      const ui = await openUI(page, { mocks });

      await page.locator('#' + button).click();

      await expect.poll(() => ui.mocks.posted.length).toBe(1);
      expect(comments(ui.mocks.saved())).toEqual(expected);
      expect(ui.mocks.saved()[expected.indexOf('c')].payload).toEqual({ name: 'c' });
      await expect(page.locator('#comment_mock_0')).toHaveValue(expected[0]);
      await expect(page.locator('#comment_mock_3')).toHaveValue(expected[3]);
    });
  }

  test('should not save when moving the first mock up or the last mock down', async ({ page }) => {
    const ui = await openUI(page, { mocks });

    await page.locator('#movemock_up_btn_0').click();
    await moveDone(page, 'mock');
    await page.locator('#movemock_last_btn_3').click();
    await moveDone(page, 'mock');
    await page.locator('#movemock_down_btn_2').click();

    await expect.poll(() => ui.mocks.posted.length).toBe(1);
    expect(comments(ui.mocks.saved())).toEqual(['a', 'b', 'd', 'c']);
  });

  test('should not undo a move when the button is clicked twice quickly', async ({ page }) => {
    const ui = await openUI(page, { mocks });

    // Both clicks hit the same button before the first move is saved, like a real double click
    await page.locator('#movemock_up_btn_3').evaluate((button: HTMLElement) => {
      button.click();
      button.click();
    });

    await expect.poll(() => ui.mocks.posted.length).toBe(1);
    expect(comments(ui.mocks.saved())).toEqual(['a', 'b', 'd', 'c']);
    await expect(page.locator('#comment_mock_2')).toHaveValue('d');
  });

  test('should move proxies without touching the mocks', async ({ page }) => {
    const ui = await openUI(page, { mocks, proxies });

    await page.locator('#moveproxy_first_btn_2').click();
    await expect.poll(() => ui.proxies.posted.length).toBe(1);
    expect(comments(ui.proxies.saved())).toEqual(['c', 'a', 'b']);
    await moveDone(page, 'proxy');

    await page.locator('#moveproxy_down_btn_0').click();
    await expect.poll(() => ui.proxies.posted.length).toBe(2);
    expect(comments(ui.proxies.saved())).toEqual(['a', 'c', 'b']);
    await expect(page.locator('#comment_proxy_1')).toHaveValue('c');
    expect(ui.mocks.posted).toHaveLength(0);
  });
});
