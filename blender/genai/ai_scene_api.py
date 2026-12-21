"""AI-facing measurements and terrain queries for the Grade Optimizer Blender scene.

This module runs inside Blender's bundled Python. All distances are metres.
Grade Optimizer's browser world is Y-up; Blender is Z-up.
"""
from __future__ import annotations

import json
from pathlib import Path

import bpy
from mathutils import Vector


def vec3(value):
    return [round(float(value[index]), 6) for index in range(3)]


def bounds_for_objects(objects, depsgraph=None):
    points = []
    for obj in objects:
        if obj.type not in {"MESH", "CURVE", "SURFACE", "FONT"}:
            continue
        evaluated = obj.evaluated_get(depsgraph) if depsgraph else obj
        try:
            for corner in evaluated.bound_box:
                points.append(evaluated.matrix_world @ Vector(corner))
        except Exception:
            continue
    if not points:
        return None
    minimum = Vector((min(p.x for p in points), min(p.y for p in points), min(p.z for p in points)))
    maximum = Vector((max(p.x for p in points), max(p.y for p in points), max(p.z for p in points)))
    return minimum, maximum


def bounds_record(bounds):
    if not bounds:
        return None
    minimum, maximum = bounds
    size = maximum - minimum
    return {
        "min_m": vec3(minimum),
        "max_m": vec3(maximum),
        "size_m": vec3(size),
        "center_m": vec3((minimum + maximum) * 0.5),
    }


def object_asset_root(obj):
    node = obj
    while node:
        if node.get("go_asset_id"):
            return node
        node = node.parent
    return None


def object_record(obj, depsgraph):
    evaluated = obj.evaluated_get(depsgraph)
    bounds = bounds_for_objects([obj], depsgraph)
    mesh = evaluated.to_mesh() if obj.type == "MESH" else None
    try:
        vertices = len(mesh.vertices) if mesh else 0
        faces = len(mesh.polygons) if mesh else 0
        triangles = sum(max(0, len(poly.vertices) - 2) for poly in mesh.polygons) if mesh else 0
    finally:
        if mesh:
            evaluated.to_mesh_clear()

    asset_root = object_asset_root(obj)
    return {
        "name": obj.name,
        "type": obj.type,
        "asset_id": str(asset_root.get("go_asset_id")) if asset_root else None,
        "phase": str(asset_root.get("go_phase")) if asset_root else None,
        "category": str(asset_root.get("go_category")) if asset_root else None,
        "queue": str(asset_root.get("go_queue")) if asset_root else None,
        "source_file": str(asset_root.get("go_source_file")) if asset_root else None,
        "is_guide": bool(obj.get("go_guide_only")),
        "bounds": bounds_record(bounds),
        "location_m": vec3(evaluated.matrix_world.translation),
        "vertices": vertices,
        "faces": faces,
        "triangles": triangles,
        "collections": sorted(collection.name for collection in obj.users_collection),
    }


def build_scene_inventory(scene=None):
    scene = scene or bpy.context.scene
    depsgraph = bpy.context.evaluated_depsgraph_get()
    mesh_objects = [obj for obj in scene.objects if obj.type == "MESH"]
    geometry_objects = [
        obj for obj in scene.objects
        if obj.type in {"MESH", "CURVE", "SURFACE", "FONT"}
    ]

    assets = []
    seen_asset_ids = set()
    for root in scene.objects:
        asset_id = root.get("go_asset_id")
        if not asset_id or str(asset_id) in seen_asset_ids:
            continue
        seen_asset_ids.add(str(asset_id))
        children = [obj for obj in mesh_objects if object_asset_root(obj) == root]
        bounds = bounds_for_objects(children, depsgraph)
        assets.append({
            "asset_id": str(asset_id),
            "name": root.name,
            "phase": str(root.get("go_phase") or "always"),
            "category": str(root.get("go_category") or ""),
            "queue": str(root.get("go_queue") or ""),
            "source_file": str(root.get("go_source_file") or ""),
            "source_scene": str(root.get("go_source_scene") or ""),
            "cad_bridge_restored": bool(root.get("go_cad_bridge_restored")),
            "mesh_count": len(children),
            "vertex_count": sum(
                len(obj.evaluated_get(depsgraph).data.vertices)
                for obj in children if obj.evaluated_get(depsgraph).type == "MESH"
            ),
            "bounds": bounds_record(bounds),
        })

    objects = [object_record(obj, depsgraph) for obj in geometry_objects]

    cameras = []
    for camera in scene.objects:
        if camera.type != "CAMERA":
            continue
        direction = camera.matrix_world.to_quaternion() @ Vector((0.0, 0.0, -1.0))
        data = camera.data
        vertical_fov = getattr(data, "angle_y", None)
        if vertical_fov is None:
            vertical_fov = data.angle
        cameras.append({
            "name": camera.name,
            "position_m": vec3(camera.matrix_world.translation),
            "view_direction": vec3(direction.normalized()),
            "vertical_fov_degrees": round(float(vertical_fov) * 57.29577951308232, 4),
            "focal_length_mm": round(float(data.lens), 4),
            "clip_start_m": round(float(data.clip_start), 4),
            "clip_end_m": round(float(data.clip_end), 4),
        })

    collections = []
    for collection in sorted(bpy.data.collections, key=lambda item: item.name):
        members = list(collection.all_objects)
        collections.append({
            "name": collection.name,
            "object_count": len(members),
            "mesh_count": sum(1 for obj in members if obj.type == "MESH"),
            "visible_in_viewport": not collection.hide_viewport,
            "visible_in_render": not collection.hide_render,
        })

    overall_bounds = bounds_for_objects(geometry_objects, depsgraph)
    return {
        "schema_version": "1.0",
        "purpose": "AI spatial reference and concept staging; not an authoritative modelling source.",
        "source_of_truth": "Maya scene and published Grade Optimizer Maya exports.",
        "units": "metres",
        "coordinate_system": {
            "blender": "right-handed, Z-up",
            "grade_optimizer": "right-handed, Y-up",
            "source_to_blender": "[x, y, z] -> [x, -z, y]",
            "note": "All *_m fields are world-space metres in Blender coordinates.",
        },
        "design_phase": str(scene.get("stage_visibility_profile") or "both"),
        "source_git_sha": str(scene.get("source_git_sha") or ""),
        "source_terrain_manifest_updated_at": str(scene.get("source_terrain_manifest_updated_at") or ""),
        "source_client_manifest_updated_at": str(scene.get("source_client_manifest_updated_at") or ""),
        "scene_bounds": bounds_record(overall_bounds),
        "assets": sorted(assets, key=lambda item: item["asset_id"]),
        "objects": objects,
        "cameras": cameras,
        "collections": collections,
        "counts": {
            "mesh_objects": len(mesh_objects),
            "geometry_objects": len(geometry_objects),
            "cameras": len(cameras),
            "assets": len(assets),
        },
    }


def write_scene_inventory(path, scene=None):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    data = build_scene_inventory(scene)
    with path.open("w", encoding="utf-8") as handle:
        json.dump(data, handle, ensure_ascii=False, indent=2)
    return data


def is_effectively_visible(obj):
    node = obj
    while node:
        if node.hide_render or node.hide_viewport:
            return False
        node = node.parent
    for collection in obj.users_collection:
        if collection.hide_render or collection.hide_viewport:
            return False
    return True


def sample_surface_at_go_xz(x_m, z_m, collection_name=None, object_name_contains=None, scene=None):
    """Sample using Grade Optimizer source coordinates (X, Z), converting to Blender XY."""
    return sample_surface_at_xy(
        float(x_m),
        -float(z_m),
        collection_name=collection_name,
        object_name_contains=object_name_contains,
        scene=scene,
    )


def sample_surface_at_xy(x_m, y_m, collection_name=None, object_name_contains=None, scene=None):
    """Return the topmost visible mesh intersection at a Blender XY coordinate."""
    scene = scene or bpy.context.scene
    depsgraph = bpy.context.evaluated_depsgraph_get()
    candidates = []
    for obj in scene.objects:
        if obj.type != "MESH" or not is_effectively_visible(obj):
            continue
        if collection_name and not any(
            collection.name == collection_name for collection in obj.users_collection
        ):
            continue
        if object_name_contains and object_name_contains.lower() not in obj.name.lower():
            continue
        asset_root = object_asset_root(obj)
        if not collection_name and not object_name_contains and asset_root:
            if str(asset_root.get("go_category") or "").lower() not in {"terrain", "slope"}:
                continue
        evaluated = obj.evaluated_get(depsgraph)
        matrix = evaluated.matrix_world
        inverse = matrix.inverted_safe()
        origin_world = Vector((float(x_m), float(y_m), 50000.0))
        direction_world = Vector((0.0, 0.0, -1.0))
        origin_local = inverse @ origin_world
        direction_local = (inverse.to_3x3() @ direction_world).normalized()
        hit, normal_local, face_index = evaluated.ray_cast(
            origin_local, direction_local, distance=100000.0
        )
        if not hit:
            continue
        hit_world = matrix @ hit
        normal_matrix = matrix.to_3x3().inverted_safe().transposed()
        normal_world = (normal_matrix @ normal_local).normalized()
        if hit_world.z > origin_world.z or hit_world.z < -50000.0:
            continue
        root = object_asset_root(obj)
        candidates.append({
            "object": obj.name,
            "asset_id": str(root.get("go_asset_id")) if root else None,
            "phase": str(root.get("go_phase")) if root else None,
            "collection": collection_name or (obj.users_collection[0].name if obj.users_collection else None),
            "point_m": vec3(hit_world),
            "height_m": round(float(hit_world.z), 6),
            "normal": vec3(normal_world),
            "face_index": int(face_index),
        })

    if not candidates:
        return {
            "hit": False,
            "query_xy_m": [round(float(x_m), 6), round(float(y_m), 6)],
            "message": "No visible mesh surface found at this XY coordinate.",
        }
    best = max(candidates, key=lambda item: item["height_m"])
    best["hit"] = True
    best["query_xy_m"] = [round(float(x_m), 6), round(float(y_m), 6)]
    return best
