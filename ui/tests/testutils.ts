import { test as base, expect, Page, WebSocketRoute } from '@playwright/test';

// The static server serves the project root, so the UI lives at /ui/index.html
const INDEX_PATH = '/ui/index.html?mode=test';

export const PAYLOAD_PATH = '/home/testuser/projects/moxyarchive/payloads/';

export const mockDef = (overrides: object = {}) => ({
  active: true,
  comment: 'test123 mock',
  method: 'GET',
  urlpart: '/api/sometest',
  statuscode: 200,
  freezetimems: 0,
  payload: { test: 123 },
  payloadFromFile: '',
  ...overrides,
});

export const proxyDef = (overrides: object = {}) => ({
  active: true,
  comment: '',
  target: 'http://localhost:8080',
  urlpart: '/api/proxied',
  verbose: false,
  ...overrides,
});

export const defaultSettings = {
  port: 9097,
  version: '2.0.0',
  defaultRoute: 'http://localhost:8089',
  payloadFiles: ['example.json'],
  payloadPath: PAYLOAD_PATH,
  maxLogEntries: null,
  maxFreezeTimeMs: 295000,
};

export type DefsRoute = {
  posted: string[];
  saved: (n?: number) => any[];
  setDisk: (text: string) => void;
};

// Serves a def file like the backend: a POST replaces what later GETs return
export async function routeDefs(page: Page, type: 'mock' | 'proxy', initial: unknown[] | string, postStatus = 200): Promise<DefsRoute> {
  const state = { disk: typeof initial === 'string' ? initial : JSON.stringify(initial) };
  const posted: string[] = [];

  await page.route(`**/moxyadminui/${type}def`, async (route) => {
    if (route.request().method() === 'POST') {
      const body = route.request().postData() ?? '';
      posted.push(body);
      if (postStatus === 200) {
        state.disk = body;
      }
      await route.fulfill({ status: postStatus, body: postStatus === 200 ? '' : 'Forbidden' });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: state.disk });
  });

  return {
    posted,
    saved: (n = posted.length) => JSON.parse(posted[n - 1]),
    setDisk: (text) => { state.disk = text; },
  };
}

export async function routeSettings(page: Page, overrides: object = {}): Promise<void> {
  await page.route('**/moxyadminui/settings', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...defaultSettings, ...overrides }) });
  });
}

export async function routeUISettings(page: Page, initial: object = { darkMode: true, useHotkeys: true }): Promise<string[]> {
  const posted: string[] = [];
  await page.route('**/moxyadminui/uisettings', async (route) => {
    if (route.request().method() === 'POST') {
      posted.push(route.request().postData() ?? '');
      await route.fulfill({ status: 200, body: '' });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(initial) });
  });
  return posted;
}

type OpenOptions = {
  mocks?: unknown[] | string;
  proxies?: unknown[] | string;
  postStatus?: number;
  settings?: object;
  uiSettings?: object;
  ws?: boolean;
};

export type MoxyUI = {
  mocks: DefsRoute;
  proxies: DefsRoute;
  uiSettingsPosted: string[];
  connectWS: () => Promise<WebSocketRoute>;
};

export async function openUI(page: Page, opts: OpenOptions = {}): Promise<MoxyUI> {
  await page.route(/cdnjs\.cloudflare\.com/, (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));

  const mocks = await routeDefs(page, 'mock', opts.mocks ?? [mockDef()], opts.postStatus);
  const proxies = await routeDefs(page, 'proxy', opts.proxies ?? [], opts.postStatus);
  await routeSettings(page, opts.settings);
  const uiSettingsPosted = await routeUISettings(page, opts.uiSettings);

  let wsRoute: Promise<WebSocketRoute> | null = null;
  if (opts.ws) {
    let resolve: (ws: WebSocketRoute) => void;
    wsRoute = new Promise((r) => { resolve = r; });
    // the socket is only routed when the route exists before the page loads
    await page.routeWebSocket(/\/moxyws$/, (ws) => resolve(ws));
  }

  await page.goto(INDEX_PATH);
  await expect(page.locator('#cover')).toBeHidden();

  return {
    mocks,
    proxies,
    uiSettingsPosted,
    connectWS: async () => {
      if (!wsRoute) {
        throw new Error('openUI was called without ws: true');
      }
      await page.evaluate('wsSetup()');
      return wsRoute;
    },
  };
}

export async function editField(page: Page, selector: string, value: string): Promise<void> {
  await page.locator(selector).fill(value);
  await page.locator(selector).blur();
}

export const test = base.extend<{ mockedPage: Page }>({
  mockedPage: async ({ page }, use) => {
    await openUI(page);
    await use(page);
  },
});

export { expect };
