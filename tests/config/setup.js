import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(cleanup);

// Fail-fast guard for unmocked outbound network requests in jsdom tests.
// Runs underneath MSW (which patches XHR/fetch on top in beforeAll), so any
// test using setupServer() handles its own requests normally while leaked
// external calls fail immediately in 0ms without DNS lookup or ENOTFOUND spam.
const NETWORK_GUARD_SYMBOL = Symbol.for('rehome.test.networkGuardInstalled');

function isExternalHttpUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0) return false;
  if (/^(blob:|data:|file:)/i.test(rawUrl)) return false;
  return /^https?:\/\//i.test(rawUrl) || rawUrl.startsWith('/') || rawUrl.startsWith('//');
}

if (!globalThis[NETWORK_GUARD_SYMBOL]) {
  globalThis[NETWORK_GUARD_SYMBOL] = true;

  if (typeof globalThis.XMLHttpRequest === 'function') {
    const XHRProto = globalThis.XMLHttpRequest.prototype;
    const origOpen = XHRProto.open;
    const origSend = XHRProto.send;

    XHRProto.open = function guardedOpen(method, url, ...rest) {
      this.__rehomeRequestUrl = typeof url === 'string' ? url : String(url ?? '');
      return origOpen.call(this, method, url, ...rest);
    };

    XHRProto.send = function guardedSend(body) {
      const targetUrl = this.__rehomeRequestUrl || '';
      if (isExternalHttpUrl(targetUrl)) {
        queueMicrotask(() => {
          const ErrorEventCtor = globalThis.ProgressEvent || globalThis.Event;
          this.dispatchEvent(new ErrorEventCtor('error'));
          this.dispatchEvent(new ErrorEventCtor('loadend'));
        });
        return;
      }
      return origSend.call(this, body);
    };
  }

  if (typeof globalThis.fetch === 'function') {
    const origFetch = globalThis.fetch;
    globalThis.fetch = function guardedFetch(input, init) {
      const url = typeof input === 'string'
        ? input
        : input && typeof input === 'object' && 'url' in input
          ? input.url
          : String(input ?? '');
      if (isExternalHttpUrl(url)) {
        return Promise.reject(
          new TypeError(`Blocked unmocked external fetch request in test: ${url}`),
        );
      }
      return origFetch.call(this, input, init);
    };
  }
}
