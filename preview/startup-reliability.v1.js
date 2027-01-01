// Observe the actual r187 backend attempt. A separate adapter/device probe could
// select a different GPU, allocate extra resources or mask the original failure.
export function observeNativeInit(renderer, report) {
  const backend = renderer.backend;
  if (!backend?.isWebGPUBackend || typeof backend.init !== 'function') return;
  const init = backend.init;
  const own = Object.hasOwn(backend, 'init');
  backend.init = async function (...args) {
    // Restore before awaiting, including when renderer.init() times out.
    if (own) backend.init = init;
    else delete backend.init;
    try {
      return await init.apply(this, args);
    } catch (error) {
      report.nativeError = String(error?.message || error);
      throw error; // Preserve Three's own initialization and fallback behavior.
    }
  };
}

export function gpuFailure(report, error) {
  if (report.forceWebGL) return ['webgl2-init', 'Не удалось запустить WebGL2. Проверьте аппаратное ускорение браузера.'];
  const detail = report.nativeError || String(error?.message || error);
  if (!report.secure) return ['insecure-context', 'Откройте страницу по HTTPS.'];
  if (!report.api) return ['api-unavailable', 'WebGPU недоступен. Проверьте версию браузера и аппаратное ускорение.'];
  if (/unable to create WebGPU adapter/i.test(detail))
    return ['adapter-unavailable', 'Браузер не нашёл адаптер WebGPU. Проверьте аппаратное ускорение, драйвер и ограничения удалённого сеанса.'];
  if (/requestDevice|create (?:a )?(?:GPU )?device/i.test(detail))
    return ['device-request', 'Не удалось создать устройство WebGPU. Закройте другие 3D-приложения и проверьте драйвер.'];
  if (error?.name === 'TimeoutError')
    return ['init-timeout', 'Инициализация WebGPU не завершилась. Перезагрузите страницу.'];
  if (report.nativeError) return ['native-init', 'Ошибка инициализации WebGPU. Проверьте драйвер и консоль браузера.'];
  if (report.backend === 'webgl2') return ['fallback-rejected', 'Браузер выбрал WebGL2. Для запуска требуется WebGPU.'];
  return ['renderer-init', 'Не удалось запустить рендерер WebGPU. Проверьте консоль браузера.'];
}

// Racing the entire loadSlopeList() used to leave a late UI mutation behind.
// Bound only the bootstrap read, including body decoding, and cancel stale I/O.
export async function initialSlopeNames(withTimeout, attempts, read = fetch) {
  for (let i = 0; i < 2; i++) {
    const controller = new AbortController();
    const started = performance.now();
    const attempt = {};
    attempts.push(attempt);
    try {
      const request = async () => {
        const response = await read('./assets/slopes.json', {
          cache: i ? 'reload' : 'no-cache', signal: controller.signal
        });
        attempt.status = response.status;
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const names = await response.json();
        if (!Array.isArray(names) || !names.length || !names.every(n => typeof n === 'string' && n.trim()))
          throw new Error('Некорректный список склонов');
        return names;
      };
      return await withTimeout(request(), 6000, 'Список склонов не загрузился');
    } catch (error) {
      controller.abort();
      attempt.error = String(error?.message || error);
      if (attempt.status >= 400 && attempt.status < 500 && ![408,429].includes(attempt.status)) break;
    } finally {
      attempt.ms = Math.round(performance.now() - started);
    }
  }
  // A1 only seeds the published Original Terrain. Never synthesize a queue
  // or boundaries here. The workspace rebuilds the list from its sidecars.
  console.warn('[Grade Optimizer] assets/slopes.json недоступен, начальный склон A1', attempts);
  return null;
}
