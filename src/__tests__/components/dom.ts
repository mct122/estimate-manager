/**
 * Minimal browser globals for React component tests (jsdom), plus a test
 * router so components that call useRouter() can render outside Next.js.
 * Import this module first in every component test file.
 */
import { JSDOM } from 'jsdom';
import * as React from 'react';

// tsx compiles JSX with the classic runtime (tsconfig keeps "preserve" for Next.js).
(globalThis as Record<string, unknown>).React = React;

const dom = new JSDOM('<!doctype html><html lang="en"><head></head><body></body></html>', {
  url: 'http://localhost/',
  pretendToBeVisual: true,
});
const win = dom.window as unknown as Record<string, unknown>;

for (const key of Object.getOwnPropertyNames(win)) {
  if (key in globalThis) continue;
  Object.defineProperty(globalThis, key, { configurable: true, get: () => win[key] });
}
for (const key of ['document', 'navigator', 'localStorage', 'sessionStorage', 'HTMLElement', 'Node', 'Event', 'KeyboardEvent', 'MouseEvent', 'getComputedStyle']) {
  Object.defineProperty(globalThis, key, { configurable: true, get: () => win[key] });
}
Object.defineProperty(globalThis, 'window', { configurable: true, get: () => win });
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

export const pushed: string[] = [];
export const testRouter = {
  push: (href: string) => { pushed.push(href); },
  replace: (href: string) => { pushed.push(href); },
  refresh: () => {},
  back: () => {},
  forward: () => {},
  prefetch: () => Promise.resolve(),
};

export type FetchCall = { url: string; init?: RequestInit };

/** Replace fetch with a scripted fake; returns the recorded calls. */
export function fakeFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>): FetchCall[] {
  const calls: FetchCall[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;
  return calls;
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
