const DEFAULT_PROBE_TIMEOUT_MS = 1800;

function makeWebGpuPreviewUrl(href) {
  const current = new URL(href || 'https://localhost/');
  const target = new URL('./webgpu-test.html', current);
  target.search = current.search;
  target.hash = current.hash;
  target.searchParams.set('renderer', 'webgpu');
  target.searchParams.delete('webgpu-fallback');
  return target.href;
}

export async function detectWebGPU({
  gpu,
  secureContext = false,
  timeoutMs = DEFAULT_PROBE_TIMEOUT_MS
} = {}) {
  if (!secureContext) {
    return { available: false, reason: 'insecure-context' };
  }
  if (!gpu || typeof gpu.requestAdapter !== 'function') {
    return { available: false, reason: 'api-unavailable' };
  }

  let timeoutHandle = null;
  const probe = (async () => {
    // Match Three.js r187 WebGPUBackend: it requests featureLevel
    // 'compatibility', which permits older Direct3D 11 / OpenGL ES 3.1 stacks
    // where the browser exposes that mode. Try several power preferences
    // without accidentally probing a stricter core-only adapter first.
    const attempts = [
      { label: 'high-performance', options: { featureLevel: 'compatibility', powerPreference: 'high-performance' } },
      { label: 'low-power', options: { featureLevel: 'compatibility', powerPreference: 'low-power' } },
      { label: 'default', options: { featureLevel: 'compatibility' } }
    ];
    let lastError = null;
    for (const attempt of attempts) {
      let adapter = null;
      try {
        adapter = await gpu.requestAdapter(attempt.options);
      } catch (error) {
        lastError = error;
        continue;
      }
      if (!adapter) continue;
      if (typeof adapter.requestDevice !== 'function') {
        lastError = new Error('GPUAdapter.requestDevice is unavailable');
        continue;
      }

      let device = null;
      try {
        device = await adapter.requestDevice();
        if (!device) {
          lastError = new Error('GPUAdapter returned no device');
          continue;
        }
        // The renderer creates its own device after navigation. Release this
        // short-lived preflight device so we do not keep two devices alive.
        try { device.destroy?.(); } catch {}
        return { available: true, reason: 'device-ready', adapterPreference: attempt.label };
      } catch (error) {
        lastError = error;
      } finally {
        try { device?.destroy?.(); } catch {}
      }
    }

    return {
      available: false,
      reason: lastError ? 'device-request-failed' : 'adapter-unavailable',
      error: lastError ? String(lastError?.message || lastError) : undefined
    };
  })();

  const timeout = new Promise(resolve => {
    timeoutHandle = setTimeout(
      () => resolve({ available: false, reason: 'probe-timeout' }),
      Math.max(100, Number(timeoutMs) || DEFAULT_PROBE_TIMEOUT_MS)
    );
  });

  try {
    return await Promise.race([probe, timeout]);
  } finally {
    if (timeoutHandle !== null) clearTimeout(timeoutHandle);
  }
}

export async function chooseRenderer({
  gpu,
  secureContext = false,
  search = '',
  href = 'https://localhost/',
  timeoutMs = DEFAULT_PROBE_TIMEOUT_MS
} = {}) {
  const params = new URLSearchParams(search);
  const requested = String(params.get('renderer') || 'auto').toLowerCase();

  if (requested === 'webgl') {
    return { renderer: 'webgl', reason: 'user-forced-webgl', redirectUrl: null };
  }
  if (requested === 'webgpu') {
    return {
      renderer: 'webgpu',
      reason: 'user-forced-webgpu',
      redirectUrl: makeWebGpuPreviewUrl(href)
    };
  }

  const support = await detectWebGPU({ gpu, secureContext, timeoutMs });
  if (!support.available) {
    return {
      renderer: 'webgl',
      reason: support.reason,
      redirectUrl: null,
      webgpu: support
    };
  }

  return {
    renderer: 'webgpu',
    reason: 'webgpu-device-ready',
    redirectUrl: makeWebGpuPreviewUrl(href),
    webgpu: support
  };
}
