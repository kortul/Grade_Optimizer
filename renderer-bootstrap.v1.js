import { chooseRenderer } from './renderer-selection.v1.js?v=1';

function supportsWebGL2() {
  const canvas = document.createElement('canvas');
  let context = null;
  try {
    context = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      preserveDrawingBuffer: false
    });
  } catch {}
  if (!context) return false;
  try { context.getExtension('WEBGL_lose_context')?.loseContext(); } catch {}
  return true;
}

function showGraphicsUnavailable() {
  const panel = document.createElement('main');
  panel.setAttribute('role', 'alert');
  panel.style.cssText = [
    'position:fixed', 'inset:0', 'display:grid', 'place-content:center',
    'gap:12px', 'padding:32px', 'background:#141418', 'color:#eee',
    'font:16px/1.55 system-ui,sans-serif', 'text-align:center'
  ].join(';');

  const title = document.createElement('h1');
  title.textContent = 'Не удалось запустить 3D-графику';
  title.style.cssText = 'margin:0;font-size:22px';
  const detail = document.createElement('p');
  detail.textContent = 'Этот компьютер или браузер не предоставляет WebGPU и WebGL 2. Обновите Chrome или Edge, включите аппаратное ускорение в настройках браузера и попробуйте снова.';
  detail.style.cssText = 'max-width:560px;margin:0;color:#b9c3cf';
  panel.append(title, detail);
  document.body.replaceChildren(panel);
}

const selection = await chooseRenderer({
  gpu: typeof navigator !== 'undefined' ? navigator.gpu : null,
  secureContext: window.isSecureContext === true,
  search: window.location.search,
  href: window.location.href
});

window.__GRADE_OPTIMIZER_RENDERER_SELECTION__ = {
  renderer: selection.renderer,
  reason: selection.reason,
  webgpu: selection.webgpu || null
};

if (selection.redirectUrl) {
  window.location.replace(selection.redirectUrl);
} else {
  // A WebGPU startup failure returns here with these one-use query flags.
  // Remove them after selecting WebGL so the next normal visit can try WebGPU
  // again instead of permanently pinning this browser to the fallback.
  const currentUrl = new URL(window.location.href);
  if (currentUrl.searchParams.has('webgpu-fallback')) {
    currentUrl.searchParams.delete('webgpu-fallback');
    if (currentUrl.searchParams.get('renderer') === 'webgl') {
      currentUrl.searchParams.delete('renderer');
    }
    window.history.replaceState(null, '', currentUrl.pathname + currentUrl.search + currentUrl.hash);
  }

  if (!supportsWebGL2()) {
    showGraphicsUnavailable();
  } else {
    document.documentElement.dataset.gradeOptimizerRenderer = 'webgl';
    console.info('[Grade Optimizer] Renderer: WebGL compatibility mode (' + selection.reason + ')');
    await import('./app.v295.js?v=332');
  }
}
