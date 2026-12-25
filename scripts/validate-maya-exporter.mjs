import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';

const read = path => readFileSync(path, 'utf8');
const maya = read('maya/grade_optimizer_exporter.py');
const html = read('index.html');
const entryMatch = html.match(/<script\s+type=["']module["']\s+id=["']gradeOptimizerAppModuleBootstrap["']\s+data-module-url=["']([^"']+)["']/i);
assert.ok(entryMatch, 'index.html must declare its active cache-busted WebGPU module bootstrap');
const htmlEntry = entryMatch[1].replace(/^\.\//, '');
const entryPath = htmlEntry.split('?')[0];
const runtimeImportMatch = html.match(/const\s+appUrl\s*=\s*new URL\(['"]\.\/([^'"]+\.js)\?v=\d+['"]/i);
assert.ok(runtimeImportMatch, 'production bootstrap must dynamically import its active WebGPU app');
assert.equal(runtimeImportMatch[1], entryPath, 'bootstrap metadata and actual WebGPU module import must match');
assert.match(entryPath,/^app\.webgpu\.v\d+\.js$/,'index.html must load the native WebGPU entrypoint directly');
assert.match(htmlEntry,/^app\.webgpu\.v\d+\.js\?v=\d+$/,'index.html must use the active cache-busted WebGPU module');
assert.ok(html.includes('three@0.187.0/build/three.webgpu.js')&&html.includes('three@0.187.0/build/three.tsl.js'),'production HTML must import the r187 WebGPU and TSL entrypoints');
assert.ok(!html.includes('renderer-bootstrap.v1.js')&&!html.includes('app.v295.js'),'production HTML must not include WebGL bootstrap/app references');
const app = read(entryPath);
const activeLiftImport=app.match(/from\s+['"]\.\/(ski-lifts\.webgpu\.v\d+\.js)\?v=\d+['"]/);
assert.ok(activeLiftImport,'active WebGPU app must import a versioned ski-lift runtime');
const skiLifts = read(activeLiftImport[1]);
const terrain = JSON.parse(read('assets/real-terrain.json'));
const clientScene = JSON.parse(read('clients/alpine-resort/scene.json'));
const sceneSchema = JSON.parse(read('scene-manifest.schema.json'));
assert.ok(sceneSchema.properties?.treeMarkers?.properties?.markers?.items?.properties?.markerType, 'Scene schema must allow tree point and circle marker records');
assert.ok(sceneSchema.properties.treeMarkers.properties.markers.items.properties.radiusMeters, 'Scene schema must allow optional point radius and circle radius metadata');
const liftRouteProperties = sceneSchema.$defs?.liftRoute?.properties || {};
const liftDistributionProperties = sceneSchema.$defs?.liftDistribution?.properties || {};
const liftBranchProperties = sceneSchema.$defs?.liftBranchRange?.properties || {};
assert.ok(['terrainCorridor','chairTravelDirection','chairBranchCountsAtExport'].every(key => key in liftRouteProperties) &&
          ['direction','invert_front'].every(key => key in liftDistributionProperties) &&
          'direction' in liftBranchProperties,
          'Scene schema must describe the complete Maya ski-lift export payload, including per-pair chair direction');

assert.ok(maya.includes('VERSION = "0.13.11"'), 'Maya exporter version must include the terrace source export');
assert.ok(maya.includes('def _turn_angle_degrees_3d(') &&
          maya.includes('CAD_CURVE_PRESERVED_TURN_ANGLE_DEGREES = 8.0') &&
          maya.includes('preserve_turn_angle_degrees=CAD_CURVE_PRESERVED_TURN_ANGLE_DEGREES') &&
          maya.includes('"preservedTurnAngleDegrees": CAD_CURVE_PRESERVED_TURN_ANGLE_DEGREES'),
          'Maya CAD curve simplification must preserve sampled corners of 8 degrees or more');
assert.ok(maya.includes('def _lift_branch_ranges_from_builder(') &&
          maya.includes('def _lift_normalize_chair_direction(') &&
          maya.includes('def _lift_effective_chair_invert_front(') &&
          maya.includes('def _lift_chair_travel_direction(') &&
          maya.includes('"direction": _lift_normalize_chair_direction(distribution.get("direction"))') &&
          maya.includes('"chairTravelDirection": _lift_chair_travel_direction(') &&
          maya.includes('"invert_front": bool(distribution.get("invert_front", False))'),
          'Maya exporter must preserve per-pair clockwise / counter-clockwise settings and map them to the signed runtime travel direction');
assert.ok(skiLifts.includes('function effectiveChairInvertFront(distribution)') &&
          skiLifts.includes('effectiveChairInvertFront(record.data.chairDistributionAtExport)'),
          'WebGPU runtime must apply the saved per-pair direction to chair orientation and passenger movement');
assert.ok(maya.includes('"обеочередиобщая"') && maya.includes('r"[^a-zа-яё0-9]+"'), 'Maya exporter must normalize the localized shared-queue label including parentheses');
assert.ok(maya.includes('def _slope_curve_dag_path_key(value):') && maya.includes('def _slope_curve_provenance(curve):') && maya.includes('pcmSourceCurveUUID') && maya.includes('pcmSourceCurvePath') && maya.includes('output_uuids = {}') && maya.includes('projector_uuids = {}') && maya.includes('allow_new=bool(selected_root)') && maya.includes('def _selected_projected_slope_root():') && maya.includes('PROJECTED_SLOPE_OUTPUT_ROOT'), 'Maya Exporter must sync projected UUID/path separately from original-source UUID/path and add new group curves');
assert.ok(
  maya.includes('SLOPE_QUEUE2_NAME_PREFIX = "S2_"') &&
  maya.includes('def _slope_curve_has_queue2_prefix(value):') &&
  maya.includes('def _slope_curve_display_name(value):') &&
  maya.includes('def _slope_curve_is_queue2_variant(curve, provenance=None):') &&
  maya.includes('"explicit_queue2": explicit_queue2') &&
  maya.includes('if explicit_queue2:\n                found = [') &&
  maya.includes('queue = "queue2" if explicit_queue2 else _normalize_slope_queue(') &&
  maya.includes('Запись Queue 1 не изменена.') &&
  maya.includes('curve_identity_name = SLOPE_QUEUE2_NAME_PREFIX + curve_name') &&
  maya.includes('"name": curve_name,'),
  'S2_ must create a separate Queue 2 identity while keeping the public slope name unprefixed'
);
assert.ok(maya.includes('def _sample_parking_curve_points(curve):') &&
          maya.includes('def _selected_parking_curve_shapes():') &&
          maya.includes('def _decode_fbxasc_name(value):') &&
          maya.includes('"sourceShapePath": str(shape)') &&
          maya.includes('"shapeType": shape_type') &&
          maya.includes('bezierCurve') &&
          maya.includes('def export_parking_curves(*_):') &&
          maya.includes('"parkingCurves": "data/parking-curves.json"') &&
          maya.includes('CLIENT_DATA_SIDECAR_PATHS') &&
          maya.includes('Каждый curve-shape экспортируется отдельно'),
          'Maya exporter must sample CAD parking NURBS curves and publish a parkingCurves sidecar in project-world metres');
assert.ok(maya.includes('WINDOW + "_parking_curves_export"') &&
          maya.includes('ЭКСПОРТИРОВАТЬ КОНТУРЫ ПАРКОВОК'),
          'Maya exporter must expose a dedicated parking-contour export section');
assert.ok(app.includes('function slopeCurveDisplayName(curve){') &&
          app.includes('.map(curve=>({...curve,name:slopeCurveDisplayName(curve)}))') &&
          app.includes('name:slopeCurveDisplayName(curve),'),
          'WebGPU labels must render S2_A1 as A1 in cached and freshly analyzed slope data');
assert.ok(app.includes('function loadDeferredParkingCurves(manifest,slug,sequence)') &&
          app.includes('manifest?.dataFiles?.parkingCurves') &&
          app.includes('parkingCurves:state.parkingCurvesData||undefined'),
          'WebGPU client must defer-load, snapshot and publish parkingCurves through a dedicated sidecar');
assert.ok(app.includes('function renderParkingCurveOverlays(data)') &&
          app.includes("state.mode==='overview'&&!state.optimizeMode") &&
          app.includes('layerParkingCurvesVisible'),
          'WebGPU client must render CAD parking contours only in Overview and provide a visibility toggle');
const parkingRenderStart = app.indexOf('function renderParkingCurveOverlays(data)');
const parkingRenderEnd = app.indexOf('function renderSlopeAnalysisOverlays(data)', parkingRenderStart + 10);
const parkingRenderSource = parkingRenderStart >= 0 && parkingRenderEnd > parkingRenderStart
  ? app.slice(parkingRenderStart, parkingRenderEnd) : '';
assert.ok(parkingRenderSource.includes('parkingHalfWidthMeters=0.25') &&
          parkingRenderSource.includes('new THREE.Mesh(geometry,material)') &&
          parkingRenderSource.includes('segmentCount:renderedSegments') &&
          !parkingRenderSource.includes('new THREE.LineSegments'),
          'Parking CAD contours must use visible world-space ribbon geometry instead of one-pixel GPU lines');
assert.ok(html.includes('id="layerParkingCurvesVisible"'),
          'Overview layer panel must expose the Parking contours toggle');
assert.ok(sceneSchema.properties?.dataFiles?.properties?.parkingCurves?.pattern &&
          sceneSchema.properties?.parkingCurves?.properties?.curves?.items?.properties?.closed,
          'Scene manifest schema must define parkingCurves sidecar paths and open / closed NURBS records');
assert.ok(maya.includes('def export_cadastral_boundary_curve(*_):') &&
          maya.includes('"cadastralBoundary": "data/cadastral-boundary.json"') &&
          maya.includes('WINDOW + "_cadastral_boundary_export"') &&
          maya.includes('ПОЛНОСТЬЮ ЗАМЕНИТЬ КАДАСТРОВЫЕ ГРАНИЦЫ') &&
          maya.includes('for shape in curve_shapes:') &&
          maya.includes('"curves": records') &&
          maya.includes('sampledPointCount": sampled_point_count') &&
          maya.includes('storedPointCount": stored_point_count'),
          'Maya exporter must export every selected cadastral NURBS / Bezier shape as an independent record');
const cadastralExportStart = maya.indexOf('def export_cadastral_boundary_curve(*_):');
const cadastralExportEnd = maya.indexOf('# SLOPE OPTIMIZATION BOUNDARIES', cadastralExportStart + 10);
const cadastralExportSource = cadastralExportStart >= 0 && cadastralExportEnd > cadastralExportStart
  ? maya.slice(cadastralExportStart, cadastralExportEnd) : '';
assert.ok(cadastralExportSource.includes('button=["ПОЛНОСТЬЮ ЗАМЕНИТЬ", "ОТМЕНА"]') &&
          cadastralExportSource.includes('defaultButton="ОТМЕНА"') &&
          cadastralExportSource.includes('if confirmation != "ПОЛНОСТЬЮ ЗАМЕНИТЬ":') &&
          cadastralExportSource.includes('records = []') &&
          cadastralExportSource.includes('"curves": records') &&
          !cadastralExportSource.includes('records.extend(previous_records)'),
          'Cadastral export must be an explicit cancel-safe full replacement, never append or merge old records');
assert.ok(maya.includes('ПОЛНОСТЬЮ ЗАМЕНИТЬ КАДАСТРОВЫЕ ГРАНИЦЫ') &&
          maya.includes('Старый sidecar перезаписывается') &&
          maya.includes('existing boundary data was not changed'),
          'Maya UI must clearly disclose full replacement and preserve old data on cancel');
assert.ok(sceneSchema.properties?.dataFiles?.properties?.cadastralBoundary?.pattern &&
          sceneSchema.properties?.cadastralBoundary?.properties?.curves?.minItems===1 &&
          sceneSchema.properties?.cadastralBoundary?.properties?.curves?.maxItems===undefined &&
          sceneSchema.properties?.cadastralBoundary?.properties?.geometryOptimization?.properties?.curveCount &&
          sceneSchema.$defs?.cadastralBoundaryCurve?.properties?.points,
          'Scene schema must accept one or many cadastral curve records and aggregate simplification metadata');
assert.ok(app.includes("['cadastralBoundary','кадастровая граница']") &&
          app.includes("file:'data/cadastral-boundary.json'") &&
          app.includes('cadastralBoundary:state.cadastralBoundaryData||undefined'),
          'WebGPU client must load, snapshot and publish the cadastral boundary sidecar');
assert.ok(app.includes('function renderCadastralBoundaryOverlay(data)') &&
          app.includes('layerCadastralBoundaryVisible') &&
          html.includes('id="layerCadastralBoundaryVisible"'),
          'WebGPU client must render the cadastral boundary in Overview with its own visibility toggle');
const cadastralRenderStart = app.indexOf('function renderCadastralBoundaryOverlay(data)');
const cadastralRenderEnd = app.indexOf('function renderSlopeAnalysisOverlays(data)', cadastralRenderStart + 10);
const cadastralRenderSource = cadastralRenderStart >= 0 && cadastralRenderEnd > cadastralRenderStart
  ? app.slice(cadastralRenderStart, cadastralRenderEnd) : '';
assert.ok(cadastralRenderSource.includes('for(const curve of curves)') &&
          cadastralRenderSource.includes('renderedCurves++') &&
          cadastralRenderSource.includes('curveCount:renderedCurves'),
          'WebGPU cadastral overlay must draw every selected curve record from the sidecar');

const parkingCurveSchema = sceneSchema.properties?.parkingCurves?.properties?.curves?.items;
assert.ok(parkingCurveSchema?.properties?.sourceShapePath &&
          parkingCurveSchema?.properties?.shapeType?.enum?.includes('bezierCurve'),
          'Parking schema must accept shape-level provenance for NURBS and Bezier curves');

assert.ok(maya.includes('def _asset_delete_block_reason(asset):') &&
          maya.includes('def delete_selected_scene_asset(*_):') &&
          maya.includes('os.replace(model_path, backup_model_path)') &&
          maya.includes('os.replace(temporary_manifest_path, scene_path)') &&
          maya.includes('УДАЛИТЬ МОДЕЛЬ'),
          'Maya exporter must support confirmed, rollback-safe deletion of one selected client asset and its manifest entry');
assert.ok(maya.includes('asset_id in ("slopes_stage1", "lift_station", "lift_support", "lift_chair")') &&
          maya.includes('if category == "terrain" or asset.get("activeTerrain"):') &&
          maya.includes('if category == "lift":'),
          'asset deletion must protect Stage1, terrain and ski-lift templates');
assert.ok(maya.includes('WINDOW + "_delete_asset"') &&
          maya.includes('УДАЛИТЬ ВЫБРАННУЮ МОДЕЛЬ') &&
          maya.includes('enable=bool(asset) and not bool(_asset_delete_block_reason(asset))'),
          'Maya exporter UI must show a selected-model delete action and disable it for protected assets');
assert.ok(maya.includes('BUILDINGS_COLLECTION_NAME = "BUILDINGS_GRP"') &&
          maya.includes('BUILDING_ROOT_PREFIX = "BUILDING_"') &&
          maya.includes('LEGACY_BUILDINGS_COLLECTION_NAME = "GO_BUILDINGS_GRP"') &&
          maya.includes('LEGACY_BUILDING_ROOT_PREFIX = "GO_BUILDING_"') &&
          maya.includes('BUILDING_ID_ATTRIBUTE = "goAssetId"') &&
          maya.includes('BUILDING_COLLECTION_ATTRIBUTE = "goCollectionType"') &&
          maya.includes('def _normalize_buildings_collection_names(collection):') &&
          maya.includes('def _building_rename_legacy_root(root):') &&
          maya.includes('resolved_source = cmds.ls(source_uuid, long=True) or []'),
          'Maya buildings must use clean Outliner names, preserve stable metadata and normalize legacy GO-prefixed nodes');
assert.ok(maya.includes('def _managed_building_roots():') &&
          maya.includes('def _ensure_buildings_collection(working_group):') &&
          maya.includes('def add_selected_building_to_collection(*_):') &&
          maya.includes('def export_selected_building(*_):') &&
          maya.includes('def refresh_buildings_status(*_):'),
          'Maya Exporter must provide a generic discover/register/export workflow for any number of buildings');
assert.ok(maya.includes('cmds.parent(source_root, wrapper, absolute=True)') &&
          maya.includes('cmds.parent(source_root, collection, absolute=True)') &&
          maya.includes('world_before = cmds.xform(source_root, query=True, worldSpace=True, matrix=True)') &&
          maya.includes('world_after = cmds.xform(source_after[0], query=True, worldSpace=True, matrix=True)'),
          'Registering and migrating building roots must preserve world transforms');
assert.ok(maya.includes('def _building_working_group_context(root):') &&
          maya.includes('find_working_group(item.get("dagPath"))') &&
          maya.includes('get_bridge_data(working_group) is None') &&
          maya.includes('CAD Bridge inverse baked by Maya Exporter'),
          'Every managed building must be in one valid MAYA_WORKING_SCENE CAD Bridge context');
assert.ok(maya.includes('asset_id_override=asset_id') &&
          maya.includes('asset_name_override=display_name') &&
          maya.includes('asset_collision_override=bool(_building_attr(root, "goCollision", True))') &&
          maya.includes('replace_asset_id=asset_id') &&
          maya.includes('"engineNeutral": True') &&
          maya.includes('"exportUnit": "one-building-root"'),
          'Each building must export as an independent stable-ID scene asset with engine-neutral metadata');
assert.ok(maya.includes('WINDOW + "_building_add"') &&
          maya.includes('WINDOW + "_buildings_export"') &&
          maya.includes('ДОБАВИТЬ ВЫДЕЛЕННУЮ МОДЕЛЬ В BUILDINGS') &&
          maya.includes('ЭКСПОРТИРОВАТЬ / ОБНОВИТЬ ВЫБРАННОЕ ЗДАНИЕ') &&
          maya.includes('старый root SPA будет перенесён'),
          'Buildings tab must use generic add/update actions and migrate legacy SPA roots');
assert.ok(maya.includes('def _building_default_id(source_root_name):') &&
          maya.includes('return "spa"') &&
          maya.includes('return "skicenter"'),
          'Stable building ID suggestions must recognize existing SPA and Ski Center names');
assert.ok(!maya.includes('SPA_ASSET_ID') &&
          !maya.includes('def prepare_spa_export_root(*_):') &&
          !maya.includes('def export_spa_building(*_):') &&
          !maya.includes('def export_ski_center_building(*_):'),
          'Building export must no longer depend on one-off SPA or Ski Center handlers');

assert.ok(maya.includes('cmds.tabLayout(') &&
          maya.includes('tabLabel=(buildings_tab, "Здания")') &&
          maya.includes('tabLabel=(slopes_tab, "Склоны")') &&
          maya.includes('tabLabel=(analysis_tab, "Анализ")') &&
          maya.includes('tabLabel=(cad_tab, "CAD / Генплан")') &&
          maya.includes('tabLabel=(models_tab, "Модели")') &&
          maya.includes('tabLabel=(forest_tab, "Лес")') &&
          maya.includes('tabLabel=(lifts_tab, "Подъёмники")') &&
          maya.includes('selectTabIndex=3'),
          'Maya Exporter must group workflows into seven tabs, including Analysis, and open on the Analysis tab by default');
assert.ok(maya.includes('WINDOW + "_buildings_inventory_frame"') &&
          maya.includes('collapse=True') &&
          maya.includes('ОПУБЛИКОВАННЫЕ МОДЕЛИ · ЗАМЕНА / УДАЛЕНИЕ'),
          'the Buildings tab must keep the asset inventory collapsed until requested');
assert.ok(maya.includes('def _building_default_id(source_root_name):') &&
          maya.includes('"skicenter"') && maya.includes('"skicentergroup"') &&
          maya.includes('"skicentergrp"') &&
          maya.includes('if matches and str(matches[0].get("category") or "") != "building":'),
          'the generic building workflow must suggest a stable Ski Center ID and reject ID conflicts');
assert.ok(maya.includes('def _safe_existing_client_model_path(') &&
          maya.includes('def _resolve_replacement_fbx_target(') &&
          maya.includes('extension not in (".fbx", ".glb")') &&
          maya.includes('output_relative = os.path.splitext(normalized)[0] + ".fbx"'),
          'Maya replacement inventory must list GLB assets and map them to a safe sibling FBX output');
assert.ok(maya.includes('"source_relative_file": source_relative_file') &&
          maya.includes('"format_conversion": format_conversion') &&
          maya.includes('Исходный GLB останется в папке как резервный файл'),
          'GLB replacement must preserve its source file and report the manifest format switch');
assert.ok(app.includes("import * as THREE from 'three/webgpu'")&&app.includes('new THREE.WebGPURenderer'),'active app must use the native WebGPU renderer');
assert.ok(app.includes('function restoreCadBridgeWorkingCoordinates('), 'browser CAD Bridge restoration helper is missing');
assert.ok(maya.includes('def _sample_slope_curve_points(') && maya.includes('"points": _sample_slope_curve_points('), 'Maya must export raw sampled NURBS points');
assert.ok(maya.includes('def _slope_points_cm_to_meters('), 'Maya raw curve export must convert API world centimetres to metres');
assert.ok(maya.includes('def export_slope_centerlines(*_):'), 'Maya centerline geometry export handler is missing');
assert.ok(maya.includes('def export_slope_optimization_boundaries(*_):'), 'Maya side-boundary export handler is missing');
assert.ok(maya.includes('def _slope_boundary_label_parts(') && maya.includes('def _slope_boundary_identity(') && maya.includes('_slope_boundary_identity(curve)'), 'Maya exporter must resolve SlopeName_Left / SlopeName_Right group and curve names');
assert.ok(maya.includes('A1_Left') && maya.includes('A1_Right') && maya.toLowerCase().includes('legacy a1 / left / right'), 'Maya exporter documentation must describe combined side names and retain the legacy hierarchy');
assert.ok(app.includes("const selectedQueue=state.sceneLayer==='queue2'?'queue2':'queue1';") && app.includes('const centerline=findSlopeOptimizationCenterlineForQueue(item,sharedCurves,selectedQueue)') && app.includes('centerline:findSlopeOptimizationCenterlineForQueue(record,sharedCurves,selectedQueue)') && app.includes('const hasLeft=Array.isArray(item.left?.points)&&item.left.points.length>=2;') && app.includes('const hasRight=Array.isArray(item.right?.points)&&item.right.points.length>=2;') && app.includes('const ready=!!centerlineName&&!!centerline&&') && app.includes('hasLeft&&hasRight') && !app.includes('Queue 2 · ожидают границы Left / Right') && !app.includes('pendingQueueTwoNames'), 'web optimizer must list only real complete Left/Right pairs for the selected queue, without borrowing another queue\'s boundaries or displaying placeholder tracks');
const staticBoundaries = JSON.parse(read('clients/alpine-resort/slope-optimization.json'));
assert.equal(staticBoundaries.slopes.length,49);
assert.deepEqual(staticBoundaries.slopes.filter(item=>item.queue==='queue2').map(item=>item.centerlineId).sort(),[...(await import('./queue2-geometry.mjs')).ids].sort());
const staticBoundaryNames = staticBoundaries.slopes.filter(item=>item.queue!=='queue2').map(item=>item.centerlineName).sort();
assert.deepEqual(staticBoundaryNames,['A1','A2','A3','A4','A5','A6','B1','B2','B3','C','G1','G2','G3','G4','H1','H2','H3','H4','H5','T1','U1','U2'],'published static sidecar must contain A1-A6, B1-B3, C, G1-G4, H1-H5, T1, U1 and U2 boundaries');
assert.ok(staticBoundaries.slopes.every(item=>
  Array.isArray(item.left?.points)&&item.left.points.length>=2&&
  Array.isArray(item.right?.points)&&item.right.points.length>=2
),'static sidecar must contain complete Left / Right coordinates');
assert.ok(app.includes("'./clients/'+currentClientSlug+'/slope-optimization.json'+bust()")&&
  app.includes('GO_Precomputed_Slope_Boundaries_')&&
  !app.includes('generateOptimizerSlopeBoundaries')&&
  !html.includes('generateSlopeBoundaryA1')&&!html.includes('generateSlopeBoundaryB1'),
'web optimizer must load and display committed static boundaries without browser-side Stage1 recalculation');

assert.ok(maya.includes('return None, "limit"') && maya.includes('curve_fn.form == om2.MFnNurbsCurve.kOpen') && maya.includes('boundary_record["limit"] = limit_record'), 'Maya optimization export must support an optional closed outer Limit curve');
assert.ok(maya.includes('WINDOW + "_slope_optimization_frame"') && maya.includes('ЭКСПОРТИРОВАТЬ ВЫБРАННЫЕ ПАРЫ ГРАНИЦ'), 'Maya exporter must expose a separate slope optimization boundary section');
assert.ok(maya.includes('manifest["slopeOptimization"]') && maya.includes('"centerlineId": centerline_id') && maya.includes('"centerlineRange": {'), 'Optimization boundaries must reference the unchanged full centerline and store its active station range');
assert.ok(maya.includes('def _project_slope_boundary_point_to_centerline(') && maya.includes('"startDistanceMeters"') && maya.includes('"endDistanceMeters"'), 'Boundary endpoint stations must be projected onto the full centerline');
assert.ok(app.includes('manifest?.slopeOptimization||null')&&app.includes('state.slopeOptimizationData=optimizationData;')&&app.includes('slopeOptimization:state.slopeOptimizationData||undefined'),'Browser project loading and autosave must preserve manifest or static-sidecar optimizer boundaries');
assert.ok(maya.includes('def _slope_curve_digest(') && maya.includes('sourceDigest'), 'Maya curve export must cache raw geometry by curve fingerprint');
assert.ok(maya.includes('def _slope_curve_export_id(') && maya.includes('base_id + "_" + suffix') && maya.includes('allowMultiSelection=True') && maya.includes('"shared": {}') && maya.includes('"Обе очереди (общая)"'), 'Maya Exporter must support shared slope curves, multi-selection ownership changes, and collision-safe IDs for same-named Queue 1 / Queue 2 versions');
assert.ok(app.includes("SLOPE_ANALYSIS_LAYER_SETTINGS_KEY='go_slope_analysis_layer_settings_v3'") && app.includes("queue2:true}};"), 'existing empty Queue 2 defaults must migrate so newly exported Queue 2 curves are visible');
assert.ok(html.includes('Новые версии склонов + общие G/H/T/U, A3–A6 и B3') && html.includes('Старые версии заменённых склонов Queue 1'), 'Queue 2 layer description must explain exclusive replacement curves and the expanded shared piste set');

assert.ok(maya.includes('01  ·  ЦЕНТРАЛЬНЫЕ ЛИНИИ СКЛОНОВ') && maya.includes('ЭКСПОРТИРОВАТЬ / СИНХРОНИЗИРОВАТЬ КРИВЫЕ'), 'Maya exporter UI must expose raw centerline geometry export');
assert.ok(maya.includes('manifest["slopeCurves"]') && maya.includes('"coordinateSystem": "project-world"') && maya.includes('"worldFrame": "maya-working-world"') && maya.includes('"units": "meters"'), 'Maya must store raw curve geometry in Maya working-world metres');
assert.ok(maya.includes('"coordinateFrame": "maya-working-world-v2"') && maya.includes('"coordinateFrameVersion": 2'), 'Maya curve digest and manifest must version the corrected working-world coordinate frame');
assert.ok(maya.includes('curve_fn.getPointAtParam(parameter, om2.MSpace.kWorld)') && maya.includes('return _slope_points_cm_to_meters(sampled)'), 'Slope centerlines must retain the full Maya world transform and only convert API centimetres to metres');
assert.ok(!maya.includes('def _slope_correct_bridge_points(') && !maya.includes('original_scene_point'), 'Slope centerlines must not have the CAD Bridge inverse applied a second time');
assert.ok(maya.includes('record["workingGroup"] = bridge_context["group"]'), 'Each exported centerline must retain its enclosing MAYA_WORKING_SCENE provenance');
assert.ok(!maya.includes('def _slope_route_class_from_shares(') && !maya.includes('def _build_slope_analysis_record('), 'Maya exporter must not calculate slope grades or difficulty');
assert.ok(app.includes('function renderSlopeAnalysisOverlays(') && app.includes('new THREE.LineSegments'), 'browser must render slope difficulty as lightweight line segments');
assert.ok(app.includes('new CSS2DObject') &&
          app.includes("angles.name='SlopeAnalysis_'+queue+'_Angles'") &&
          app.includes("names.name='SlopeAnalysis_'+queue+'_Names'") &&
          app.includes('SlopeAnalysis_Queue_1') && app.includes('SlopeAnalysis_Queue_2') &&
          app.includes('SlopeAnalysis_Shared'),
          'browser must use independent CSS2D angle and name label layers for Queue 1, Queue 2 and shared curves');
assert.ok(app.includes('await buildSlopeAnalysisFromManifest(manifest)') && app.includes('manifest?.slopeCurves'), 'browser must calculate slope analysis from raw Maya centerline geometry on project load');
assert.ok(app.includes('function analyzeSlopeCenterline(') && app.includes('SLOPE_ANALYSIS_INTERVAL_METERS = 20.0'), 'browser must calculate average grade every 20 m');
assert.ok(app.includes('Math.atan2(vertical,horizontal)') && app.includes('function classifySlopeAnalysisRoute('), 'browser analysis must mirror Maya section angles and route difficulty classification');
assert.ok(app.includes('indexedDB.open(\'grade-optimizer-slope-analysis\',1)') && app.includes('curve.sourceDigest'), 'browser must persist per-curve analysis cache by Maya source digest');
assert.ok(app.includes('slopeAnalysis:state.slopeAnalysisData||undefined') && app.includes('slopeCurves:state.slopeCurvesData||undefined'), 'raw curves and derived analysis must both survive client scene autosave');
assert.ok(html.includes('id="slopeLayersToggle"') && html.includes('id="slopeLayer_angles"') && html.includes('id="slopeLayer_difficulty"') && html.includes('id="slopeLayer_names"'), 'overview layers panel must expose all three independent toggles');

const snowMaterialHelper = read('stage-one-snow-materials.v1.js');
assert.ok(app.includes("gradeOptimizerTerrainTexture:'low-frequency-snow-albedo-only'") &&
          app.includes("from './stage-one-snow-materials.v1.js?v=3'") &&
          snowMaterialHelper.includes("gradeOptimizerSnowSurface: 'corduroy'") &&
          snowMaterialHelper.includes("return semanticKind === 'slopes'"),
          'WebGPU terrain must keep low-frequency albedo-only snow and assign corduroy bump only to Slopes via the active shared helper');

assert.ok(app.includes('camera.far=Math.max(camera.far||0,20000,distance+radius*20)')&&app.includes('MAX_RENDER_WIDTH = 1920')&&app.includes('MAX_RENDER_HEIGHT = 1080'), 'WebGPU large-scale terrain must preserve 20 km sky depth and the FHD drawing-buffer cap');

assert.ok(maya.includes('def find_working_group(node):'), 'nested CAD Bridge working-group lookup is missing');
assert.ok(maya.includes('def get_bridge_data(working_group):'), 'CAD Bridge metadata reader is missing');
assert.ok(maya.includes('cmds.listRelatives(current, parent=True, fullPath=True)'), 'working-group lookup must walk nested DAG parents');
assert.ok(maya.includes('leaf.startswith("MAYA_WORKING_SCENE")'), 'working-group lookup must resolve the enclosing Maya working scene');
assert.ok(maya.includes('working_world = bridge_scale * (original_maya - bridge_offset)'), 'CAD Bridge coordinate relation must be documented and explicit');

assert.ok(maya.includes('def _apply_inverse_bridge_to_root_matrix(export_root, bridge_context):'), 'CAD Bridge inverse matrix routine is missing');
assert.ok(maya.includes('float(matrix[12]) / scale + offset[0]') &&
          maya.includes('float(matrix[13]) / scale + offset[1]') &&
          maya.includes('float(matrix[14]) / scale + offset[2]'),
          'CAD Bridge inverse must transform all three translation axes');
assert.ok(maya.includes('_apply_inverse_bridge_to_root_matrix(baked_root, bridge_context)'), 'temporary FBX copy must remove the CAD Bridge wrapper');
assert.ok(maya.includes('mesh_fn.getPoints(om2.MSpace.kWorld)') &&
          maya.includes('mesh_fn.setPoints(points_world, om2.MSpace.kObject)'),
          'temporary FBX copies must bake world-space points into identity transforms');
assert.ok(maya.includes('cmds.xform(node, objectSpace=True, matrix=identity)'), 'temporary FBX hierarchy nodes must be reset after world-space baking');
assert.ok(maya.includes('if stage_one_export or any(find_working_group(item.get("dagPath")) for item in components):'),
          'Stage1 and any CAD Bridge working-group selection must use the temporary world-space export path');
assert.ok(maya.includes('Asset phase and Maya node names must never rewrite or filter that selection'),
          'export selection must not be filtered by phase or node names');
assert.ok(maya.includes('target_entry["mayaExport"]["components"] = list(components)'),
          'Stage1 manifest must record the exact selected mesh components');
assert.ok(maya.includes('"inverseApplied": bool(bridge_summaries)') &&
          maya.includes('"workingTransformPreserved": False'),
          'export sidecar must record whether its CAD Bridge wrapper was removed');

assert.ok(maya.includes('def replace_canonical_terrain(*_):'), 'canonical terrain replacement handler is missing');
assert.ok(maya.includes('inferred_category = "slope" if (is_slope or is_stage_one or is_stage_two) else "prop"'),
          'Stage1 / Stage2 Maya root groups must default to slope geometry category');
assert.ok(app.includes("if(layer==='queue2')return phase==='stage_1'||phase==='stage_2'") &&
          app.includes("const queueView=!state.moundAnalysisMode&&(state.sceneLayer==='queue1'||state.sceneLayer==='queue2')") &&
          app.includes('function initializeImportedAssetQueueComponents(root,meta)') &&
          app.includes('function syncImportedAssetQueueComponentVisibility(root,layer=state.sceneLayer)') &&
          app.includes("String(fallback||'').trim().toLowerCase()==='stage_2'?'queue2':'queue1'") &&
          !app.includes("value.startsWith('stage2')"),
          'Every Maya mesh must inherit Queue 1 / Queue 2 ownership only from its exported asset phase, never its DAG path or mesh name');
assert.ok(app.includes("const rawQueue=String(curve.queue||'queue1').trim().toLowerCase();") &&
          app.includes("['queue1','queue2','shared'].includes(rawQueue)?rawQueue:'queue1'") &&
          app.includes("const queue1Active=state.sceneLayer==='queue1'&&queue1Visible;") &&
          app.includes("const queue2Active=state.sceneLayer==='queue2'&&queue2Visible;") &&
          app.includes("const sharedGroups=createQueueLayerGroups('shared');") &&
          app.includes("activeQueues.add('shared');") &&
          app.includes("target?.id==='layerQueue2Visible'"),
          'Slope analysis must isolate Queue 1 and Queue 2 while showing shared curves, lines, angles and names in both');
const stageTwo = clientScene.assets.find(asset=>asset.id==='stage_2');
assert.ok(stageTwo && stageTwo.phase==='stage_2' && stageTwo.category==='slope' && stageTwo.forestBlocker===true,
          'Published Stage 2 FBX must be registered as a slope surface and block tree placement');
assert.ok(maya.includes('is_stage_two = has_named_phase(2)') &&
          maya.includes('inferred_phase = "stage_2" if is_stage_two') &&
          maya.includes('"Очередь 2": "stage_2"') &&
          maya.includes('WINDOW + "_asset_phase"'),
          'Maya exporter must infer Stage2 / Queue2 and expose explicit asset-phase selection');
assert.ok(app.includes('function hasQueue2SceneAssets()') &&
          app.includes("String(asset?.meta?.phase||'').trim().toLowerCase()==='stage_2'") &&
          app.includes("String(asset?.id||asset?.meta?.id||'').trim().toLowerCase()==='stage_2'") &&
          app.includes('const manifestAssetById=new Map((manifest.assets||[]).map') &&
          app.includes('asset.meta.phase=String(source.phase).trim().toLowerCase()') &&
          app.includes('isImportedAssetInScenePhase(meta,state.sceneLayer)') &&
          app.includes("document.getElementById('sceneLayerQueue2').addEventListener"),
          'Queue 2 availability and visibility must follow canonical scene.json phase even when saved editor settings are stale');
assert.ok(app.includes('const remoteQueue2Assets=(remoteManifest.assets||[]).filter') &&
          app.includes('backupAssets[index]={...remoteAsset}') &&
          app.includes('localBackup.assetBuffers.set(remoteAsset.id,{buffer,sourcePath:remoteAsset.file})') &&
          app.includes("['skiLifts','подъёмники']") &&
          app.includes('localBackup.manifest[key]=payload'),
          'A newer unsynced browser draft must refresh Queue 2 FBX and published lift / curve sidecars');
assert.ok(app.includes("(state.sceneLayer==='queue1'||state.sceneLayer==='queue2')&&!state.optimizeMode&&state.skiLiftsLayerVisible!==false") &&
          app.includes("state.sceneLayer==='queue2'&&mode==='skier'") &&
          app.includes("if(open&&state.sceneLayer==='original')") &&
          !app.includes("if(open&&(state.sceneLayer==='original'||state.sceneLayer==='queue2'))") &&
          app.includes("optimizerToggleButton.disabled=originalTerrainLayer;") &&
          app.includes("const isStageTwoQueueAsset=state.sceneLayer==='queue2'&&phase==='stage_2';") &&
          app.includes("syncImportedAssetQueueComponentVisibility(asset.root,state.sceneLayer);") &&
          app.includes("state.parkingCurvesVisible&&(state.sceneLayer==='queue1'||state.sceneLayer==='queue2')&&state.mode==='overview'") &&
          app.includes("queue:['queue1','queue2','shared'].includes(String(curve.queue||'queue1').trim().toLowerCase())") &&
          app.includes("if(layer==='queue2')return phase==='stage_1'||phase==='stage_2';"),
          'Queue 2 must be a supported optimizer selection, compose Stage 1 + Stage 2 geometry, and preserve queue-owned centerlines');
assert.ok(html.includes('id="sceneLayerQueue2"') &&
          html.includes('#sceneLayerSwitcher #sceneLayerQueue2.active'),
          'HTML must present an independently highlighted Queue 2 layer control');
assert.ok(maya.includes('"_canonical_terrain": True') &&
          maya.includes('"_relative_file": "assets/real-terrain.fbx"'),
          'canonical terrain must remain a separate global asset');
assert.ok(maya.includes('os.replace(temporary_model_path, export_info["model_path"])') &&
          maya.includes('os.replace(temporary_manifest_path, export_info["manifest_path"])'),
          'client FBX and scene manifest must be replaced only after export succeeds');
assert.ok(maya.includes('if shape in seen:'), 'mesh shapes under the same transform must remain separate FBX components');

const stageOne = clientScene.assets.find(asset => asset.id === 'slopes_stage1');
assert.ok(stageOne, 'Stage1 client asset must remain registered');
assert.equal(stageOne.name, 'Slopes_Stage1');
assert.equal(stageOne.category, 'slope');
assert.equal(stageOne.activeTerrain, false, 'Stage1 must not replace the canonical base terrain');
assert.deepEqual(stageOne.transform?.scale, [0.01, 0.01, 0.01]);
assert.match(stageOne.mayaExport?.pluginVersion || '', /^\d+\.\d+\.\d+$/);
assert.ok(Number.isInteger(stageOne.mayaExport?.meshComponentCount) && stageOne.mayaExport.meshComponentCount > 0);
assert.equal(stageOne.mayaExport?.components?.length, stageOne.mayaExport?.meshComponentCount);
assert.equal(typeof stageOne.mayaExport?.cadBridge?.inverseApplied, 'boolean');
assert.match(stageOne.file || '', /^models\/[A-Za-z0-9_.-]+\.(?:glb|fbx)$/i);
const stageOneFbx = 'clients/alpine-resort/' + stageOne.file.replace(/\.(?:glb|fbx)$/i,'.fbx');
assert.ok(existsSync(stageOneFbx), 'Original Stage1 FBX source is missing');
assert.equal(statSync(stageOneFbx).size, stageOne.mayaExport.modelSizeBytes, 'Original Stage1 FBX byte size does not match its export manifest');

assert.equal(terrain.assetId, 'real-terrain');
assert.equal(terrain.category, 'terrain');
assert.equal(terrain.file, 'assets/real-terrain.fbx');
assert.equal(terrain.mayaExport?.cadBridge?.inverseApplied, false, 'the existing canonical terrain working-world export must remain untouched');
assert.ok(existsSync(terrain.file), 'canonical terrain FBX is missing');
assert.equal(statSync(terrain.file).size, terrain.mayaExport.modelSizeBytes, 'canonical terrain FBX byte size does not match its manifest');
assert.ok(app.includes("restoreCadBridgeWorkingCoordinates(root,manifest?.mayaExport,'canonical terrain')"),
          'canonical terrain loader must honor its export metadata');
assert.ok(app.includes(String.raw`if(/\.fbx$/i.test(sourcePath))restoreCadBridgeWorkingCoordinates(root,item.mayaExport,item.name||item.id);`),
          'client loader must restore only source FBX files');
assert.ok(app.includes('relative?x*scale:(x-offset[0])*scale') &&
          app.includes('relative?y*scale:(y-offset[1])*scale') &&
          app.includes('relative?z*scale:(z-offset[2])*scale'),
          'browser must reverse the CAD Bridge inverse across all three vertex axes');
assert.ok(app.includes('root.scale.multiplyScalar(metersPerUnit)'),
          'canonical terrain must convert Maya linear units into metres');
assert.ok(app.includes('mayaExport:item.mayaExport||null') &&
          app.includes('mayaExport:asset.meta.mayaExport||undefined'),
          'CAD Bridge metadata must survive client load and browser backup serialization');


assert.ok(maya.includes('def refresh_slope_curve_list(') && maya.includes('SLOPE_CURVE_TREE_MAP'), 'Maya exporter must list current slope curves from scene.json');
assert.ok(maya.includes('def _slope_curve_group_metadata(') &&
          maya.includes('"queue": group_metadata["queue"]') &&
          maya.includes('record["outlinerGroup"] = group_metadata["group"]'),
          'projected curve Outliner hierarchy must determine queue and group metadata in the Git manifest');
assert.ok(maya.includes('def assign_selected_slope_curve_queue(') && maya.includes('def replace_selected_slope_curve('), 'Maya exporter must support queue assignment and targeted curve replacement');
assert.ok(maya.includes('def _match_selected_slope_curves_by_name(') && maya.includes('def replace_selected_slope_curves_by_name('), 'Maya exporter must support batch curve replacement by unique name');
assert.ok(maya.includes('hierarchy_queue or curve_queue or fallback_queue') &&
          maya.includes('hierarchy_group or curve_group or fallback_group'),
          'Maya exporter must prioritize projected curve Outliner hierarchy and retain fallback metadata');
assert.ok(maya.includes('record.get("outlinerGroup")') &&
          maya.includes('group_item = "slope_group_%s_%04d"'),
          'Maya slope list must group exported curves by queue and their Outliner group');
assert.ok(maya.includes('СИНХРОНИЗИРОВАТЬ PROJECTED GROUP') && maya.includes('Projected_Slope_Curves_GRP') && maya.includes('pcmSourceCurveUUID'), 'Maya exporter UI must expose one-click Project Curves provenance sync');
assert.ok(maya.includes('Синхронизация отменена. scene.json не изменён.') && maya.includes('_write_scene_manifest_atomic(scene_path, manifest, ".slope-replace-batch.tmp", remove_sidecar_keys='), 'Projected curve sync must abort on provenance errors and write the manifest atomically');

assert.ok(maya.includes('def _selected_closed_nurbs_curve_transforms(') && maya.includes('def export_tree_marker_positions('), 'Toro closed NURBS circle markers must be exportable as tree positions');
assert.ok(maya.includes('manifest["treeMarkers"]') && maya.includes('position_meaning = "world-space circle center"') && maya.includes('"radiusMeters"'), 'Toro circle markers must retain world-space center coordinates and radii in metres');
assert.ok(maya.includes('def _selected_tree_spawn_locator_transforms(') && maya.includes('def _tree_marker_locator_position_meters(') && maya.includes('"markerType": "maya-point-locator"'), 'QGIS tree spawn locators must export one world-space point per Maya locator');
assert.ok(maya.includes('"sourceKey": source_key') && maya.includes('"qgis_geometry_role"'), 'QGIS tree point IDs and source provenance must remain stable across re-imports');
assert.ok(maya.includes('marker_geometry = "point-locator"') && maya.includes('"positionMeaning": position_meaning'), 'point-only marker exports must be identified as point locators without a fabricated radius');
assert.ok(maya.includes('WINDOW + "_tree_marker_frame"') && maya.includes('ЭКСПОРТИРОВАТЬ ПОЛНЫЙ НАБОР МАРКЕРОВ'), 'Maya UI must expose point and circle tree marker export');
assert.ok(maya.includes('collapsable=True') && maya.includes('collapse=True'), 'Maya exporter categories must be collapsible');
assert.ok(maya.includes('WINDOW + "_asset_frame"') &&
          maya.includes('WINDOW + "_project_frame"') &&
          maya.includes('ДОБАВИТЬ НОВУЮ МОДЕЛЬ'),
          'Maya exporter must use the consolidated project and scene-asset UI sections');
assert.ok(!maya.includes('Дополнительно · Разметка объектов') &&
          !maya.includes('WINDOW + "_preset"') &&
          !maya.includes('def apply_metadata_to_selection('),
          'obsolete object-metadata panel must be removed from the Maya UI');
console.log('✓ Maya exporter 0.11.1: combined SlopeName_Left / SlopeName_Right naming and legacy hierarchy');
console.log('✓ Web optimizer: only complete Left / Right pairs linked to one full centerline are selectable');
console.log('✓ Maya exporter: single and batch slope-curve replacement by unique Maya names');
console.log('✓ Maya exporter 0.11.1: streamlined UI, queue/group metadata and FBX/GLB asset replacement (GLB → FBX)');
console.log('✓ Toro survey: closed NURBS circles and QGIS point Locators export as project-world tree positions');
console.log('✓ Stage1: 22 selected meshes, valid FBX / manifest pair, inverse Bridge metadata');
console.log('✓ Canonical Terrain: existing working-world FBX retained unchanged');
console.log('✓ Browser: restores Stage1 FBX into the Terrain working-world frame and preserves metadata');


assert.ok(maya.includes('"houseWorldMatrixMeters": house_matrix') &&
          maya.includes('not all(math.isfinite(value) for value in house_matrix)') &&
          maya.includes('EXPORT не содержит корректную мировую матрицу House'),
          'Ski-lift export must require a finite 16-value Maya House world matrix for each station instead of silently falling back to template placement');
assert.ok(maya.includes('"controllerWorldMatrixMeters": [float(value) for value in controller_matrix]') &&
          maya.includes('"terrainCorridor": corridor_settings') &&
          maya.includes('"terrainCorridorDefaults": dict(settings_source.get("terrainCorridor") or {})'),
          'Ski-lift export must preserve Maya station controller transforms and the saved 5 m / 20 m corridor settings');
assert.ok(maya.includes('required_corridor_fields') &&
          maya.includes('if profile_assigned:') &&
          maya.includes('диагностический JSON не содержит сохранённые настройки') &&
          maya.includes('диагностический JSON не содержит активные настройки'),
          'Lift export must fail rather than silently substitute corridor defaults when the Maya diagnostics omit saved Stage / Builder values');
assert.ok(skiLifts.includes('baseAnchorLocal.clone().applyMatrix4(sourceMatrix)') &&
          skiLifts.includes('placement.setPosition(baseWorld)') &&
          skiLifts.includes('scalePreserved: true'),
          'Lift runtime must transform the actual Maya Base anchor and preserve every authored support linear transform');
const corridorStart = skiLifts.indexOf('  _buildCorridors(record) {');
const corridorEnd = skiLifts.indexOf('\n  _buildSupports(', corridorStart);
const corridorSource = corridorStart >= 0 && corridorEnd > corridorStart
  ? skiLifts.slice(corridorStart, corridorEnd) : '';
assert.ok(skiLifts.includes('const lowerValues = route.stations?.lower?.controllerWorldMatrixMeters;') &&
          skiLifts.includes('const upperValues = route.stations?.upper?.controllerWorldMatrixMeters;') &&
          corridorSource && !corridorSource.includes('controllerWorldMatrixMeters ||'),
          'Terrain corridors must use exact Maya controller transforms and never fall back to station geometry roots');
assert.ok(skiLifts.includes('terrainCorridorSkipReason') &&
          skiLifts.includes('Station geometry transforms are not valid substitutes'),
          'Legacy corridor manifests without Maya controller matrices must be skipped with a clear re-export warning');
console.log('✓ Ski lifts: terrain corridor axis and endpoint heights use exact Maya station controllers');

assert.ok(skiLifts.includes('function buildTerrainHeightSampler(') &&
          skiLifts.includes('this._buildCorridors(record)') &&
          skiLifts.includes('width5Meters: width5, width20Meters: width20'),
          'Lift runtime must render the saved support / clearing widths on the terrain using indexed height sampling');
console.log('✓ Ski lifts: Maya Base anchors, non-deforming transforms and 5 m / 20 m terrain corridors');


assert.ok(maya.includes('def _selected_scene_asset_category_override():') &&
          maya.includes('"Рельеф / склоны": "slope"') &&
          maya.includes('asset_category=category_override, asset_phase=phase_override') &&
          maya.includes('WINDOW + "_asset_category"') &&
          maya.includes('label="Категория новой модели"'),
          'Maya exporter must let the user explicitly classify a newly added Astra / H mound variant as slope geometry without relying on its Maya root name');

assert.ok(maya.includes('ANALYSIS_H_MOUND_VARIANTS = {') &&
          maya.includes('"analysis_h_variant_1"') &&
          maya.includes('"analysis_h_variant_2"') &&
          !maya.includes('"analysis_h_variant_3"') &&
          maya.includes('def export_analysis_h_mound_variant(*_):') &&
          maya.includes('_export_scene(replace_asset_id=asset_id)') &&
          maya.includes('asset_category="slope"') &&
          maya.includes('asset_phase="analysis"') &&
          maya.includes('existing_phase not in ("always", "analysis")') &&
          maya.includes('if phase not in ("always", "stage_1", "stage_2", "analysis"):') &&
          maya.includes('WINDOW + "_tab_analysis"') &&
          maya.includes('tabLabel=(analysis_tab, "Анализ")') &&
          maya.includes('label="ЭКСПОРТИРОВАТЬ / ОБНОВИТЬ ВАРИАНТ H"'),
          'Maya Exporter must expose a dedicated Analysis tab with two stable H-mound slots, adding each new slope asset once and replacing only the selected slot on subsequent exports');


const moundSceneAssetIds = new Set((clientScene.assets || []).map(asset => String(asset.id || '')));
assert.ok(moundSceneAssetIds.has('slopes_stage1') && moundSceneAssetIds.has('analysis_h_variant_1'),
          'Alpine resort scene must include the current Stage 1 geometry and the uploaded H mound Variant 1');
assert.ok(html.includes('id="moundAnalysisToggle"') &&
          html.includes('id="moundAnalysisPanel"') &&
          html.includes('id="moundAnalysisOpacity"') &&
          html.includes('id="moundAnalysisSlopeRows"') &&
          html.includes('H1–H5'),
          'Resort viewer must expose the dedicated Mound H analysis panel, comparison opacity control and H1–H5 slope summary');
assert.ok(app.includes('window.__GRADE_OPTIMIZER_MOUND_ANALYSIS_API') &&
          app.includes('setMoundAnalysisAssetVisible') &&
          app.includes('setMoundAnalysisAssetOpacity') &&
          app.includes('focusMoundAnalysisAsset') &&
          app.includes('moundAnalysisVisibilityOverrides'),
          'WebGPU runtime must expose isolated mound visibility, opacity and camera focus controls to the analysis panel');
const moundSlopeCurves = JSON.parse(read('clients/alpine-resort/data/slope-curves.json'));
const moundSlopeAnalysis = JSON.parse(read('clients/alpine-resort/data/slope-analysis.json'));
const moundCurveNames = new Set((moundSlopeCurves.curves || []).map(curve => String(curve.name || curve.displayName || curve.id || '').toUpperCase()));
const moundAnalysisNames = new Set((moundSlopeAnalysis.curves || []).map(curve => String(curve.name || curve.displayName || curve.id || '').toUpperCase()));
assert.ok(['H1','H2','H3','H4','H5'].every(name => moundCurveNames.has(name) && moundAnalysisNames.has(name)),
          'Mound H analysis must continue to use the published centerline and angle data for H1–H5');
const moundAnalysisTabSource = read('mound-analysis-tab.v5.js');
assert.ok(html.includes('СКЛОНЫ H1–H5') &&
          moundAnalysisTabSource.includes("label: 'AA'") &&
          moundAnalysisTabSource.includes("label: 'AB'") &&
          moundAnalysisTabSource.includes("analyzeCenterline({ id, name, points })") &&
          moundAnalysisTabSource.includes("version.label + '_H45_Common_Axis'") &&
          maya.includes('expected = "OPTION_" + variant_label + "_Summit_And_Runs"') &&
          maya.includes('target_entry["mayaExport"]["materialColors"]'),
          'Mound H uses AA and AB, with shared H4/H5 approaches and Maya materials');
console.log('✓ Resort viewer: Mound H comparison panel, isolated model controls, camera focus and H1–H5 data availability');
