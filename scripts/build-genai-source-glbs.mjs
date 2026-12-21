#!/usr/bin/env node
/**
 * Reproduce the Grade Optimizer browser's Maya FBX -> world-space pipeline
 * using the same Three.js r187 FBXLoader as the production viewer.
 *
 * The output GLBs are temporary Blender hand-off files, not a new source of
 * truth. They preserve the exact hierarchy/vertex transforms from the viewer.
 */
import * as THREE from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const args = process.argv.slice(2);
function option(name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}
const repoRoot = path.resolve(option("--repo-root", process.cwd()));
const outputDir = path.resolve(option("--output-dir", "blender/genai/scene/source_models"));

const UNIT_TO_METERS = Object.freeze({
  mm: 0.001, cm: 0.01, m: 1, in: 0.0254, ft: 0.3048, yd: 0.9144,
});

// Three.js GLTFExporter is browser-oriented and uses FileReader only to
// convert its final Blob into an ArrayBuffer (or a data URL). Node 22 already
// provides Blob; this small adapter supplies the missing FileReader contract.
class NodeFileReader {
  constructor() {
    this.result = null;
    this.error = null;
    this.readyState = 0;
    this.onload = null;
    this.onloadend = null;
    this.onerror = null;
  }

  _complete(result) {
    this.result = result;
    this.readyState = 2;
    queueMicrotask(() => {
      const event = { target: this, currentTarget: this };
      this.onload?.(event);
      this.onloadend?.(event);
    });
  }

  _fail(error) {
    this.error = error;
    this.readyState = 2;
    queueMicrotask(() => {
      const event = { target: this, currentTarget: this };
      this.onerror?.(event);
      this.onloadend?.(event);
    });
  }

  readAsArrayBuffer(blob) {
    this.readyState = 1;
    blob.arrayBuffer().then(
      result => this._complete(result),
      error => this._fail(error)
    );
  }

  readAsDataURL(blob) {
    this.readyState = 1;
    blob.arrayBuffer().then(
      buffer => {
        const mime = blob.type || "application/octet-stream";
        this._complete("data:" + mime + ";base64," + Buffer.from(buffer).toString("base64"));
      },
      error => this._fail(error)
    );
  }
}

if (typeof globalThis.FileReader === "undefined") {
  globalThis.FileReader = NodeFileReader;
}

function log(message, details = undefined) {
  console.log("[GradeOptimizer Three.js source prep] " + message,
    details === undefined ? "" : JSON.stringify(details));
}

/**
 * Blender's bundled glTF importer validates accessor min/max metadata more
 * strictly than Three.js. Geometry buffers remain untouched; invalid optional
 * bounds are removed so Blender recomputes them from the actual vertex data.
 * This is a metadata-only compatibility pass, never a geometry or transform fix.
 */
function normalizeGlbAccessorBounds(binary, assetLabel) {
  const input = Buffer.from(binary);
  if (input.length < 20 || input.readUInt32LE(0) !== 0x46546c67) {
    throw new Error(assetLabel + ": invalid GLB header.");
  }

  let cursor = 12;
  let jsonChunkOffset = -1;
  let jsonChunkLength = 0;
  while (cursor + 8 <= input.length) {
    const chunkLength = input.readUInt32LE(cursor);
    const chunkType = input.readUInt32LE(cursor + 4);
    const chunkEnd = cursor + 8 + chunkLength;
    if (chunkEnd > input.length) {
      throw new Error(assetLabel + ": GLB chunk exceeds file length.");
    }
    if (chunkType === 0x4e4f534a) {
      jsonChunkOffset = cursor;
      jsonChunkLength = chunkLength;
      break;
    }
    cursor = chunkEnd;
  }
  if (jsonChunkOffset < 0) {
    throw new Error(assetLabel + ": GLB JSON chunk is missing.");
  }

  const jsonText = input.toString(
    "utf8", jsonChunkOffset + 8, jsonChunkOffset + 8 + jsonChunkLength
  ).trim();
  const document = JSON.parse(jsonText);
  const componentCounts = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
  const removed = [];
  const accessors = Array.isArray(document.accessors) ? document.accessors : [];
  accessors.forEach((accessor, index) => {
    if (!accessor || typeof accessor !== "object") return;
    const expectedLength = componentCounts[accessor.type];
    for (const key of ["min", "max"]) {
      if (!(key in accessor)) continue;
      const values = accessor[key];
      const valid = Array.isArray(values) &&
        (expectedLength === undefined || values.length === expectedLength) &&
        values.every(value => typeof value === "number" && Number.isFinite(value));
      if (!valid) {
        delete accessor[key];
        removed.push({ accessor: index, field: key });
      }
    }
  });

  if (!removed.length) return input;

  const jsonBytes = Buffer.from(JSON.stringify(document), "utf8");
  const paddedJsonLength = Math.ceil(jsonBytes.length / 4) * 4;
  const oldChunkEnd = jsonChunkOffset + 8 + jsonChunkLength;
  const newChunkEnd = jsonChunkOffset + 8 + paddedJsonLength;
  const output = Buffer.alloc(input.length - (oldChunkEnd - jsonChunkOffset) +
    (newChunkEnd - jsonChunkOffset));
  input.copy(output, 0, 0, jsonChunkOffset);
  output.writeUInt32LE(paddedJsonLength, jsonChunkOffset);
  output.writeUInt32LE(0x4e4f534a, jsonChunkOffset + 4);
  jsonBytes.copy(output, jsonChunkOffset + 8);
  output.fill(0x20, jsonChunkOffset + 8 + jsonBytes.length, newChunkEnd);
  input.copy(output, newChunkEnd, oldChunkEnd);
  output.writeUInt32LE(output.length, 8);

  log(assetLabel + " GLB invalid accessor bounds removed (geometry unchanged)", {
    accessorCount: accessors.length,
    removed,
  });
  return output;
}

function transformCadBridgeGeometry(root, mayaExport, assetLabel) {
  const bridge = mayaExport?.cadBridge;
  if (bridge?.inverseApplied !== true) {
    return { applied: false, meshCount: 0, vertexCount: 0 };
  }

  const groups = Array.isArray(bridge.workingGroups) ? bridge.workingGroups : [];
  const record = groups.find(item =>
    Array.isArray(item?.originalOffset) &&
    item.originalOffset.length === 3 &&
    Number.isFinite(Number(item?.originalScale)) &&
    Number(item.originalScale) > 0
  );
  if (!record) {
    throw new Error(assetLabel + ": CAD Bridge is inverse-applied, but originalOffset/originalScale is missing.");
  }

  const offset = record.originalOffset.map(Number);
  const scale = Number(record.originalScale);
  if (!offset.every(Number.isFinite)) {
    throw new Error(assetLabel + ": invalid CAD Bridge originalOffset.");
  }

  const geometries = new Set();
  let meshCount = 0;
  let vertexCount = 0;

  const transformAttribute = (attribute, { relative = false } = {}) => {
    if (!attribute) return;
    for (let index = 0; index < attribute.count; index++) {
      const x = attribute.getX(index);
      const y = attribute.getY(index);
      const z = attribute.getZ(index);
      attribute.setXYZ(
        index,
        relative ? x * scale : (x - offset[0]) * scale,
        relative ? y * scale : (y - offset[1]) * scale,
        relative ? z * scale : (z - offset[2]) * scale
      );
    }
    attribute.needsUpdate = true;
    vertexCount += attribute.count;
  };

  root.traverse(object => {
    if (!object.isMesh || !object.geometry || geometries.has(object.geometry)) return;
    const geometry = object.geometry;
    const position = geometry.attributes?.position;
    if (!position || position.count < 3) return;
    geometries.add(geometry);
    transformAttribute(position);
    for (const morphPosition of geometry.morphAttributes?.position || []) {
      transformAttribute(morphPosition, { relative: geometry.morphTargetsRelative === true });
    }
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    meshCount++;
  });

  if (!meshCount) {
    throw new Error(assetLabel + ": CAD Bridge restoration requested, but no polygon meshes were found.");
  }

  root.updateMatrixWorld(true, true);
  const result = { applied: true, offset, scale, meshCount, vertexCount };
  root.userData = root.userData || {};
  root.userData.gradeOptimizerCadBridgeRestoration = result;
  log(assetLabel + " CAD Bridge restored", result);
  return result;
}

async function parseFbx(fbxPath, label) {
  const file = await readFile(fbxPath);
  const arrayBuffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const loader = new FBXLoader();
  const basePath = path.dirname(fbxPath) + path.sep;
  const root = loader.parse(arrayBuffer, basePath);
  if (!root || !root.isObject3D) {
    throw new Error(label + ": Three.js FBXLoader returned no Object3D.");
  }
  root.name = root.name || label;
  return root;
}

function applyManifestTransform(root, transform = {}) {
  const position = Array.isArray(transform.position) ? transform.position : [0, 0, 0];
  const rotation = Array.isArray(transform.rotation) ? transform.rotation : [0, 0, 0];
  const scale = Array.isArray(transform.scale) ? transform.scale : [1, 1, 1];
  root.position.set(Number(position[0]), Number(position[1]), Number(position[2]));
  root.rotation.set(Number(rotation[0]), Number(rotation[1]), Number(rotation[2]));
  root.scale.set(Number(scale[0]), Number(scale[1]), Number(scale[2]));
  root.updateMatrixWorld(true, true);
}

function applyNodeVisibility(root, records = []) {
  for (const record of records) {
    if (!Array.isArray(record?.path) || !record.path.length || typeof record.visible !== "boolean") continue;
    let node = root;
    let valid = true;
    for (const index of record.path) {
      if (!Number.isInteger(index) || !node.children?.[index]) {
        valid = false;
        break;
      }
      node = node.children[index];
    }
    if (valid) node.visible = record.visible;
  }
}

function sanitizeNonFiniteUvAttributes(root, assetLabel) {
  const replacements = [];
  root.traverse(object => {
    if (!object.isMesh || !object.geometry) return;
    for (const name of ["uv", "uv1"]) {
      const attribute = object.geometry.attributes?.[name];
      if (!attribute) continue;
      if (attribute.itemSize !== 2 ||
          typeof attribute.getX !== "function" ||
          typeof attribute.getY !== "function" ||
          typeof attribute.setXY !== "function") {
        throw new Error(assetLabel + ": unsupported " + name + " attribute on " + object.name);
      }
      for (let index = 0; index < attribute.count; index++) {
        const u = attribute.getX(index);
        const v = attribute.getY(index);
        const safeU = Number.isFinite(u) ? u : 0;
        const safeV = Number.isFinite(v) ? v : 0;
        if (safeU !== u || safeV !== v) {
          attribute.setXY(index, safeU, safeV);
          replacements.push({
            object: object.name,
            attribute: name,
            vertex: index,
            replaced: [Number.isFinite(u) ? null : String(u), Number.isFinite(v) ? null : String(v)],
          });
        }
      }
      if (replacements.some(item => item.object === object.name && item.attribute === name)) {
        attribute.needsUpdate = true;
      }
    }
  });
  if (replacements.length) {
    log(assetLabel + " invalid UV values neutralized for untextured clay staging", {
      replacementCount: replacements.length,
      samples: replacements.slice(0, 20),
    });
  }
}

function assertFiniteGeometry(root, assetLabel) {
  const failures = [];
  const removedOptionalAttributes = [];
  let meshCount = 0;
  let positionVertexCount = 0;

  const firstInvalidValue = attribute => {
    if (!attribute || !Number.isFinite(attribute.count) || attribute.count < 0) return null;
    const componentNames = ["x", "y", "z", "w"];
    const getComponent = (index, component) => {
      if (typeof attribute.getComponent === "function") return attribute.getComponent(index, component);
      const getters = [attribute.getX, attribute.getY, attribute.getZ, attribute.getW];
      if (component < getters.length && typeof getters[component] === "function") {
        return getters[component].call(attribute, index);
      }
      return Number.NaN;
    };

    for (let index = 0; index < attribute.count; index++) {
      for (let component = 0; component < attribute.itemSize; component++) {
        const value = getComponent(index, component);
        if (!Number.isFinite(value)) {
          return {
            vertex: index,
            component: componentNames[component] || String(component),
            value: String(value),
          };
        }
      }
    }
    return null;
  };

  root.traverse(object => {
    if (!object.isMesh || !object.geometry) return;
    meshCount++;
    const geometry = object.geometry;
    positionVertexCount += geometry.attributes.position?.count || 0;

    for (const [name, attribute] of Object.entries(geometry.attributes || {})) {
      const invalid = firstInvalidValue(attribute);
      if (!invalid) continue;
      if (name === "position") {
        failures.push({ object: object.name, attribute: name, ...invalid });
        continue;
      }

      // GenAI staging uses neutral clay materials; corrupt optional maps,
      // normals or colour channels do not define spatial geometry. Drop only
      // the bad optional attribute, keeping every source position and triangle.
      geometry.deleteAttribute(name);
      removedOptionalAttributes.push({ object: object.name, attribute: name, ...invalid });
    }

    if (geometry.index) {
      const invalidIndex = firstInvalidValue(geometry.index);
      if (invalidIndex) {
        failures.push({ object: object.name, attribute: "index", ...invalidIndex });
      } else {
        const indexArray = geometry.index.array;
        const vertexCount = geometry.attributes.position?.count || 0;
        for (let index = 0; index < geometry.index.count; index++) {
          const value = Number(indexArray[index]);
          if (!Number.isInteger(value) || value < 0 || value >= vertexCount) {
            failures.push({
              object: object.name, attribute: "index", vertex: index,
              component: "index", value: String(value), positionVertexCount: vertexCount,
            });
            break;
          }
        }
      }
    }

    for (const [name, attributes] of Object.entries(geometry.morphAttributes || {})) {
      const kept = [];
      for (let index = 0; index < attributes.length; index++) {
        const invalid = firstInvalidValue(attributes[index]);
        if (!invalid) {
          kept.push(attributes[index]);
        } else if (name === "position") {
          failures.push({
            object: object.name, attribute: "morph.position[" + index + "]", ...invalid,
          });
        } else {
          removedOptionalAttributes.push({
            object: object.name, attribute: "morph." + name + "[" + index + "]", ...invalid,
          });
        }
      }
      geometry.morphAttributes[name] = kept;
    }

    if (!geometry.attributes.normal && geometry.attributes.position) {
      geometry.computeVertexNormals();
    }
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  });

  if (failures.length) {
    throw new Error(
      assetLabel + ": invalid source positions / indices: " +
      JSON.stringify(failures.slice(0, 20))
    );
  }
  if (removedOptionalAttributes.length) {
    log(assetLabel + " dropped corrupt non-spatial optional attributes", {
      count: removedOptionalAttributes.length,
      samples: removedOptionalAttributes.slice(0, 20),
    });
  }
  log(assetLabel + " finite geometry validation passed", {
    meshCount, positionVertexCount, droppedOptionalAttributeCount: removedOptionalAttributes.length,
  });
}

function assignNeutralSourceMaterials(root) {
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 1,
    metalness: 0,
  });
  root.traverse(object => {
    if (!object.isMesh) return;
    object.material = Array.isArray(object.material)
      ? object.material.map(() => material)
      : material;
  });
}

function boundsRecord(root) {
  root.updateMatrixWorld(true, true);
  const bounds = new THREE.Box3().setFromObject(root);
  if (bounds.isEmpty()) throw new Error(root.name + ": empty world bounds.");
  const min = bounds.min.toArray();
  const max = bounds.max.toArray();
  const size = bounds.getSize(new THREE.Vector3()).toArray();
  const center = bounds.getCenter(new THREE.Vector3()).toArray();
  return { min_m: min, max_m: max, size_m: size, center_m: center };
}

async function writeGlb(root, outPath) {
  const scene = new THREE.Scene();
  scene.name = "GradeOptimizer_AI_SOURCE_SCENE";
  scene.add(root);
  scene.updateMatrixWorld(true, true);

  const exporter = new GLTFExporter();
  const binary = await exporter.parseAsync(scene, {
    binary: true,
    onlyVisible: false,
    trs: false,
    truncateDrawRange: false,
  });
  if (!(binary instanceof ArrayBuffer)) {
    throw new Error("GLTFExporter did not return a binary GLB for " + outPath);
  }
  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, normalizeGlbAccessorBounds(binary, outPath));
}

async function exportTerrain(terrainManifest) {
  const fbxPath = path.resolve(repoRoot, terrainManifest.file);
  const root = await parseFbx(fbxPath, "Original Terrain");
  const restoration = transformCadBridgeGeometry(root, terrainManifest.mayaExport, "Original Terrain");
  const unit = String(terrainManifest.mayaExport?.linearUnit || "").trim().toLowerCase();
  const metres = UNIT_TO_METERS[unit];
  if (!Number.isFinite(metres) || metres <= 0) {
    throw new Error("Unsupported Maya unit in real-terrain.json: " + unit);
  }

  // Match loadCanonicalTerrainFbx() in the production browser app.
  root.scale.multiplyScalar(metres);
  root.updateMatrixWorld(true, true);
  assertFiniteGeometry(root, "Original Terrain");
  const bounds = boundsRecord(root);
  if (bounds.size_m[0] < 4000 || bounds.size_m[2] < 100) {
    throw new Error("Canonical terrain failed metre-scale bounds check: " + JSON.stringify(bounds));
  }
  assignNeutralSourceMaterials(root);

  const output = path.join(outputDir, "real_terrain.glb");
  await writeGlb(root, output);
  log("Exported canonical terrain GLB", { source: "assets/real-terrain.fbx", output, bounds, restoration });
}

async function exportClientAssets(clientManifest) {
  const loader = new FBXLoader();
  const exporter = new GLTFExporter();
  const outputSummary = [];

  for (const item of clientManifest.assets || []) {
    if (item.templateOnly === true) continue;
    const assetId = String(item.id || "").trim();
    if (!assetId || !String(item.file || "").toLowerCase().endsWith(".fbx")) continue;

    const fbxPath = path.resolve(repoRoot, "clients", clientManifest.clientId, item.file);
    const file = await readFile(fbxPath);
    const arrayBuffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
    const root = loader.parse(arrayBuffer, path.dirname(fbxPath) + path.sep);
    if (!root?.isObject3D) throw new Error(assetId + ": Three.js FBXLoader returned no root.");

    root.name = String(item.name || assetId);
    const restoration = transformCadBridgeGeometry(root, item.mayaExport, assetId);
    applyManifestTransform(root, item.transform || {});
    applyNodeVisibility(root, item.nodeVisibility || []);
    sanitizeNonFiniteUvAttributes(root, assetId);
    assertFiniteGeometry(root, assetId);
    assignNeutralSourceMaterials(root);

    const bounds = boundsRecord(root);
    const output = path.join(outputDir, assetId + ".glb");

    const scene = new THREE.Scene();
    scene.name = "GradeOptimizer_AI_" + assetId;
    scene.add(root);
    scene.updateMatrixWorld(true, true);
    const binary = await exporter.parseAsync(scene, {
      binary: true,
      onlyVisible: false,
      trs: false,
      truncateDrawRange: false,
    });
    if (!(binary instanceof ArrayBuffer)) {
      throw new Error("GLTFExporter did not return a binary GLB for " + assetId);
    }
    await mkdir(path.dirname(output), { recursive: true });
    await writeFile(output, normalizeGlbAccessorBounds(binary, assetId));

    outputSummary.push({
      assetId,
      phase: item.phase || "always",
      category: item.category || "prop",
      source: item.file,
      output: path.relative(repoRoot, output).replaceAll(path.sep, "/"),
      bounds,
      restoration,
    });
    log(assetId + " exported using production Three.js FBX pipeline", {
      bounds,
      output: path.relative(repoRoot, output).replaceAll(path.sep, "/"),
    });
  }

  return outputSummary;
}

async function main() {
  const terrainManifest = JSON.parse(await readFile(path.join(repoRoot, "assets/real-terrain.json"), "utf8"));
  const clientManifest = JSON.parse(await readFile(path.join(repoRoot, "clients/alpine-resort/scene.json"), "utf8"));
  if (clientManifest.clientId !== "alpine-resort") throw new Error("Unexpected client manifest.");

  await mkdir(outputDir, { recursive: true });
  await exportTerrain(terrainManifest);
  const assets = await exportClientAssets(clientManifest);

  const summaryPath = path.join(outputDir, "source_export_inventory.json");
  await writeFile(summaryPath, JSON.stringify({
    schema_version: "1.0",
    source_of_truth: "Maya FBX via Grade Optimizer Three.js r187 FBXLoader and CAD Bridge transform contract",
    units: "metres",
    coordinate_system: "Grade Optimizer right-handed Y-up; Blender glTF importer converts to Z-up",
    terrain_manifest_updated_at: terrainManifest.updatedAt || "",
    client_manifest_updated_at: clientManifest.updatedAt || "",
    assets: assets,
  }, null, 2) + "\n");
  log("Finished source GLB export", { count: assets.length + 1, summaryPath });
}

main().catch(error => {
  console.error("[GradeOptimizer Three.js source prep] FAILED", error?.stack || error);
  process.exitCode = 1;
});
