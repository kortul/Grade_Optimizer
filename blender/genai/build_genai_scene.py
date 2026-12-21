#!/usr/bin/env python3
"""
Build a geometry-faithful, clay-only Blender staging scene for GenAI image workflows.

Run from the repository root:
  blender --background --python blender/genai/build_genai_scene.py -- --stage both
  blender --background --python blender/genai/build_genai_scene.py -- --stage stage2 --render

Maya remains the source of truth. This script only reads published Maya exports and
never writes back to Maya or changes the source FBX files.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

SCRIPT_PATH = Path(__file__).resolve()
sys.path.insert(0, str(SCRIPT_PATH.parent))
from ai_scene_api import write_scene_inventory

DEFAULT_REPO_ROOT = SCRIPT_PATH.parents[2]
OUTPUT_DIR = SCRIPT_PATH.parent / "scene"

CLAY_COLORS = {
    "terrain": (0.34, 0.39, 0.44, 1.0),
    "stage1": (0.67, 0.70, 0.72, 1.0),
    "stage2": (0.52, 0.57, 0.62, 1.0),
    "building": (0.82, 0.83, 0.81, 1.0),
    "lift": (0.28, 0.31, 0.34, 1.0),
    "guide": (0.93, 0.48, 0.13, 1.0),
}


def log(message: str) -> None:
    print("[GradeOptimizer GenAI] " + str(message))


def read_json(path: Path) -> dict:
    if not path.is_file():
        raise FileNotFoundError("Required project file not found: " + str(path))
    with path.open("r", encoding="utf-8") as handle:
        return json.load(handle)


def y_up_to_blender(vector):
    """Convert Grade Optimizer / Three.js Y-up coordinates into Blender Z-up."""
    x, y, z = (float(vector[0]), float(vector[1]), float(vector[2]))
    return (x, -z, y)


def link_only_to_collection(obj, collection):
    for old_collection in list(obj.users_collection):
        old_collection.objects.unlink(obj)
    collection.objects.link(obj)


def new_collection(name: str, parent=None):
    collection = bpy.data.collections.new(name)
    (parent or bpy.context.scene.collection).children.link(collection)
    return collection


def make_clay_material(name: str, color):
    material = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    material.diffuse_color = color
    material.roughness = 1.0
    material.metallic = 0.0
    material.use_nodes = False
    return material


def assign_clay(objects, material):
    for obj in objects:
        if obj.type != "MESH":
            continue
        slots = obj.data.materials
        slots.clear()
        slots.append(material)
        obj.color = material.diffuse_color
        obj.display_type = "SOLID"


def import_fbx_asset(path: Path, collection, asset_id: str, label: str):
    if not path.is_file():
        raise FileNotFoundError("Maya FBX is missing: " + str(path))

    before = set(bpy.data.objects)
    scene = bpy.context.scene
    previous_unit_system = scene.unit_settings.system
    previous_scale_length = scene.unit_settings.scale_length
    try:
        # The Blender 5 FBX importer applies the FBX centimetre UnitScaleFactor
        # even when the scene unit system is NONE. global_scale=100 below cancels
        # that importer conversion so the Maya vertices remain in their exported
        # numeric units. The Grade Optimizer manifest then applies CAD Bridge and
        # the explicit centimetre-to-metre factor exactly once.
        scene.unit_settings.system = "NONE"
        scene.unit_settings.scale_length = 1.0
        if hasattr(bpy.ops.wm, "fbx_import"):
            # Blender 5.0+ ships the new C++ FBX importer. The old
            # bpy.ops.import_scene.fbx add-on is legacy and broken in 5.0.1.
            importer = bpy.ops.wm.fbx_import
            requested_options = {
                "filepath": str(path),
                "global_scale": 100.0,
                "import_colors": "SRGB",
                "use_custom_normals": True,
                "use_custom_props": True,
                "use_custom_props_enum_as_string": True,
                "import_subdivision": False,
                "ignore_leaf_bones": False,
                "validate_meshes": True,
                "use_anim": False,
            }
            importer_name = "wm.fbx_import"
        else:
            # Blender 4.x fallback: Python add-on importer.
            importer = bpy.ops.import_scene.fbx
            requested_options = {
                "filepath": str(path),
                "global_scale": 100.0,
                "use_manual_orientation": False,
                "bake_space_transform": False,
                "use_custom_normals": True,
                "use_image_search": False,
                "use_anim": False,
            }
            importer_name = "import_scene.fbx"

        available_options = {
            prop.identifier
            for prop in importer.get_rna_type().properties
        }
        import_options = {
            key: value
            for key, value in requested_options.items()
            if key in available_options
        }
        skipped_options = sorted(set(requested_options) - set(import_options))
        if skipped_options:
            log("Blender {} ignores unsupported options: {}".format(importer_name, ", ".join(skipped_options)))
        log("Using Blender {} for {}.".format(importer_name, path.name))
        importer(**import_options)
    finally:
        scene.unit_settings.system = previous_unit_system
        scene.unit_settings.scale_length = previous_scale_length
    created = [obj for obj in bpy.data.objects if obj not in before]
    if not created:
        raise RuntimeError("Blender imported no objects from " + str(path))

    root = bpy.data.objects.new("GO_ASSET_ROOT_" + asset_id, None)
    root.empty_display_type = "PLAIN_AXES"
    root.empty_display_size = 8.0
    collection.objects.link(root)

    created_set = set(created)
    top_level = [obj for obj in created if obj.parent not in created_set]
    for obj in created:
        link_only_to_collection(obj, collection)
    for obj in top_level:
        world_matrix = obj.matrix_world.copy()
        obj.parent = root
        obj.matrix_world = world_matrix

    for obj in created:
        if obj.type == "MESH":
            obj.name = asset_id + "__" + obj.name
        elif obj.type == "EMPTY" and obj.name in ("Armature", "RootNode"):
            obj.name = asset_id + "__" + obj.name

    log("Imported {}: {} objects from {}".format(label, len(created), path.name))
    return root, created


def restore_cad_bridge_vertices(objects, maya_export, asset_label: str):
    """
    Mirror Grade Optimizer's restoreCadBridgeWorkingCoordinates():
      vertex = (vertex - originalOffset) * originalScale
    This is performed on mesh-local coordinates before the manifest root transform.
    """
    bridge = (maya_export or {}).get("cadBridge") or {}
    if bridge.get("inverseApplied") is not True:
        return {"applied": False, "meshCount": 0, "vertexCount": 0}

    working_groups = bridge.get("workingGroups") or []
    record = next(
        (
            item for item in working_groups
            if isinstance(item.get("originalOffset"), list)
            and len(item["originalOffset"]) == 3
            and float(item.get("originalScale") or 0) > 0
        ),
        None,
    )
    if record is None:
        raise RuntimeError(
            asset_label + ": CAD Bridge is inverse-applied, but originalOffset/originalScale is missing."
        )

    offset = tuple(float(value) for value in record["originalOffset"])
    scale = float(record["originalScale"])
    mesh_ids = set()
    mesh_count = 0
    vertex_count = 0

    for obj in objects:
        if obj.type != "MESH" or obj.data is None:
            continue
        mesh = obj.data
        mesh_key = mesh.as_pointer()
        if mesh_key in mesh_ids:
            continue
        mesh_ids.add(mesh_key)
        for vertex in mesh.vertices:
            vertex.co.x = (vertex.co.x - offset[0]) * scale
            vertex.co.y = (vertex.co.y - offset[1]) * scale
            vertex.co.z = (vertex.co.z - offset[2]) * scale
            vertex_count += 1
        mesh.update()
        mesh_count += 1

    if mesh_count == 0:
        raise RuntimeError(asset_label + ": CAD Bridge restoration requested, but no mesh vertices were imported.")

    log(
        "{} CAD Bridge restored: {} mesh(es), {:,} vertices.".format(
            asset_label, mesh_count, vertex_count
        )
    )
    return {"applied": True, "meshCount": mesh_count, "vertexCount": vertex_count}


def apply_manifest_transform(root, transform):
    transform = transform or {}
    position = transform.get("position", [0.0, 0.0, 0.0])
    rotation = transform.get("rotation", [0.0, 0.0, 0.0])
    scale = transform.get("scale", [1.0, 1.0, 1.0])

    # The source manifest is in Three.js Y-up coordinates. Convert its translation
    # and Euler rotation to Blender Z-up; scale is axis-independent here.
    root.location = y_up_to_blender(position)
    rx, ry, rz = (float(rotation[0]), float(rotation[1]), float(rotation[2]))
    # Equivalent orientation conversion: R_blender = C * R_yup * C^-1,
    # where C maps the source Y-up frame to Blender's Z-up frame.
    conversion = Matrix.Rotation(math.radians(90.0), 4, "X")
    source_rotation = (
        Matrix.Rotation(rx, 4, "X")
        @ Matrix.Rotation(ry, 4, "Y")
        @ Matrix.Rotation(rz, 4, "Z")
    )
    converted_rotation = conversion @ source_rotation @ conversion.inverted()
    root.rotation_euler = converted_rotation.to_euler("XYZ")
    root.scale = tuple(float(value) for value in scale)


def apply_node_visibility(root, imported_objects, records):
    """Apply manifest path-based visibility overrides, when present."""
    if not records:
        return
    root_children = list(root.children)
    for record in records:
        path = record.get("path")
        visible = record.get("visible")
        if not isinstance(path, list) or not path or not isinstance(visible, bool):
            continue
        node = root
        valid = True
        for child_index in path:
            children = list(node.children)
            if not isinstance(child_index, int) or child_index < 0 or child_index >= len(children):
                valid = False
                break
            node = children[child_index]
        if valid:
            node.hide_viewport = not visible
            node.hide_render = not visible


def import_canonical_terrain(repo_root, terrain_collection, terrain_manifest):
    maya_export = terrain_manifest.get("mayaExport") or {}
    path = repo_root / terrain_manifest.get("file", "assets/real-terrain.fbx")
    root, objects = import_fbx_asset(path, terrain_collection, "real_terrain", "Original Terrain")
    restoration = restore_cad_bridge_vertices(objects, maya_export, "Original Terrain")

    unit = str(maya_export.get("linearUnit", "")).strip().lower()
    unit_to_meters = {"mm": 0.001, "cm": 0.01, "m": 1.0, "in": 0.0254, "ft": 0.3048, "yd": 0.9144}
    if unit not in unit_to_meters:
        raise RuntimeError("Unsupported Maya linear unit in assets/real-terrain.json: " + unit)

    # Match loadCanonicalTerrainFbx(): restoration first, then Maya unit conversion.
    metres = unit_to_meters[unit]
    root.scale = (metres, metres, metres)
    assign_clay(objects, make_clay_material("AI_CLAY_00_Original_Terrain", CLAY_COLORS["terrain"]))
    root["go_asset_id"] = "real_terrain"
    root["go_phase"] = "always"
    root["go_category"] = "terrain"
    root["go_source_file"] = str(path.relative_to(repo_root))
    root["go_coordinate_conversion"] = "Maya {} -> metres ({})".format(unit, metres)
    root["go_cad_bridge_restored"] = bool(restoration["applied"])
    return root, objects


def import_client_assets(repo_root, client_manifest, collection_map, stage_mode):
    imported = {}
    all_objects = []
    for item in client_manifest.get("assets", []):
        if item.get("templateOnly") is True:
            # Lift templates are not placed scene objects; the exact cable routes
            # are added as guide curves below. Do not scatter unplaced templates.
            continue
        asset_id = str(item.get("id") or "").strip()
        rel_path = str(item.get("file") or "").strip()
        if not asset_id or not rel_path:
            continue
        path = repo_root / "clients" / client_manifest["clientId"] / rel_path
        if path.suffix.lower() != ".fbx":
            log("Skipping unsupported non-FBX Maya asset: " + str(path))
            continue

        collection_name = {
            "stage_1": "10_STAGE_1_MAYA_GEOMETRY",
            "stage_2": "11_STAGE_2_MAYA_GEOMETRY",
        }.get(str(item.get("phase") or ""), "20_BUILDINGS_AND_SCENE_ASSETS")
        collection = collection_map.get(collection_name)
        if collection is None:
            collection = new_collection(collection_name)
            collection_map[collection_name] = collection

        root, objects = import_fbx_asset(path, collection, asset_id, item.get("name") or asset_id)
        restoration = restore_cad_bridge_vertices(objects, item.get("mayaExport"), asset_id)
        apply_manifest_transform(root, item.get("transform") or {})
        apply_node_visibility(root, objects, item.get("nodeVisibility") or [])

        category = str(item.get("category") or "").lower()
        if category == "slope":
            material_key = "stage2" if item.get("phase") == "stage_2" else "stage1"
        elif category in ("building", "infrastructure"):
            material_key = "building"
        else:
            material_key = "terrain"
        assign_clay(objects, make_clay_material(
            "AI_CLAY_{}_{}".format(material_key.upper(), asset_id),
            CLAY_COLORS[material_key],
        ))

        root["go_asset_id"] = asset_id
        root["go_phase"] = str(item.get("phase") or "always")
        root["go_category"] = category
        root["go_source_file"] = str(path.relative_to(repo_root))
        root["go_source_scene"] = str((item.get("mayaExport") or {}).get("sourceScene") or "")
        root["go_cad_bridge_restored"] = bool(restoration["applied"])

        phase = str(item.get("phase") or "always")
        if phase == "stage_1":
            root["go_queue"] = "Queue 1"
        elif phase == "stage_2":
            root["go_queue"] = "Queue 2"

        # The website's default visibility is a UI preference, not the AI scene
        # visibility contract. In "both" mode include both queues in the spatial
        # scene, even when Stage 2 defaults to hidden in the browser manifest.
        if phase in ("stage_1", "stage_2"):
            asset_visible = (
                stage_mode == "both" or
                (stage_mode == "stage1" and phase == "stage_1") or
                (stage_mode == "stage2" and phase == "stage_2")
            )
        else:
            asset_visible = item.get("visible") is not False
        root.hide_viewport = not asset_visible
        root.hide_render = not asset_visible

        imported[asset_id] = {"root": root, "objects": objects, "item": item}
        all_objects.extend(objects)
        log("{} ready · phase={} · restored CAD Bridge={}".format(
            asset_id, item.get("phase", "always"), restoration["applied"]
        ))
    return imported, all_objects


def matrix_translation_from_three(values):
    if not isinstance(values, list) or len(values) != 16:
        return None
    return y_up_to_blender((values[12], values[13], values[14]))


def add_lift_cable_guides(repo_root, client_manifest, collection):
    relative = (client_manifest.get("dataFiles") or {}).get("skiLifts", "data/ski-lifts.json")
    path = repo_root / "clients" / client_manifest["clientId"] / relative
    if not path.is_file():
        log("Lift guide data not found; skipping cable guides.")
        return 0
    lift_data = read_json(path)
    material = make_clay_material("AI_GUIDE_Lift_Cable", CLAY_COLORS["lift"])
    created = 0

    for route in lift_data.get("routes", []):
        points = route.get("cable", {}).get("pointsMeters") or []
        if len(points) < 2:
            continue
        curve_data = bpy.data.curves.new("AI_GUIDE_CABLE_" + str(route.get("id", created + 1)), "CURVE")
        curve_data.dimensions = "3D"
        curve_data.resolution_u = 1
        curve_data.bevel_depth = 0.035
        curve_data.bevel_resolution = 2
        spline = curve_data.splines.new("POLY")
        spline.points.add(len(points) - 1)
        for index, point in enumerate(points):
            x, y, z = y_up_to_blender(point)
            spline.points[index].co = (x, y, z, 1.0)
        obj = bpy.data.objects.new("AI_GUIDE_LIFT_CABLE_" + str(route.get("name") or route.get("id")), curve_data)
        collection.objects.link(obj)
        curve_data.materials.append(material)
        obj["go_guide_only"] = True
        obj["go_source_route_id"] = str(route.get("id") or "")
        obj["go_note"] = "Exact Maya-exported lift cable polyline; cable thickness is only a visual guide."
        created += 1
    log("Added {} exact lift cable guide curve(s).".format(created))
    return created


def bounds_for_objects(objects):
    points = []
    for obj in objects:
        if obj.type not in {"MESH", "CURVE", "SURFACE", "FONT"}:
            continue
        try:
            for corner in obj.bound_box:
                points.append(obj.matrix_world @ Vector(corner))
        except Exception:
            continue
    if not points:
        return None
    minimum = Vector((min(point.x for point in points), min(point.y for point in points), min(point.z for point in points)))
    maximum = Vector((max(point.x for point in points), max(point.y for point in points), max(point.z for point in points)))
    return minimum, maximum


def aim_camera(camera, target):
    direction = Vector(target) - camera.location
    if direction.length < 0.001:
        direction = Vector((0.0, 0.0, -1.0))
    camera.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def add_camera(name, position_yup, target_yup, collection, fov_degrees=56.0):
    data = bpy.data.cameras.new(name + "_DATA")
    camera = bpy.data.objects.new(name, data)
    collection.objects.link(camera)
    camera.location = y_up_to_blender(position_yup)
    target = y_up_to_blender(target_yup)
    aim_camera(camera, target)
    # Three.js PerspectiveCamera.fov is vertical FOV. Force Blender's
    # vertical sensor fit so the saved web camera perspective remains matched.
    data.sensor_fit = "VERTICAL"
    data.sensor_height = 24.0
    data.sensor_width = 36.0
    data.lens = data.sensor_height / (2.0 * math.tan(math.radians(fov_degrees) * 0.5))
    data.clip_start = 0.1
    data.clip_end = 20000.0
    camera["go_camera_source"] = "clients/alpine-resort/scene.json"
    return camera


def add_derived_camera(name, bounds, collection, direction=(1.0, 0.75, 1.1), fov_degrees=56.0):
    minimum, maximum = bounds
    target = (minimum + maximum) * 0.5
    size = maximum - minimum
    diagonal = max(size.length, 100.0)
    view_direction = Vector(direction).normalized()
    distance = diagonal / (2.0 * math.tan(math.radians(fov_degrees) * 0.5)) * 1.18
    data = bpy.data.cameras.new(name + "_DATA")
    camera = bpy.data.objects.new(name, data)
    collection.objects.link(camera)
    camera.location = target + view_direction * distance
    aim_camera(camera, target)
    # Match the viewer's vertical field of view, not Blender's default
    # horizontal sensor fit for 16:9 output.
    data.sensor_fit = "VERTICAL"
    data.sensor_height = 24.0
    data.sensor_width = 36.0
    data.lens = data.sensor_height / (2.0 * math.tan(math.radians(fov_degrees) * 0.5))
    data.clip_start = 0.1
    data.clip_end = max(20000.0, distance + diagonal * 3.0)
    camera["go_camera_source"] = "Generated from imported Maya geometry bounds"
    return camera


def create_cameras(repo_root, client_manifest, camera_collection, terrain_manifest, imported):
    cameras = {}
    saved = client_manifest.get("overviewCameras") or {}
    visual_settings = (client_manifest.get("editorSettings") or {}).get("visualSettings") or {}
    try:
        saved_fov = float(visual_settings.get("cameraFov", 56.0))
    except (TypeError, ValueError):
        saved_fov = 56.0
    saved_fov = max(15.0, min(110.0, saved_fov))

    for key in ("A1", "A3"):
        pose = saved.get(key) or {}
        if isinstance(pose.get("position"), list) and isinstance(pose.get("target"), list):
            name = "CAM_AI_OVERVIEW_" + key
            cameras[name] = add_camera(
                name, pose["position"], pose["target"], camera_collection, saved_fov
            )

    all_stage_objects = []
    for asset_id, info in imported.items():
        phase = info["item"].get("phase")
        if phase in ("stage_1", "stage_2"):
            all_stage_objects.extend(info["objects"])
    stage_bounds = bounds_for_objects(all_stage_objects)
    if stage_bounds:
        cameras["CAM_AI_STAGE_FOCUS"] = add_derived_camera(
            "CAM_AI_STAGE_FOCUS", stage_bounds, camera_collection,
            direction=(1.0, 0.8, 1.2), fov_degrees=saved_fov
        )

    world_bounds = (terrain_manifest.get("mayaExport") or {}).get("worldBounds")
    if isinstance(world_bounds, list) and len(world_bounds) == 6:
        # Sidecar bounds are Maya centimetres in the source Y-up frame.
        metres_bounds = [float(value) * 0.01 for value in world_bounds]
        corners = [
            y_up_to_blender((metres_bounds[0], metres_bounds[1], metres_bounds[2])),
            y_up_to_blender((metres_bounds[3], metres_bounds[4], metres_bounds[5])),
        ]
        minimum = Vector((min(c[0] for c in corners), min(c[1] for c in corners), min(c[2] for c in corners)))
        maximum = Vector((max(c[0] for c in corners), max(c[1] for c in corners), max(c[2] for c in corners)))
        cameras["CAM_AI_FULL_TERRAIN"] = add_derived_camera(
            "CAM_AI_FULL_TERRAIN", (minimum, maximum), camera_collection,
            direction=(1.0, 0.82, 1.25), fov_degrees=60.0
        )
    return cameras


def configure_clay_reference_render(scene):
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.render.resolution_x = 1920
    scene.render.resolution_y = 1080
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.film_transparent = False
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "MATERIAL"
    scene.display.shading.background_type = "WORLD"
    scene.display.shading.show_shadows = True
    scene.display.shading.show_cavity = True
    scene.display.shading.cavity_type = "WORLD"
    scene.display.shading.cavity_ridge_factor = 0.65
    scene.display.shading.cavity_valley_factor = 0.55
    try:
        scene.display.shading.studio_light = "paint.sl"
    except Exception:
        pass
    if scene.world is None:
        scene.world = bpy.data.worlds.new("AI_REFERENCE_WORLD")
    scene.world.color = (0.055, 0.065, 0.075)
    scene.view_settings.view_transform = "Standard"


def render_camera_references(scene, cameras, render_dir):
    render_dir.mkdir(parents=True, exist_ok=True)
    configure_clay_reference_render(scene)
    rendered = []
    for name, camera in cameras.items():
        scene.camera = camera
        output_path = render_dir / (name.lower() + "_clay.png")
        scene.render.filepath = str(output_path)
        bpy.ops.render.render(write_still=True)
        rendered.append(output_path)
        log("Clay reference rendered: " + str(output_path))
    return rendered


def parse_args():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description="Build the Grade Optimizer GenAI Blender staging scene.")
    parser.add_argument("--repo-root", type=Path, default=DEFAULT_REPO_ROOT)
    parser.add_argument("--output", type=Path, default=OUTPUT_DIR / "GradeOptimizer_AI_Scene.blend")
    parser.add_argument("--stage", choices=("both", "stage1", "stage2"), default="both")
    parser.add_argument("--render", action="store_true", help="Also render simple clay-only camera references.")
    return parser.parse_args(args)


def main():
    options = parse_args()
    repo_root = options.repo_root.resolve()
    output_path = options.output.resolve()
    output_path.parent.mkdir(parents=True, exist_ok=True)

    terrain_manifest = read_json(repo_root / "assets" / "real-terrain.json")
    client_manifest_path = repo_root / "clients" / "alpine-resort" / "scene.json"
    client_manifest = read_json(client_manifest_path)
    if client_manifest.get("clientId") != "alpine-resort":
        raise RuntimeError("Unexpected client manifest: " + str(client_manifest.get("clientId")))

    bpy.ops.wm.read_factory_settings(use_empty=True)
    try:
        bpy.ops.preferences.addon_enable(module="io_scene_fbx")
    except Exception as error:
        log("FBX importer add-on could not be explicitly enabled: {}".format(error))
    if not hasattr(bpy.ops.import_scene, "fbx"):
        raise RuntimeError("Blender FBX importer is unavailable (io_scene_fbx).")

    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0

    terrain_collection = new_collection("00_ORIGINAL_MAYA_TERRAIN")
    stage1_collection = new_collection("10_STAGE_1_MAYA_GEOMETRY")
    stage2_collection = new_collection("11_STAGE_2_MAYA_GEOMETRY")
    building_collection = new_collection("20_BUILDINGS_AND_SCENE_ASSETS")
    lift_collection = new_collection("30_LIFT_CABLE_GUIDES")
    camera_collection = new_collection("90_AI_CAMERAS")
    new_collection("99_AI_CONCEPT_WORKSPACE")

    collection_map = {
        "10_STAGE_1_MAYA_GEOMETRY": stage1_collection,
        "11_STAGE_2_MAYA_GEOMETRY": stage2_collection,
        "20_BUILDINGS_AND_SCENE_ASSETS": building_collection,
    }

    terrain_root, terrain_objects = import_canonical_terrain(
        repo_root, terrain_collection, terrain_manifest
    )
    imported, imported_objects = import_client_assets(
        repo_root, client_manifest, collection_map, options.stage
    )
    # Force dependency-graph evaluation before reading transformed mesh bounds
    # to build the Stage Focus camera.
    bpy.context.view_layer.update()
    lift_guide_count = add_lift_cable_guides(repo_root, client_manifest, lift_collection)
    cameras = create_cameras(
        repo_root, client_manifest, camera_collection, terrain_manifest, imported
    )

    # Keep both design phases in the file; only the selected phase is rendered by default.
    if options.stage == "stage1":
        stage2_collection.hide_viewport = True
        stage2_collection.hide_render = True
    elif options.stage == "stage2":
        stage1_collection.hide_viewport = True
        stage1_collection.hide_render = True
    else:
        stage1_collection.hide_viewport = False
        stage1_collection.hide_render = False
        stage2_collection.hide_viewport = False
        stage2_collection.hide_render = False

    scene.camera = cameras.get("CAM_AI_OVERVIEW_A1") or next(iter(cameras.values()), None)
    # The saved .blend is ready for a neutral clay F12 render even when the
    # optional batch render flag was not requested during scene generation.
    configure_clay_reference_render(scene)
    scene["grade_optimizer_genai_scene"] = True
    scene["source_of_truth"] = "Maya source scene + Grade Optimizer published Maya exports"
    scene["source_terrain_manifest_updated_at"] = str(terrain_manifest.get("updatedAt") or "")
    scene["source_client_manifest_updated_at"] = str(client_manifest.get("updatedAt") or "")
    scene["stage_visibility_profile"] = options.stage
    scene["render_intent"] = "AI spatial reference and concept staging; neutral clay; no production materials or textures."
    scene["units"] = "metres"
    scene["coordinate_system"] = "Blender right-handed Z-up; Grade Optimizer source mapped from Y-up as [x,y,z] -> [x,-z,y]."
    scene["source_git_sha"] = os.environ.get("GO_SOURCE_GIT_SHA", os.environ.get("GITHUB_SHA", ""))
    scene["ai_concept_collection"] = "99_AI_CONCEPT_WORKSPACE"
    scene["source_geometry_read_only"] = True
    scene["lift_cable_guide_count"] = lift_guide_count

    # Store a readable note inside the .blend for anyone opening it later.
    scene["README"] = (
        "Maya remains authoritative. This file is a disposable GenAI staging scene. "
        "Edit the Maya source, re-export through Grade Optimizer, then rebuild this scene. "
        "Clay materials and lift cable lines are reference aids, not final visual assets."
    )

    if options.render:
        render_camera_references(scene, cameras, output_path.parent / "renders")

    bpy.context.view_layer.update()
    bpy.ops.wm.save_as_mainfile(filepath=str(output_path))
    inventory_path = output_path.parent / "scene_inventory.json"
    inventory = write_scene_inventory(inventory_path, scene)
    log("Saved Blender scene: " + str(output_path))
    log("Saved AI spatial inventory: " + str(inventory_path))
    log("Inventory: {} assets, {} mesh objects, {} cameras; world units are metres.".format(
        inventory["counts"]["assets"],
        inventory["counts"]["mesh_objects"],
        inventory["counts"]["cameras"],
    ))
    log("Loaded {} client Maya asset(s), {} camera(s), {} lift cable guide(s).".format(
        len(imported), len(cameras), lift_guide_count
    ))
    log("Maya source files were read only; no source geometry or manifests were modified.")


if __name__ == "__main__":
    main()
