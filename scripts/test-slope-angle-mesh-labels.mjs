import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SLOPE_ANGLE_GLYPH_CHARACTERS,
  buildSlopeAngleGlyphLayout,
  getSlopeAngleLabelDistanceScale,
  getSlopeAngleWorldUnitsPerPixel
} from '../slope-angle-mesh-labels.v1.js';

const moduleSource = readFileSync(new URL('../slope-angle-mesh-labels.v1.js', import.meta.url), 'utf8');
test('difficulty colors use solid WebGPU materials, not instanceColor', () => {
  assert.match(moduleSource, /_getColorMaterial\(colorHex\)/);
  assert.match(moduleSource, /color:\s*colorHex/);
  assert.match(moduleSource, /blending: transparent \? this\.THREE\.NormalBlending : this\.THREE\.NoBlending/);
  assert.match(moduleSource, /opacity: this\.opacity/);
  assert.match(moduleSource, /MeshBasicNodeMaterial/);
  assert.match(moduleSource, /material\.mrtNode = this\.annotationMrtNode/);
  assert.match(moduleSource, /SLOPE_ANGLE_LABEL_COLORS\[String\(record\?\.difficulty/);
  assert.match(moduleSource, /glyph\.character \+ '\\|' \+ colorHex\.toString\(16\)/);
  assert.doesNotMatch(moduleSource, /setColorAt|vertexColors:\s*true/);
  assert.match(moduleSource, /if \(record\.terrainClearance\)/);
});

const metrics = new Map([
  ['3', { advance: 0.8, minX: 0.05, minY: 0, maxY: 0.72 }],
  ['6', { advance: 0.8, minX: 0.04, minY: 0, maxY: 0.72 }],
  ['.', { advance: 0.3, minX: 0, minY: 0, maxY: 0.12 }],
  ['5', { advance: 0.8, minX: 0.05, minY: 0, maxY: 0.72 }],
  ['-', { advance: 0.45, minX: 0.05, minY: 0.3, maxY: 0.4 }],
  ['—', { advance: 1.0, minX: 0, minY: 0.3, maxY: 0.4 }],
  ['°', { advance: 0.46, minX: -0.001, minY: 0.55, maxY: 1.0 }]
]);

test('angle glyph alphabet contains digits, decimal point and degree symbol', () => {
  for (const character of '0123456789.-—°') {
    assert.ok(SLOPE_ANGLE_GLYPH_CHARACTERS.includes(character));
  }
});

test('glyph layout keeps the degree glyph and centers the full string', () => {
  const layout = buildSlopeAngleGlyphLayout('36.5°', metrics);
  assert.ok(layout);
  assert.equal(layout.text, '36.5°');
  assert.equal(layout.glyphs.length, 5);
  assert.ok(Math.abs(layout.width - 3.16) < 1e-9);
  assert.ok(Math.abs(layout.glyphs[0].offsetX + layout.width * 0.5 + 0.05) < 1e-9);
  assert.ok(layout.glyphs[4].offsetX > layout.glyphs[3].offsetX);
  assert.ok(Math.abs(layout.baselineY + 0.5) < 1e-9);
});

test('negative labels include the minus glyph', () => {
  const layout = buildSlopeAngleGlyphLayout('-3.5°', metrics);
  assert.ok(layout);
  assert.equal(layout.glyphs.length, 5);
  assert.equal(layout.glyphs[0].character, '-');
});

test('em dash used for undefined optimizer grades has a polygon glyph', () => {
  const layout = buildSlopeAngleGlyphLayout('—°', metrics);
  assert.ok(layout);
  assert.equal(layout.glyphs[0].character, '—');
});

test('fixed-world-size optimizer angles and custom colour metadata are accepted', () => {
  const record = { text:'36.5°', worldHeightMeters:3.75, colorHex:0x7fd4ff };
  const layout = buildSlopeAngleGlyphLayout(record.text, metrics);
  assert.ok(layout);
  assert.equal(record.worldHeightMeters, 3.75);
  assert.equal(record.colorHex, 0x7fd4ff);
  assert.ok(SLOPE_ANGLE_GLYPH_CHARACTERS.includes('—'));
});

test('unsupported characters fail closed instead of silently shifting a label', () => {
  assert.equal(buildSlopeAngleGlyphLayout('36.5°X', metrics), null);
  assert.equal(buildSlopeAngleGlyphLayout('', metrics), null);
});

test('perspective text world size grows with camera distance to preserve screen size', () => {
  const camera = { isPerspectiveCamera: true, fov: 50, zoom: 1 };
  const near = getSlopeAngleWorldUnitsPerPixel(camera, 100, 1000);
  const far = getSlopeAngleWorldUnitsPerPixel(camera, 200, 1000);
  assert.ok(Math.abs(far / near - 2) < 1e-9);
});

test('orthographic text world size is independent of camera distance', () => {
  const camera = {
    isOrthographicCamera: true,
    top: 100,
    bottom: -100,
    zoom: 1
  };
  const near = getSlopeAngleWorldUnitsPerPixel(camera, 10, 1000);
  const far = getSlopeAngleWorldUnitsPerPixel(camera, 1000, 1000);
  assert.equal(near, far);
});

test('pixel-size scaling matches the former 15px CSS label scale', () => {
  assert.equal(getSlopeAngleLabelDistanceScale(0, 790), 1.25);
  assert.equal(getSlopeAngleLabelDistanceScale(790, 790), 0.75);
  assert.equal(getSlopeAngleLabelDistanceScale(1580, 790), 0.75);
});
