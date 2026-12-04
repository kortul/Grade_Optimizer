import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseRenderer, detectWebGPU } from '../renderer-selection.v1.js';

const href = 'https://kortul.github.io/Grade_Optimizer/index.html?client=demo#overview';

test('explicit WebGL selection never probes WebGPU', async () => {
  let calls = 0;
  const result = await chooseRenderer({
    gpu: { requestAdapter: async () => { calls++; return null; } },
    secureContext: true,
    search: '?renderer=webgl',
    href
  });
  assert.equal(result.renderer, 'webgl');
  assert.equal(result.reason, 'user-forced-webgl');
  assert.equal(result.redirectUrl, null);
  assert.equal(calls, 0);
});

test('insecure contexts and browsers without navigator.gpu use WebGL', async () => {
  assert.deepEqual(
    await detectWebGPU({ gpu: { requestAdapter() {} }, secureContext: false }),
    { available: false, reason: 'insecure-context' }
  );
  assert.deepEqual(
    await detectWebGPU({ gpu: null, secureContext: true }),
    { available: false, reason: 'api-unavailable' }
  );
});

test('missing adapters and rejected device requests fall back to WebGL', async () => {
  const noAdapter = await chooseRenderer({
    gpu: { requestAdapter: async () => null },
    secureContext: true,
    search: '',
    href
  });
  assert.equal(noAdapter.renderer, 'webgl');
  assert.equal(noAdapter.reason, 'adapter-unavailable');

  const deviceFailure = await chooseRenderer({
    gpu: { requestAdapter: async () => ({ requestDevice: async () => { throw new Error('blocked'); } }) },
    secureContext: true,
    search: '',
    href
  });
  assert.equal(deviceFailure.renderer, 'webgl');
  assert.equal(deviceFailure.reason, 'device-request-failed');
});

test('low-power adapter is tried when high-performance adapter is unavailable', async () => {
  const preferences = [];
  let destroyed = false;
  const result = await chooseRenderer({
    gpu: {
      requestAdapter: async options => {
        preferences.push([options.featureLevel, options.powerPreference]);
        if (options.powerPreference === 'high-performance') return null;
        return {
          requestDevice: async () => ({ destroy: () => { destroyed = true; } })
        };
      }
    },
    secureContext: true,
    search: '?client=demo',
    href
  });

  assert.equal(result.renderer, 'webgpu');
  assert.equal(result.reason, 'webgpu-device-ready');
  assert.deepEqual(preferences, [
    ['compatibility', 'high-performance'],
    ['compatibility', 'low-power']
  ]);
  assert.equal(destroyed, true);

  const destination = new URL(result.redirectUrl);
  assert.equal(destination.pathname, '/Grade_Optimizer/webgpu-test.html');
  assert.equal(destination.searchParams.get('renderer'), 'webgpu');
  assert.equal(destination.searchParams.get('client'), 'demo');
  assert.equal(destination.hash, '#overview');
});

test('compatibility-mode adapter can use low-power or default when high-performance is rejected', async () => {
  const calls = [];
  const result = await chooseRenderer({
    gpu: {
      requestAdapter: async options => {
        calls.push([options?.featureLevel, options?.powerPreference || 'default']);
        if (options?.powerPreference === 'high-performance') throw new Error('old driver');
        if (options?.powerPreference === 'low-power') return null;
        return { requestDevice: async () => ({ destroy() {} }) };
      }
    },
    secureContext: true,
    search: '',
    href
  });
  assert.equal(result.renderer, 'webgpu');
  assert.deepEqual(calls, [
    ['compatibility', 'high-performance'],
    ['compatibility', 'low-power'],
    ['compatibility', 'default']
  ]);
});

test('a hanging GPU probe times out and selects WebGL', async () => {
  const result = await chooseRenderer({
    gpu: { requestAdapter: () => new Promise(() => {}) },
    secureContext: true,
    search: '',
    href,
    timeoutMs: 100
  });
  assert.equal(result.renderer, 'webgl');
  assert.equal(result.reason, 'probe-timeout');
});

test('explicit WebGPU selection routes to the preview without a capability probe', async () => {
  let calls = 0;
  const result = await chooseRenderer({
    gpu: { requestAdapter: async () => { calls++; return null; } },
    secureContext: false,
    search: '?renderer=webgpu&client=demo',
    href
  });
  assert.equal(result.renderer, 'webgpu');
  assert.equal(result.reason, 'user-forced-webgpu');
  assert.equal(calls, 0);
  assert.equal(new URL(result.redirectUrl).searchParams.get('client'), 'demo');
});

console.log('Renderer selection and WebGPU fallback tests passed.');

// Keep this test module in CI when renderer selection changes.
