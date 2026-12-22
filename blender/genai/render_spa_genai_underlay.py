#!/usr/bin/env python3
"""Build a geometry-faithful GenAI underlay from the published Blender spatial scene."""
import argparse, json, math, sys
from pathlib import Path
import bpy
from mathutils import Vector

def cli_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--output-dir", required=True)
    p.add_argument("--curves-json", required=True)
    p.add_argument("--inventory-json", required=True)
    p.add_argument("--width", type=int, default=2560)
    p.add_argument("--height", type=int, default=1440)
    return p.parse_args(argv)

def ensure_collection(name, parent=None):
    collection = bpy.data.collections.get(name)
    if collection is None:
        collection = bpy.data.collections.new(name)
    if parent is not None and collection.name not in [c.name for c in parent.children]:
        parent.children.link(collection)
    elif parent is None and collection.name not in [c.name for c in bpy.context.scene.collection.children]:
        bpy.context.scene.collection.children.link(collection)
    return collection

def make_material(name, color, roughness=0.82, metallic=0.0, emission=None):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.diffuse_color = color
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = color
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if emission is not None:
            socket = "Emission Color" if "Emission Color" in bsdf.inputs else "Emission"
            if socket in bsdf.inputs:
                bsdf.inputs[socket].default_value = emission
                if "Emission Strength" in bsdf.inputs:
                    bsdf.inputs["Emission Strength"].default_value = 1.0
    return mat

def assign_single_material(obj, mat):
    if obj.type == "MESH":
        obj.data.materials.clear()
        obj.data.materials.append(mat)

def add_camera(name, position, target, lens=33.0, ortho_scale=None):
    data = bpy.data.cameras.new(name)
    obj = bpy.data.objects.new(name, data)
    collection = ensure_collection("AI_SPA_AR03_CAMERAS", ensure_collection("99_AI_CONCEPT_WORKSPACE"))
    collection.objects.link(obj)
    obj.location = Vector(position)
    direction = Vector(target) - obj.location
    if direction.length < 1e-6:
        raise RuntimeError("Zero camera direction: " + name)
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    data.clip_start, data.clip_end = 0.1, 20000.0
    data.sensor_width = 36.0
    if ortho_scale is None:
        data.type, data.lens = "PERSP", lens
    else:
        data.type, data.ortho_scale = "ORTHO", ortho_scale
    return obj

def add_site_plan_curves(path, collection, spa_center, radius=1100.0):
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    curve_data = bpy.data.curves.new("AI_SITE_PLAN_CURVES_DATA", type="CURVE")
    curve_data.dimensions = "3D"
    curve_data.resolution_u = 1
    curve_data.bevel_depth = 0.85
    curve_data.bevel_resolution = 0
    kept, point_count = 0, 0
    cx, cy = spa_center[0], spa_center[1]
    for item in data.get("curves", []):
        raw = item.get("points", [])
        if len(raw) < 2:
            continue
        converted = [(float(p[0]), -float(p[2]), float(p[1]) + 0.18) for p in raw]
        if not any((p[0]-cx)**2 + (p[1]-cy)**2 <= radius**2 for p in converted):
            continue
        spline = curve_data.splines.new("POLY")
        spline.points.add(len(converted)-1)
        for i, p in enumerate(converted):
            spline.points[i].co = (p[0], p[1], p[2], 1.0)
        spline.use_cyclic_u = bool(item.get("closed", False))
        kept += 1
        point_count += len(converted)
    obj = bpy.data.objects.new("AI_SITE_PLAN_CURVES_REFERENCE", curve_data)
    collection.objects.link(obj)
    obj["source_file"] = "clients/alpine-resort/data/parking-curves.json"
    obj["source_coordinate_system"] = "project-world XYZ, metres"
    obj["conversion"] = "[x,y,z] -> [x,-z,y]"
    obj["curve_count_in_source"] = len(data.get("curves", []))
    obj["curve_count_imported_local"] = kept
    obj["points_imported"] = point_count
    curve_data.materials.append(make_material("MAT_AI_SITE_PLAN_GUIDES", (0.008,0.012,0.010,1.0), 0.95,
                                               emission=(0.008,0.012,0.010,1.0)))
    return obj, {
        "source_curve_count": len(data.get("curves", [])),
        "source_point_count": sum(len(c.get("points", [])) for c in data.get("curves", [])),
        "imported_curve_count": kept,
        "imported_point_count": point_count,
        "radius_m": radius,
    }

def setup_world_and_lighting():
    scene = bpy.context.scene
    world = bpy.data.worlds.get("World") or bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.39,0.44,0.43,1.0)
        bg.inputs["Strength"].default_value = 0.68
    ld = bpy.data.lights.new("AI_SPA_KEY_SUN_DATA", type="SUN")
    ld.energy, ld.angle = 2.2, math.radians(18.0)
    sun = bpy.data.objects.new("AI_SPA_KEY_SUN", ld)
    ensure_collection("AI_SPA_AR03_LIGHTS", ensure_collection("99_AI_CONCEPT_WORKSPACE")).objects.link(sun)
    sun.location = (0.0,0.0,500.0)
    sun.rotation_euler = Vector((-0.50,-0.62,-0.62)).to_track_quat("-Z","Y").to_euler()
    fd = bpy.data.lights.new("AI_SPA_FILL_AREA_DATA", type="AREA")
    fd.energy, fd.shape, fd.size = 18000.0, "DISK", 260.0
    fill = bpy.data.objects.new("AI_SPA_FILL_AREA", fd)
    bpy.data.collections["AI_SPA_AR03_LIGHTS"].objects.link(fill)
    fill.location = (20.0,260.0,420.0)
    fill.rotation_euler = Vector((0.2,0.45,-1.0)).to_track_quat("-Z","Y").to_euler()

def configure_render(width, height):
    scene = bpy.context.scene
    try:
        scene.render.engine = "BLENDER_EEVEE_NEXT"
    except Exception:
        scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x, scene.render.resolution_y = width, height
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"
    scene.render.image_settings.compression = 10
    scene.render.film_transparent = False
    try:
        scene.view_settings.view_transform = "AgX"
    except Exception:
        scene.view_settings.view_transform = "Standard"
    try:
        scene.eevee.taa_render_samples = 32
    except Exception:
        pass
    try:
        scene.eevee.use_gtao = True
        scene.eevee.gtao_distance = 8.0
        scene.eevee.gtao_factor = 1.25
    except Exception:
        pass

def render_to(scene, filepath):
    scene.render.filepath = str(filepath)
    bpy.ops.render.render(write_still=True)

def setup_depth_compositor(scene):
    scene.view_layers[0].use_pass_z = True
    scene.use_nodes = True
    tree = scene.node_tree
    tree.nodes.clear()
    layers = tree.nodes.new("CompositorNodeRLayers")
    mapping = tree.nodes.new("CompositorNodeMapRange")
    mapping.inputs["From Min"].default_value = 5.0
    mapping.inputs["From Max"].default_value = 1100.0
    mapping.inputs["To Min"].default_value = 1.0
    mapping.inputs["To Max"].default_value = 0.0
    mapping.use_clamp = True
    comp = tree.nodes.new("CompositorNodeComposite")
    tree.links.new(layers.outputs["Depth"], mapping.inputs["Value"])
    tree.links.new(mapping.outputs["Value"], comp.inputs["Image"])

def white_emission_material():
    mat = bpy.data.materials.new("MAT_AI_SPA_MASK_WHITE")
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    nodes.clear()
    em = nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (1,1,1,1)
    em.inputs["Strength"].default_value = 1.0
    out = nodes.new("ShaderNodeOutputMaterial")
    mat.node_tree.links.new(em.outputs["Emission"], out.inputs["Surface"])
    return mat

def main():
    args = cli_args()
    out = Path(args.output_dir).resolve()
    out.mkdir(parents=True, exist_ok=True)
    inventory = json.loads(Path(args.inventory_json).read_text(encoding="utf-8"))
    source_sha = inventory.get("source_git_sha", "unknown")
    scene = bpy.context.scene
    meshes = [o for o in scene.objects if o.type == "MESH"]
    spa = [o for o in meshes if o.name.startswith("spa__")]
    terrain = [o for o in meshes if o.name.startswith("real_terrain__")]
    if len(terrain) != 1 or len(spa) != 5:
        raise RuntimeError("Unexpected source geometry: terrain=%d, spa=%d" % (len(terrain),len(spa)))
    spa_asset = next(a for a in inventory["assets"] if a["asset_id"] == "spa")
    center = spa_asset["bounds"]["center_m"]
    concept = ensure_collection("99_AI_CONCEPT_WORKSPACE")
    plan_collection = ensure_collection("AI_SPA_AR03_SITE_PLAN", concept)

    mats = {
        "terrain": make_material("MAT_AI_REAL_TERRAIN_CLAY",(0.29,0.34,0.30,1),0.96),
        "slopes": make_material("MAT_AI_EXISTING_SLOPES_CLAY",(0.38,0.40,0.35,1),0.92),
        "ski": make_material("MAT_AI_SKICENTER_CLAY",(0.55,0.51,0.43,1),0.82),
        "deck": make_material("MAT_AI_SPA_DECK",(0.60,0.48,0.33,1),0.78),
        "oak": make_material("MAT_AI_SPA_OAK",(0.28,0.17,0.09,1),0.75),
        "frame": make_material("MAT_AI_SPA_FRAME",(0.72,0.73,0.68,1),0.62),
        "glass": make_material("MAT_AI_SPA_GLAZING",(0.24,0.42,0.48,1),0.22,0.18),
        "etfe": make_material("MAT_AI_SPA_ETFE",(0.72,0.82,0.83,1),0.28,0.08),
    }
    for obj in meshes:
        n = obj.name
        if n.startswith("real_terrain__"): assign_single_material(obj,mats["terrain"])
        elif n.startswith(("slopes_stage1__","stage_2__")): assign_single_material(obj,mats["slopes"])
        elif n.startswith("skicenter__"): assign_single_material(obj,mats["ski"])
        elif n.startswith("spa__Deck"): assign_single_material(obj,mats["deck"])
        elif n.startswith("spa__Oak"): assign_single_material(obj,mats["oak"])
        elif n.startswith("spa__Frame"): assign_single_material(obj,mats["frame"])
        elif n.startswith("spa__Glazing"): assign_single_material(obj,mats["glass"])
        elif n.startswith("spa__Cushions"): assign_single_material(obj,mats["etfe"])

    setup_world_and_lighting()
    configure_render(args.width,args.height)

    # Import the full CAD plan geometry once; its coordinates are preserved exactly.
    site_obj, curve_stats = add_site_plan_curves(args.curves_json,plan_collection,center,1100.0)

    # A. Landscape context: only the real natural terrain, current SPA, and the published Ski Center.
    # Artificial Stage 1/2 slope meshes are deliberately excluded from this SPA context frame:
    # they are separate development phases and visually overwhelm the immediate building site.
    context_position = (104.0,411.0,58.0)
    context_camera = add_camera("CAM_AI_SPA_AR03_TERRAIN_CONTEXT",context_position,tuple(center),lens=32.0)
    context_camera.data.dof.use_dof = False
    scene.camera = context_camera
    site_obj.hide_render = True
    for obj in meshes:
        is_context_mesh = (
            obj.name.startswith("real_terrain__")
            or obj.name.startswith("spa__")
            or obj.name.startswith("skicenter__")
        )
        obj.hide_render = not is_context_mesh
    for obj in scene.objects:
        if obj.type == "CURVE" and obj is not site_obj:
            obj.hide_render = True
    render_to(scene,out/"01_SPA_AR03_REAL_TERRAIN_CONTEXT.png")

    # B. Close architectural view: exact five Maya SPA meshes, viewed close to façade level.
    # Do not generate any footprint, roof, dome or façade geometry here.
    close_position = (155.0,590.0,43.0)
    close_camera = add_camera("CAM_AI_SPA_AR03_ARCHITECTURE_CLOSE",close_position,tuple(center),lens=50.0)
    close_camera.data.dof.use_dof = False
    scene.camera = close_camera
    for obj in meshes:
        obj.hide_render = obj not in spa
    render_to(scene,out/"02_SPA_AR03_ARCHITECTURE_CLOSE.png")

    # C. Silhouette mask from the same low architectural camera.
    bg = scene.world.node_tree.nodes.get("Background")
    bg_color = bg.inputs["Color"].default_value[:]
    bg_strength = bg.inputs["Strength"].default_value
    original_materials = {o.name:[m for m in o.data.materials] for o in spa}
    mask_mat = white_emission_material()
    for obj in spa:
        assign_single_material(obj,mask_mat)
    bg.inputs["Color"].default_value = (0,0,0,1)
    bg.inputs["Strength"].default_value = 0.0
    render_to(scene,out/"03_SPA_AR03_SILHOUETTE_MASK.png")

    # Restore the intended SPA clay materials.
    for obj in spa:
        obj.data.materials.clear()
        if obj.name.startswith("spa__Deck"): assign_single_material(obj,mats["deck"])
        elif obj.name.startswith("spa__Oak"): assign_single_material(obj,mats["oak"])
        elif obj.name.startswith("spa__Frame"): assign_single_material(obj,mats["frame"])
        elif obj.name.startswith("spa__Glazing"): assign_single_material(obj,mats["glass"])
        elif obj.name.startswith("spa__Cushions"): assign_single_material(obj,mats["etfe"])
    bg.inputs["Color"].default_value = bg_color
    bg.inputs["Strength"].default_value = bg_strength

    # D. Clean topographic/site-plan reference. Keep original CAD polylines, the exact SPA
    # and Ski Center only; hide terrain and slope meshes so CAD linework stays legible.
    top = add_camera(
        "CAM_AI_SPA_AR03_SITEPLAN_TOP",
        (center[0],center[1],1500.0),
        (center[0],center[1],center[2]),
        ortho_scale=2200.0
    )
    scene.camera = top
    site_obj.hide_render = False
    for obj in meshes:
        obj.hide_render = not (obj in spa or obj.name.startswith("skicenter__"))
    bg.inputs["Color"].default_value = (0.93,0.94,0.91,1.0)
    bg.inputs["Strength"].default_value = 0.8
    render_to(scene,out/"04_SPA_AR03_SITEPLAN_TOP.png")

    # Restore a useful editable source-derived scene before saving the derivative.
    bg.inputs["Color"].default_value = bg_color
    bg.inputs["Strength"].default_value = bg_strength
    scene.camera = context_camera
    site_obj.hide_render = True
    for obj in meshes:
        obj.hide_render = False
    blend_out = out/"SPA_AR03_GenAI_Underlay.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_out),compress=True)

    terrain_asset = next(a for a in inventory["assets"] if a["asset_id"]=="real_terrain")
    report = {
        "title":"SPA AR-03 — geometry-faithful GenAI underlay",
        "source_git_sha":source_sha,
        "units":"metres",
        "coordinate_conversion":"[project X,Y,Z] -> [Blender X,-Z,Y]",
        "source_geometry":{
            "real_terrain_meshes":len(terrain),
            "spa_meshes":len(spa),
            "spa_bounds_m":spa_asset["bounds"],
            "terrain_bounds_m":terrain_asset["bounds"]
        },
        "cameras":{
            "terrain_context":{
                "name":context_camera.name,
                "position_blender_m":list(context_position),
                "target_blender_m":list(center),
                "focal_length_mm":32.0
            },
            "architecture_close":{
                "name":close_camera.name,
                "position_blender_m":list(close_position),
                "target_blender_m":list(center),
                "focal_length_mm":50.0
            },
            "siteplan_top":{
                "name":top.name,
                "projection":"orthographic",
                "ortho_scale_m":2200.0
            },
            "resolution":[args.width,args.height]
        },
        "visualization_policy":{
            "context_keeps":["real_terrain","spa","skicenter"],
            "context_hides":["slopes_stage1","stage_2"],
            "reason":"Development-stage slope meshes are separate terrain phases and are hidden in the immediate SPA context view, while the actual original terrain remains visible."
        },
        "site_plan":{
            **curve_stats,
            "display_bevel_radius_m":0.85,
            "source_control_points_modified":False
        },
        "limitations":[
            "No authoritative water-surface mesh or water polygon exists in the published spatial scene; no water has been invented.",
            "No placed forest/tree assets exist in the published scene; vegetation is intentionally left to the image generator.",
            "Lift routes are guide curves only; unplaced station/support/chair templates are not presented as installed objects.",
            "Clay materials are visualization aids and are not approved production PBR materials."
        ],
        "images":[
            "01_SPA_AR03_REAL_TERRAIN_CONTEXT.png",
            "02_SPA_AR03_ARCHITECTURE_CLOSE.png",
            "03_SPA_AR03_SILHOUETTE_MASK.png",
            "04_SPA_AR03_SITEPLAN_TOP.png"
        ]
    }
    (out/"UNDERLAY_REPORT.json").write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf-8")
    (out/"PROMPT_FOR_IMAGE_GENERATOR_RU.md").write_text("""# Инструкция для генератора — SPA AR-03

Контекст с реальным естественным Terrain и точным SPA: 01_SPA_AR03_REAL_TERRAIN_CONTEXT.png.
Ближний фасадный вид той же Maya-геометрии: 02_SPA_AR03_ARCHITECTURE_CLOSE.png.
Обязательная маска неизменяемого здания с того же ракурса: 03_SPA_AR03_SILHOUETTE_MASK.png.
Генплан с исходными CAD-кривыми: 04_SPA_AR03_SITEPLAN_TOP.png.

## Не менять
- Геометрию, пропорции, контур, ориентацию и местоположение SPA.
- Форму фасада, плоскую основную кровлю, форму и взаимное положение двух куполов.
- Положение существующего Terrain, уклоны и гребни.
- Положение и масштаб Ski Center. Искусственные склоны Queue 1/2 не отображаются в локальном SPA-контекстном кадре, чтобы не смешивать разные стадии проекта.
 
## Можно добавить
- Материалы стекла, дерева, ETFE и камня.
- Лесную растительность умеренной зоны Ленинградской области, не закрывая здание.
- Реалистичное небо, мягкий вечерний свет и людей в масштабе.
- Детализацию дорожек и площадок только там, где она согласуется с линиями генплана.

## Запрещено
- Превращать объект в типовой прямоугольный отель или павильон.
- Превращать купола в полусферы, круглые теплицы или одинаковые купола.
- Создавать альпийские пики, скалы и горные долины.
- Перемещать SPA для удобства композиции.
- Выдумывать водную поверхность: в геометрическом источнике пока нет authoritative water mesh/polygon.
- Добавлять точные опоры и станции подъёмников там, где есть только guide-маршруты.

Результат — то же самое здание на той же площадке, с визуально разработанными материалами, растительностью и освещением.
""",encoding="utf-8")
    print("SPA_GENAI_UNDERLAY_OK",json.dumps({"source_git_sha":source_sha,"spa_meshes":len(spa),"terrain_meshes":len(terrain),"site_plan":curve_stats,"output":str(out)},ensure_ascii=False))

if __name__=="__main__":
    main()
