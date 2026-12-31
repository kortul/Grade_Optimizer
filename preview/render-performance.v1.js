export function resolveRendererPixelRatio(devicePixelRatio, { performanceProfileActive = false, maxPixelRatio = 2, performancePixelRatio = 0.9 } = {}) {
  const requested = Number(devicePixelRatio);
  const safeDpr = Number.isFinite(requested) && requested > 0 ? requested : 1;
  const maximum = Number.isFinite(Number(maxPixelRatio)) && Number(maxPixelRatio) > 0 ? Number(maxPixelRatio) : 2;
  const profileMaximum = Number.isFinite(Number(performancePixelRatio)) && Number(performancePixelRatio) > 0 ? Number(performancePixelRatio) : 0.9;
  return Math.min(safeDpr, maximum, performanceProfileActive ? profileMaximum : maximum);
}

export function calculateRollingFps(frameIntervalsMs) {
  if (!Array.isArray(frameIntervalsMs) || frameIntervalsMs.length < 5) return 0;
  let total = 0;
  let count = 0;
  for (const interval of frameIntervalsMs) {
    const value = Number(interval);
    if (!Number.isFinite(value) || value <= 0 || value >= 1000) continue;
    total += value;
    count++;
  }
  return count < 5 ? 0 : 1000 / (total / count);
}

/**
 * Resolve a renderer pixel ratio that never creates a drawing buffer larger
 * than the supplied output dimensions. Default output is capped at 1920x1080.
 */
export function resolveMaxResolutionPixelRatio(
  devicePixelRatio,
  width,
  height,
  { maxWidth = 1920, maxHeight = 1080, performanceProfileActive = false, performancePixelRatio = 0.9 } = {}
) {
  const safeWidth = Number.isFinite(Number(width)) && Number(width) > 0 ? Number(width) : 1;
  const safeHeight = Number.isFinite(Number(height)) && Number(height) > 0 ? Number(height) : 1;
  const safeMaxWidth = Number.isFinite(Number(maxWidth)) && Number(maxWidth) > 0 ? Number(maxWidth) : 1920;
  const safeMaxHeight = Number.isFinite(Number(maxHeight)) && Number(maxHeight) > 0 ? Number(maxHeight) : 1080;
  const outputCap = Math.min(2, safeMaxWidth / safeWidth, safeMaxHeight / safeHeight);
  return resolveRendererPixelRatio(devicePixelRatio, {
    maxPixelRatio: outputCap,
    performanceProfileActive,
    performancePixelRatio
  });
}


/**
 * Read the WebGPU renderer's current-frame draw metrics without mistaking
 * render.calls (a lifetime invocation counter) for per-frame draw calls.
 */
export function resolveRendererFrameStats(renderInfo = {}) {
  const drawCalls = Number(renderInfo?.drawCalls);
  const frameCalls = Number(renderInfo?.frameCalls);
  const totalCalls = Number(renderInfo?.calls);
  return {
    drawCalls: Number.isFinite(drawCalls) && drawCalls >= 0 ? drawCalls : 0,
    renderCallsThisFrame: Number.isFinite(frameCalls) && frameCalls >= 0 ? frameCalls : 0,
    renderCallsTotal: Number.isFinite(totalCalls) && totalCalls >= 0 ? totalCalls : 0
  };
}
