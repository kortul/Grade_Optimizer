import {
  normalizeStageOneHeightForEarthwork,
  resolveOptimizerGroundHeight,
  sampleStageOneLookupHeight,
} from './optimizer-existing-fill-mask.v1.js';
import { findSlopeOptimizationCenterlineForQueue as resolve } from './skier-route-queue.v3.js?v=1';

export function findSlopeOptimizationCenterlineForQueue(record, curves, queue) {
  const curve = resolve(record, curves, queue);
  if (record?.queue !== 'queue2') return curve;
  const meta = record.boundaryGeneration;
  const d = meta?.diagnostics;
  const n = record.left?.points?.length;
  return curve?.queue === 'queue2' &&
    curve.id === record.centerlineId &&
    curve.name === record.centerlineName &&
    meta?.stageTwoSource === 'clients/alpine-resort/models/stage_2.fbx' &&
    meta.materialKind === 'slopes' &&
    n >= 2 &&
    record.right?.points?.length === n &&
    d?.validStations === n &&
    d.sampledStations === n &&
    d.internalMissingStations === 0 &&
    d.widthJumps === 0
    ? curve
    : null;
}

// Compare physical elevations. Only the Stage 1 web model has a display lift.
export function compositeHeight(displayOne, physicalTwo) {
  const first = normalizeStageOneHeightForEarthwork(displayOne);
  if (!Number.isFinite(physicalTwo)) return first;
  return first === null ? physicalTwo : Math.max(first, physicalTwo);
}

export function existingHeight(one, two, x, z, sample) {
  return compositeHeight(
    sampleStageOneLookupHeight(one, x, z, sample),
    sampleStageOneLookupHeight(two, x, z, sample),
  );
}

// Legacy Stage 1 records can carry a historical id belonging to the other
// queue (B2). Keep their manifest override namespace separate from S2.
export function boundaryKey(item) {
  if (item.queue === 'queue2' || item.boundaryGeneration?.stageTwoSource)
    return 'queue2:' + (item.centerlineId || item.id);
  return String(item.centerlineName || item.name || item.centerlineId || item.id || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}


// Queue 1 keeps its established Stage 1 working-ground behavior. Queue 2 is
// deliberately designed against natural terrain only; Stage 1 is passed
// separately for prior-work masking, while Stage 2 is used only for boundaries.
export function optimizerWorkingGroundHeight(queue, originalHeight, stageOneHeight) {
  if (queue === 'queue2') return Number.isFinite(originalHeight) ? originalHeight : null;
  return resolveOptimizerGroundHeight(originalHeight, stageOneHeight);
}
