import assert from "node:assert/strict";
import { afterEach, test, vi } from "vite-plus/test";

const saved = {};
const names = ["document", "window", "navigator", "location"];

function install(readyState) {
  for (const name of names) saved[name] = Object.getOwnPropertyDescriptor(globalThis, name);
  const registrations = [];
  const listeners = [];
  const win = {
    isSecureContext: true,
    addEventListener: (type, listener) => listeners.push([type, listener]),
  };
  Object.defineProperties(globalThis, {
    document: { value: { readyState }, configurable: true },
    window: { value: win, configurable: true },
    location: { value: { pathname: "/timeline/lum/" }, configurable: true },
    navigator: {
      value: {
        serviceWorker: {
          register: (...args) => {
            registrations.push(args);
            return Promise.resolve({});
          },
        },
      },
      configurable: true,
    },
  });
  return { registrations, listeners };
}

afterEach(() => {
  for (const name of names) {
    if (saved[name]) Object.defineProperty(globalThis, name, saved[name]);
    else delete globalThis[name];
  }
});

test("registers immediately when the module is evaluated after the load event", async () => {
  const { registrations, listeners } = install("complete");
  await import("../site/pwa.ts?after-load");
  assert.equal(registrations.length, 1);
  assert.equal(registrations[0][0], "./sw.js");
  assert.deepEqual(listeners, []);
});

test("waits for the load event while the document is still loading", async () => {
  const { registrations, listeners } = install("loading");
  await import("../site/pwa.ts?while-loading");
  assert.equal(registrations.length, 0);
  assert.equal(listeners.length, 1);
  assert.equal(listeners[0][0], "load");
  listeners[0][1]();
  assert.equal(registrations.length, 1);
});

test("development does not try to install the build-only service worker", async () => {
  const { registrations } = install("complete");
  vi.stubEnv("MODE", "development");
  try {
    await import("../site/pwa.ts?development");
    assert.deepEqual(registrations, []);
  } finally {
    vi.unstubAllEnvs();
  }
});
