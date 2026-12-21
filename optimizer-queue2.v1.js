import {
  normalizeStageOneHeightForEarthwork,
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

// Existing fill is anchored to the Stage 1 footprint. Stage 2 can raise
// that surface but cannot lower it or mask a new piste outside Stage 1.
// Include angled earthworks here, never in the skiable boundary generator.
export function existingHeight(one, two, x, z, sample) {
  const first = normalizeStageOneHeightForEarthwork(sampleStageOneLookupHeight(one, x, z, sample));
  if (first === null) return null;
  const second = sampleStageOneLookupHeight(two, x, z, sample);
  return Number.isFinite(second) && second > first ? second : first;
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
