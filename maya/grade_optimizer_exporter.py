# -*- coding: utf-8 -*-
"""
Grade Optimizer Exporter for Autodesk Maya.
Exports the selected Maya hierarchy as a separate client scene asset in a local Git working copy.
Run in Maya's Python Script Editor.
"""
import os
import re
import json
import datetime
import hashlib
import math
import shutil
import subprocess

import maya.cmds as cmds
import maya.mel as mel
import maya.api.OpenMaya as om2

WINDOW = "GradeOptimizerExporter"
VERSION = "0.13.11"

ANALYSIS_H_MOUND_VARIANTS = {
    "AA": ("analysis_h_variant_1", "Насыпь H — AA"),
    "AB": ("analysis_h_variant_2", "Насыпь H — AB")
}
MAYA_LINEAR_UNIT_TO_METERS = {
    "mm": 0.001, "cm": 0.01, "m": 1.0, "km": 1000.0,
    "in": 0.0254, "ft": 0.3048, "yd": 0.9144
}

PROJECTED_SLOPE_OUTPUT_ROOT = "Projected_Slope_Curves_GRP"
SLOPE_QUEUE2_NAME_PREFIX = "S2_"
# S2_ is an internal identity/queue marker; public slope labels always omit it.

# Engine-agnostic Maya building collection. Each child is exported as its own asset.
BUILDINGS_COLLECTION_NAME = "BUILDINGS_GRP"
BUILDING_ROOT_PREFIX = "BUILDING_"
# Previous scene files may still contain these names; normalize them on registration.
LEGACY_BUILDINGS_COLLECTION_NAME = "GO_BUILDINGS_GRP"
LEGACY_BUILDING_ROOT_PREFIX = "GO_BUILDING_"
BUILDING_COLLECTION_ATTRIBUTE = "goCollectionType"
BUILDING_ID_ATTRIBUTE = "goAssetId"
BUILDING_CATEGORY_ATTRIBUTE = "goAssetCategory"
BUILDING_NAME_ATTRIBUTE = "goAssetDisplayName"
BUILDING_PHASE_ATTRIBUTE = "goAssetPhase"
BUILDING_MANAGED_ATTRIBUTE = "goExporterManaged"

# The Git working-copy path is remembered between Script Editor / Shelf launches.
OPTION_REPO = "gradeOptimizerRepoPath"
OPTION_LIFT_DIAGNOSTICS = "gradeOptimizerLiftDiagnosticsPath"
GIT_ASSET_ITEMS = []
GIT_ASSET_TREE_MAP = {}
SLOPE_CURVE_TREE_MAP = {}


def safe_path(path):
    return os.path.abspath(path).replace("\\", "/")



def _git_executable():
    """Find a Git executable, including the one bundled with GitHub Desktop."""
    from_path = shutil.which("git")
    if from_path and os.path.isfile(from_path):
        return from_path

    candidates = []
    local_app_data = os.environ.get("LOCALAPPDATA", "")
    desktop_root = os.path.join(local_app_data, "GitHubDesktop")
    try:
        for folder in os.listdir(desktop_root):
            if not folder.lower().startswith("app-"):
                continue
            app_root = os.path.join(desktop_root, folder, "resources", "app", "git")
            candidates.extend([
                os.path.join(app_root, "cmd", "git.exe"),
                os.path.join(app_root, "mingw64", "bin", "git.exe"),
                os.path.join(app_root, "bin", "git.exe")
            ])
    except Exception:
        pass

    candidates.extend([
        r"C:\Program Files\Git\cmd\git.exe",
        r"C:\Program Files\Git\bin\git.exe",
        r"C:\Program Files (x86)\Git\cmd\git.exe"
    ])
    for candidate in candidates:
        if candidate and os.path.isfile(candidate):
            return candidate
    return "git"


def _run_git(repo, arguments):
    """Run Git quietly from the exact folder selected in the Maya Exporter."""
    executable = _git_executable()
    creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    try:
        process = subprocess.Popen(
            [executable] + list(arguments),
            cwd=os.path.abspath(repo),
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            universal_newlines=True,
            creationflags=creation_flags
        )
        stdout, stderr = process.communicate()
    except Exception as exc:
        raise RuntimeError(
            "Не удалось запустить Git из Maya: %s\n"
            "Установи Git for Windows / GitHub Desktop или проверь Git PATH."
            % exc
        )
    return process.returncode, (stdout or "").strip(), (stderr or "").strip()


def _inspect_git_worktree(repo):
    """Require an actual Git worktree and return its canonical root, branch and origin."""
    repo_path = os.path.realpath(os.path.abspath(repo))
    code, top_level, error = _run_git(repo_path, ["rev-parse", "--show-toplevel"])
    if code != 0 or not top_level:
        raise RuntimeError(
            "Выбранная папка содержит файлы проекта, но Git не распознаёт её как локальный репозиторий.\n\n"
            "Папка: %s\nGit: %s\n\n"
            "Выбери именно локальный clone Grade_Optimizer, который открыт в GitHub Desktop."
            % (repo_path, error or "working tree not found")
        )

    actual_root = os.path.realpath(top_level)
    normalize = lambda value: os.path.normcase(os.path.normpath(value))
    if normalize(actual_root) != normalize(repo_path):
        raise RuntimeError(
            "Указана не корневая папка Git-репозитория.\n\n"
            "Поле Maya: %s\nНастоящий Git root: %s\n\n"
            "Укажи настоящий Git root — папку, внутри которой лежит .git."
            % (repo_path, actual_root)
        )

    code, branch, branch_error = _run_git(actual_root, ["branch", "--show-current"])
    if code != 0:
        branch = "(не удалось определить)"
    code, origin, origin_error = _run_git(actual_root, ["config", "--get", "remote.origin.url"])
    if code != 0:
        origin = ""
    expected_origin = bool(re.search(
        r"(?:github\.com[:/])kortul/Grade_Optimizer(?:\.git)?$",
        origin.strip(),
        re.IGNORECASE
    ))
    return {
        "root": actual_root,
        "branch": branch or "(detached HEAD)",
        "origin": origin or "(origin не настроен)",
        "origin_matches": expected_origin,
        "git": _git_executable()
    }


def _prepare_v75_export(repo, paths):
    """Publish optional viewer data alongside a successfully exported scene."""
    script = os.path.join(repo, "scripts", "pack-startup-v75.mjs")
    if not os.path.isfile(script):
        return [], ""
    node = shutil.which("node")
    if not node:
        candidate = os.path.join(os.environ.get("ProgramFiles", ""), "nodejs", "node.exe")
        if os.path.isfile(candidate):
            node = candidate
    added = []
    for filename in paths:
        if os.path.basename(filename) != "scene.json" or not os.path.isfile(filename):
            continue
        folder = os.path.dirname(os.path.abspath(filename))
        if os.path.dirname(folder) != os.path.abspath(os.path.join(repo, "clients")):
            continue
        if not node:
            return added, "v75: Node.js недоступен, сохранена обычная загрузка FBX и JSON."
        try:
            result = subprocess.run(
                [node, script, os.path.abspath(filename)], cwd=repo, timeout=90,
                stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)
            )
            if result.returncode:
                raise RuntimeError(result.stderr.decode("utf-8", "replace")[-450:])
            for relative in ("startup-v75.json", "data/centerlines-v75.bin"):
                target = os.path.join(folder, relative)
                if os.path.isfile(target):
                    added.append(target)
        except Exception as exc:
            return added, "v75: ошибка подготовки, исходный экспорт сохранён. " + str(exc)
    return added, ""



def _git_changes_for_paths(repo, paths):
    """Return precise status entries for the FBX and scene manifest just exported."""
    extra, startup_warning = _prepare_v75_export(repo, paths)
    relative_paths = []
    for path in list(paths) + extra:
        relative = os.path.relpath(os.path.abspath(path), os.path.abspath(repo)).replace("\\", "/")
        if relative == ".." or relative.startswith("../"):
            raise RuntimeError("Экспортируемый файл оказался вне выбранного Git root: " + path)
        relative_paths.append(relative)

    code, output, error = _run_git(
        repo, ["status", "--short", "--untracked-files=all", "--"] + relative_paths
    )
    if code != 0:
        raise RuntimeError("Git не смог проверить изменённые файлы: " + (error or output))
    changes = [line.rstrip() for line in output.splitlines() if line.strip()]

    ignored = []
    for relative in relative_paths:
        ignored_code, ignored_output, _ = _run_git(repo, ["check-ignore", "-v", "--", relative])
        if ignored_code == 0 and ignored_output:
            ignored.append(ignored_output)
    return {"paths": relative_paths, "changes": changes, "ignored": ignored, "startup_warning": startup_warning}


def _format_git_export_report(git_info, git_result):
    lines = [
        "Git root: " + git_info["root"],
        "Branch: " + git_info["branch"],
        "Origin: " + git_info["origin"]
    ]
    if git_result.get("startup_warning"):
        lines.append(git_result["startup_warning"])
    if not git_info["origin_matches"]:
        lines.append("ВНИМАНИЕ: origin не совпадает с kortul/Grade_Optimizer.")
    if git_result["changes"]:
        lines.append("Git видит изменения:")
        lines.extend(git_result["changes"])
    elif git_result["ignored"]:
        lines.append("Git ИГНОРИРУЕТ экспортируемые файлы:")
        lines.extend(git_result["ignored"])
    else:
        lines.append(
            "Git не обнаружил отличий в этих двух файлах. "
            "Проверь, не экспортировалась ли геометрия с тем же содержимым."
        )
    return "\n".join(lines)


def check_git_repository(*_):
    """Show exactly which local repository GitHub Desktop should be watching."""
    try:
        repo = cmds.textFieldButtonGrp(WINDOW + "_repo", query=True, text=True).strip()
        git_info = _inspect_git_worktree(repo)
        label = "Git OK · %s · %s" % (git_info["branch"], git_info["root"])
        if not git_info["origin_matches"]:
            label = "ПРОВЕРЬ ORIGIN · " + label
        if cmds.control(WINDOW + "_repo_status", exists=True):
            cmds.text(WINDOW + "_repo_status", edit=True, label=label)
        status_code, working_status, status_error = _run_git(
            repo, ["status", "--short", "--branch", "--untracked-files=all"]
        )
        if status_code != 0:
            raise RuntimeError("Git status failed: " + (status_error or working_status))
        report = [
            "Git root: " + git_info["root"],
            "Branch: " + git_info["branch"],
            "Origin: " + git_info["origin"]
        ]
        if not git_info["origin_matches"]:
            report.append("ВНИМАНИЕ: origin не совпадает с kortul/Grade_Optimizer.")
        report.append("")
        report.append("Текущее состояние Git:")
        report.append(working_status if working_status else "Рабочая копия чистая — незакоммиченных изменений нет.")
        report.append("")
        report.append("GitHub Desktop должен быть открыт именно для этого Git root.")
        cmds.confirmDialog(
            title="Grade Optimizer · Git repository",
            message="\n".join(report),
            button=["OK"]
        )
    except Exception as exc:
        if cmds.control(WINDOW + "_repo_status", exists=True):
            cmds.text(WINDOW + "_repo_status", edit=True, label="Git не подтверждён · " + str(exc).split("\n")[0])
        cmds.confirmDialog(title="Grade Optimizer · Git check failed", message=str(exc), button=["OK"])

def _normalize_dag_roots(roots):
    """Resolve supplied Maya node names to unambiguous full DAG paths."""
    normalized = []
    for root in roots or []:
        matches = cmds.ls(str(root), long=True) or []
        matches = [
            item for item in matches
            if cmds.objExists(item) and cmds.nodeType(item) in ("transform", "joint")
        ]
        if not matches and cmds.objExists(str(root)):
            node = str(root)
            if cmds.nodeType(node) in ("transform", "joint"):
                matches = [node]
        if len(matches) > 1:
            raise RuntimeError(
                "Неоднозначный DAG root %s: Maya вернула несколько путей: %s"
                % (root, ", ".join(matches))
            )
        if matches and matches[0] not in normalized:
            normalized.append(matches[0])
    return normalized


def collect_meshes(selection_only=False, selection_roots=None):
    # Resolve roots to full DAG paths. A selected branch includes only its
    # descendants; selecting a child must never pull in meshes from its parent.
    if selection_only:
        requested_roots = (
            selection_roots if selection_roots is not None
            else _selected_transforms()
        )
        selection = _normalize_dag_roots(requested_roots)
    else:
        selection = []

    result = []
    seen = set()
    for shape in cmds.ls(type="mesh", long=True) or []:
        try:
            if cmds.getAttr(shape + ".intermediateObject"):
                continue
        except Exception:
            pass
        parents = cmds.listRelatives(shape, parent=True, fullPath=True) or []
        if not parents:
            continue
        transform = parents[0]
        if selection_only and not any(
            transform == root or transform.startswith(root.rstrip("|") + "|")
            for root in selection
        ):
            continue
        # Track shape paths rather than transforms: one transform may
        # legitimately contain several independent polygon mesh shapes.
        if shape in seen:
            continue
        seen.add(shape)
        materials = []
        for sg in cmds.listConnections(shape, type="shadingEngine") or []:
            for shader in cmds.listConnections(
                sg + ".surfaceShader", source=True, destination=False
            ) or []:
                if shader not in materials:
                    materials.append(shader)
        result.append({
            "dagPath": transform,
            "name": transform.rsplit("|", 1)[-1],
            "shape": shape.rsplit("|", 1)[-1],
            "materials": materials
        })
    return result


def _attribute_value(node, attribute, default=None):
    try:
        if cmds.attributeQuery(attribute, node=node, exists=True):
            return cmds.getAttr(node + "." + attribute)
    except Exception:
        pass
    return default


def _node_name_path(dag_path):
    return [part for part in str(dag_path).split("|") if part]


def _selected_node_matches(node, selection):
    # Metadata belongs to the selected node or its descendants only.
    # An ancestor match would pull unrelated sibling branches into the manifest.
    return any(
        node == item or node.startswith(item.rstrip("|") + "|")
        for item in selection
    )


def collect_node_metadata(selection_only=False, selection_roots=None):
    selection = (
        list(selection_roots) if selection_only and selection_roots is not None
        else (_selected_transforms() if selection_only else [])
    )
    records = []
    for node in cmds.ls(type="transform", long=True) or []:
        if selection_only and not _selected_node_matches(node, selection):
            continue
        role = str(_attribute_value(node, "goRole", "") or "").strip()
        raw_tags = str(_attribute_value(node, "goTags", "") or "")
        tags = [item.strip() for item in raw_tags.split(",") if item.strip()]
        # Collision and Forest blocker are configured per node in the Web Editor.
        if not (role or tags):
            continue
        records.append({
            "name": node.rsplit("|", 1)[-1],
            "namePath": _node_name_path(node),
            "role": role,
            "tags": tags
        })
    return records


def _selected_transforms():
    selection = cmds.ls(selection=True, long=True) or []
    transforms = []
    seen = set()
    for item in selection:
        node = str(item).split(".", 1)[0]
        try:
            if cmds.nodeType(node) not in ("transform", "joint"):
                parents = cmds.listRelatives(node, parent=True, fullPath=True) or []
                if parents:
                    node = parents[0]
        except Exception:
            continue
        if node and node not in seen and cmds.objExists(node):
            if cmds.nodeType(node) in ("transform", "joint"):
                transforms.append(node)
                seen.add(node)
    return transforms


def _option_string(name, default=""):
    try:
        if cmds.optionVar(exists=name):
            value = cmds.optionVar(query=name)
            return str(value) if value is not None else default
    except Exception:
        pass
    return default


def _remember_option(name, value):
    try:
        cmds.optionVar(stringValue=(name, str(value or "")))
    except Exception as exc:
        cmds.warning("[Grade Optimizer] Could not remember setting %s: %s" % (name, exc))


def remember_export_settings(*_):
    try:
        repo = cmds.textFieldButtonGrp(WINDOW + "_repo", query=True, text=True).strip()
        _remember_option(OPTION_REPO, repo)
        if cmds.control(WINDOW + "_repo_status", exists=True):
            try:
                git_info = _inspect_git_worktree(repo)
                status = "Git OK · %s · %s" % (git_info["branch"], git_info["root"])
                if not git_info["origin_matches"]:
                    status = "ПРОВЕРЬ ORIGIN · " + status
                cmds.text(WINDOW + "_repo_status", edit=True, label=status)
            except Exception as exc:
                cmds.text(WINDOW + "_repo_status", edit=True, label="Git не подтверждён · " + str(exc).split("\n")[0])
        if cmds.control(WINDOW + "_git_asset_tree", exists=True):
            refresh_git_asset_list()
        if cmds.control(WINDOW + "_slope_curve_tree", exists=True):
            refresh_slope_curve_list()
        if cmds.control(WINDOW + "_slope_optimization_status", exists=True):
            refresh_slope_optimization_status()
        if cmds.control(WINDOW + "_buildings_status", exists=True):
            refresh_buildings_status()
    except Exception:
        pass


def enable_fbx():
    try:
        if not cmds.pluginInfo("fbxmaya", query=True, loaded=True):
            cmds.loadPlugin("fbxmaya", quiet=True)
    except Exception as exc:
        raise RuntimeError("Не удалось загрузить FBX-плагин fbxmaya: " + str(exc))


def set_option(command):
    try:
        mel.eval(command)
    except Exception as exc:
        cmds.warning("FBX option skipped: " + command + " — " + str(exc))


def _maya_color_triplet(value):
    """Normalize Maya getAttr output for a color compound into an RGB tuple."""
    while isinstance(value, (list, tuple)) and len(value) == 1 and isinstance(value[0], (list, tuple)):
        value = value[0]
    if not isinstance(value, (list, tuple)) or len(value) < 3:
        return None
    try:
        return tuple(float(value[index]) for index in range(3))
    except (TypeError, ValueError):
        return None


def _material_color_source(shader):
    """Return the first usable base/diffuse color input on a Maya shader."""
    for attribute in ("baseColor", "color", "diffuseColor", "base_color", "diffuse"):
        try:
            if not cmds.attributeQuery(attribute, node=shader, exists=True):
                continue
            incoming = cmds.listConnections(
                shader + "." + attribute,
                source=True,
                destination=False,
                plugs=True
            ) or []
            if incoming:
                return attribute, incoming[0], None
            color = _maya_color_triplet(cmds.getAttr(shader + "." + attribute))
            if color is not None:
                return attribute, None, color
        except Exception:
            continue
    return None, None, None


def _create_fbx_lambert_proxy(shader):
    """Make a temporary FBX/Three.js-compatible Lambert shader without editing the source shader."""
    safe_name = re.sub(r"[^A-Za-z0-9_]+", "_", str(shader))[:48] or "Material"
    proxy = cmds.shadingNode("lambert", asShader=True, name="GO_FBX_" + safe_name + "_MAT")
    color_attribute, color_connection, color_value = _material_color_source(shader)
    if color_connection:
        try:
            cmds.connectAttr(color_connection, proxy + ".color", force=True)
        except Exception:
            color_connection = None
    if not color_connection:
        if color_value is None:
            color_value = (0.72, 0.72, 0.72)
            cmds.warning(
                "[Grade Optimizer] No readable base/diffuse color on %s; "
                "using neutral gray for the FBX compatibility material." % shader
            )
        cmds.setAttr(proxy + ".color", color_value[0], color_value[1], color_value[2], type="double3")
    for weight_attribute in ("baseWeight", "base", "diffuse"):
        try:
            if not cmds.attributeQuery(weight_attribute, node=shader, exists=True):
                continue
            weight = cmds.getAttr(shader + "." + weight_attribute)
            if isinstance(weight, (int, float)):
                cmds.setAttr(proxy + ".diffuse", max(0.0, min(1.0, float(weight))))
                break
        except Exception:
            continue
    return proxy, color_attribute


def prepare_fbx_compatible_materials(components):
    """
    Three.js FBXLoader reads Lambert / Phong FBX materials.
    Temporarily connect a Lambert proxy to unsupported Maya shading groups so their
    per-face assignments and source material graphs remain untouched in the Maya scene.
    """
    overrides = []
    proxies_by_shader = {}
    seen_shading_groups = set()
    supported_node_types = {"lambert", "phong"}
    try:
        for component in components:
            transform = component.get("dagPath")
            shapes = cmds.listRelatives(transform, shapes=True, fullPath=True, type="mesh") or []
            for shape in shapes:
                shading_groups = cmds.listConnections(shape, type="shadingEngine") or []
                for shading_group in shading_groups:
                    if shading_group in seen_shading_groups:
                        continue
                    seen_shading_groups.add(shading_group)
                    destination = shading_group + ".surfaceShader"
                    source_plugs = cmds.listConnections(
                        destination, source=True, destination=False, plugs=True
                    ) or []
                    if not source_plugs:
                        continue
                    source_plug = source_plugs[0]
                    source_shader = source_plug.split(".", 1)[0]
                    try:
                        node_type = cmds.nodeType(source_shader)
                    except Exception:
                        continue
                    if node_type in supported_node_types:
                        continue
                    proxy = proxies_by_shader.get(source_shader)
                    color_attribute = None
                    if not proxy:
                        proxy, color_attribute = _create_fbx_lambert_proxy(source_shader)
                        proxies_by_shader[source_shader] = proxy
                    else:
                        color_attribute, _, _ = _material_color_source(source_shader)
                    overrides.append({
                        "shadingGroup": shading_group,
                        "destination": destination,
                        "sourcePlug": source_plug,
                        "sourceMaterial": source_shader,
                        "sourceType": node_type,
                        "proxyMaterial": proxy,
                        "colorAttribute": color_attribute or ""
                    })
                    cmds.connectAttr(proxy + ".outColor", destination, force=True)
    except Exception:
        restore_fbx_compatible_materials(overrides)
        raise
    return overrides


def restore_fbx_compatible_materials(overrides):
    """Restore original shading-group connections and remove temporary Lambert proxies."""
    proxies = set()
    failed_restores = set()
    for item in reversed(overrides or []):
        destination = item.get("destination")
        source_plug = item.get("sourcePlug")
        proxy = item.get("proxyMaterial")
        if proxy:
            proxies.add(proxy)
        try:
            if destination and source_plug and cmds.objExists(source_plug.split(".", 1)[0]):
                cmds.connectAttr(source_plug, destination, force=True)
                if not cmds.isConnected(source_plug, destination):
                    failed_restores.add(proxy)
        except Exception as exc:
            failed_restores.add(proxy)
            cmds.warning(
                "[Grade Optimizer] Could not restore original material connection %s: %s"
                % (source_plug, exc)
            )
    for proxy in proxies - failed_restores:
        try:
            if cmds.objExists(proxy):
                cmds.delete(proxy)
        except Exception as exc:
            cmds.warning("[Grade Optimizer] Could not remove temporary material %s: %s" % (proxy, exc))
    if failed_restores:
        cmds.warning(
            "[Grade Optimizer] Temporary compatibility materials were kept because an original "
            "shading connection could not be restored: " + ", ".join(sorted(failed_restores))
        )
    if isinstance(overrides, list):
        overrides[:] = []


def _safe_asset_id(value):
    slug = re.sub(r"[^A-Za-z0-9_.-]+", "_", str(value or "").strip())
    slug = slug.strip("._-").lower()
    return slug or "maya_asset"


def find_client_scene_manifest(repo):
    clients_dir = os.path.join(repo, "clients")
    matches = []
    if os.path.isdir(clients_dir):
        for slug in sorted(os.listdir(clients_dir)):
            scene_path = os.path.join(clients_dir, slug, "scene.json")
            if os.path.isfile(scene_path):
                matches.append((slug, scene_path))

    if not matches:
        raise RuntimeError(
            "В clients/ не найден scene.json. Сначала создай клиентскую сцену в Web Editor."
        )
    if len(matches) != 1:
        names = ", ".join(item[0] for item in matches)
        raise RuntimeError(
            "Найдено несколько клиентских сцен: " + names
            + ". Экспорт остановлен, чтобы не записать геометрию не в тот проект."
        )
    return matches[0]


def _read_client_scene(repo, load_data_keys=None):
    """Read a client manifest and hydrate requested plus orphaned known sidecars."""
    client_slug, scene_path = find_client_scene_manifest(repo)
    with open(scene_path, "r", encoding="utf-8") as stream:
        manifest = json.load(stream)
    if not isinstance(manifest, dict):
        raise RuntimeError("Клиентский scene.json должен содержать JSON-объект.")
    assets = manifest.get("assets", [])
    if not isinstance(assets, list):
        raise RuntimeError("Поле assets в клиентском scene.json должно быть массивом.")

    data_files = manifest.get("dataFiles") or {}
    if not isinstance(data_files, dict):
        raise RuntimeError("Поле dataFiles в scene.json должно быть JSON-объектом.")
    client_dir = os.path.dirname(os.path.abspath(scene_path))

    def _load_sidecar(key, relative, required):
        relative = str(relative or "").replace("\\", "/")
        if not re.match(r"^data/[A-Za-z0-9_.-]+\.json$", relative, re.IGNORECASE):
            raise RuntimeError("Недопустимый путь sidecar-файла для %s: %s" % (key, relative))
        sidecar_path = os.path.abspath(os.path.join(client_dir, *relative.split("/")))
        if os.path.commonpath([client_dir, sidecar_path]) != client_dir:
            raise RuntimeError("Путь sidecar-файла выходит за пределы клиентской папки: " + relative)
        if not os.path.isfile(sidecar_path):
            if required:
                raise RuntimeError("В scene.json указан sidecar-файл, но он не найден: " + sidecar_path)
            return None
        with open(sidecar_path, "r", encoding="utf-8") as stream:
            payload = json.load(stream)
        if not isinstance(payload, dict):
            raise RuntimeError("Sidecar-файл %s должен содержать JSON-объект." % relative)
        return payload

    for key in load_data_keys or ():
        if manifest.get(key) is not None:
            continue
        relative = data_files.get(key)
        if relative:
            manifest[key] = _load_sidecar(key, relative, required=True)

    # Preserve known sidecars that still exist on disk even if an older local
    # scene.json lost their dataFiles entry. This prevents unrelated Maya
    # exports (for example cadastral replacement) from dropping parking curves.
    default_paths = globals().get("CLIENT_DATA_SIDECAR_PATHS", {})
    if isinstance(default_paths, dict):
        for key, relative in default_paths.items():
            if manifest.get(key) is not None or data_files.get(key):
                continue
            payload = _load_sidecar(key, relative, required=False)
            if payload is None:
                continue
            manifest[key] = payload
            data_files[key] = relative

    if data_files:
        manifest["dataFiles"] = data_files
    return client_slug, scene_path, manifest, assets

def _safe_existing_fbx_path(client_dir, relative_file, require_exists=True):
    normalized = str(relative_file or "").replace("\\", "/").strip()
    if not re.match(r"^models/[A-Za-z0-9_.-]+\.fbx$", normalized, re.IGNORECASE):
        raise RuntimeError("Целевой FBX должен находиться внутри clients/<project>/models/: " + normalized)
    absolute = os.path.abspath(os.path.join(client_dir, *normalized.split("/")))
    base = os.path.abspath(client_dir)
    if os.path.commonpath([base, absolute]) != base:
        raise RuntimeError("Путь модели выходит за пределы папки клиентского проекта.")
    if require_exists and not os.path.isfile(absolute):
        raise RuntimeError("Целевой FBX не найден в локальном Git-репозитории: " + normalized)
    return absolute


def _safe_existing_client_model_path(client_dir, relative_file, require_exists=True):
    """Resolve a published FBX/GLB source without allowing paths outside models/."""
    normalized = str(relative_file or "").replace("\\", "/").strip()
    if not re.match(r"^models/[A-Za-z0-9_.-]+\.(?:fbx|glb)$", normalized, re.IGNORECASE):
        raise RuntimeError("Поддерживаются только FBX/GLB внутри clients/<project>/models/: " + normalized)
    absolute = os.path.abspath(os.path.join(client_dir, *normalized.split("/")))
    base = os.path.abspath(client_dir)
    if os.path.commonpath([base, absolute]) != base:
        raise RuntimeError("Путь модели выходит за пределы папки клиентского проекта.")
    if require_exists and not os.path.isfile(absolute):
        raise RuntimeError("Исходная модель не найдена в локальном Git-репозитории: " + normalized)
    return absolute


def _resolve_replacement_fbx_target(client_dir, relative_file):
    """Return (source path, FBX output path, FBX output relative path) for an asset."""
    normalized = str(relative_file or "").replace("\\", "/").strip()
    source_path = _safe_existing_client_model_path(client_dir, normalized, require_exists=True)
    extension = os.path.splitext(normalized)[1].lower()
    if extension == ".fbx":
        output_relative = normalized
    elif extension == ".glb":
        # Maya writes FBX, not GLB. Keep the published asset ID and switch only
        # its manifest file to a same-stem FBX after the replacement succeeds.
        output_relative = os.path.splitext(normalized)[0] + ".fbx"
    else:
        raise RuntimeError("Для замены Maya поддерживаются только FBX и GLB: " + normalized)
    output_path = _safe_existing_fbx_path(client_dir, output_relative, require_exists=False)
    return source_path, output_path, output_relative


def list_replaceable_client_assets(repo):
    client_slug, scene_path, manifest, assets = _read_client_scene(repo)
    client_dir = os.path.dirname(scene_path)
    result = []
    non_fbx = 0
    missing_fbx = 0
    for raw_asset in assets:
        if not isinstance(raw_asset, dict):
            continue
        if raw_asset.get("templateOnly"):
            continue
        relative_file = str(raw_asset.get("file") or "").replace("\\", "/")
        extension = os.path.splitext(relative_file)[1].lower()
        if extension not in (".fbx", ".glb"):
            non_fbx += 1
            continue
        try:
            source_path = _safe_existing_client_model_path(client_dir, relative_file, require_exists=False)
            if extension == ".glb":
                replacement_relative = os.path.splitext(relative_file)[0] + ".fbx"
                replacement_path = _safe_existing_fbx_path(client_dir, replacement_relative, require_exists=False)
            else:
                replacement_relative = relative_file
                replacement_path = _safe_existing_fbx_path(client_dir, replacement_relative, require_exists=False)
        except Exception:
            continue
        if not os.path.isfile(source_path):
            missing_fbx += 1
            continue
        asset = dict(raw_asset)
        asset["_model_path"] = source_path
        asset["_relative_file"] = relative_file
        asset["_replacement_model_path"] = replacement_path
        asset["_replacement_relative_file"] = replacement_relative
        asset["_format_conversion"] = "GLB → FBX" if extension == ".glb" else ""
        asset["_size_bytes"] = os.path.getsize(source_path)
        format_note = "  ·  GLB → FBX" if extension == ".glb" else ""
        asset["_label"] = "%s  [%s]  ·  %s / %s%s" % (
            asset.get("name") or asset.get("id") or "Без имени",
            asset.get("id") or "no-id",
            asset.get("category") or "model",
            asset.get("phase") or "always",
            format_note
        )
        result.append(asset)
    # The canonical base terrain is global (assets/), not a client asset.
    # Expose it as a distinct selectable entry with its own replacement path.
    terrain_manifest_path = os.path.join(repo, "assets", "real-terrain.json")
    terrain_model_path = os.path.join(repo, "assets", "real-terrain.fbx")
    if os.path.isfile(terrain_manifest_path):
        with open(terrain_manifest_path, "r", encoding="utf-8") as stream:
            terrain_manifest = json.load(stream)
        if (
            terrain_manifest.get("assetId") != "real-terrain"
            or str(terrain_manifest.get("file") or "").replace("\\", "/") != "assets/real-terrain.fbx"
            or terrain_manifest.get("category") != "terrain"
        ):
            raise RuntimeError(
                "assets/real-terrain.json не описывает ожидаемый базовый рельеф real-terrain."
            )
        if os.path.isfile(terrain_model_path):
            terrain_asset = dict(terrain_manifest)
            terrain_asset.update({
                "_canonical_terrain": True,
                "_model_path": terrain_model_path,
                "_relative_file": "assets/real-terrain.fbx",
                "_size_bytes": os.path.getsize(terrain_model_path),
                "_label": "Основной рельеф  [real-terrain]"
            })
            result.append(terrain_asset)
        else:
            missing_fbx += 1

    result.sort(key=lambda item: (
        str(item.get("category") or "").lower() != "terrain",
        str(item.get("name") or "").lower(),
        str(item.get("id") or "")
    ))
    return client_slug, result, non_fbx, missing_fbx


def _selected_git_asset():
    """Return the currently selected FBX/GLB-compatible asset from the tree."""
    try:
        selected_items = cmds.treeView(
            WINDOW + "_git_asset_tree", query=True, selectItem=True
        ) or []
    except Exception:
        return None

    if isinstance(selected_items, str):
        selected_items = [selected_items]
    for tree_item in selected_items:
        asset = GIT_ASSET_TREE_MAP.get(tree_item)
        if asset:
            return asset
    return None


def _git_asset_tree_select(item, state):
    """Only supported FBX/GLB asset leaves are selectable; categories act as folders."""
    if not state:
        return True
    return item in GIT_ASSET_TREE_MAP


def _asset_delete_block_reason(asset):
    """Return a human-readable reason when a project asset must not be deleted here."""
    if not isinstance(asset, dict):
        return "Сначала выбери модель."
    if asset.get("_canonical_terrain"):
        return "Основной рельеф — системный объект, удаление запрещено."
    if asset.get("templateOnly"):
        return "Служебный шаблон нельзя удалить из списка обычных моделей."
    asset_id = str(asset.get("id") or "").strip().lower()
    category = str(asset.get("category") or "").strip().lower()
    if asset_id in ("slopes_stage1", "lift_station", "lift_support", "lift_chair"):
        return "Это системная геометрия проекта / шаблон подъёмника."
    if category == "terrain" or asset.get("activeTerrain"):
        return "Активный или базовый рельеф нельзя удалить этой кнопкой."
    if category == "lift":
        return "Служебная геометрия подъёмника защищена от удаления."
    relative_file = str(asset.get("_relative_file") or asset.get("file") or "").replace("\\", "/")
    if not re.match(r"^models/[A-Za-z0-9_.-]+\.(?:fbx|glb)$", relative_file, re.IGNORECASE):
        return "Удаляются только опубликованные FBX / GLB из папки models."
    return ""


def _update_git_asset_details(*_):
    asset = _selected_git_asset()
    if not cmds.control(WINDOW + "_git_asset_info", exists=True):
        return

    if not asset:
        message = "Выбери модель в дереве выше. Папки категорий раскрываются стрелкой."
    else:
        size_mib = asset.get("_size_bytes", 0) / float(1024 * 1024)
        category = str(asset.get("category") or "model").replace("_", " ")
        phase = str(asset.get("phase") or "always").replace("_", " ")
        block_reason = _asset_delete_block_reason(asset)
        delete_note = ("Удаление защищено: " + block_reason) if block_reason else "Можно удалить после подтверждения."
        message = "%s    ·    ID: %s    ·    %s / %s    ·    %.1f MiB\n%s" % (
            (asset.get("_relative_file", "") + (" → " + asset.get("_replacement_relative_file", "") if asset.get("_format_conversion") else "")),
            asset.get("id", ""),
            category,
            phase,
            size_mib,
            delete_note
        )

    cmds.text(WINDOW + "_git_asset_info", edit=True, label=message)
    if cmds.control(WINDOW + "_replace_asset", exists=True):
        cmds.button(WINDOW + "_replace_asset", edit=True, enable=bool(asset))
    if cmds.control(WINDOW + "_delete_asset", exists=True):
        cmds.button(WINDOW + "_delete_asset", edit=True, enable=bool(asset) and not bool(_asset_delete_block_reason(asset)))


def refresh_git_asset_list(*_):
    global GIT_ASSET_ITEMS, GIT_ASSET_TREE_MAP
    tree_control = WINDOW + "_git_asset_tree"

    try:
        repo = cmds.textFieldButtonGrp(WINDOW + "_repo", query=True, text=True).strip()
        if not os.path.isdir(repo):
            raise RuntimeError("Укажи существующий локальный Git-репозиторий.")

        previous = _selected_git_asset()
        previous_id = previous.get("id") if previous else ""
        client_slug, assets, non_fbx, missing_fbx = list_replaceable_client_assets(repo)

        GIT_ASSET_ITEMS = assets
        GIT_ASSET_TREE_MAP = {}
        cmds.treeView(tree_control, edit=True, removeAll=True)

        category_labels = {
            "terrain": "Основной рельеф",
            "slope": "Рельеф / склоны",
            "prop": "Объекты",
            "building": "Здания",
            "station": "Станции",
            "lift": "Подъёмники",
            "road": "Дороги / площадки",
            "water": "Вода",
            "obstacle": "Скалы / препятствия",
            "vegetation": "Растительность"
        }
        grouped = {}
        for asset in assets:
            category = str(asset.get("category") or "other").strip().lower()
            grouped.setdefault(category, []).append(asset)

        item_index = 0
        previous_tree_item = None
        ordered_categories = sorted(
            grouped.keys(),
            key=lambda value: category_labels.get(
                value, value.replace("_", " ").capitalize()
            ).lower()
        )

        for group_index, category in enumerate(ordered_categories):
            group_key = "category_%02d" % group_index
            group_assets = grouped[category]
            group_label = category_labels.get(
                category, category.replace("_", " ").capitalize()
            )
            cmds.treeView(
                tree_control, edit=True, addItem=(group_key, "")
            )
            cmds.treeView(
                tree_control, edit=True,
                displayLabel=(group_key, "%s  (%d)" % (group_label, len(group_assets)))
            )

            for asset in group_assets:
                tree_item = "asset_%04d" % item_index
                item_index += 1
                asset["_tree_item"] = tree_item
                GIT_ASSET_TREE_MAP[tree_item] = asset

                asset_name = str(asset.get("name") or asset.get("id") or "Без имени")
                asset_id = str(asset.get("id") or "no-id")
                cmds.treeView(
                    tree_control, edit=True, addItem=(tree_item, group_key)
                )
                display_label = "%s    [%s]" % (asset_name, asset_id)
                if asset.get("_format_conversion"):
                    display_label += "    ·    " + asset.get("_format_conversion")
                cmds.treeView(
                    tree_control, edit=True,
                    displayLabel=(tree_item, display_label)
                )
                if asset_id == previous_id:
                    previous_tree_item = tree_item

            cmds.treeView(
                tree_control, edit=True, expandItem=(group_key, True)
            )

        client_asset_count = sum(1 for item in assets if not item.get("_canonical_terrain"))
        canonical_count = sum(1 for item in assets if item.get("_canonical_terrain"))
        note = "Git: clients/%s/scene.json    ·    Клиентские модели (FBX + GLB → FBX): %d    ·    Основной рельеф: %s" % (
            client_slug, client_asset_count, "доступен" if canonical_count else "не найден"
        )
        if missing_fbx:
            note += "    ·    отсутствуют локально: %d" % missing_fbx
        if non_fbx:
            note += "    ·    прочие форматы не поддерживаются: %d" % non_fbx
        note += ". Список читается из локального клона — сначала сделай Pull в GitHub Desktop."
        cmds.text(WINDOW + "_git_asset_status", edit=True, label=note)

        # Do not auto-select the first model: replacement requires an
        # explicit user choice. Preserve a previous selection only on refresh.
        if previous_tree_item:
            cmds.treeView(
                tree_control, edit=True,
                selectItem=(previous_tree_item, True)
            )
        _update_git_asset_details()

    except Exception as exc:
        GIT_ASSET_ITEMS = []
        GIT_ASSET_TREE_MAP = {}
        try:
            cmds.treeView(tree_control, edit=True, removeAll=True)
            cmds.text(
                WINDOW + "_git_asset_status", edit=True,
                label="Не удалось прочитать Git-сцену: " + str(exc)
            )
            cmds.text(
                WINDOW + "_git_asset_info", edit=True,
                label="Проверь путь к репозиторию и обнови список."
            )
            cmds.button(WINDOW + "_replace_asset", edit=True, enable=False)
            if cmds.control(WINDOW + "_delete_asset", exists=True):
                cmds.button(WINDOW + "_delete_asset", edit=True, enable=False)
        except Exception:
            pass
        cmds.warning("[Grade Optimizer] Could not load Git asset list: " + str(exc))



def prepare_client_asset_export(repo, components, node_metadata, replace_asset_id=None,
                                source_root_name_override=None, asset_category_override=None,
                                asset_phase_override=None, asset_id_override=None,
                                asset_name_override=None, asset_collision_override=None,
                                managed_asset_metadata=None):
    client_slug, scene_path, manifest, assets = _read_client_scene(repo)
    client_dir = os.path.dirname(scene_path)
    selected = _selected_transforms()
    source_root_name = (
        str(source_root_name_override).rsplit("|", 1)[-1]
        if source_root_name_override else
        (selected[0].rsplit("|", 1)[-1] if selected else str(components[0].get("name") or "Maya Asset"))
    )

    existing = None
    existing_size_bytes = 0
    source_relative_file = ""
    format_conversion = ""
    source_size_bytes = 0
    if replace_asset_id:
        matches = [item for item in assets if isinstance(item, dict) and str(item.get("id") or "") == str(replace_asset_id)]
        if len(matches) != 1:
            raise RuntimeError("Объект для замены не найден или ID не уникален в scene.json: " + str(replace_asset_id))
        existing = matches[0]
        asset_id = str(existing.get("id") or "")
        if not asset_id:
            raise RuntimeError("У выбранного Git-объекта отсутствует ID.")
        asset_name = str(existing.get("name") or asset_id)
        source_relative_file = str(existing.get("file") or "").replace("\\", "/")
        source_model_path, model_path, relative_file = _resolve_replacement_fbx_target(
            client_dir, source_relative_file
        )
        source_size_bytes = os.path.getsize(source_model_path)
        # Compare the new export against the previous FBX output when one exists.
        # GLB source size is not comparable to Maya's FBX output size.
        existing_size_bytes = os.path.getsize(model_path) if os.path.isfile(model_path) else 0
        format_conversion = "GLB → FBX" if source_relative_file.lower().endswith(".glb") else ""

    else:
        asset_name = str(asset_name_override or source_root_name)
        base_id = _safe_asset_id(asset_id_override or asset_name)
        occupied_ids = {str(item.get("id") or "") for item in assets if isinstance(item, dict)}
        if asset_id_override:
            # Managed assets use a fixed, explicit identity instead of deriving
            # their ID from a renameable Maya DAG node name.
            if base_id in occupied_ids:
                raise RuntimeError("Постоянный ID модели уже занят в scene.json: " + base_id)
            asset_id = base_id
            relative_file = "models/" + asset_id + ".fbx"
            model_path = os.path.join(client_dir, *relative_file.split("/"))
            if os.path.exists(model_path):
                raise RuntimeError(
                    "Файл %s уже существует, но запись с ID %s отсутствует в scene.json. "
                    "Экспорт остановлен, чтобы не перезаписать неизвестную модель."
                    % (relative_file, asset_id)
                )
        else:
            suffix = 1
            while True:
                asset_id = base_id if suffix == 1 else base_id + "_" + str(suffix)
                relative_file = "models/" + asset_id + ".fbx"
                model_path = os.path.join(client_dir, *relative_file.split("/"))
                if asset_id not in occupied_ids and not os.path.exists(model_path):
                    break
                suffix += 1

    linear_unit = str(cmds.currentUnit(query=True, linear=True) or "").strip().lower()
    meters_per_unit = MAYA_LINEAR_UNIT_TO_METERS.get(linear_unit)
    if meters_per_unit is None:
        raise RuntimeError("Неизвестная линейная единица Maya: " + (linear_unit or "не указана"))

    lower_name = source_root_name.lower()
    is_slope = "slope" in lower_name or "piste" in lower_name
    # Detect both stages and explicit Queue/Q aliases. In particular, names such
    # as Slopes_Stage2 and Stage2_40mNew_Slopes3 must not fall through to "always".
    def has_named_phase(number):
        patterns = (
            r"(?:^|[^a-z0-9])stage[ _-]*" + str(number) + r"(?:$|[^a-z0-9])",
            r"(?:^|[^a-z0-9])queue[ _-]*" + str(number) + r"(?:$|[^a-z0-9])",
            r"(?:^|[^a-z0-9])q[ _-]*" + str(number) + r"(?:$|[^a-z0-9])",
            r"(?:^|[^a-z0-9])очередь[ _-]*" + str(number) + r"(?:$|[^a-z0-9])"
        )
        return any(re.search(pattern, lower_name) for pattern in patterns)

    is_stage_one = has_named_phase(1)
    is_stage_two = has_named_phase(2)
    if is_stage_one and is_stage_two:
        raise RuntimeError(
            "Имя корневой группы содержит одновременно Stage 1 и Stage 2. "
            "Переименуй root или явно выбери очередь в Maya Exporter."
        )
    inferred_category = "slope" if (is_slope or is_stage_one or is_stage_two) else "prop"
    inferred_phase = "stage_2" if is_stage_two else ("stage_1" if is_stage_one else "always")
    category = str(asset_category_override or inferred_category).strip().lower()
    phase = str(asset_phase_override or inferred_phase).strip().lower()
    if category not in ("terrain", "slope", "forest", "building", "lift", "infrastructure", "vegetation", "prop", "lighting"):
        raise RuntimeError("Недопустимая категория модели: " + category)
    if phase not in ("always", "stage_1", "stage_2", "analysis"):
        raise RuntimeError("Недопустимая фаза модели: " + phase)

    # Merge Maya-authored Role / Tags with existing Web Editor node flags.
    old_node_metadata = [dict(item) for item in (existing or {}).get("nodeMetadata", []) if isinstance(item, dict)]
    old_by_path = {tuple(item.get("namePath") or []): index for index, item in enumerate(old_node_metadata)}
    for record in node_metadata:
        node_path = tuple(record.get("namePath") or [])
        serialized = {"namePath": list(node_path), "role": record.get("role", ""), "tags": record.get("tags", [])}
        if node_path in old_by_path:
            old_node_metadata[old_by_path[node_path]].update(serialized)
        else:
            old_node_metadata.append({**serialized, "collision": False, "forestBlocker": False})

    entry = dict(existing or {})
    if not existing:
        entry.update({
            "category": category, "phase": phase, "visible": True,
            "collision": bool(asset_collision_override) if asset_collision_override is not None else False,
            "forestBlocker": category in ("slope", "building", "infrastructure", "lift"), "activeTerrain": False,
            "transform": {"position": [0, 0, 0], "rotation": [0, 0, 0],
                          "scale": [meters_per_unit, meters_per_unit, meters_per_unit]},
            "nodeVisibility": [], "nodeMetadata": []
        })

    # Preserve Web Editor placement, phase, visibility and flags when replacing a model.
    entry.update({
        "id": asset_id, "name": asset_name, "file": relative_file,
        "sourceFile": cmds.file(query=True, sceneName=True, shortName=True) or "",
        "mayaExport": {
            "pluginVersion": VERSION,
            "sourceScene": cmds.file(query=True, sceneName=True, shortName=True) or "",
            "mayaVersion": cmds.about(version=True),
            "linearUnit": linear_unit, "metersPerUnit": meters_per_unit,
            "meshComponentCount": len(components), "exportedRootName": source_root_name,
            "replacement": bool(existing), "components": components
        }
    })
    if managed_asset_metadata:
        entry["mayaExport"]["managedAsset"] = dict(managed_asset_metadata)
    if old_node_metadata:
        entry["nodeMetadata"] = old_node_metadata

    manifest["schemaVersion"] = manifest.get("schemaVersion") or "1.0"
    manifest["clientId"] = client_slug
    manifest["updatedAt"] = datetime.datetime.utcnow().replace(microsecond=0).isoformat() + "Z"
    if existing:
        existing_index = next(index for index, item in enumerate(assets)
                              if isinstance(item, dict) and item.get("id") == asset_id)
        assets[existing_index] = entry
    else:
        assets.append(entry)
    manifest["assets"] = assets

    model_dir = os.path.dirname(model_path)
    if not os.path.isdir(model_dir):
        os.makedirs(model_dir)
    temporary_model_path = model_path + ".exporting.fbx"
    temporary_manifest_path = scene_path + ".exporting.tmp"
    return {
        "client_slug": client_slug, "asset_id": asset_id, "asset_name": asset_name,
        "source_root_name": source_root_name, "is_replacement": bool(existing),
        "existing_size_bytes": existing_size_bytes,
        "source_size_bytes": source_size_bytes,
        "source_relative_file": source_relative_file,
        "format_conversion": format_conversion,
        "relative_file": relative_file, "model_path": model_path,
        "temporary_model_path": temporary_model_path, "manifest_path": scene_path,
        "temporary_manifest_path": temporary_manifest_path, "manifest": manifest
    }

def write_client_asset_manifest(export_info, model_size, material_conversions=None):
    manifest = export_info["manifest"]
    entry = next(
        item for item in manifest["assets"]
        if isinstance(item, dict) and item.get("id") == export_info["asset_id"]
    )
    entry["mayaExport"]["modelSizeBytes"] = model_size
    entry["mayaExport"]["fbxMaterialConversions"] = list(material_conversions or [])
    path = export_info["temporary_manifest_path"]
    with open(path, "w", encoding="utf-8") as stream:
        json.dump(manifest, stream, ensure_ascii=False, indent=2)
        stream.write("\n")
    return path



# ============================================================================
# SLOPE CENTERLINE ANALYSIS — data-only export (no Maya meshes or text meshes)
# ============================================================================

def _slope_curve_shape(curve):
    shapes = cmds.listRelatives(
        curve, shapes=True, noIntermediate=True, fullPath=True, type="nurbsCurve"
    ) or []
    if not shapes:
        raise RuntimeError("Не найдена NURBS shape у центральной линии: " + str(curve))
    return shapes[0]


def _selected_nurbs_curve_transforms():
    """Collect selected NURBS curves, including curves under selected groups."""
    selected = cmds.ls(selection=True, long=True) or []
    curves = []
    seen = set()
    for node in selected:
        if not cmds.objExists(node):
            continue
        node_type = cmds.nodeType(node)
        transform_nodes = []
        if node_type == "nurbsCurve":
            parents = cmds.listRelatives(node, parent=True, fullPath=True) or []
            transform_nodes = parents[:1]
        elif node_type == "transform":
            transform_nodes = [node]
            transform_nodes.extend(
                cmds.listRelatives(node, allDescendents=True, fullPath=True, type="transform") or []
            )
        for transform in transform_nodes:
            for shape in (cmds.listRelatives(
                    transform, shapes=True, noIntermediate=True,
                    fullPath=True, type="nurbsCurve"
            ) or []):
                parents = cmds.listRelatives(shape, parent=True, fullPath=True) or []
                curve_transform = parents[0] if parents else transform
                if curve_transform not in seen:
                    seen.add(curve_transform)
                    curves.append(curve_transform)
    return sorted(curves)


def _slope_bridge_context(curve):
    """
    Identify the enclosing Maya working group for provenance and cache invalidation.

    Important: this is metadata only. NURBS points are sampled in MSpace.kWorld,
    which already includes the entire MAYA_WORKING_SCENE transform. Do not apply
    the CAD Bridge inverse here: the canonical site terrain is also in this
    working-world frame.
    """
    working_group = find_working_group(curve)
    return {"group": working_group} if working_group else None


def _slope_curve_digest(curve, bridge_context, linear_unit, meters_per_unit):
    """Cheap geometry fingerprint: CV positions + world transform + Bridge context."""
    shape = _slope_curve_shape(curve)
    selection = om2.MSelectionList()
    selection.add(shape)
    curve_fn = om2.MFnNurbsCurve(selection.getDagPath(0))
    try:
        cvs = curve_fn.cvPositions(om2.MSpace.kObject)
        cv_values = [
            [round(float(p.x), 5), round(float(p.y), 5), round(float(p.z), 5), round(float(p.w), 6)]
            for p in cvs
        ]
    except Exception:
        cv_values = []
    try:
        knot_values = [round(float(value), 8) for value in curve_fn.knots()]
    except Exception:
        knot_values = []
    uuids = cmds.ls(curve, uuid=True) or []
    source_uuid = str(uuids[0]) if uuids else ""
    matrix = cmds.xform(curve, query=True, worldSpace=True, matrix=True) or []
    payload = {
        "sourceUuid": source_uuid,
        "degree": int(curve_fn.degree),
        "spans": int(curve_fn.numSpans),
        "form": int(curve_fn.form),
        "knots": knot_values,
        "cvs": cv_values,
        "worldMatrix": [round(float(value), 6) for value in matrix],
        "linearUnit": str(linear_unit),
        "metersPerUnit": float(meters_per_unit),
        # Bump the source digest whenever the exported coordinate frame changes.
        # This invalidates curves previously cached after the incorrect Bridge inverse.
        "coordinateFrame": "maya-working-world-v2",
        "workingGroup": (bridge_context or {}).get("group")
    }
    encoded = json.dumps(payload, ensure_ascii=True, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _slope_points_cm_to_meters(points):
    """Convert Maya API world-space centimetres to project metres without changing the world frame."""
    return [[round(float(value) / 100.0, 5) for value in point] for point in points]


def _sample_slope_curve_points(curve):
    """
    Export the fully transformed Maya world-space NURBS curve in project metres.

    MSpace.kWorld already includes the transform of every ancestor, including
    MAYA_WORKING_SCENE. The website terrain uses that same working-world frame,
    so these points must not be converted back through bridgeOriginalOffset/Scale.
    """
    shape = _slope_curve_shape(curve)
    selection = om2.MSelectionList()
    selection.add(shape)
    curve_fn = om2.MFnNurbsCurve(selection.getDagPath(0))
    minimum, maximum = curve_fn.knotDomain
    sample_count = max(4096, min(32768, int(curve_fn.numSpans) * 256))
    sampled = []
    for index in range(sample_count + 1):
        fraction = float(index) / float(sample_count)
        parameter = minimum + (maximum - minimum) * fraction
        point = curve_fn.getPointAtParam(parameter, om2.MSpace.kWorld)
        sampled.append((float(point.x), float(point.y), float(point.z)))
    return _slope_points_cm_to_meters(sampled)


def _normalize_slope_queue(value, fallback="queue1"):
    """Normalize queue labels from Maya metadata and the localized Exporter menu."""
    shared_values = (
        "shared", "common", "both", "bothqueues", "allqueues",
        "sharedbothqueues", "commonqueues", "общие", "общая", "обе",
        "обеочереди", "обеочередиобщая"
    )
    normalize = lambda item: re.sub(
        r"[^a-zа-яё0-9]+", "", str(item or "").strip().lower()
    )
    key = normalize(value)
    if key in shared_values:
        return "shared"
    if key in ("queue2", "2", "очередь2", "q2"):
        return "queue2"
    if key in ("queue1", "1", "очередь1", "q1"):
        return "queue1"
    fallback_key = normalize(fallback)
    if fallback_key in shared_values:
        return "shared"
    return "queue2" if fallback_key in ("queue2", "2", "очередь2", "q2") else "queue1"


def _slope_queue_label(queue):
    normalized = _normalize_slope_queue(queue)
    return {"queue1": "Очередь 1", "queue2": "Очередь 2", "shared": "Обе очереди (общая)"}[normalized]


def _slope_curve_export_id(curve_name, queue, existing_records, cached_record=None):
    """Keep two versions of one named piste as separate stable records."""
    cached_id = str((cached_record or {}).get("id") or "").strip()
    if cached_id:
        return cached_id
    base_id = _safe_asset_id(curve_name)
    occupied = {str(item.get("id") or "") for item in (existing_records or []) if isinstance(item, dict) and item.get("id")}
    if base_id not in occupied:
        return base_id
    suffix = _normalize_slope_queue(queue)
    candidate = base_id + "_" + suffix
    serial = 2
    while candidate in occupied:
        candidate = base_id + "_" + suffix + "_" + str(serial)
        serial += 1
    return candidate


def _slope_queue_from_control(control_name, default="queue1"):
    try:
        if cmds.control(control_name, exists=True):
            value = cmds.optionMenuGrp(control_name, query=True, value=True)
            return _normalize_slope_queue(value, default)
    except Exception:
        pass
    return _normalize_slope_queue(default)


def _maya_string_attribute(node, attribute, default=""):
    try:
        if cmds.attributeQuery(attribute, node=node, exists=True):
            return str(cmds.getAttr(node + "." + attribute) or default)
    except Exception:
        pass
    return default


def _slope_curve_group_metadata(curve, fallback_queue="queue1", fallback_group=None):
    """Read queue and Outliner-group metadata from the projected curve hierarchy."""
    curve_queue = _maya_string_attribute(curve, "pcmQueue")
    curve_group = _maya_string_attribute(curve, "pcmGroup")
    hierarchy_queue = ""
    hierarchy_group = ""

    current = curve
    visited = set()
    while current and current not in visited:
        visited.add(current)
        if current != curve:
            if not hierarchy_queue:
                hierarchy_queue = _maya_string_attribute(current, "pcmQueue")
            if not hierarchy_group:
                hierarchy_group = _maya_string_attribute(current, "pcmGroup")
        leaf = str(current).rsplit("|", 1)[-1]
        normalized_leaf = re.sub(r"[^a-zа-яё0-9]", "", leaf.lower())
        if normalized_leaf in (
            "shared", "common", "both", "bothqueues", "allqueues",
            "sharedbothqueues", "commonqueues", "общие", "общая",
            "обеочереди", "обеочередиобщая", "обе"
        ) and not hierarchy_queue:
            hierarchy_queue = "shared"
        elif normalized_leaf in ("queue1", "очередь1") and not hierarchy_queue:
            hierarchy_queue = "queue1"
        elif normalized_leaf in ("queue2", "очередь2") and not hierarchy_queue:
            hierarchy_queue = "queue2"

        parents = cmds.listRelatives(
            current, parent=True, fullPath=True
        ) or []
        current = parents[0] if parents else None
        if current and current.rsplit("|", 1)[-1] == "Projected_Slope_Curves_GRP":
            break

    # S2_ is an explicit Queue 2 discriminator. It overrides stale pcmQueue
    # attributes and a Queue 1 Outliner parent left behind by Project Curves.
    explicit_queue2 = _slope_curve_is_queue2_variant(
        curve,
        {
            "sourceName": _maya_string_attribute(curve, "pcmSourceCurve"),
            "sourcePath": _maya_string_attribute(curve, "pcmSourceCurvePath")
        }
    )
    queue = "queue2" if explicit_queue2 else _normalize_slope_queue(
        hierarchy_queue or curve_queue or fallback_queue,
        fallback_queue
    )
    group_name = hierarchy_group or curve_group or fallback_group
    return {
        "queue": queue,
        "group": str(group_name).strip() if group_name else ""
    }


def _polyline_length_meters(points):
    if not isinstance(points, list) or len(points) < 2:
        return 0.0
    total = 0.0
    previous = None
    for point in points:
        if not isinstance(point, (list, tuple)) or len(point) < 3:
            continue
        try:
            current = (float(point[0]), float(point[1]), float(point[2]))
        except Exception:
            continue
        if previous is not None:
            dx = current[0] - previous[0]
            dy = current[1] - previous[1]
            dz = current[2] - previous[2]
            total += math.sqrt(dx * dx + dy * dy + dz * dz)
        previous = current
    return total


def _write_scene_manifest_atomic(scene_path, manifest, suffix, remove_sidecar_keys=()):
    """Write a client manifest and any loaded dense datasets as recoverable sidecar files."""
    client_dir = os.path.dirname(os.path.abspath(scene_path))
    data_files = manifest.get("dataFiles") or {}
    if not isinstance(data_files, dict):
        raise RuntimeError("Поле dataFiles в scene.json должно быть JSON-объектом.")

    removed_paths = []
    for key in remove_sidecar_keys or ():
        relative = data_files.pop(key, None)
        if relative:
            relative = str(relative).replace("\\", "/")
            if not re.match(r"^data/[A-Za-z0-9_.-]+\.json$", relative, re.IGNORECASE):
                raise RuntimeError("Недопустимый путь удаляемого sidecar-файла: " + relative)
            absolute = os.path.abspath(os.path.join(client_dir, *relative.split("/")))
            if os.path.commonpath([client_dir, absolute]) != client_dir:
                raise RuntimeError("Путь sidecar-файла выходит за пределы клиентской папки: " + relative)
            removed_paths.append(absolute)
    if data_files:
        manifest["dataFiles"] = data_files
    else:
        manifest.pop("dataFiles", None)

    temporary_path = scene_path + str(suffix)
    staged_sidecars = []
    backup_paths = []
    try:
        staged_sidecars = _stage_client_scene_data_sidecars(manifest, client_dir)
        with open(temporary_path, "w", encoding="utf-8") as stream:
            json.dump(manifest, stream, ensure_ascii=False, indent=2)
            stream.write("\n")
        manifest_size = os.path.getsize(temporary_path)
        if manifest_size > 10 * 1024 * 1024:
            raise RuntimeError(
                "scene.json после выноса больших данных весит %.1f MiB. "
                "Лимит основного манифеста — 10 MiB; исходные файлы не заменены."
                % (manifest_size / float(1024 * 1024))
            )

        transaction_files = [(item["temporary"], item["final"]) for item in staged_sidecars]
        transaction_files.append((temporary_path, scene_path))
        for _temporary, final_path in transaction_files:
            backup = final_path + ".manifest-backup"
            if os.path.isfile(backup):
                os.remove(backup)
            had_backup = os.path.isfile(final_path)
            if had_backup:
                shutil.copy2(final_path, backup)
            backup_paths.append((backup, final_path, had_backup))
        for temporary, final_path in transaction_files:
            os.replace(temporary, final_path)

        staged_destinations = set(item["final"] for item in staged_sidecars)
        for stale_path in removed_paths:
            if stale_path in staged_destinations:
                continue
            try:
                if os.path.isfile(stale_path):
                    os.remove(stale_path)
            except Exception as cleanup_error:
                cmds.warning("[Grade Optimizer] Could not remove obsolete sidecar %s: %s" % (
                    stale_path, cleanup_error
                ))
        return [item["final"] for item in staged_sidecars] + [scene_path]
    except Exception:
        for backup, final_path, had_backup in reversed(backup_paths):
            try:
                if had_backup and os.path.isfile(backup):
                    os.replace(backup, final_path)
                elif os.path.isfile(final_path):
                    os.remove(final_path)
            except Exception as rollback_error:
                cmds.warning("[Grade Optimizer] Manifest rollback failed for %s: %s" % (
                    final_path, rollback_error
                ))
        raise
    finally:
        for backup, _final_path, _had_backup in backup_paths:
            try:
                if os.path.isfile(backup):
                    os.remove(backup)
            except Exception:
                pass
        for temporary in [temporary_path] + [item["temporary"] for item in staged_sidecars]:
            try:
                if os.path.isfile(temporary):
                    os.remove(temporary)
            except Exception:
                pass


def _selected_slope_curve_records():
    try:
        selected_items = cmds.treeView(
            WINDOW + "_slope_curve_tree", query=True, selectItem=True
        ) or []
    except Exception:
        return []
    if isinstance(selected_items, str):
        selected_items = [selected_items]
    records = []
    seen = set()
    for item in selected_items:
        record = SLOPE_CURVE_TREE_MAP.get(item)
        if not record:
            continue
        identity = str(record.get("sourceUuid") or record.get("sourcePath") or record.get("id") or item)
        if identity in seen:
            continue
        seen.add(identity)
        records.append(record)
    return records


def _selected_slope_curve_record():
    records = _selected_slope_curve_records()
    return records[0] if records else None


def _update_slope_curve_details(*_):
    selected_records = _selected_slope_curve_records()
    record = selected_records[0] if len(selected_records) == 1 else None
    info_control = WINDOW + "_slope_curve_info"
    replace_control = WINDOW + "_slope_replace_curve"
    queue_menu = WINDOW + "_slope_assign_queue_menu"
    if not cmds.control(info_control, exists=True):
        return
    if not selected_records:
        message = "Выбери кривую или несколько кривых. Доступны Очередь 1, Очередь 2 и общие трассы."
    elif len(selected_records) > 1:
        message = "Выбрано кривых: %d. Назначение очереди применится ко всем выбранным записям." % len(selected_records)
    else:
        group_label = str(record.get("outlinerGroup") or "Без группы")
        message = "%s  ·  %s / %s  ·  %.1f м  ·  %d точек\n%s" % (
            record.get("name") or record.get("id") or "Без имени",
            _slope_queue_label(record.get("queue")),
            group_label,
            float(record.get("_length_meters") or 0.0),
            len(record.get("points") or []),
            record.get("sourcePath") or ""
        )
        if cmds.control(queue_menu, exists=True):
            cmds.optionMenuGrp(
                queue_menu, edit=True, value=_slope_queue_label(record.get("queue"))
            )
    cmds.text(info_control, edit=True, label=message)
    if cmds.control(replace_control, exists=True):
        cmds.button(replace_control, edit=True, enable=len(selected_records) == 1)
    if cmds.control(WINDOW + "_slope_assign_queue_button", exists=True):
        cmds.button(WINDOW + "_slope_assign_queue_button", edit=True, enable=bool(selected_records))

def refresh_slope_curve_list(*_):
    global SLOPE_CURVE_TREE_MAP
    tree_control = WINDOW + "_slope_curve_tree"
    status_control = WINDOW + "_slope_curve_status"
    if not cmds.control(tree_control, exists=True):
        return
    previous = _selected_slope_curve_record()
    previous_id = str(previous.get("id") or "") if previous else ""
    previous_path = str(previous.get("sourcePath") or "") if previous else ""
    try:
        repo = cmds.textFieldButtonGrp(WINDOW + "_repo", query=True, text=True).strip()
        if not os.path.isdir(repo):
            raise RuntimeError("Укажи существующий локальный Git-репозиторий.")
        client_slug, scene_path, manifest, _assets = _read_client_scene(repo, load_data_keys=("slopeCurves",))
        payload = manifest.get("slopeCurves") or {}
        curves = [
            dict(item) for item in (payload.get("curves") or [])
            if isinstance(item, dict)
        ]
        SLOPE_CURVE_TREE_MAP = {}
        queue_groups = {"queue1": {}, "queue2": {}, "shared": {}}
        for record in curves:
            queue = _normalize_slope_queue(record.get("queue"), "queue1")
            record["queue"] = queue
            record["_length_meters"] = _polyline_length_meters(record.get("points"))
            group_name = str(record.get("outlinerGroup") or "Без группы")
            queue_groups[queue].setdefault(group_name, []).append(record)

        cmds.treeView(tree_control, edit=True, removeAll=True)
        previous_item = None
        queue_counts = {"queue1": 0, "queue2": 0, "shared": 0}
        for queue_index, queue in enumerate(("queue1", "queue2", "shared"), 1):
            root_item = "slope_queue_%s" % queue
            grouped_records = queue_groups[queue]
            queue_count = sum(len(items) for items in grouped_records.values())
            queue_counts[queue] = queue_count
            cmds.treeView(tree_control, edit=True, addItem=(root_item, ""))
            cmds.treeView(
                tree_control, edit=True,
                displayLabel=(root_item, "%s  (%d)" % (_slope_queue_label(queue), queue_count))
            )
            group_items = sorted(
                grouped_records.items(),
                key=lambda entry: entry[0].casefold()
            )
            for group_index, (group_name, records) in enumerate(group_items):
                group_item = "slope_group_%s_%04d" % (queue, group_index)
                cmds.treeView(tree_control, edit=True, addItem=(group_item, root_item))
                cmds.treeView(
                    tree_control, edit=True,
                    displayLabel=(group_item, "%s  (%d)" % (group_name, len(records)))
                )
                for index, record in enumerate(sorted(
                        records, key=lambda item: (
                            str(item.get("name") or item.get("id") or "").casefold(),
                            str(item.get("sourcePath") or "")
                        )
                )):
                    item_id = "slope_curve_%s_%04d_%04d" % (
                        queue, group_index, index
                    )
                    record["_tree_item"] = item_id
                    SLOPE_CURVE_TREE_MAP[item_id] = record
                    label = "%s    ·    %.1f м    [%s]" % (
                        record.get("name") or record.get("id") or "Без имени",
                        float(record.get("_length_meters") or 0.0),
                        str(record.get("id") or "no-id")
                    )
                    cmds.treeView(tree_control, edit=True, addItem=(item_id, group_item))
                    cmds.treeView(tree_control, edit=True, displayLabel=(item_id, label))
                    if (
                        str(record.get("id") or "") == previous_id
                        or str(record.get("sourcePath") or "") == previous_path
                    ):
                        previous_item = item_id
                cmds.treeView(tree_control, edit=True, expandItem=(group_item, True))
            cmds.treeView(tree_control, edit=True, expandItem=(root_item, True))

        count_q1 = queue_counts["queue1"]
        count_q2 = queue_counts["queue2"]
        count_shared = queue_counts["shared"]
        note = (
            "Git: clients/%s/scene.json  ·  Всего: %d  ·  Очередь 1: %d  ·  Очередь 2: %d  ·  Общие: %d"
            % (client_slug, len(curves), count_q1, count_q2, count_shared)
        )
        cmds.text(status_control, edit=True, label=note)
        if previous_item:
            cmds.treeView(tree_control, edit=True, selectItem=(previous_item, True))
        _update_slope_curve_details()
    except Exception as exc:
        SLOPE_CURVE_TREE_MAP = {}
        cmds.treeView(tree_control, edit=True, removeAll=True)
        cmds.text(status_control, edit=True, label="Не удалось прочитать список кривых: " + str(exc))
        cmds.text(
            WINDOW + "_slope_curve_info", edit=True,
            label="Проверь Git repo и нажми «ОБНОВИТЬ СПИСОК КРИВЫХ»."
        )
        cmds.button(WINDOW + "_slope_replace_curve", edit=True, enable=False)
        cmds.button(WINDOW + "_slope_assign_queue_button", edit=True, enable=False)
        cmds.warning("[Grade Optimizer] Could not load slope curve list: " + str(exc))


def assign_selected_slope_curve_queue(*_):
    selected_records = _selected_slope_curve_records()
    if not selected_records:
        cmds.warning("[Grade Optimizer] Select one or more slope curves in the exporter list first.")
        return
    try:
        repo = cmds.textFieldButtonGrp(WINDOW + "_repo", query=True, text=True).strip()
        client_slug, scene_path, manifest, _assets = _read_client_scene(repo, load_data_keys=("slopeCurves",))
        payload = dict(manifest.get("slopeCurves") or {})
        curves = [dict(item) for item in (payload.get("curves") or []) if isinstance(item, dict)]
        queue = _slope_queue_from_control(WINDOW + "_slope_assign_queue_menu")
        updated = []
        claimed_indices = set()
        for record in selected_records:
            matches = []
            source_uuid = str(record.get("sourceUuid") or "")
            source_path = str(record.get("sourcePath") or "")
            record_id = str(record.get("id") or "")
            if source_uuid:
                matches = [(index, item) for index, item in enumerate(curves) if str(item.get("sourceUuid") or "") == source_uuid]
            if not matches and source_path:
                matches = [(index, item) for index, item in enumerate(curves) if str(item.get("sourcePath") or "") == source_path]
            if not matches and record_id:
                matches = [(index, item) for index, item in enumerate(curves) if str(item.get("id") or "") == record_id]
            matches = [(index, item) for index, item in matches if index not in claimed_indices]
            if len(matches) != 1:
                raise RuntimeError("Запись %s не найдена однозначно в scene.json. Обнови список; изменения не записаны." % (record.get("name") or record_id or source_path or "без имени"))
            index, target = matches[0]
            claimed_indices.add(index)
            target["queue"] = queue
            updated.append(target)
        payload["curves"] = curves
        manifest["slopeCurves"] = payload
        manifest["updatedAt"] = datetime.datetime.utcnow().replace(microsecond=0).isoformat() + "Z"
        changed_paths = _write_scene_manifest_atomic(scene_path, manifest, ".slope-queue.tmp")
        refresh_slope_curve_list()
        try:
            git_info = _inspect_git_worktree(repo)
            git_result = _git_changes_for_paths(repo, changed_paths)
            git_report = _format_git_export_report(git_info, git_result)
        except Exception as git_error:
            git_report = "Не удалось проверить Git: " + str(git_error)
        cmds.confirmDialog(
            title="Grade Optimizer · Очередь кривых",
            message="%d кривых назначено: %s.\nОбщие кривые отображаются в обеих очередях; версии Queue 1 и Queue 2 остаются раздельными.\n\n%s" % (len(updated), _slope_queue_label(queue), git_report),
            button=["OK"]
        )
    except Exception as exc:
        cmds.warning("[Grade Optimizer] Could not assign slope queue: " + str(exc))
        cmds.confirmDialog(title="Grade Optimizer · Ошибка очереди", message=str(exc), button=["OK"])

def _slope_curve_name_key(value):
    """Normalize a Maya DAG path or manifest name for short-name fallback."""
    name = str(value or "").rsplit("|", 1)[-1]
    name = name.rsplit(":", 1)[-1]
    return name.strip().casefold()


def _slope_curve_has_queue2_prefix(value):
    """Return True when Project Curves explicitly marks a Queue 2 variant."""
    name = str(value or "").rsplit("|", 1)[-1].rsplit(":", 1)[-1].strip()
    return name[:len(SLOPE_QUEUE2_NAME_PREFIX)].casefold() == SLOPE_QUEUE2_NAME_PREFIX.casefold()


def _slope_curve_display_name(value):
    """Remove the internal Queue 2 discriminator from a public piste name."""
    name = str(value or "").rsplit("|", 1)[-1].rsplit(":", 1)[-1].strip()
    if _slope_curve_has_queue2_prefix(name):
        name = name[len(SLOPE_QUEUE2_NAME_PREFIX):]
    return name.strip()


def _slope_curve_is_queue2_variant(curve, provenance=None):
    """Recognize Queue 2 from either the projected name or Project Curves provenance."""
    provenance = provenance or {}
    return any(
        _slope_curve_has_queue2_prefix(value)
        for value in (
            curve,
            provenance.get("sourceName"),
            provenance.get("sourcePath")
        )
    )


def _slope_curve_provenance(curve):
    """Read original-curve identity stored by Project Curve on Meshes."""
    try:
        current_uuids = cmds.ls(curve, uuid=True) or []
    except Exception:
        current_uuids = []
    return {
        "sourceUuid": _maya_string_attribute(curve, "pcmSourceCurveUUID").strip(),
        "sourcePath": _maya_string_attribute(curve, "pcmSourceCurvePath").strip(),
        "sourceName": _maya_string_attribute(curve, "pcmSourceCurve").strip(),
        "projectedUuid": str(current_uuids[0]).strip() if current_uuids else "",
        "projectedPath": str(curve)
    }


def _slope_curve_dag_path_key(value):
    """Normalize a full DAG path while retaining its parent hierarchy."""
    raw = str(value or "").strip()
    if "|" not in raw:
        return ""
    parts = [
        part.rsplit(":", 1)[-1].strip()
        for part in raw.split("|")
        if part.strip()
    ]
    return "|" + "|".join(parts).casefold() if parts else ""


def _match_selected_slope_curves_by_name(selected_curves, existing_curves, allow_new=False):
    """Match selected projected curves without conflating their two identities.

    Legacy sidecars store the generated projected transform UUID/path in
    sourceUuid/sourcePath. Projector input provenance (pcmSourceCurveUUID/path)
    is a distinct identity. Resolve output UUID/path first, explicit projector
    provenance second, then name + Queue / Outliner Group.

    A complete Projected_Slope_Curves_GRP sync may add tagged curves missing
    from the sidecar. When same-named variants are present in different queues,
    their Queue / Group assignment determines which old record is replaced.
    """
    output_uuids = {}
    output_paths = {}
    projector_uuids = {}
    projector_paths = {}
    names = {}

    def add_index(index_map, key, index):
        key = str(key or "").strip()
        if key:
            index_map.setdefault(key, set()).add(index)

    for index, record in enumerate(existing_curves):
        add_index(
            output_uuids,
            record.get("projectedUuid") or record.get("sourceUuid"),
            index
        )
        add_index(
            output_paths,
            _slope_curve_dag_path_key(
                record.get("projectedPath") or record.get("sourcePath")
            ),
            index
        )
        add_index(projector_uuids, record.get("projectorSourceUuid"), index)
        add_index(
            projector_paths,
            _slope_curve_dag_path_key(record.get("projectorSourcePath")),
            index
        )
        for candidate in (
            record.get("name"),
            str(record.get("sourcePath") or "").rsplit("|", 1)[-1],
            str(record.get("projectedPath") or "").rsplit("|", 1)[-1]
        ):
            add_index(
                names,
                _slope_curve_name_key(_slope_curve_display_name(candidate)),
                index
            )

    # Pre-read metadata for the selected batch. This lets us recognize two
    # current outputs with the same leaf name but different Queue / Group tags.
    selected_info = {}
    selected_name_counts = {}
    for curve in selected_curves:
        provenance = _slope_curve_provenance(curve)
        projected_name = str(curve).rsplit("|", 1)[-1]
        raw_curve_name = provenance.get("sourceName") or projected_name
        explicit_queue2 = _slope_curve_is_queue2_variant(curve, provenance)
        curve_name = _slope_curve_display_name(raw_curve_name)
        identity_name = raw_curve_name
        if explicit_queue2 and not _slope_curve_has_queue2_prefix(identity_name):
            identity_name = SLOPE_QUEUE2_NAME_PREFIX + curve_name
        name_key = _slope_curve_name_key(curve_name)
        try:
            group_metadata = _slope_curve_group_metadata(curve)
        except Exception:
            group_metadata = {"queue": "queue1", "group": ""}
        queue = "queue2" if explicit_queue2 else _normalize_slope_queue(
            group_metadata.get("queue"), "queue1"
        )
        group = str(group_metadata.get("group") or "").strip().casefold()
        selected_info[curve] = {
            "provenance": provenance,
            "name": curve_name,
            "identity_name": identity_name,
            "name_key": name_key,
            "queue": queue,
            "group": group,
            "explicit_queue2": explicit_queue2
        }
        if name_key:
            selected_name_counts[name_key] = selected_name_counts.get(name_key, 0) + 1

    matches = []
    errors = []
    claimed_indices = set()
    claimed_target_sources = {}
    claimed_new_keys = set()

    for curve in selected_curves:
        info = selected_info[curve]
        provenance = info["provenance"]
        curve_name = info["name"]
        name_key = info["name_key"]
        curve_queue = info["queue"]
        curve_group = info["group"]
        if not name_key:
            errors.append("У выделенной кривой не удалось определить имя: %s" % curve)
            continue

        lookup_options = [
            ("projected-uuid", provenance.get("projectedUuid"), output_uuids),
            ("projected-path", _slope_curve_dag_path_key(provenance.get("projectedPath")), output_paths),
            ("projector-source-uuid", provenance.get("sourceUuid"), projector_uuids),
            ("projector-source-path", _slope_curve_dag_path_key(provenance.get("sourcePath")), projector_paths)
        ]
        candidates = []
        for _identity_type, lookup_key, lookup_map in lookup_options:
            if not lookup_key:
                continue
            found = sorted(lookup_map.get(str(lookup_key), set()))
            if explicit_queue2:
                found = [
                    index for index in found
                    if _normalize_slope_queue(
                        existing_curves[index].get("queue"), "queue1"
                    ) == "queue2"
                ]
            if found:
                candidates = found
                break

        name_candidates = sorted(names.get(name_key, set()))
        if not candidates and name_candidates:
            exact_group = []
            exact_queue = []
            for index in name_candidates:
                record = existing_curves[index]
                record_queue = _normalize_slope_queue(record.get("queue"), "queue1")
                record_group = str(record.get("outlinerGroup") or "").strip().casefold()
                if record_queue == curve_queue:
                    exact_queue.append(index)
                    if curve_group and record_group == curve_group:
                        exact_group.append(index)

            if len(exact_group) == 1:
                candidates = exact_group
            elif len(exact_queue) == 1:
                candidates = exact_queue
            elif (
                len(name_candidates) == 1
                and selected_name_counts.get(name_key, 0) <= 1
                and not explicit_queue2
            ):
                # Ordinary unprefixed curves may still be reclassified.
                # S2_ curves are an explicit second-queue variant and must
                # never replace a same-named Queue 1 record by display name.
                candidates = name_candidates
            elif len(name_candidates) == 1 and not allow_new and not explicit_queue2:
                candidates = name_candidates
            elif exact_group or exact_queue:
                candidates = exact_group or exact_queue
            elif len(name_candidates) > 1 and not explicit_queue2:
                candidates = name_candidates
            # For root-group sync, a same-named extra variant in another queue
            # is a new curve, not a second replacement of the lone old record.

        if len(candidates) > 1:
            ids = ", ".join(
                str(existing_curves[index].get("id") or index)
                for index in candidates
            )
            errors.append(
                "Сопоставление кривой '%s' неоднозначно: найдено несколько записей (%s)."
                % (curve_name, ids)
            )
            continue

        new_identity = (
            str(provenance.get("sourceUuid") or "").strip()
            or _slope_curve_dag_path_key(provenance.get("sourcePath"))
            or str(provenance.get("projectedUuid") or "").strip()
            or _slope_curve_dag_path_key(curve)
        )

        if candidates:
            target_index = candidates[0]
            if target_index in claimed_indices:
                # If this is a separate source curve with the same display
                # name, keep it as an additional record during full-root sync.
                prior_source = claimed_target_sources.get(target_index, "")
                if allow_new and new_identity and prior_source and new_identity != prior_source:
                    new_key = (new_identity, curve_queue, curve_group, name_key)
                    if new_key in claimed_new_keys:
                        errors.append(
                            "В Projected_Slope_Curves_GRP одна и та же исходная "
                            "кривая встречается повторно: %s." % curve_name
                        )
                    else:
                        claimed_new_keys.add(new_key)
                        matches.append((curve, None))
                    continue
                errors.append(
                    "Несколько Maya-кривых пытаются заменить одну и ту же кривую назначения в scene.json: %s."
                    % curve_name
                )
                continue
            claimed_indices.add(target_index)
            claimed_target_sources[target_index] = new_identity
            matches.append((curve, target_index))
            continue

        if allow_new:
            new_key = (new_identity, curve_queue, curve_group, name_key)
            if new_key in claimed_new_keys:
                errors.append(
                    "В Projected_Slope_Curves_GRP одна и та же исходная "
                    "кривая встречается повторно: %s." % curve_name
                )
                continue
            claimed_new_keys.add(new_key)
            matches.append((curve, None))
            continue

        if provenance.get("sourceUuid") or provenance.get("sourcePath"):
            errors.append(
                "Для projected-кривой '%s' ещё нет записи в scene.json. "
                "Выдели корневую Projected_Slope_Curves_GRP для добавления новых линий."
                % curve_name
            )
        else:
            errors.append(
                "Для Maya-кривой '%s' не найдена запись в scene.json." % curve_name
            )

    return ([], errors) if errors else (matches, errors)


def _selected_projected_slope_root():
    """Return the exact Projected_Slope_Curves_GRP when selected alone."""
    selected = cmds.ls(selection=True, long=True, objectsOnly=True) or []
    if len(selected) != 1:
        return ""
    candidate = selected[0]
    if not cmds.objExists(candidate):
        return ""
    try:
        if cmds.nodeType(candidate) != "transform":
            return ""
    except Exception:
        return ""
    if str(candidate).rsplit("|", 1)[-1] != PROJECTED_SLOPE_OUTPUT_ROOT:
        return ""
    return (cmds.ls(candidate, long=True) or [candidate])[0]



def replace_selected_slope_curve(*_):
    target_record = _selected_slope_curve_record()
    if not target_record:
        cmds.warning("[Grade Optimizer] Select the destination curve in the exporter list first.")
        return
    try:
        selected_curves = _selected_nurbs_curve_transforms()
        if len(selected_curves) != 1:
            raise RuntimeError(
                "Для точечной замены выдели в Maya ровно одну NURBS-кривую "
                "(или группу, внутри которой находится ровно одна кривая)."
            )
        curve = selected_curves[0]
        repo = cmds.textFieldButtonGrp(WINDOW + "_repo", query=True, text=True).strip()
        client_slug, scene_path, manifest, _assets = _read_client_scene(repo, load_data_keys=("slopeCurves",))
        payload = dict(manifest.get("slopeCurves") or {})
        existing = [
            dict(item) for item in (payload.get("curves") or [])
            if isinstance(item, dict)
        ]
        target_index = None
        for index, item in enumerate(existing):
            if str(item.get("id") or "") == str(target_record.get("id") or ""):
                target_index = index
                break
        if target_index is None:
            raise RuntimeError("Кривая назначения больше не найдена. Обнови список и повтори замену.")

        linear_unit = str(cmds.currentUnit(query=True, linear=True) or "").strip().lower()
        meters_per_unit = MAYA_LINEAR_UNIT_TO_METERS.get(linear_unit)
        if meters_per_unit is None:
            raise RuntimeError("Неизвестная линейная единица Maya: " + (linear_unit or "не указана"))
        bridge_context = _slope_bridge_context(curve)
        digest = _slope_curve_digest(curve, bridge_context, linear_unit, meters_per_unit)
        old_target = existing[target_index]
        provenance = _slope_curve_provenance(curve)
        source_uuid = str(
            provenance.get("sourceUuid") or old_target.get("sourceUuid")
            or provenance.get("projectedUuid")
        )
        source_path = str(
            provenance.get("sourcePath") or old_target.get("sourcePath")
            or provenance.get("projectedPath")
        )
        projected_name = str(curve).rsplit("|", 1)[-1]
        raw_curve_name = provenance.get("sourceName") or projected_name
        explicit_queue2 = _slope_curve_is_queue2_variant(curve, provenance)
        curve_name = _slope_curve_display_name(raw_curve_name)
        if explicit_queue2 and _normalize_slope_queue(old_target.get("queue"), "queue1") != "queue2":
            raise RuntimeError(
                "Кривая с префиксом S2_ является отдельной версией Queue 2. "
                "Запись Queue 1 не изменена. Обнови список кривых и выбери запись Queue 2."
            )
        group_metadata = _slope_curve_group_metadata(
            curve,
            fallback_queue=old_target.get("queue", "queue1"),
            fallback_group=old_target.get("outlinerGroup")
        )
        if explicit_queue2:
            group_metadata["queue"] = "queue2"
        if old_target.get("sourceDigest") == digest and isinstance(old_target.get("points"), list):
            points = list(old_target.get("points"))
            reused = True
        else:
            points = _sample_slope_curve_points(curve)
            reused = False

        stable_id = str(old_target.get("id") or _safe_asset_id(curve.rsplit("|", 1)[-1]))
        replacement = dict(old_target)
        replacement.update({
            "id": stable_id,
            "name": curve_name,
            "sourcePath": source_path,
            "sourceUuid": source_uuid,
            "projectedPath": provenance.get("projectedPath"),
            "projectedUuid": provenance.get("projectedUuid"),
            "sourceDigest": digest,
            "queue": group_metadata["queue"],
            "points": points
        })
        if group_metadata["group"]:
            replacement["outlinerGroup"] = group_metadata["group"]
        else:
            replacement.pop("outlinerGroup", None)
        if bridge_context:
            replacement["workingGroup"] = bridge_context["group"]
        else:
            replacement.pop("workingGroup", None)

        updated_curves = []
        for index, item in enumerate(existing):
            if index == target_index:
                continue
            if (
                (source_uuid and str(item.get("sourceUuid") or "") == source_uuid)
                or str(item.get("sourcePath") or "") == str(curve)
                or str(item.get("id") or "") == stable_id
            ):
                continue
            updated_curves.append(item)
        updated_curves.append(replacement)
        updated_curves.sort(key=lambda item: (
            str(item.get("name") or "").lower(), str(item.get("sourcePath") or "")
        ))
        payload.update({
            "schemaVersion": payload.get("schemaVersion") or "1.0",
            "source": payload.get("source") or "maya-nurbs-centerlines",
            "coordinateSystem": payload.get("coordinateSystem") or "project-world",
            "worldFrame": payload.get("worldFrame") or "maya-working-world",
            "coordinateFrameVersion": payload.get("coordinateFrameVersion") or 2,
            "units": payload.get("units") or "meters",
            "curves": updated_curves
        })
        manifest["slopeCurves"] = payload
        manifest.pop("slopeAnalysis", None)
        manifest["updatedAt"] = datetime.datetime.utcnow().replace(microsecond=0).isoformat() + "Z"
        changed_paths = _write_scene_manifest_atomic(scene_path, manifest, ".slope-replace.tmp", remove_sidecar_keys=("slopeAnalysis",))
        try:
            git_info = _inspect_git_worktree(repo)
            git_result = _git_changes_for_paths(repo, changed_paths)
            git_report = _format_git_export_report(git_info, git_result)
        except Exception as git_error:
            git_report = "Не удалось проверить Git: " + str(git_error)
        refresh_slope_curve_list()
        cmds.confirmDialog(
            title="Grade Optimizer · Кривая заменена",
            message=(
                "Обновлена запись: %s\nОчередь сохранена: %s\n"
                "Текущая Maya-кривая: %s\nТочки: %d · %s\n\n%s"
            ) % (
                replacement.get("id"), _slope_queue_label(replacement.get("queue")),
                curve, len(points), "кэш" if reused else "геометрия пересэмплирована",
                git_report
            ),
            button=["OK"]
        )
    except Exception as exc:
        cmds.warning("[Grade Optimizer] Slope curve replacement failed: " + str(exc))
        cmds.confirmDialog(
            title="Grade Optimizer · Ошибка замены кривой",
            message=str(exc), button=["OK"]
        )




def replace_selected_slope_curves_by_name(*_):
    """Synchronize projected outputs, retaining source identity and manifest IDs."""
    try:
        selected_root = _selected_projected_slope_root()
        selected_curves = _selected_nurbs_curve_transforms()
        if not selected_curves:
            raise RuntimeError(
                "Выдели корневую группу Projected_Slope_Curves_GRP "
                "или одну/несколько NURBS-кривых в Maya."
            )
        if selected_root:
            missing_metadata = [
                curve for curve in selected_curves
                if not (
                    _slope_curve_provenance(curve).get("sourceUuid")
                    or _slope_curve_provenance(curve).get("sourcePath")
                )
            ]
            if missing_metadata:
                raise RuntimeError(
                    "В Projected_Slope_Curves_GRP найдены NURBS-кривые без "
                    "метаданных исходника Project Curves: %s. Ничего не записано."
                    % ", ".join(item.rsplit("|", 1)[-1] for item in missing_metadata[:8])
                )

        repo = cmds.textFieldButtonGrp(WINDOW + "_repo", query=True, text=True).strip()
        client_slug, scene_path, manifest, _assets = _read_client_scene(repo, load_data_keys=("slopeCurves",))
        payload = dict(manifest.get("slopeCurves") or {})
        existing = [
            dict(item) for item in (payload.get("curves") or [])
            if isinstance(item, dict)
        ]
        matches, match_errors = _match_selected_slope_curves_by_name(
            selected_curves, existing, allow_new=bool(selected_root)
        )
        if match_errors:
            details = "\n".join("- " + item for item in match_errors[:12])
            if len(match_errors) > 12:
                details += "\n- И ещё ошибок: %d" % (len(match_errors) - 12)
            raise RuntimeError(
                "Синхронизация отменена. scene.json не изменён.\n\n%s" % details
            )
        if not matches:
            raise RuntimeError("Не найдено ни одной кривой для замены по имени.")

        linear_unit = str(
            cmds.currentUnit(query=True, linear=True) or ""
        ).strip().lower()
        meters_per_unit = MAYA_LINEAR_UNIT_TO_METERS.get(linear_unit)
        if meters_per_unit is None:
            raise RuntimeError(
                "Неизвестная линейная единица Maya: " +
                (linear_unit or "не указана")
            )

        replacements_by_index = {}
        added_records = []
        report_rows = []
        reused_count = 0
        sampled_count = 0

        # Prepare every replacement before writing anything. A geometry or
        # sampling error therefore cannot leave a half-updated scene.json.
        for curve, target_index in matches:
            old_target = existing[target_index] if target_index is not None else None
            bridge_context = _slope_bridge_context(curve)
            digest = _slope_curve_digest(
                curve, bridge_context, linear_unit, meters_per_unit
            )
            provenance = _slope_curve_provenance(curve)
            # Keep sourceUuid/sourcePath as the identity of the exported curve
            # for compatibility with existing scene sidecars. Projector input
            # provenance is stored separately and never overwrites that identity.
            source_uuid = str(
                provenance.get("projectedUuid")
                or (old_target or {}).get("projectedUuid")
                or (old_target or {}).get("sourceUuid")
            ).strip()
            source_path = str(
                provenance.get("projectedPath")
                or (old_target or {}).get("projectedPath")
                or (old_target or {}).get("sourcePath")
                or curve
            )
            if not source_uuid:
                raise RuntimeError(
                    "Не удалось получить UUID projected Maya-кривой: %s" % curve
                )

            if (
                old_target
                and old_target.get("sourceDigest") == digest
                and isinstance(old_target.get("points"), list)
            ):
                points = list(old_target.get("points"))
                reused_count += 1
            else:
                points = _sample_slope_curve_points(curve)
                sampled_count += 1

            projected_name = str(curve).rsplit("|", 1)[-1]
            raw_curve_name = provenance.get("sourceName") or projected_name
            explicit_queue2 = (
                _slope_curve_has_queue2_prefix(raw_curve_name)
                or _slope_curve_has_queue2_prefix(projected_name)
            )
            curve_name = _slope_curve_display_name(raw_curve_name)
            curve_identity_name = raw_curve_name
            if explicit_queue2 and not _slope_curve_has_queue2_prefix(curve_identity_name):
                curve_identity_name = SLOPE_QUEUE2_NAME_PREFIX + curve_name
            group_metadata = _slope_curve_group_metadata(
                curve,
                fallback_queue=(old_target or {}).get("queue", "queue1"),
                fallback_group=(old_target or {}).get("outlinerGroup")
            )
            if explicit_queue2:
                group_metadata["queue"] = "queue2"
            stable_id = _slope_curve_export_id(
                curve_identity_name,
                group_metadata["queue"],
                existing + added_records + list(replacements_by_index.values()),
                cached_record=old_target
            )
            replacement = dict(old_target or {})
            replacement.update({
                "id": stable_id,
                "name": curve_name,
                "sourcePath": source_path,
                "sourceUuid": source_uuid,
                "projectedPath": source_path,
                "projectedUuid": source_uuid,
                "projectorSourcePath": provenance.get("sourcePath") or "",
                "projectorSourceUuid": provenance.get("sourceUuid") or "",
                "projectorSourceName": provenance.get("sourceName") or curve_name,
                "sourceDigest": digest,
                "queue": group_metadata["queue"],
                "points": points
            })
            if group_metadata["group"]:
                replacement["outlinerGroup"] = group_metadata["group"]
            else:
                replacement.pop("outlinerGroup", None)
            if bridge_context:
                replacement["workingGroup"] = bridge_context["group"]
            else:
                replacement.pop("workingGroup", None)

            if target_index is None:
                added_records.append(replacement)
            else:
                replacements_by_index[target_index] = replacement
            report_rows.append(
                "%s  →  %s  ·  %s" % (
                    replacement.get("name") or stable_id,
                    stable_id,
                    _slope_queue_label(replacement.get("queue"))
                )
            )

        updated_curves = [
            replacements_by_index.get(index, item)
            for index, item in enumerate(existing)
        ]
        updated_curves.extend(added_records)
        updated_curves.sort(key=lambda item: (
            str(item.get("name") or "").lower(),
            str(item.get("sourcePath") or "")
        ))

        payload.update({
            "schemaVersion": payload.get("schemaVersion") or "1.0",
            "source": payload.get("source") or "maya-nurbs-centerlines",
            "coordinateSystem": payload.get("coordinateSystem") or "project-world",
            "worldFrame": payload.get("worldFrame") or "maya-working-world",
            "coordinateFrameVersion": payload.get("coordinateFrameVersion") or 2,
            "units": payload.get("units") or "meters",
            "curves": updated_curves
        })
        manifest["slopeCurves"] = payload
        manifest.pop("slopeAnalysis", None)
        manifest["updatedAt"] = (
            datetime.datetime.utcnow().replace(microsecond=0).isoformat() + "Z"
        )
        changed_paths = _write_scene_manifest_atomic(scene_path, manifest, ".slope-replace-batch.tmp", remove_sidecar_keys=("slopeAnalysis",))

        try:
            git_info = _inspect_git_worktree(repo)
            git_result = _git_changes_for_paths(repo, changed_paths)
            git_report = _format_git_export_report(git_info, git_result)
        except Exception as git_error:
            git_report = "Не удалось проверить Git: " + str(git_error)

        refresh_slope_curve_list()
        preview_rows = report_rows[:18]
        if len(report_rows) > 18:
            preview_rows.append("… и ещё %d кривых" % (len(report_rows) - 18))
        cmds.confirmDialog(
            title="Grade Optimizer · Синхронизация projected curves",
            message=(
                "Обновлено существующих: %d из %d\n"
                "Добавлено новых: %d\n"
                "Существующие ID сохранены; Queue / Group взяты из Project Curves.\n"
                "Геометрия: %d пересэмплировано · %d взято из кэша\n\n"
                "%s\n\n%s"
            ) % (
                len(replacements_by_index), len(existing), len(added_records),
                sampled_count, reused_count, "\n".join(preview_rows), git_report
            ),
            button=["OK"],
            defaultButton="OK"
        )
    except Exception as exc:
        cmds.warning("[Grade Optimizer] Batch slope curve replacement failed: " + str(exc))
        cmds.confirmDialog(
            title="Grade Optimizer · Ошибка синхронизации",
            message=str(exc),
            button=["OK"],
            defaultButton="OK"
        )

def _selected_closed_nurbs_curve_transforms():
    """Return selected closed / periodic NURBS curves; open slope splines are ignored."""
    closed = []
    for curve in _selected_nurbs_curve_transforms():
        shape = _slope_curve_shape(curve)
        selection = om2.MSelectionList()
        selection.add(shape)
        curve_fn = om2.MFnNurbsCurve(selection.getDagPath(0))
        if curve_fn.form != om2.MFnNurbsCurve.kOpen:
            closed.append(curve)
    return closed


def _tree_marker_attribute_string(node, attribute):
    """Read an optional string attribute from a Maya transform."""
    try:
        if cmds.attributeQuery(attribute, node=node, exists=True):
            value = cmds.getAttr(node + "." + attribute)
            return str(value) if value is not None else ""
    except Exception:
        pass
    return ""


def _selected_tree_spawn_locator_transforms():
    """
    Collect QGIS tree-spawn locators, including locators nested under selected groups.

    Only transforms explicitly tagged qgis_geometry_role=tree_spawn_point are
    included, so unrelated Maya locators are not accidentally exported.
    """
    selected = cmds.ls(selection=True, long=True) or []
    locators = []
    seen = set()
    for node in selected:
        if not cmds.objExists(node):
            continue
        node_type = cmds.nodeType(node)
        transform_nodes = []
        if node_type == "locator":
            parents = cmds.listRelatives(node, parent=True, fullPath=True) or []
            transform_nodes = parents[:1]
        elif node_type == "transform":
            transform_nodes = [node]
            transform_nodes.extend(
                cmds.listRelatives(node, allDescendents=True, fullPath=True, type="transform") or []
            )

        for transform in transform_nodes:
            shapes = cmds.listRelatives(
                transform, shapes=True, noIntermediate=True, fullPath=True, type="locator"
            ) or []
            if not shapes:
                continue
            if _tree_marker_attribute_string(transform, "qgis_geometry_role") != "tree_spawn_point":
                continue
            if transform not in seen:
                seen.add(transform)
                locators.append(transform)
    return sorted(locators)


def _tree_marker_locator_position_meters(locator, meters_per_unit):
    """Read a tagged point locator's Maya world position and convert scene units to metres."""
    position = cmds.xform(locator, query=True, worldSpace=True, translation=True) or []
    if len(position) != 3:
        raise RuntimeError("Не удалось прочитать world-space позицию tree spawn locator: " + str(locator))
    result = [round(float(value) * float(meters_per_unit), 5) for value in position]
    if not all(math.isfinite(value) for value in result):
        raise RuntimeError("Tree spawn locator produced a non-finite world position: " + str(locator))
    return result


def _tree_marker_locator_digest(locator, bridge_context, linear_unit, meters_per_unit):
    """Fingerprint the world-space point and stable QGIS feature provenance."""
    source_uuids = cmds.ls(locator, uuid=True) or []
    source_uuid = str(source_uuids[0]) if source_uuids else ""
    source_layer = _tree_marker_attribute_string(locator, "qgis_source_layer")
    feature_id = _tree_marker_attribute_string(locator, "qgis_feature_id")
    if source_layer and feature_id:
        source_key = "qgis:{}:{}".format(source_layer, feature_id)
    else:
        source_key = "maya:" + (source_uuid or str(locator))

    position = _tree_marker_locator_position_meters(locator, meters_per_unit)
    payload = {
        "sourceKey": source_key,
        "positionMeters": position,
        "linearUnit": str(linear_unit),
        "metersPerUnit": float(meters_per_unit),
        "coordinateFrame": "maya-working-world-v2",
        "workingGroup": (bridge_context or {}).get("group")
    }
    encoded = json.dumps(payload, ensure_ascii=True, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest(), source_uuid, source_key, position


def _tree_marker_center_radius_meters(curve):
    """
    Read the center of a closed survey ring in Maya working-world coordinates.

    The exact world-space bounds center is invariant to the circle's rotation,
    including rings drawn on sloped terrain. Marker curves are measurements,
    not tree meshes; no CAD Bridge inverse is applied.
    """
    bounds = cmds.exactWorldBoundingBox(curve)
    if not bounds or len(bounds) != 6:
        raise RuntimeError("Не удалось прочитать world-space bounds маркера: " + str(curve))
    center_cm = (
        (float(bounds[0]) + float(bounds[3])) * 0.5,
        (float(bounds[1]) + float(bounds[4])) * 0.5,
        (float(bounds[2]) + float(bounds[5])) * 0.5
    )
    shape = _slope_curve_shape(curve)
    selection = om2.MSelectionList()
    selection.add(shape)
    curve_fn = om2.MFnNurbsCurve(selection.getDagPath(0))
    minimum, maximum = curve_fn.knotDomain
    sample_count = max(64, min(512, int(curve_fn.numSpans) * 32))
    radii = []
    for index in range(sample_count):
        fraction = float(index) / float(sample_count)
        parameter = minimum + (maximum - minimum) * fraction
        point = curve_fn.getPointAtParam(parameter, om2.MSpace.kWorld)
        dx = float(point.x) - center_cm[0]
        dy = float(point.y) - center_cm[1]
        dz = float(point.z) - center_cm[2]
        radii.append(math.sqrt(dx * dx + dy * dy + dz * dz))
    if not radii:
        raise RuntimeError("Не удалось вычислить радиус маркера: " + str(curve))
    radius_cm = sum(radii) / float(len(radii))
    if radius_cm <= 1e-5:
        raise RuntimeError("У маркера нулевой радиус: " + str(curve))
    radial_error = max(abs(value - radius_cm) for value in radii) / radius_cm
    if radial_error > 0.20:
        raise RuntimeError(
            "Замкнутая кривая %s не похожа на круг-маркер (отклонение радиуса %.1f%%)."
            % (curve.rsplit("|", 1)[-1], radial_error * 100.0)
        )
    return (
        [round(value / 100.0, 5) for value in center_cm],
        round(radius_cm / 100.0, 5)
    )


def export_tree_marker_positions(*_):
    """
    Export one selected set of closed Toro survey circle curves as tree marker points.

    The selected set replaces the previous marker set intentionally. Select the
    complete marker group before exporting so removed or deselected circles do
    not leave stale tree positions in scene.json.
    """
    try:
        repo = cmds.textFieldButtonGrp(WINDOW + "_repo", query=True, text=True).strip()
        git_info = _inspect_git_worktree(repo)
        curves = _selected_closed_nurbs_curve_transforms()
        locators = _selected_tree_spawn_locator_transforms()
        if not curves and not locators:
            raise RuntimeError(
                "Выдели группу Toro survey с замкнутыми NURBS-кружками или QGIS tree-spawn Locators. "
                "Открытые spline-кривые склонов и обычные, не помеченные Locators игнорируются."
            )
        client_slug, scene_path, manifest, _assets = _read_client_scene(repo)
        old_payload = manifest.get("treeMarkers") or {}
        old_markers = [
            dict(item) for item in (old_payload.get("markers") or [])
            if isinstance(item, dict)
        ]
        old_by_uuid = {
            str(item.get("sourceUuid")): item
            for item in old_markers if item.get("sourceUuid")
        }
        old_by_path = {
            str(item.get("sourcePath")): item
            for item in old_markers if item.get("sourcePath")
        }
        old_by_source_key = {
            str(item.get("sourceKey")): item
            for item in old_markers if item.get("sourceKey")
        }
        linear_unit = str(cmds.currentUnit(query=True, linear=True) or "").strip().lower()
        meters_per_unit = MAYA_LINEAR_UNIT_TO_METERS.get(linear_unit)
        if meters_per_unit is None:
            raise RuntimeError("Неизвестная линейная единица Maya: " + (linear_unit or "не указана"))

        markers = []
        reused = 0
        for curve in curves:
            bridge_context = _slope_bridge_context(curve)
            digest = _slope_curve_digest(curve, bridge_context, linear_unit, meters_per_unit)
            source_uuids = cmds.ls(curve, uuid=True) or []
            source_uuid = str(source_uuids[0]) if source_uuids else ""
            cached = old_by_uuid.get(source_uuid) if source_uuid else None
            if cached is None:
                cached = old_by_path.get(str(curve))
            if (
                cached
                and cached.get("sourceDigest") == digest
                and isinstance(cached.get("position"), list)
                and len(cached.get("position")) == 3
            ):
                position = list(cached.get("position"))
                radius_meters = float(cached.get("radiusMeters") or 0.0)
                reused += 1
            else:
                position, radius_meters = _tree_marker_center_radius_meters(curve)
            stable_source = source_uuid or str(curve)
            stable_id = str(cached.get("id")) if cached and cached.get("id") else (
                "tree_marker_" + hashlib.sha1(stable_source.encode("utf-8")).hexdigest()[:14]
            )
            marker = {
                "id": stable_id,
                "name": curve.rsplit("|", 1)[-1],
                "sourcePath": str(curve),
                "sourceUuid": source_uuid,
                "sourceDigest": digest,
                "markerType": "closed-nurbs-circle",
                "position": position,
                "radiusMeters": radius_meters
            }
            if bridge_context:
                marker["workingGroup"] = bridge_context["group"]
            markers.append(marker)

        for locator in locators:
            bridge_context = _slope_bridge_context(locator)
            digest, source_uuid, source_key, calculated_position = _tree_marker_locator_digest(
                locator, bridge_context, linear_unit, meters_per_unit
            )
            cached = old_by_source_key.get(source_key)
            if cached is None and source_uuid:
                cached = old_by_uuid.get(source_uuid)
            if cached is None:
                cached = old_by_path.get(str(locator))
            if (
                cached
                and cached.get("sourceDigest") == digest
                and isinstance(cached.get("position"), list)
                and len(cached.get("position")) == 3
            ):
                position = list(cached.get("position"))
                reused += 1
            else:
                position = calculated_position

            stable_id = str(cached.get("id")) if cached and cached.get("id") else (
                "tree_marker_" + hashlib.sha1(source_key.encode("utf-8")).hexdigest()[:14]
            )
            marker = {
                "id": stable_id,
                "name": locator.rsplit("|", 1)[-1],
                "sourcePath": str(locator),
                "sourceUuid": source_uuid,
                "sourceKey": source_key,
                "sourceDigest": digest,
                "markerType": "maya-point-locator",
                "position": position
            }
            if bridge_context:
                marker["workingGroup"] = bridge_context["group"]
            markers.append(marker)

        markers.sort(key=lambda item: (
            str(item.get("name") or "").lower(), str(item.get("sourcePath") or "")
        ))
        if locators and curves:
            marker_source = "maya-qgis-tree-spawn-points-and-toro-circles"
            marker_geometry = "mixed"
            position_meaning = "world-space point positions and circle centers"
        elif locators:
            marker_source = "maya-qgis-tree-spawn-points"
            marker_geometry = "point-locator"
            position_meaning = "world-space point position"
        else:
            marker_source = "maya-toro-survey-circle-markers"
            marker_geometry = "closed-nurbs-curve"
            position_meaning = "world-space circle center"

        manifest["treeMarkers"] = {
            "schemaVersion": "1.0",
            "source": marker_source,
            "coordinateSystem": "project-world",
            "worldFrame": "maya-working-world",
            "coordinateFrameVersion": 2,
            "units": "meters",
            "markerGeometry": marker_geometry,
            "positionMeaning": position_meaning,
            "markers": markers
        }
        manifest["updatedAt"] = datetime.datetime.utcnow().replace(microsecond=0).isoformat() + "Z"
        _write_scene_manifest_atomic(scene_path, manifest, ".tree-markers.tmp")
        git_result = _git_changes_for_paths(repo, [scene_path])
        git_report = _format_git_export_report(git_info, git_result)
        if cmds.control(WINDOW + "_tree_marker_status", exists=True):
            cmds.text(
                WINDOW + "_tree_marker_status", edit=True,
                label="Маркеров: %d (точек: %d, кружков: %d)  ·  из кэша: %d  ·  новых / изменённых: %d"
                % (len(markers), len(locators), len(curves), reused, len(markers) - reused)
            )
        cmds.confirmDialog(
            title="Grade Optimizer · Toro tree markers",
            message=(
                "Набор координат деревьев экспортирован в clients/%s/scene.json.\n\n"
                "Маркеров всего: %d\nQGIS point Locators: %d\nЗамкнутых NURBS-кружков: %d\n"
                "Из кэша: %d\nНовых / пересчитанных: %d\n\n"
                "Координаты: Maya working-world, метры. Набор полностью заменён текущим выделением.\n"
                "Для точек радиус не записывается; окружности продолжают экспортировать radiusMeters.\n"
                "Spline-деревья пока не создаются: сайт сможет расставить по одной модели на каждую точку на следующем этапе.\n\n%s"
            ) % (client_slug, len(markers), len(locators), len(curves), reused, len(markers) - reused, git_report),
            button=["OK"]
        )
    except Exception as exc:
        cmds.warning("[Grade Optimizer] Toro tree marker export failed: " + str(exc))
        cmds.confirmDialog(
            title="Grade Optimizer · Ошибка экспорта маркеров",
            message=str(exc), button=["OK"]
        )


def export_slope_centerlines(*_):
    """Export raw source curves, or provenance-sync the selected Project Curves root."""
    try:
        if _selected_projected_slope_root():
            replace_selected_slope_curves_by_name()
            return
        repo = cmds.textFieldButtonGrp(WINDOW + "_repo", query=True, text=True).strip()
        git_info = _inspect_git_worktree(repo)
        curves = _selected_nurbs_curve_transforms()
        if not curves:
            raise RuntimeError(
                "Выдели одну или несколько центральных NURBS-кривых склонов. "
                "Mesh-объекты для этого экспорта не подходят."
            )

        client_slug, scene_path, manifest, _assets = _read_client_scene(repo, load_data_keys=("slopeCurves",))
        existing_payload = manifest.get("slopeCurves") or {}
        existing_curves = [
            dict(item) for item in (existing_payload.get("curves") or [])
            if isinstance(item, dict) and item.get("sourcePath")
        ]
        cached_by_path = {str(item.get("sourcePath")): item for item in existing_curves}
        cached_by_uuid = {
            str(item.get("sourceUuid")): item
            for item in existing_curves if item.get("sourceUuid")
        }
        updated_by_path = dict(cached_by_path)
        linear_unit = str(cmds.currentUnit(query=True, linear=True) or "").strip().lower()
        meters_per_unit = MAYA_LINEAR_UNIT_TO_METERS.get(linear_unit)
        if meters_per_unit is None:
            raise RuntimeError("Неизвестная линейная единица Maya: " + (linear_unit or "не указана"))
        default_queue = _slope_queue_from_control(
            WINDOW + "_slope_export_queue", "queue1"
        )

        exported = 0
        reused = 0
        for curve in curves:
            bridge_context = _slope_bridge_context(curve)
            digest = _slope_curve_digest(curve, bridge_context, linear_unit, meters_per_unit)
            source_uuids = cmds.ls(curve, uuid=True) or []
            source_uuid = str(source_uuids[0]) if source_uuids else ""
            cached = cached_by_uuid.get(source_uuid) if source_uuid else None
            if cached is None:
                cached = cached_by_path.get(str(curve))

            if cached and cached.get("sourceDigest") == digest and isinstance(cached.get("points"), list):
                record = dict(cached)
                reused += 1
            else:
                record = {
                    "points": _sample_slope_curve_points(curve),
                }
                exported += 1

            group_metadata = _slope_curve_group_metadata(
                curve,
                fallback_queue=(cached or {}).get("queue", default_queue),
                fallback_group=(cached or {}).get("outlinerGroup")
            )
            curve_leaf_name = curve.rsplit("|", 1)[-1]
            record.update({
                "id": _slope_curve_export_id(
                    curve_leaf_name, group_metadata["queue"],
                    list(updated_by_path.values()), cached_record=cached
                ),
                "name": _slope_curve_display_name(curve_leaf_name),
                "sourcePath": str(curve),
                "sourceUuid": source_uuid,
                "sourceDigest": digest,
                "queue": group_metadata["queue"]
            })
            if group_metadata["group"]:
                record["outlinerGroup"] = group_metadata["group"]
            else:
                record.pop("outlinerGroup", None)
            if bridge_context:
                record["workingGroup"] = bridge_context["group"]
            else:
                record.pop("workingGroup", None)
            if cached and cached.get("sourcePath") != str(curve):
                updated_by_path.pop(str(cached.get("sourcePath")), None)
            updated_by_path[str(curve)] = record

        ordered_curves = sorted(
            updated_by_path.values(),
            key=lambda item: (str(item.get("name") or "").lower(), str(item.get("sourcePath") or ""))
        )
        manifest["slopeCurves"] = {
            "schemaVersion": "1.0",
            "source": "maya-nurbs-centerlines",
            "coordinateSystem": "project-world",
            "worldFrame": "maya-working-world",
            "coordinateFrameVersion": 2,
            "units": "meters",
            "curves": ordered_curves
        }
        # Remove the old Maya-generated analysis payload. The browser must derive
        # angles, difficulty classes, labels and line colors from raw curve points.
        manifest.pop("slopeAnalysis", None)
        manifest["updatedAt"] = datetime.datetime.utcnow().replace(microsecond=0).isoformat() + "Z"

        changed_paths = _write_scene_manifest_atomic(
            scene_path, manifest, ".slope-curves.tmp",
            remove_sidecar_keys=("slopeAnalysis",)
        )
        git_result = _git_changes_for_paths(repo, changed_paths)
        git_report = _format_git_export_report(git_info, git_result)
        message = (
            "Геометрия центральных линий экспортирована в clients/%s/scene.json.\n\n"
            "Кривых в наборе: %d\nНовых / изменённых кривых: %d\nВзято из кэша: %d\n"
            "Maya экспортирует точки NURBS-кривых в MSpace.kWorld с учётом всей "
            "иерархии MAYA_WORKING_SCENE. Обратная CAD Bridge трансформация для этих "
            "кривых НЕ применяется: сайт использует ту же working-world систему, что и рельеф. "
            "Углы, интервалы и сложность рассчитывает сайт.\n\n%s"
        ) % (client_slug, len(ordered_curves), exported, reused, git_report)
        refresh_slope_curve_list()
        cmds.confirmDialog(
            title="Grade Optimizer · Экспорт кривых",
            message=message,
            button=["OK"]
        )
        print("[Grade Optimizer] " + message.replace("\n", " | "))
    except Exception as exc:
        cmds.warning("[Grade Optimizer] Slope centerline export failed: " + str(exc))
        cmds.confirmDialog(
            title="Grade Optimizer · Ошибка экспорта кривых",
            message=str(exc),
            button=["OK"]
        )



def _is_supported_parking_curve_shape(node):
    """Recognize native NURBS and Bezier curve shape nodes without relying on exact Maya type filtering."""
    try:
        node_type = str(cmds.nodeType(node))
    except Exception:
        return False
    if node_type in ("nurbsCurve", "bezierCurve"):
        return True
    try:
        inherited_types = cmds.nodeType(node, inherited=True) or []
        return "nurbsCurve" in inherited_types
    except Exception:
        return False


def _selected_parking_curve_shapes():
    """
    Collect every supported curve SHAPE below the current selection.

    Shapes, not their parent transforms, are the identity: multiple curve shapes
    under one transform must all be exported independently.
    """
    selected = cmds.ls(selection=True, long=True) or []
    shapes = []
    seen_shapes = set()

    for selected_item in selected:
        node = str(selected_item).split(".", 1)[0]
        if not cmds.objExists(node):
            continue

        candidate_shapes = []
        if _is_supported_parking_curve_shape(node):
            candidate_shapes = [node]
        else:
            try:
                node_type = cmds.nodeType(node)
            except Exception:
                continue
            if node_type not in ("transform", "joint"):
                continue

            transforms = [node]
            transforms.extend(
                cmds.listRelatives(
                    node,
                    allDescendents=True,
                    fullPath=True,
                    type="transform"
                ) or []
            )
            for transform in transforms:
                candidate_shapes.extend(
                    cmds.listRelatives(
                        transform,
                        shapes=True,
                        noIntermediate=True,
                        fullPath=True
                    ) or []
                )

        for shape in candidate_shapes:
            if shape in seen_shapes or not _is_supported_parking_curve_shape(shape):
                continue
            parents = cmds.listRelatives(shape, parent=True, fullPath=True) or []
            if not parents:
                continue
            seen_shapes.add(shape)
            shapes.append(shape)

    return sorted(shapes, key=lambda value: str(value).lower())


def _decode_fbxasc_name(value):
    """Decode consecutive FBXASC### byte escapes, including UTF-8 Cyrillic names."""
    text = str(value or "")

    def decode_run(match):
        byte_values = [
            int(token)
            for token in re.findall(r"FBXASC(\d{3})", match.group(0))
        ]
        try:
            return bytes(byte_values).decode("utf-8")
        except Exception:
            return bytes(byte_values).decode("utf-8", "replace")

    return re.sub(r"(?:FBXASC\d{3})+", decode_run, text).strip()


PARKING_CURVE_SIMPLIFICATION_TOLERANCE_METERS = 0.01


def _point_segment_distance_squared_3d(point, start, end):
    """Squared 3D distance from a point to a finite line segment."""
    ab = [float(end[i]) - float(start[i]) for i in range(3)]
    ap = [float(point[i]) - float(start[i]) for i in range(3)]
    denominator = sum(value * value for value in ab)
    if denominator <= 1e-24:
        return sum(value * value for value in ap)
    projection = max(0.0, min(
        1.0, sum(ap[i] * ab[i] for i in range(3)) / denominator
    ))
    return sum((ap[i] - projection * ab[i]) ** 2 for i in range(3))


CAD_CURVE_PRESERVED_TURN_ANGLE_DEGREES = 8.0


def _turn_angle_degrees_3d(previous, current, following):
    """Return the 3D direction change at current in degrees (0 = straight)."""
    incoming = [float(current[i]) - float(previous[i]) for i in range(3)]
    outgoing = [float(following[i]) - float(current[i]) for i in range(3)]
    incoming_length = math.sqrt(sum(value * value for value in incoming))
    outgoing_length = math.sqrt(sum(value * value for value in outgoing))
    if incoming_length <= 1e-12 or outgoing_length <= 1e-12:
        return 0.0
    cosine = sum(incoming[i] * outgoing[i] for i in range(3)) / (
        incoming_length * outgoing_length
    )
    cosine = max(-1.0, min(1.0, cosine))
    return math.degrees(math.acos(cosine))


def _simplify_parking_curve_points(
    points,
    tolerance_meters=PARKING_CURVE_SIMPLIFICATION_TOLERANCE_METERS,
    preserve_turn_angle_degrees=CAD_CURVE_PRESERVED_TURN_ANGLE_DEGREES
):
    """Iterative 3D RDP that locks strong corners before simplifying each span."""
    if not points or len(points) <= 2:
        return list(points or [])
    tolerance = float(tolerance_meters)
    if not math.isfinite(tolerance) or tolerance < 0.0:
        raise ValueError("Допуск упрощения CAD-кривой должен быть конечным и неотрицательным.")
    corner_angle = float(preserve_turn_angle_degrees)
    if not math.isfinite(corner_angle) or not 0.0 <= corner_angle <= 180.0:
        raise ValueError("Порог сохранения углов CAD-кривой должен быть от 0 до 180 градусов.")

    tolerance_squared = tolerance * tolerance
    keep = bytearray(len(points))
    keep[0] = 1
    keep[-1] = 1

    # Preserve every sampled vertex with a meaningful 3D direction change.
    # RDP runs independently between those anchors, so it cannot cut across
    # or round off a sharp cadastral / parking-corner vertex.
    anchors = [0]
    for index in range(1, len(points) - 1):
        if _turn_angle_degrees_3d(
            points[index - 1], points[index], points[index + 1]
        ) >= corner_angle:
            keep[index] = 1
            anchors.append(index)
    anchors.append(len(points) - 1)

    pending = [
        (anchors[index], anchors[index + 1])
        for index in range(len(anchors) - 1)
    ]
    while pending:
        first, last = pending.pop()
        if last <= first + 1:
            continue
        start, end = points[first], points[last]
        maximum_distance_squared = tolerance_squared
        maximum_index = -1
        for index in range(first + 1, last):
            distance_squared = _point_segment_distance_squared_3d(
                points[index], start, end
            )
            if distance_squared > maximum_distance_squared:
                maximum_distance_squared = distance_squared
                maximum_index = index
        if maximum_index >= 0:
            keep[maximum_index] = 1
            pending.append((first, maximum_index))
            pending.append((maximum_index, last))
    return [point for index, point in enumerate(points) if keep[index]]


def _sample_parking_curve_points(curve):
    """Sample one NURBS or Bezier shape in project-world metres."""
    shape = curve
    if not _is_supported_parking_curve_shape(shape):
        shapes = cmds.listRelatives(
            curve, shapes=True, noIntermediate=True, fullPath=True
        ) or []
        shapes = [item for item in shapes if _is_supported_parking_curve_shape(item)]
        if not shapes:
            raise RuntimeError("Не найдена NURBS/Bezier curve shape у парковки: " + str(curve))
        shape = shapes[0]

    # Maya's bezierCurve shape inherits kNurbsCurve and is compatible with
    # MFnNurbsCurve, so both curve types use the same world-space sampler.
    selection = om2.MSelectionList()
    selection.add(shape)
    curve_fn = om2.MFnNurbsCurve(selection.getDagPath(0))
    minimum, maximum = curve_fn.knotDomain
    sample_count = max(128, min(8192, int(curve_fn.numSpans) * 64))
    sampled = []
    for index in range(sample_count + 1):
        fraction = float(index) / float(sample_count)
        parameter = minimum + (maximum - minimum) * fraction
        point = curve_fn.getPointAtParam(parameter, om2.MSpace.kWorld)
        sampled.append((float(point.x), float(point.y), float(point.z)))
    points = _slope_points_cm_to_meters(sampled)
    if len(points) < 2 or any(
        not all(math.isfinite(float(value)) for value in point)
        for point in points
    ):
        raise RuntimeError("Кривая парковки содержит некорректные точки: " + str(shape))
    closed = int(curve_fn.form) != int(om2.MFnNurbsCurve.kOpen)
    return points, closed


def _compact_parking_curve_payload(payload):
    """Losslessly dictionary-encode repeated Maya DAG paths in parking sidecars."""
    if not isinstance(payload, dict):
        raise RuntimeError("Parking curve payload должен быть JSON-объектом.")
    curves = payload.get("curves")
    if not isinstance(curves, list):
        raise RuntimeError("Parking curve payload должен содержать массив curves.")

    source_paths = []
    source_path_indices = {}
    working_groups = []
    working_group_indices = {}
    compact_curves = []

    for index, raw_curve in enumerate(curves):
        if not isinstance(raw_curve, dict):
            raise RuntimeError("Некорректная запись парковочной кривой #%d." % index)
        curve = dict(raw_curve)
        source_name = curve.pop("sourceName", None)
        source_path = curve.pop("sourcePath", None)
        source_shape_path = curve.pop("sourceShapePath", None)
        working_group = curve.pop("workingGroup", None)

        if source_path is not None:
            source_path = str(source_path)
            path_leaf = source_path.rsplit("|", 1)[-1]
            if source_name is not None and str(source_name) != path_leaf:
                raise RuntimeError(
                    "Нельзя уплотнить parking curve #%d: sourceName не совпадает с последним "
                    "компонентом sourcePath." % index
                )
            if source_path not in source_path_indices:
                source_path_indices[source_path] = len(source_paths)
                source_paths.append(source_path)
            curve["sourcePathRef"] = source_path_indices[source_path]
        elif source_name is not None or source_shape_path is not None:
            raise RuntimeError(
                "Нельзя уплотнить parking curve #%d: исходный DAG path отсутствует." % index
            )

        if source_shape_path is not None:
            source_shape_path = str(source_shape_path)
            prefix = source_path + "|" if source_path is not None else ""
            if not prefix or not source_shape_path.startswith(prefix):
                raise RuntimeError(
                    "Нельзя уплотнить parking curve #%d: sourceShapePath не является "
                    "дочерним путём sourcePath." % index
                )
            shape_name = source_shape_path[len(prefix):]
            if not shape_name or "|" in shape_name:
                raise RuntimeError(
                    "Нельзя уплотнить parking curve #%d: некорректное имя shape." % index
                )
            curve["sourceShapeName"] = shape_name

        if working_group is not None:
            working_group = str(working_group)
            if working_group not in working_group_indices:
                working_group_indices[working_group] = len(working_groups)
                working_groups.append(working_group)
            curve["workingGroupRef"] = working_group_indices[working_group]

        compact_curves.append(curve)

    compact = dict(payload)
    compact["schemaVersion"] = "1.1"
    compact["metadataEncoding"] = {
        "format": "path-table-v1",
        "sourcePaths": source_paths,
        "workingGroups": working_groups
    }
    compact["curves"] = compact_curves
    return compact


def export_parking_curves(*_):
    """Replace the complete exported CAD parking-contour set with every selected curve shape."""
    try:
        repo = cmds.textFieldButtonGrp(WINDOW + "_repo", query=True, text=True).strip()
        git_info = _inspect_git_worktree(repo)
        curve_shapes = _selected_parking_curve_shapes()
        if not curve_shapes:
            raise RuntimeError(
                "Выдели CAD NURBS/Bezier curve-shapes или их общую родительскую группу. "
                "Будут собраны все подходящие shape внутри выделенной иерархии."
            )

        client_slug, scene_path, manifest, _assets = _read_client_scene(repo)
        parent_by_shape = {}
        shapes_per_parent = {}
        for shape in curve_shapes:
            parents = cmds.listRelatives(shape, parent=True, fullPath=True) or []
            if not parents:
                continue
            parent = parents[0]
            parent_by_shape[shape] = parent
            shapes_per_parent[parent] = shapes_per_parent.get(parent, 0) + 1

        ordered_curves = []
        total_points = 0
        total_sampled_points = 0
        closed_count = 0
        used_ids = set()
        type_counts = {}
        used_names = set()

        for shape in curve_shapes:
            parent = parent_by_shape.get(shape)
            if not parent:
                continue

            points, closed = _sample_parking_curve_points(shape)
            sampled_point_count = len(points)
            shape_type = str(cmds.nodeType(shape))
            type_counts[shape_type] = type_counts.get(shape_type, 0) + 1

            shape_uuids = cmds.ls(shape, uuid=True) or []
            source_uuid = str(shape_uuids[0]) if shape_uuids else ""
            raw_parent_name = str(parent).rsplit("|", 1)[-1]
            raw_shape_name = str(shape).rsplit("|", 1)[-1]
            decoded_parent_name = _decode_fbxasc_name(raw_parent_name) or raw_parent_name
            decoded_shape_name = _decode_fbxasc_name(raw_shape_name) or raw_shape_name

            display_name = decoded_parent_name
            if shapes_per_parent.get(parent, 0) > 1:
                display_name = "%s · %s" % (decoded_parent_name, decoded_shape_name)
            if display_name in used_names:
                display_name = "%s · %s" % (display_name, (source_uuid or "shape")[:8])
            used_names.add(display_name)

            identity = source_uuid.replace("-", "")[:10].lower()
            # Hash the original Maya sample; store only its tolerance-bounded polyline.
            digest_payload = json.dumps(points, ensure_ascii=False, separators=(",", ":"))
            source_digest = hashlib.sha256(digest_payload.encode("utf-8")).hexdigest()
            points = _simplify_parking_curve_points(points)
            if not identity:
                identity = source_digest[:10]
            base_id = _safe_asset_id(display_name) + "_" + identity
            curve_id = base_id
            suffix = 2
            while curve_id in used_ids:
                curve_id = base_id + "_" + str(suffix)
                suffix += 1
            used_ids.add(curve_id)

            bridge_context = _slope_bridge_context(shape)
            record = {
                "id": curve_id,
                "name": display_name,
                "sourceName": raw_parent_name,
                "sourcePath": str(parent),
                "sourceShapePath": str(shape),
                "shapeType": shape_type,
                "sourceUuid": source_uuid or identity,
                "sourceDigest": source_digest,
                "closed": bool(closed),
                "points": points
            }
            if bridge_context:
                record["workingGroup"] = bridge_context["group"]
            ordered_curves.append(record)
            total_points += len(points)
            total_sampled_points += sampled_point_count
            if closed:
                closed_count += 1

        if not ordered_curves:
            raise RuntimeError("В выбранной иерархии не удалось собрать ни одной curve shape.")

        parking_payload = {
            "schemaVersion": "1.1",
            "source": "maya-nurbs-bezier-parking-curves",
            "sourceScene": cmds.file(query=True, sceneName=True, shortName=True) or "",
            "generatedAtUtc": datetime.datetime.utcnow().replace(microsecond=0).isoformat() + "Z",
            "coordinateSystem": "project-world",
            "worldFrame": "maya-working-world",
            "coordinateFrameVersion": 2,
            "units": "meters",
            "geometryOptimization": {
                "algorithm": "Ramer-Douglas-Peucker 3D",
                "toleranceMeters": PARKING_CURVE_SIMPLIFICATION_TOLERANCE_METERS,
                "preservedTurnAngleDegrees": CAD_CURVE_PRESERVED_TURN_ANGLE_DEGREES,
                "sampledPointCount": total_sampled_points,
                "storedPointCount": total_points
            },
            "curves": ordered_curves
        }
        manifest["parkingCurves"] = _compact_parking_curve_payload(parking_payload)
        manifest["updatedAt"] = datetime.datetime.utcnow().replace(microsecond=0).isoformat() + "Z"
        changed_paths = _write_scene_manifest_atomic(
            scene_path, manifest, ".parking-curves.tmp"
        )
        git_result = _git_changes_for_paths(repo, changed_paths)
        git_report = _format_git_export_report(git_info, git_result)

        parent_count = len(set(parent_by_shape.values()))
        type_labels = []
        for shape_type in sorted(type_counts):
            friendly = "Bezier" if shape_type == "bezierCurve" else (
                "NURBS" if shape_type == "nurbsCurve" else shape_type
            )
            type_labels.append("%s %d" % (friendly, type_counts[shape_type]))
        type_summary = " · ".join(type_labels) if type_labels else "не определены"

        message = (
            "CAD-контуры парковок экспортированы в clients/%s/data/parking-curves.json.\n\n"
            "Кривых shape: %d · родительских transform: %d · замкнутых: %d\n"
            "Типы shape: %s · точек после упрощения: %s из %s (допуск 1 см)\n"
            "Координаты взяты из Maya MSpace.kWorld и переведены в метры; "
            "CAD Bridge inverse не применяется — контуры используют ту же working-world систему, что и рельеф.\n"
            "Каждый curve-shape экспортируется отдельно, даже если у нескольких shape один parent transform.\n\n%s"
        ) % (
            client_slug, len(ordered_curves), parent_count, closed_count,
            type_summary,
            format(total_points, ",").replace(",", " "),
            format(total_sampled_points, ",").replace(",", " "),
            git_report
        )
        cmds.confirmDialog(
            title="Grade Optimizer · Экспорт парковок",
            message=message,
            button=["OK"]
        )
        print("[Grade Optimizer] " + message.replace("\n", " | "))
    except Exception as exc:
        cmds.warning("[Grade Optimizer] Parking curve export failed: " + str(exc))
        cmds.confirmDialog(
            title="Grade Optimizer · Ошибка экспорта парковок",
            message=str(exc),
            button=["OK"]
        )



def export_cadastral_boundary_curve(*_):
    """Replace the complete cadastral-boundary dataset with the selected curve shapes."""
    try:
        repo = cmds.textFieldButtonGrp(WINDOW + "_repo", query=True, text=True).strip()
        git_info = _inspect_git_worktree(repo)
        curve_shapes = _selected_parking_curve_shapes()
        if not curve_shapes:
            raise RuntimeError(
                "Выдели одну или несколько NURBS/Bezier-кривых кадастровых границ "
                "или их общую родительскую группу. Из выбранной иерархии будут "
                "собраны все подходящие curve shapes."
            )

        client_slug, scene_path, manifest, _assets = _read_client_scene(repo)
        previous_payload = manifest.get("cadastralBoundary") or {}
        previous_records = previous_payload.get("curves") or []
        previous_by_uuid = {}
        for previous in previous_records:
            if isinstance(previous, dict) and previous.get("sourceUuid"):
                previous_by_uuid.setdefault(
                    str(previous.get("sourceUuid")), previous
                )

        confirmation = cmds.confirmDialog(
            title="Grade Optimizer · ПОЛНАЯ ЗАМЕНА КАДАСТРОВЫХ ГРАНИЦ",
            message=(
                "Будет полностью заменён текущий набор кадастровых границ.\n\n"
                "Сейчас в проекте: %d кривых\n"
                "В новом выделении Maya: %d кривых\n\n"
                "Старые кривые, которых нет в новом выделении, будут удалены "
                "из cadastralBoundary. Новые кривые будут записаны как единственный "
                "актуальный набор. Это НЕ добавление и НЕ объединение наборов.\n\n"
                "Продолжить полную замену?"
            ) % (len(previous_records), len(curve_shapes)),
            button=["ПОЛНОСТЬЮ ЗАМЕНИТЬ", "ОТМЕНА"],
            defaultButton="ОТМЕНА",
            cancelButton="ОТМЕНА",
            dismissString="ОТМЕНА"
        )
        if confirmation != "ПОЛНОСТЬЮ ЗАМЕНИТЬ":
            cmds.warning(
                "[Grade Optimizer] Cadastral boundary replacement cancelled; "
                "existing boundary data was not changed."
            )
            return

        # Build a fresh list exclusively from the current selection. Previous
        # records are consulted only to preserve IDs for unchanged source UUIDs;
        # no old geometry is appended to the new cadastral dataset.
        records = []
        used_ids = set()
        sampled_point_count = 0
        stored_point_count = 0
        closed_count = 0
        type_counts = {}

        for shape in curve_shapes:
            try:
                parents = cmds.listRelatives(
                    shape, parent=True, fullPath=True
                ) or []
                if not parents:
                    raise RuntimeError(
                        "Не удалось определить родительский transform."
                    )
                parent = parents[0]
                points, closed = _sample_parking_curve_points(shape)
                if len(points) < 2:
                    raise RuntimeError(
                        "У кадастровой границы должно быть не менее двух точек."
                    )

                shape_type = str(cmds.nodeType(shape))
                shape_uuids = cmds.ls(shape, uuid=True) or []
                source_uuid = str(shape_uuids[0]) if shape_uuids else ""
                raw_parent_name = str(parent).rsplit("|", 1)[-1]
                decoded_name = _decode_fbxasc_name(raw_parent_name) or raw_parent_name
                sampled_count = len(points)
                digest_payload = json.dumps(
                    points, ensure_ascii=False, separators=(",", ":")
                )
                source_digest = hashlib.sha256(
                    digest_payload.encode("utf-8")
                ).hexdigest()
                points = _simplify_parking_curve_points(points)

                identity_source = (
                    source_uuid.replace("-", "").lower()
                    if source_uuid else source_digest
                )
                identity = identity_source[:10]
                candidate_id = "cadastral_boundary_" + identity
                previous = previous_by_uuid.get(source_uuid) if source_uuid else None
                previous_id = str((previous or {}).get("id") or "").strip()
                if previous_id and previous_id not in used_ids:
                    candidate_id = previous_id
                elif candidate_id in used_ids:
                    candidate_id = "cadastral_boundary_" + identity_source[:32]
                serial = 2
                base_candidate_id = candidate_id
                while candidate_id in used_ids:
                    candidate_id = base_candidate_id + "_" + str(serial)
                    serial += 1

                record = {
                    "id": candidate_id,
                    "name": decoded_name,
                    "sourceName": raw_parent_name,
                    "sourcePath": str(parent),
                    "sourceShapePath": str(shape),
                    "shapeType": shape_type,
                    "sourceUuid": source_uuid or identity_source[:32],
                    "sourceDigest": source_digest,
                    "closed": bool(closed),
                    "points": points
                }
                bridge_context = _slope_bridge_context(shape)
                if bridge_context:
                    record["workingGroup"] = bridge_context["group"]

                records.append(record)
                used_ids.add(candidate_id)
                sampled_point_count += sampled_count
                stored_point_count += len(points)
                if closed:
                    closed_count += 1
                type_counts[shape_type] = type_counts.get(shape_type, 0) + 1
            except Exception as curve_error:
                raise RuntimeError(
                    "Не удалось экспортировать кадастровую кривую %s: %s"
                    % (shape, curve_error)
                )

        type_labels = []
        for shape_type in sorted(type_counts):
            friendly = "NURBS" if shape_type == "nurbsCurve" else shape_type
            type_labels.append("%s %d" % (friendly, type_counts[shape_type]))
        type_summary = " · ".join(type_labels) if type_labels else "не определены"

        manifest["cadastralBoundary"] = {
            "schemaVersion": "1.0",
            "source": "maya-nurbs-cadastral-boundary",
            "sourceScene": cmds.file(query=True, sceneName=True, shortName=True) or "",
            "generatedAtUtc": datetime.datetime.utcnow().replace(
                microsecond=0
            ).isoformat() + "Z",
            "coordinateSystem": "project-world",
            "worldFrame": "maya-working-world",
            "coordinateFrameVersion": 2,
            "units": "meters",
            "geometryOptimization": {
                "algorithm": "Ramer-Douglas-Peucker 3D",
                "toleranceMeters": PARKING_CURVE_SIMPLIFICATION_TOLERANCE_METERS,
                "preservedTurnAngleDegrees": CAD_CURVE_PRESERVED_TURN_ANGLE_DEGREES,
                "curveCount": len(records),
                "closedCurveCount": closed_count,
                "sampledPointCount": sampled_point_count,
                "storedPointCount": stored_point_count
            },
            "curves": records
        }
        manifest["updatedAt"] = datetime.datetime.utcnow().replace(
            microsecond=0
        ).isoformat() + "Z"
        changed_paths = _write_scene_manifest_atomic(
            scene_path, manifest, ".cadastral-boundary.tmp"
        )
        git_result = _git_changes_for_paths(repo, changed_paths)
        git_report = _format_git_export_report(git_info, git_result)
        message = (
            "Кадастровые границы экспортированы в clients/%s/data/cadastral-boundary.json.\n\n"
            "Кривых: %d · замкнутых: %d · типы: %s\n"
            "Точек после упрощения: %s из %s суммарно · допуск 1 см\n"
            "Координаты Maya MSpace.kWorld переведены в метры без CAD Bridge inverse.\n"
            "ПОЛНАЯ ЗАМЕНА: прежние записи удалены, сохранены только кривые из текущего выделения. Каждая curve shape записана отдельно.\n\n%s"
        ) % (
            client_slug, len(records), closed_count, type_summary,
            format(stored_point_count, ",").replace(",", " "),
            format(sampled_point_count, ",").replace(",", " "),
            git_report
        )
        cmds.confirmDialog(
            title="Grade Optimizer · Экспорт кадастровых границ",
            message=message,
            button=["OK"]
        )
        print("[Grade Optimizer] " + message.replace("\n", " | "))
    except Exception as exc:
        cmds.warning("[Grade Optimizer] Cadastral boundary export failed: " + str(exc))
        cmds.confirmDialog(
            title="Grade Optimizer · Ошибка экспорта кадастровых границ",
            message=str(exc),
            button=["OK"]
        )


# SLOPE OPTIMIZATION BOUNDARIES — separate from the shared centerline set
# ============================================================================

def _slope_boundary_label_parts(value):
    """Parse either a plain side label or a combined SlopeName_Left/Right label."""
    leaf = str(value or "").rsplit("|", 1)[-1].rsplit(":", 1)[-1].strip()
    match = re.match(
        r"^(.+?)[-_\s]+(left|right|limit)(?:[-_\s]+boundary)?(?:[-_\s]+grp)?$",
        leaf,
        re.IGNORECASE
    )
    if match:
        slope_name = match.group(1).strip(" _-")
        side = match.group(2).lower()
        return (slope_name or None), side

    key = re.sub(r"[^a-z0-9]", "", leaf.lower())
    if key in ("left", "leftboundary", "boundaryleft", "leftgrp"):
        return None, "left"
    if key in ("right", "rightboundary", "boundaryright", "rightgrp"):
        return None, "right"
    if key in ("limit", "outerlimit", "transitionlimit", "limitboundary", "limitgrp"):
        return None, "limit"
    return None, None


def _is_slope_boundary_root_label(value):
    """Ignore the shared boundary root and Maya working-scene wrappers as slope names."""
    key = re.sub(r"[^a-z0-9]", "", str(value or "").rsplit(":", 1)[-1].lower())
    return (
        key in ("slopeoptimizationboundaries", "slopeoptimizationboundariesgrp")
        or key.startswith("mayaworkingscene")
    )


def _slope_boundary_identity(curve):
    """
    Resolve (slope_name, side) from either supported Maya hierarchy.

    New:    Slope_Optimization_Boundaries_GRP / A1_Left / curveShape
    Also:   Slope_Optimization_Boundaries_GRP / A1_Left
    Legacy: Slope_Optimization_Boundaries_GRP / A1 / Left

    A combined SlopeName_Side label may be on the curve transform itself or
    on any enclosing side group. Legacy bare Left/Right curves inherit the
    nearest non-root slope group name.
    """
    parts = [part for part in str(curve or "").split("|") if part]
    if not parts:
        raise RuntimeError("Не удалось определить DAG path границы: %s" % curve)

    slope_name, side = _slope_boundary_label_parts(parts[-1])
    if slope_name and side:
        return slope_name, side

    ancestors = parts[:-1]
    # Prefer an explicit combined label such as A1_Left on the curve's group.
    for label in reversed(ancestors):
        candidate_name, candidate_side = _slope_boundary_label_parts(label)
        if candidate_name and candidate_side:
            if side and side != candidate_side:
                raise RuntimeError(
                    "Имя кривой %s противоречит группе %s: стороны %s / %s."
                    % (parts[-1], label, side, candidate_side)
                )
            return candidate_name, candidate_side

    if side:
        # Legacy layout: A1 / Left. Ignore the shared root and Maya wrapper.
        slope_groups = [
            label for label in ancestors
            if not _is_slope_boundary_root_label(label)
        ]
        if slope_groups:
            return slope_groups[0].rsplit(":", 1)[-1], side

    raise RuntimeError(
        "Не удалось определить склон и сторону для %s. Используй имя группы "
        "A1_Left / A1_Right (или старую структуру A1 / Left / Right)."
        % parts[-1]
    )


def _slope_boundary_side(curve):
    """Backward-compatible side-only helper."""
    return _slope_boundary_identity(curve)[1]


def _project_slope_boundary_point_to_centerline(point, center_points):
    """
    Project a boundary endpoint onto the full centerline polyline.

    Returns normalized position and distance along the original centerline.
    The centerline itself is never trimmed or re-exported.
    """
    if not isinstance(center_points, list) or len(center_points) < 2:
        raise RuntimeError("У центральной линии должно быть минимум две точки.")

    px, py, pz = [float(value) for value in point[:3]]
    total_length = 0.0
    best_distance_sq = float("inf")
    best_distance_along = 0.0
    accumulated = 0.0

    for index in range(len(center_points) - 1):
        a = [float(value) for value in center_points[index][:3]]
        b = [float(value) for value in center_points[index + 1][:3]]
        vx, vy, vz = b[0] - a[0], b[1] - a[1], b[2] - a[2]
        length_sq = vx * vx + vy * vy + vz * vz
        segment_length = math.sqrt(length_sq)
        if segment_length <= 1e-10:
            continue

        total_length += segment_length
        t = (
            (px - a[0]) * vx + (py - a[1]) * vy + (pz - a[2]) * vz
        ) / length_sq
        t = max(0.0, min(1.0, t))
        qx, qy, qz = a[0] + vx * t, a[1] + vy * t, a[2] + vz * t
        dx, dy, dz = px - qx, py - qy, pz - qz
        distance_sq = dx * dx + dy * dy + dz * dz
        if distance_sq < best_distance_sq:
            best_distance_sq = distance_sq
            best_distance_along = accumulated + segment_length * t
        accumulated += segment_length

    if total_length <= 1e-8:
        raise RuntimeError("Центральная линия имеет нулевую длину.")
    return {
        "fraction": max(0.0, min(1.0, best_distance_along / total_length)),
        "distanceMeters": best_distance_along,
        "offsetMeters": math.sqrt(best_distance_sq)
    }


def _slope_optimization_curve_record(curve, side, cached_record,
                                     linear_unit, meters_per_unit):
    """Sample one open boundary curve, reusing its previous points when unchanged."""
    shape = _slope_curve_shape(curve)
    selection = om2.MSelectionList()
    selection.add(shape)
    curve_fn = om2.MFnNurbsCurve(selection.getDagPath(0))
    if side == "limit" and curve_fn.form == om2.MFnNurbsCurve.kOpen:
        raise RuntimeError(
            "Limit должна быть замкнутой NURBS-кривой: %s"
            % curve.rsplit("|", 1)[-1]
        )
    if side in ("left", "right") and curve_fn.form != om2.MFnNurbsCurve.kOpen:
        raise RuntimeError(
            "%s должна быть открытой NURBS-кривой: %s"
            % (side.capitalize(), curve.rsplit("|", 1)[-1])
        )

    bridge_context = _slope_bridge_context(curve)
    digest = _slope_curve_digest(curve, bridge_context, linear_unit, meters_per_unit)
    source_uuids = cmds.ls(curve, uuid=True) or []
    source_uuid = str(source_uuids[0]) if source_uuids else ""

    if (
        cached_record
        and cached_record.get("sourceDigest") == digest
        and isinstance(cached_record.get("points"), list)
        and len(cached_record.get("points")) >= 2
    ):
        points = list(cached_record["points"])
        reused = True
    else:
        points = _sample_slope_curve_points(curve)
        reused = False

    record = {
        "name": curve.rsplit("|", 1)[-1],
        "sourcePath": str(curve),
        "sourceUuid": source_uuid,
        "sourceDigest": digest,
        "points": points
    }
    if bridge_context:
        record["workingGroup"] = bridge_context["group"]
    return record, reused


def refresh_slope_optimization_status(*_):
    """Show how many optimization boundary pairs are already stored in scene.json."""
    control = WINDOW + "_slope_optimization_status"
    if not cmds.control(control, exists=True):
        return
    try:
        repo = cmds.textFieldButtonGrp(WINDOW + "_repo", query=True, text=True).strip()
        if not os.path.isdir(repo):
            raise RuntimeError("Укажи существующий локальный Git-репозиторий.")
        client_slug, scene_path, manifest, _assets = _read_client_scene(repo, load_data_keys=("slopeCurves",))
        payload = manifest.get("slopeOptimization") or {}
        slopes = [
            item for item in (payload.get("slopes") or [])
            if isinstance(item, dict)
        ]
        center_payload = manifest.get("slopeCurves") or {}
        centerlines = {
            str(item.get("id") or "")
            for item in (center_payload.get("curves") or [])
            if isinstance(item, dict)
        }
        linked = sum(
            1 for item in slopes
            if str(item.get("centerlineId") or "") in centerlines
        )
        cmds.text(
            control, edit=True,
            label=(
                "Git: clients/%s/scene.json  ·  Пар границ: %d  ·  "
                "Ссылок на существующие центральные линии: %d"
            ) % (client_slug, len(slopes), linked)
        )
    except Exception as exc:
        cmds.text(control, edit=True, label="Не удалось прочитать границы оптимизации: " + str(exc))


def _terrace_source(path):
    selection = om2.MSelectionList()
    selection.add(path)
    dag = selection.getDagPath(0)
    mesh = om2.MFnMesh(dag)
    points = [[p.x / 100., p.y / 100., p.z / 100.]
              for p in mesh.getPoints(om2.MSpace.kWorld)]
    counts, indices = mesh.getVertices()
    per_face, triangles = mesh.getTriangles()
    if not points or not counts or list(per_face) != [n - 2 for n in counts]:
        raise RuntimeError("Пустой меш, отверстие в полигоне или ошибка триангуляции: " + path)
    return dict(sourcePath=path, workingGroup=find_working_group(path),
                vertices=points, faceCounts=list(counts), faceIndices=list(indices),
                trianglesPerFace=list(per_face), triangleIndices=list(triangles))


def _write_terrace_sources(target, paths):
    import tempfile
    if not paths:
        raise RuntimeError("Выдели полигональные объекты или группы в Outliner.")
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", delete=False,
                                     dir=os.path.dirname(target)) as out:
        temp = out.name
    try:
        with open(temp, "w", encoding="utf-8") as out:
            out.write('{"schema":"terrace-input-v1","space":"mayaWorld","unit":"m","up":"Y","meshes":[')
            for i, path in enumerate(sorted(set(paths))):
                if i:
                    out.write(",")
                json.dump(_terrace_source(path), out, allow_nan=False, separators=(",", ":"))
            out.write("]}\n")
        if os.path.getsize(temp) >= 100 * 1024 ** 2:
            raise RuntimeError("Размер файла превышает лимит GitHub. Выбери меньший участок.")
        os.replace(temp, target)
    finally:
        if os.path.exists(temp):
            os.remove(temp)


def export_terrace_sources(*_):
    try:
        repo = cmds.textFieldButtonGrp(WINDOW + "_repo", query=True, text=True).strip()
        _inspect_git_worktree(repo)
        _, scene, _, _ = _read_client_scene(repo, load_data_keys=())
        if cmds.upAxis(query=True, axis=True).lower() != "y":
            raise RuntimeError("Для совмещения с Terrain требуется сцена Y-up.")
        roots = cmds.ls(selection=True, long=True) or []
        if not roots or any("." in root for root in roots):
            raise RuntimeError("Выдели целые объекты или группы в Outliner.")
        paths = sorted(set(cmds.ls(roots, dag=True, long=True, type="mesh",
                                   noIntermediate=True) or []))
        if not paths:
            raise RuntimeError("В выделении нет полигональных мешей.")
        target = os.path.join(os.path.dirname(scene), "terrace-input.json")
        message = "Мешей: %d (включая скрытые в группах)\n%s\n%s" % (
            len(paths), "\n".join(paths[:6]), target)
        action = "Заменить файл" if os.path.exists(target) else "Записать"
        if cmds.confirmDialog(title="Исходники террас", message=message,
                              button=[action, "Отмена"], cancelButton="Отмена",
                              dismissString="Отмена") != action:
            return
        _write_terrace_sources(target, paths)
        cmds.confirmDialog(title="Экспорт завершён", message=(
            "Мешей: %d\n%s\nСделай Commit и Push в GitHub Desktop." % (len(paths), target)))
    except Exception as exc:
        cmds.warning(str(exc))
        cmds.confirmDialog(title="Ошибка экспорта террас", message=str(exc))


def export_slope_optimization_boundaries(*_):
    """
    Export per-slope Left/Right corridor edges and an optional closed outer Limit.

    Preferred Outliner hierarchy:
        Slope_Optimization_Boundaries_GRP
            A1_Left
                curveShape
            A1_Right
                curveShape
            B1_Left
                curveShape
            B1_Right
                curveShape

    A boundary may also be a curve transform named A1_Left / A1_Right.
    The legacy A1 / Left / Right hierarchy remains supported.
    Left / Right are required. Limit is optional and clips outward transition rays.
    The slope prefix (A1 / B1) matches an existing full centerline; that
    centerline is never copied.
    """
    try:
        repo = cmds.textFieldButtonGrp(WINDOW + "_repo", query=True, text=True).strip()
        git_info = _inspect_git_worktree(repo)
        selected_curves = _selected_nurbs_curve_transforms()
        if not selected_curves:
            raise RuntimeError(
                "Выдели Slope_Optimization_Boundaries_GRP, группу одного склона "
                "или одну/несколько пар Left / Right."
            )

        client_slug, scene_path, manifest, _assets = _read_client_scene(repo, load_data_keys=("slopeCurves",))
        center_payload = manifest.get("slopeCurves") or {}
        centerlines = [
            dict(item) for item in (center_payload.get("curves") or [])
            if isinstance(item, dict) and isinstance(item.get("points"), list)
        ]
        if not centerlines:
            raise RuntimeError(
                "В scene.json ещё нет slopeCurves. Сначала экспортируй общий набор центральных линий."
            )

        grouped = {}
        for curve in selected_curves:
            slope_name, side = _slope_boundary_identity(curve)
            group_record = grouped.setdefault(slope_name, {
                "name": slope_name,
                "curves": {},
                "sourcePaths": []
            })
            if side in group_record["curves"]:
                raise RuntimeError(
                    "Для склона %s найдено больше одной кривой %s: %s и %s."
                    % (
                        slope_name,
                        side,
                        group_record["curves"][side],
                        curve
                    )
                )
            group_record["curves"][side] = curve
            group_record["sourcePaths"].append(str(curve))

        existing_payload = dict(manifest.get("slopeOptimization") or {})
        existing_slopes = [
            dict(item) for item in (existing_payload.get("slopes") or [])
            if isinstance(item, dict)
        ]
        updated_by_centerline = {
            str(item.get("centerlineId") or item.get("id") or ""): item
            for item in existing_slopes
            if item.get("centerlineId") or item.get("id")
        }

        linear_unit = str(cmds.currentUnit(query=True, linear=True) or "").strip().lower()
        meters_per_unit = MAYA_LINEAR_UNIT_TO_METERS.get(linear_unit)
        if meters_per_unit is None:
            raise RuntimeError("Неизвестная линейная единица Maya: " + (linear_unit or "не указана"))

        report_rows = []
        exported_points = 0
        reused_curves = 0
        warnings = []

        for parent_path, group_record in sorted(
            grouped.items(), key=lambda item: item[1]["name"].casefold()
        ):
            group_name = group_record["name"]
            side_curves = group_record["curves"]
            if not {"left", "right"}.issubset(set(side_curves.keys())):
                present = ", ".join(sorted(side_curves.keys())) or "нет"
                raise RuntimeError(
                    "Группа %s неполная: обязательны Left и Right; Limit необязательна. Сейчас: %s."
                    % (group_name, present)
                )

            group_key = _slope_curve_name_key(group_name)
            matches = []
            for centerline in centerlines:
                if (
                    _slope_curve_name_key(centerline.get("name")) == group_key
                    or _slope_curve_name_key(centerline.get("id")) == group_key
                ):
                    matches.append(centerline)
            if len(matches) != 1:
                if not matches:
                    raise RuntimeError(
                        "Для группы %s не найдена центральная линия в slopeCurves. "
                        "Имя группы должно совпадать с именем центральной линии."
                        % group_name
                    )
                raise RuntimeError(
                    "Имя группы %s соответствует нескольким центральным линиям. "
                    "Переименуй центральные линии так, чтобы имена были уникальны."
                    % group_name
                )

            centerline = matches[0]
            centerline_id = str(centerline.get("id") or "")
            centerline_name = str(centerline.get("name") or group_name)
            center_points = centerline.get("points") or []
            if len(center_points) < 2 or not centerline_id:
                raise RuntimeError(
                    "У центральной линии %s отсутствует ID или точки." % centerline_name
                )

            old_record = updated_by_centerline.get(centerline_id) or {}
            side_records = {}
            for side in ("left", "right"):
                curve = side_curves[side]
                cached_side = old_record.get(side) if isinstance(old_record.get(side), dict) else None
                record, reused = _slope_optimization_curve_record(
                    curve, side, cached_side, linear_unit, meters_per_unit
                )
                side_records[side] = record
                if reused:
                    reused_curves += 1
                else:
                    exported_points += len(record.get("points") or [])

            # A closed Limit is optional. Preserve an earlier one when only
            # the Left / Right edges are selected during a later refresh.
            limit_record = old_record.get("limit") if isinstance(old_record.get("limit"), dict) else None
            if "limit" in side_curves:
                limit_record, reused = _slope_optimization_curve_record(
                    side_curves["limit"], "limit", limit_record,
                    linear_unit, meters_per_unit
                )
                if len(limit_record.get("points") or []) < 4:
                    raise RuntimeError("Limit для %s должна содержать минимум четыре точки." % group_name)
                if reused:
                    reused_curves += 1
                else:
                    exported_points += len(limit_record.get("points") or [])

            left_points = side_records["left"]["points"]
            right_points = side_records["right"]["points"]
            left_start = _project_slope_boundary_point_to_centerline(left_points[0], center_points)
            left_end = _project_slope_boundary_point_to_centerline(left_points[-1], center_points)
            right_start = _project_slope_boundary_point_to_centerline(right_points[0], center_points)
            right_end = _project_slope_boundary_point_to_centerline(right_points[-1], center_points)

            left_direction = left_end["fraction"] - left_start["fraction"]
            right_direction = right_end["fraction"] - right_start["fraction"]
            if abs(left_direction) < 1e-5 or abs(right_direction) < 1e-5:
                raise RuntimeError(
                    "Не удалось определить продольное направление границ %s. "
                    "Проверь их длину и расположение относительно центра."
                    % group_name
                )
            if left_direction * right_direction < 0:
                raise RuntimeError(
                    "Кривые Left и Right в группе %s направлены в противоположные стороны. "
                    "Разверни одну из них в Maya."
                    % group_name
                )

            # If both source curves run opposite to the centerline, normalize
            # both exported point arrays so station 0 → 1 follows the centerline.
            if left_direction < 0 and right_direction < 0:
                side_records["left"]["points"] = list(reversed(left_points))
                side_records["right"]["points"] = list(reversed(right_points))
                left_points = side_records["left"]["points"]
                right_points = side_records["right"]["points"]
                left_start = _project_slope_boundary_point_to_centerline(left_points[0], center_points)
                left_end = _project_slope_boundary_point_to_centerline(left_points[-1], center_points)
                right_start = _project_slope_boundary_point_to_centerline(right_points[0], center_points)
                right_end = _project_slope_boundary_point_to_centerline(right_points[-1], center_points)

            centerline_length = _polyline_length_meters(center_points)
            start_fraction = (left_start["fraction"] + right_start["fraction"]) * 0.5
            end_fraction = (left_end["fraction"] + right_end["fraction"]) * 0.5
            if end_fraction - start_fraction < 1e-5:
                raise RuntimeError(
                    "Продольный диапазон границ %s не совпадает с направлением центральной линии."
                    % group_name
                )

            start_delta = abs(left_start["distanceMeters"] - right_start["distanceMeters"])
            end_delta = abs(left_end["distanceMeters"] - right_end["distanceMeters"])
            if max(start_delta, end_delta) > max(25.0, centerline_length * 0.05):
                warnings.append(
                    "%s: концы Left/Right смещены вдоль центральной линии до %.1f м."
                    % (group_name, max(start_delta, end_delta))
                )

            boundary_record = {
                "id": centerline_id,
                "name": centerline_name,
                "centerlineId": centerline_id,
                "centerlineName": centerline_name,
                "centerlineRange": {
                    "startFraction": round(start_fraction, 6),
                    "endFraction": round(end_fraction, 6),
                    "startDistanceMeters": round(start_fraction * centerline_length, 3),
                    "endDistanceMeters": round(end_fraction * centerline_length, 3),
                    "leftStartFraction": round(left_start["fraction"], 6),
                    "rightStartFraction": round(right_start["fraction"], 6),
                    "leftEndFraction": round(left_end["fraction"], 6),
                    "rightEndFraction": round(right_end["fraction"], 6)
                },
                "left": side_records["left"],
                "right": side_records["right"]
            }
            if limit_record is not None:
                boundary_record["limit"] = limit_record
            updated_by_centerline[centerline_id] = boundary_record
            report_rows.append(
                "%s  ·  %.1f–%.1f м по центральной линии"
                % (
                    centerline_name,
                    start_fraction * centerline_length,
                    end_fraction * centerline_length
                )
            )

        ordered_slopes = sorted(
            updated_by_centerline.values(),
            key=lambda item: (
                str(item.get("name") or item.get("centerlineName") or "").casefold(),
                str(item.get("centerlineId") or item.get("id") or "")
            )
        )
        existing_payload.update({
            "schemaVersion": "1.0",
            "source": "maya-nurbs-slope-optimization-boundaries",
            "coordinateSystem": "project-world",
            "worldFrame": "maya-working-world",
            "coordinateFrameVersion": 2,
            "units": "meters",
            "slopes": ordered_slopes
        })
        manifest["slopeOptimization"] = existing_payload
        manifest["updatedAt"] = datetime.datetime.utcnow().replace(microsecond=0).isoformat() + "Z"
        changed_paths = _write_scene_manifest_atomic(scene_path, manifest, ".slope-optimization.tmp")

        git_result = _git_changes_for_paths(repo, changed_paths)
        git_report = _format_git_export_report(git_info, git_result)
        refresh_slope_optimization_status()
        message_lines = [
            "Границы оптимизации экспортированы в clients/%s/scene.json." % client_slug,
            "",
            "Обновлено пар: %d" % len(report_rows),
            "Новых / пересэмплированных точек: %d" % exported_points,
            "Кривых взято из кэша: %d" % reused_curves,
            "",
            "Центральные линии в slopeCurves не изменялись и не обрезались.",
            "В slopeOptimization сохранены ссылки centerlineId и диапазоны по полной центральной линии.",
            "",
            "\n".join(report_rows),
        ]
        if warnings:
            message_lines.extend(["", "ПРЕДУПРЕЖДЕНИЯ:", "\n".join(warnings)])
        message_lines.extend(["", git_report])
        cmds.confirmDialog(
            title="Grade Optimizer · Границы оптимизации",
            message="\n".join(message_lines),
            button=["OK"],
            defaultButton="OK"
        )
        print("[Grade Optimizer] " + " | ".join(message_lines))
    except Exception as exc:
        cmds.warning("[Grade Optimizer] Slope optimization boundary export failed: " + str(exc))
        cmds.confirmDialog(
            title="Grade Optimizer · Ошибка экспорта границ",
            message=str(exc),
            button=["OK"],
            defaultButton="OK"
        )



def browse_repo(*_):
    result = cmds.fileDialog2(fileMode=3, caption="Выбери корень локального репозитория Grade Optimizer")
    if result:
        cmds.textFieldButtonGrp(WINDOW + "_repo", edit=True, text=result[0])
        remember_export_settings()


def _selected_scene_asset_category_override():
    """Return an explicit category for a new scene asset, or None for legacy name inference."""
    control = WINDOW + "_asset_category"
    if not cmds.control(control, exists=True):
        return None
    value = cmds.optionMenuGrp(control, query=True, value=True)
    return {
        "Авто по имени Maya": None,
        "Рельеф / склоны": "slope"
    }.get(str(value or "").strip())


def _selected_scene_asset_phase_override():
    """Return an explicit new-asset phase, or None for safe name-based detection."""
    control = WINDOW + "_asset_phase"
    if not cmds.control(control, exists=True):
        return None
    value = cmds.optionMenuGrp(control, query=True, value=True)
    return {
        "Авто по имени Maya": None,
        "Очередь 1": "stage_1",
        "Очередь 2": "stage_2",
        "Во всех очередях": "always"
    }.get(str(value or "").strip())


def export_scene(*_):
    try:
        category_override = _selected_scene_asset_category_override()
        phase_override = _selected_scene_asset_phase_override()
        _export_scene(asset_category=category_override, asset_phase=phase_override)
    except Exception as exc:
        cmds.confirmDialog(title="Grade Optimizer · Export", message=str(exc), button=["OK"])


def export_analysis_h_mound_variant(*_):
    """Add or replace one of two stable H-mound comparison slots from the Maya selection."""
    try:
        variant_label = str(cmds.optionMenuGrp(
            WINDOW + "_analysis_h_variant", query=True, value=True
        ) or "").strip()
        variant = ANALYSIS_H_MOUND_VARIANTS.get(variant_label)
        if not variant:
            raise RuntimeError("Выбери AA или AB.")

        roots = _selected_transforms()
        expected = "OPTION_" + variant_label + "_Summit_And_Runs"
        if len(roots) != 1 or roots[0].split("|")[-1] != expected:
            raise RuntimeError("Для экспорта выбери только группу " + expected)
        root = roots[0]
        required = ["H1", "H2", "H3", "H4", "H5", "H45_Common"]
        missing = []
        for key in required:
            axis = root + "|" + variant_label + "_" + key + "_Axis"
            if not cmds.objExists(axis) or not cmds.listRelatives(
                axis, shapes=True, noIntermediate=True, type="nurbsCurve"
            ):
                missing.append(key)
        if missing:
            raise RuntimeError("Проверь оси выбранной насыпи: " + ", ".join(missing))

        asset_id, asset_name = variant
        repo = cmds.textFieldButtonGrp(
            WINDOW + "_repo", query=True, text=True
        ).strip()
        if not os.path.isdir(repo):
            raise RuntimeError("Укажи существующую локальную папку репозитория Grade Optimizer.")

        _, _, _, assets = _read_client_scene(repo)
        matches = [
            item for item in assets
            if isinstance(item, dict) and str(item.get("id") or "") == asset_id
        ]
        if len(matches) > 1:
            raise RuntimeError("ID выбранного варианта H не уникален в scene.json: " + asset_id)

        if matches:
            existing = matches[0]
            if str(existing.get("category") or "").lower() != "slope":
                raise RuntimeError(
                    "Слот %s уже занят моделью другой категории (%s). "
                    "Исходная запись не будет перезаписана."
                    % (variant_label, existing.get("category") or "не указана")
                )
            existing_phase = str(existing.get("phase") or "always").strip().lower()
            if existing_phase not in ("always", "analysis"):
                raise RuntimeError(
                    "Слот %s имеет фазу %s и не является вариантом анализа H. "
                    "Исходная запись не будет перезаписана."
                    % (variant_label, existing_phase)
                )
            _export_scene(replace_asset_id=asset_id)
        else:
            _export_scene(
                asset_category="slope",
                asset_phase="analysis",
                asset_id_override=asset_id,
                asset_name_override=asset_name,
                asset_collision_override=False
            )
    except Exception as exc:
        cmds.confirmDialog(
            title="Grade Optimizer · Анализ насыпи H",
            message=str(exc),
            button=["OK"]
        )


def _building_attr(node, attribute, default=None):
    """Read an optional persistent building attribute without throwing."""
    try:
        if cmds.attributeQuery(attribute, node=node, exists=True):
            return cmds.getAttr(node + "." + attribute)
    except Exception:
        pass
    return default


def _building_set_string(node, attribute, value):
    if not cmds.attributeQuery(attribute, node=node, exists=True):
        cmds.addAttr(node, longName=attribute, dataType="string")
    cmds.setAttr(node + "." + attribute, str(value or ""), type="string")


def _building_set_bool(node, attribute, value):
    if not cmds.attributeQuery(attribute, node=node, exists=True):
        cmds.addAttr(node, longName=attribute, attributeType="bool")
    cmds.setAttr(node + "." + attribute, bool(value))


def _building_node_id(node):
    return str(_building_attr(node, BUILDING_ID_ATTRIBUTE, "") or "").strip().lower()


def _building_node_is_collection(node):
    return str(_building_attr(node, BUILDING_COLLECTION_ATTRIBUTE, "") or "").strip().lower() == "buildings"


def _building_collection_ancestor(node):
    current = str(node or "")
    while current and cmds.objExists(current):
        if _building_node_is_collection(current):
            return current
        parents = cmds.listRelatives(current, parent=True, fullPath=True) or []
        current = parents[0] if parents else None
    return None


def _building_rename_legacy_root(root):
    """Remove the old GO_ prefix from a previously managed building root."""
    paths = cmds.ls(root, long=True) or []
    if len(paths) != 1:
        raise RuntimeError("Не удалось однозначно определить root здания для переименования.")
    root = paths[0]
    leaf = root.rsplit("|", 1)[-1]
    namespace, separator, short_name = leaf.rpartition(":")
    if not separator:
        short_name = leaf
        namespace = ""
    if not short_name.startswith(LEGACY_BUILDING_ROOT_PREFIX):
        return root

    asset_id = _building_node_id(root)
    if not asset_id:
        return root
    target_leaf = BUILDING_ROOT_PREFIX + re.sub(r"[^A-Za-z0-9_]+", "_", asset_id).upper()
    target_name = (namespace + ":" if namespace else "") + target_leaf
    conflicts = [item for item in (cmds.ls(target_name, long=True) or []) if item != root]
    if conflicts:
        raise RuntimeError(
            "Нельзя переименовать старую группу здания в %s: это имя уже занято. "
            "Переименуй конфликтующий узел и повтори регистрацию." % target_name
        )
    node_uuid = (cmds.ls(root, uuid=True) or [""])[0]
    if not node_uuid:
        raise RuntimeError("Не удалось получить UUID старой группы здания.")
    cmds.rename(root, target_name)
    resolved = cmds.ls(node_uuid, long=True) or []
    if len(resolved) != 1:
        raise RuntimeError("Не удалось найти группу здания после переименования.")
    return resolved[0]


def _normalize_buildings_collection_names(collection):
    """Normalize legacy Outliner labels while preserving all Maya nodes and transforms."""
    paths = cmds.ls(collection, long=True) or []
    if len(paths) != 1:
        raise RuntimeError("Не удалось однозначно определить общую группу Buildings.")
    collection = paths[0]
    leaf = collection.rsplit("|", 1)[-1]
    namespace, separator, short_name = leaf.rpartition(":")
    if not separator:
        short_name = leaf
        namespace = ""

    if short_name == LEGACY_BUILDINGS_COLLECTION_NAME:
        target_name = (namespace + ":" if namespace else "") + BUILDINGS_COLLECTION_NAME
        conflicts = [item for item in (cmds.ls(target_name, long=True) or []) if item != collection]
        if conflicts:
            raise RuntimeError(
                "Нельзя переименовать старую коллекцию Buildings в %s: имя уже занято. "
                "Освободи это имя и повтори добавление здания." % target_name
            )
        collection_uuid = (cmds.ls(collection, uuid=True) or [""])[0]
        if not collection_uuid:
            raise RuntimeError("Не удалось получить UUID старой коллекции Buildings.")
        cmds.rename(collection, target_name)
        resolved = cmds.ls(collection_uuid, long=True) or []
        if len(resolved) != 1:
            raise RuntimeError("Не удалось найти коллекцию Buildings после переименования.")
        collection = resolved[0]

    children = cmds.listRelatives(collection, children=True, type="transform", fullPath=True) or []
    for child in children:
        asset_id = _building_node_id(child)
        category = str(_building_attr(child, BUILDING_CATEGORY_ATTRIBUTE, "building") or "building").lower()
        if asset_id and category == "building":
            _building_rename_legacy_root(child)
    return collection


def _managed_building_roots():
    """Return all independently managed building roots, regardless of Outliner parent."""
    result = []
    for node in cmds.ls(type="transform", long=True) or []:
        asset_id = _building_node_id(node)
        category = str(_building_attr(node, BUILDING_CATEGORY_ATTRIBUTE, "building") or "building").lower()
        if asset_id and category == "building":
            result.append(node)
    return sorted(result, key=lambda value: (
        str(_building_attr(value, BUILDING_NAME_ATTRIBUTE, "") or value.rsplit("|", 1)[-1]).casefold(),
        _building_node_id(value)
    ))


def _building_working_group_context(root):
    """Require all building meshes to share one valid CAD Bridge working scene."""
    components = collect_meshes(selection_only=True, selection_roots=[root])
    if not components:
        raise RuntimeError("В выбранной модели не найдена polygon mesh-геометрия.")
    working_groups = {
        find_working_group(item.get("dagPath"))
        for item in components
    }
    if None in working_groups or len(working_groups) != 1:
        raise RuntimeError(
            "Все меши одного здания должны находиться внутри одной MAYA_WORKING_SCENE. "
            "Раздели модель или перемести её в общий рабочий CAD Bridge-контекст."
        )
    working_group = next(iter(working_groups))
    if get_bridge_data(working_group) is None:
        raise RuntimeError(
            "У MAYA_WORKING_SCENE не найдены атрибуты CAD Bridge. "
            "Экспорт остановлен, чтобы не записать здание в неверных координатах."
        )
    return components, working_group


def _ensure_buildings_collection(working_group):
    """Find or create exactly one semantic Buildings collection for a working scene."""
    matches = [
        node for node in (cmds.ls(type="transform", long=True) or [])
        if _building_node_is_collection(node) and find_working_group(node) == working_group
    ]
    if len(matches) > 1:
        raise RuntimeError(
            "В одной MAYA_WORKING_SCENE найдено несколько BUILDINGS_GRP. "
            "Оставь одну общую группу Buildings."
        )
    if matches:
        return _normalize_buildings_collection_names(matches[0]), False

    if cmds.objExists(BUILDINGS_COLLECTION_NAME):
        raise RuntimeError(
            "Имя %s уже занято узлом вне текущей MAYA_WORKING_SCENE. "
            "Переименуй существующий узел, чтобы не смешать разные коллекции."
            % BUILDINGS_COLLECTION_NAME
        )
    collection = cmds.createNode(
        "transform",
        name=BUILDINGS_COLLECTION_NAME,
        parent=working_group
    )
    _building_set_string(collection, BUILDING_COLLECTION_ATTRIBUTE, "buildings")
    _building_set_string(collection, "goCollectionSchemaVersion", "1.0")
    _building_set_string(collection, "goExportMode", "individual-assets")
    paths = cmds.ls(collection, long=True) or []
    if len(paths) != 1:
        raise RuntimeError("Не удалось создать однозначную группу BUILDINGS_GRP.")
    return paths[0], True


def _building_default_id(source_root_name):
    """Suggest stable human-readable IDs for known names; otherwise sanitize the Maya name."""
    leaf = str(source_root_name or "").rsplit("|", 1)[-1].split(":")[-1]
    compact = re.sub(r"[^a-z0-9]+", "", leaf.lower())
    if compact in ("spa", "spaar03", "thermalspa", "thermespa", "termalspa"):
        return "spa"
    if compact in (
        "skicenter", "skicentergroup", "skicentergrp",
        "skicentre", "skicentregroup", "skicentregrp"
    ):
        return "skicenter"
    return _safe_asset_id(leaf)


def _building_default_display_name(asset_id, source_root_name):
    known = {
        "spa": "SPA",
        "skicenter": "Ski Center"
    }
    return known.get(str(asset_id or "").lower(), str(source_root_name or asset_id).rsplit("|", 1)[-1])


def _building_prompt_asset_id(default_id):
    response = cmds.promptDialog(
        title="Grade Optimizer · Новое здание",
        message=(
            "Постоянный ID здания.\n"
            "Используется для обновления этого же asset после переименования в Maya.\n"
            "Примеры: skicenter, spa, hotel_main."
        ),
        button=["ДОБАВИТЬ", "ОТМЕНА"],
        defaultButton="ДОБАВИТЬ",
        cancelButton="ОТМЕНА",
        dismissString="ОТМЕНА",
        text=str(default_id or "building")
    )
    if response != "ДОБАВИТЬ":
        return None
    value = str(cmds.promptDialog(query=True, text=True) or "").strip()
    asset_id = _safe_asset_id(value)
    if not re.match(r"^[A-Za-z0-9][A-Za-z0-9_.-]*$", asset_id):
        raise RuntimeError("ID здания должен содержать латинские буквы, цифры, точку, дефис или подчёркивание.")
    return asset_id


def _building_find_selected_root():
    """Resolve the one managed building root from any selected descendant."""
    selection = cmds.ls(selection=True, long=True) or []
    if not selection:
        raise RuntimeError("Выдели здание или его root в Maya Outliner.")
    matches = set()
    for selected in selection:
        node = str(selected).split(".", 1)[0]
        try:
            if cmds.nodeType(node) not in ("transform", "joint"):
                parents = cmds.listRelatives(node, parent=True, fullPath=True) or []
                node = parents[0] if parents else node
        except Exception:
            pass
        current = node
        while current and cmds.objExists(current):
            if _building_node_id(current):
                category = str(_building_attr(current, BUILDING_CATEGORY_ATTRIBUTE, "building") or "building").lower()
                if category == "building":
                    matches.add(current)
                    break
            parents = cmds.listRelatives(current, parent=True, fullPath=True) or []
            current = parents[0] if parents else None
    if len(matches) != 1:
        if not matches:
            raise RuntimeError(
                "В выделении нет зарегистрированного building root. "
                "Сначала выдели корневую группу здания и нажми «ДОБАВИТЬ В BUILDINGS»."
            )
        raise RuntimeError("Выделены объекты из нескольких зданий. Выбери только одно здание.")
    return next(iter(matches))


def add_selected_building_to_collection(*_):
    """
    Register one selected building beneath BUILDINGS_GRP.
    Existing SPA-only tagged roots are migrated, not recreated.
    """
    previous_selection = cmds.ls(selection=True, long=True) or []
    source_root = None
    wrapper = None
    collection = None
    collection_created = False
    source_uuid = ""
    original_parent = None
    try:
        selected = _selected_transforms()
        if len(previous_selection) != 1 or len(selected) != 1 or "." in str(previous_selection[0]):
            raise RuntimeError(
                "Выдели ровно одну корневую группу всего здания в Outliner. "
                "Не выбирай отдельный mesh, faces или несколько объектов."
            )
        source_root = selected[0]
        if cmds.nodeType(source_root) != "transform":
            raise RuntimeError("Здание должно быть представлено одной transform-группой.")
        source_leaf = source_root.rsplit("|", 1)[-1]
        if _building_node_is_collection(source_root) or source_leaf.startswith("MAYA_WORKING_SCENE"):
            raise RuntimeError(
                "Нельзя регистрировать общий контейнер или всю MAYA_WORKING_SCENE как одно здание. "
                "Выдели отдельную корневую группу Ski Center, SPA, гостиницы и т. п."
            )

        # A selected descendant of an already registered building is not a new building.
        ancestor = _building_collection_ancestor(source_root)
        ancestor_root = source_root
        current = source_root
        while current and cmds.objExists(current):
            if _building_node_id(current):
                ancestor_root = current
                break
            parents = cmds.listRelatives(current, parent=True, fullPath=True) or []
            current = parents[0] if parents else None
        if ancestor_root != source_root:
            raise RuntimeError(
                "Выбранный объект уже находится внутри здания %s. "
                "Для обновления выбери его root; добавлять вложенный mesh как отдельное здание нельзя."
                % _building_node_id(ancestor_root)
            )

        components, working_group = _building_working_group_context(source_root)
        tagged_id = _building_node_id(source_root)
        tagged_category = str(_building_attr(source_root, BUILDING_CATEGORY_ATTRIBUTE, "building") or "building").lower()
        if tagged_id and tagged_category != "building":
            raise RuntimeError("Выбранный root уже помечен как другой тип asset: " + tagged_category)

        asset_id = tagged_id
        if not asset_id:
            default_id = _building_default_id(source_root.rsplit("|", 1)[-1])
            asset_id = _building_prompt_asset_id(default_id)
            if not asset_id:
                return

        duplicate_roots = [
            node for node in _managed_building_roots()
            if node != source_root and _building_node_id(node) == asset_id
        ]
        if duplicate_roots:
            raise RuntimeError(
                "ID '%s' уже назначен другому Maya root:\n%s"
                % (asset_id, "\n".join(duplicate_roots))
            )

        # Keep a UUID because normalizing an old collection can rename this root.
        source_uuid = (cmds.ls(source_root, uuid=True) or [""])[0]
        if not source_uuid:
            raise RuntimeError("Не удалось получить стабильный Maya UUID исходной группы здания.")

        collection, collection_created = _ensure_buildings_collection(working_group)
        resolved_source = cmds.ls(source_uuid, long=True) or []
        if len(resolved_source) != 1:
            raise RuntimeError("Не удалось найти выбранное здание после обновления имён коллекции.")
        source_root = resolved_source[0]

        if _building_collection_ancestor(source_root) == collection:
            cmds.select(source_root, replace=True)
            refresh_buildings_status()
            cmds.confirmDialog(
                title="Grade Optimizer · Buildings",
                message="Это здание уже зарегистрировано в BUILDINGS_GRP.\n\nID: %s" % asset_id,
                button=["OK"]
            )
            return

        source_uuid = (cmds.ls(source_root, uuid=True) or [""])[0]
        if not source_uuid:
            raise RuntimeError("Не удалось получить стабильный Maya UUID исходной группы здания.")
        parents = cmds.listRelatives(source_root, parent=True, fullPath=True) or []
        original_parent = parents[0] if parents else None
        world_before = cmds.xform(source_root, query=True, worldSpace=True, matrix=True)

        if tagged_id:
            # Backward-compatible migration of roots created by the old SPA-only workflow.
            cmds.parent(source_root, collection, absolute=True)
            resolved = cmds.ls(source_uuid, long=True) or []
            if len(resolved) != 1:
                raise RuntimeError("После переноса старого building root Maya не смогла найти исходный узел.")
            source_root = _building_rename_legacy_root(resolved[0])
        else:
            wrapper_name = BUILDING_ROOT_PREFIX + re.sub(r"[^A-Za-z0-9_]+", "_", asset_id).upper()
            if cmds.objExists(wrapper_name):
                raise RuntimeError(
                    "Имя управляющей группы %s уже занято. Переименуй существующий узел."
                    % wrapper_name
                )
            wrapper = cmds.createNode("transform", name=wrapper_name, parent=collection)
            cmds.parent(source_root, wrapper, absolute=True)
            resolved = cmds.ls(source_uuid, long=True) or []
            if len(resolved) != 1:
                raise RuntimeError("После регистрации Maya потеряла исходную геометрию здания.")
            source_root = resolved[0]

            _building_set_string(wrapper, BUILDING_ID_ATTRIBUTE, asset_id)
            _building_set_string(wrapper, BUILDING_CATEGORY_ATTRIBUTE, "building")
            _building_set_string(
                wrapper,
                BUILDING_NAME_ATTRIBUTE,
                _building_default_display_name(asset_id, source_root.rsplit("|", 1)[-1])
            )
            _building_set_string(wrapper, BUILDING_PHASE_ATTRIBUTE, "always")
            _building_set_bool(wrapper, "goCollision", True)
            _building_set_bool(wrapper, "goForestBlocker", True)
            _building_set_bool(wrapper, BUILDING_MANAGED_ATTRIBUTE, True)
            wrapper_paths = cmds.ls(wrapper, long=True) or []
            if len(wrapper_paths) != 1:
                raise RuntimeError("Не удалось разрешить новый building root.")
            source_root = wrapper_paths[0]

        # Add missing standard tags to old managed roots without overwriting existing identity.
        _building_set_string(source_root, BUILDING_ID_ATTRIBUTE, asset_id)
        _building_set_string(source_root, BUILDING_CATEGORY_ATTRIBUTE, "building")
        _building_set_string(
            source_root,
            BUILDING_NAME_ATTRIBUTE,
            _building_attr(source_root, BUILDING_NAME_ATTRIBUTE, _building_default_display_name(asset_id, source_root))
        )
        _building_set_string(source_root, BUILDING_PHASE_ATTRIBUTE, "always")
        if _building_attr(source_root, "goCollision", None) is None:
            _building_set_bool(source_root, "goCollision", True)
        if _building_attr(source_root, "goForestBlocker", None) is None:
            _building_set_bool(source_root, "goForestBlocker", True)
        _building_set_bool(source_root, BUILDING_MANAGED_ATTRIBUTE, True)

        root_uuid = (cmds.ls(source_root, uuid=True) or [""])[0]
        source_after = cmds.ls(source_uuid, long=True) or []
        if not source_after:
            raise RuntimeError("Не удалось повторно найти исходный корень после регистрации.")
        world_after = cmds.xform(source_after[0], query=True, worldSpace=True, matrix=True)
        if len(world_before) != 16 or len(world_after) != 16 or any(
            abs(float(before) - float(after)) > 1e-5
            for before, after in zip(world_before, world_after)
        ):
            raise RuntimeError(
                "При помещении здания в BUILDINGS_GRP изменился world transform. "
                "Операция отменена."
            )

        cmds.select(source_root, replace=True)
        refresh_buildings_status()
        cmds.confirmDialog(
            title="Grade Optimizer · Здание добавлено",
            message=(
                "Здание зарегистрировано в общей структуре Buildings.\n\n"
                "BUILDINGS_GRP\n"
                "  └── %s\n\n"
                "Постоянный ID: %s\n"
                "World transform исходной модели сохранён.\n\n"
                "Теперь нажми «ЭКСПОРТИРОВАТЬ / ОБНОВИТЬ ВЫБРАННОЕ ЗДАНИЕ»."
            ) % (source_root.rsplit("|", 1)[-1], asset_id),
            button=["OK"]
        )
    except Exception as exc:
        # Best-effort rollback: restore original DAG parent and remove a newly created wrapper.
        try:
            resolved = cmds.ls(source_uuid, long=True) if source_uuid else []
            if resolved and original_parent and cmds.objExists(original_parent):
                cmds.parent(resolved[0], original_parent, absolute=True)
        except Exception:
            pass
        try:
            if wrapper and cmds.objExists(wrapper):
                cmds.delete(wrapper)
        except Exception:
            pass
        try:
            if collection_created and collection and cmds.objExists(collection):
                children = cmds.listRelatives(collection, children=True, fullPath=True) or []
                if not children:
                    cmds.delete(collection)
        except Exception:
            pass
        try:
            valid = [node for node in previous_selection if cmds.objExists(node)]
            if valid:
                cmds.select(valid, replace=True)
            else:
                cmds.select(clear=True)
        except Exception:
            pass
        cmds.confirmDialog(
            title="Grade Optimizer · Ошибка регистрации здания",
            message=str(exc),
            button=["OK"]
        )


def refresh_buildings_status(*_):
    """Show the current Maya Buildings collection and its Grade Optimizer sync status."""
    control = WINDOW + "_buildings_status"
    if not cmds.control(control, exists=True):
        return
    try:
        roots = _managed_building_roots()
        records = []
        for root in roots:
            asset_id = _building_node_id(root)
            if _building_collection_ancestor(root):
                state = "в BUILDINGS_GRP"
            else:
                state = "нужно перенести в BUILDINGS_GRP"
            records.append({
                "root": root,
                "id": asset_id,
                "name": str(_building_attr(root, BUILDING_NAME_ATTRIBUTE, root.rsplit("|", 1)[-1]) or root.rsplit("|", 1)[-1]),
                "state": state
            })

        manifest_by_id = {}
        repo = ""
        try:
            repo = cmds.textFieldButtonGrp(WINDOW + "_repo", query=True, text=True).strip()
        except Exception:
            pass
        if repo and os.path.isdir(repo):
            try:
                _, _, _, assets = _read_client_scene(repo)
                manifest_by_id = {
                    str(item.get("id") or ""): item
                    for item in assets if isinstance(item, dict)
                }
            except Exception:
                pass

        if not records:
            lines = [
                "BUILDINGS_GRP ещё не создана.",
                "Выдели корневую группу первого здания и нажми «ДОБАВИТЬ В BUILDINGS»."
            ]
        else:
            lines = ["BUILDINGS_GRP · %d зданий в Maya" % sum(1 for item in records if item["state"] == "в BUILDINGS_GRP")]
            for item in records:
                published = manifest_by_id.get(item["id"])
                if published and str(published.get("category") or "") == "building":
                    sync_state = "экспортировано"
                elif published:
                    sync_state = "ID занят другой категорией"
                else:
                    sync_state = "ещё не экспортировано"
                lines.append(
                    "• %s  [%s]  ·  %s  ·  %s"
                    % (item["name"], item["id"], item["state"], sync_state)
                )
        cmds.text(
            control,
            edit=True,
            label="\n".join(lines),
            height=max(46, min(130, 20 * len(lines)))
        )
    except Exception as exc:
        cmds.text(control, edit=True, label="Не удалось прочитать Buildings: " + str(exc).split("\n")[0], height=42)


def export_selected_building(*_):
    """Export or replace the one selected managed building as an independent scene asset."""
    previous_selection = cmds.ls(selection=True, long=True) or []
    try:
        root = _building_find_selected_root()
        collection = _building_collection_ancestor(root)
        if not collection:
            raise RuntimeError(
                "Это здание ещё не находится в BUILDINGS_GRP. "
                "Выбери его root и нажми «ДОБАВИТЬ В BUILDINGS»."
            )
        components, working_group = _building_working_group_context(root)
        asset_id = _building_node_id(root)
        display_name = str(
            _building_attr(root, BUILDING_NAME_ATTRIBUTE, _building_default_display_name(asset_id, root))
            or asset_id
        )
        root_name = root.rsplit("|", 1)[-1]
        root_uuid = (cmds.ls(root, uuid=True) or [""])[0]
        managed_metadata = {
            "assetId": asset_id,
            "category": "building",
            "phase": "always",
            "rootName": root_name,
            "rootUuid": root_uuid,
            "collection": collection.rsplit("|", 1)[-1],
            "workingGroup": working_group,
            "geometrySource": "Maya BUILDINGS_GRP child asset",
            "coordinateHandling": "maya-working-world; CAD Bridge inverse baked by Maya Exporter",
            "managedSchemaVersion": "1.0",
            "engineNeutral": True,
            "exportUnit": "one-building-root",
            "collision": bool(_building_attr(root, "goCollision", True)),
            "forestBlocker": bool(_building_attr(root, "goForestBlocker", True))
        }

        repo = cmds.textFieldButtonGrp(WINDOW + "_repo", query=True, text=True).strip()
        if not os.path.isdir(repo):
            raise RuntimeError("Укажи существующий локальный Git-репозиторий Grade_Optimizer.")
        _inspect_git_worktree(repo)
        client_slug, scene_path, manifest, assets = _read_client_scene(repo)
        matches = [
            item for item in assets
            if isinstance(item, dict) and str(item.get("id") or "") == asset_id
        ]
        if len(matches) > 1:
            raise RuntimeError("В clients/%s/scene.json найдено несколько записей с ID '%s'." % (client_slug, asset_id))
        if matches and str(matches[0].get("category") or "") != "building":
            raise RuntimeError(
                "ID '%s' уже занят объектом категории %s. Замена запрещена."
                % (asset_id, str(matches[0].get("category") or "unknown"))
            )

        cmds.select(root, replace=True)
        if matches:
            _export_scene(
                replace_asset_id=asset_id,
                managed_asset_metadata=managed_metadata
            )
        else:
            _export_scene(
                asset_category="building",
                asset_phase="always",
                asset_id_override=asset_id,
                asset_name_override=display_name,
                asset_collision_override=bool(_building_attr(root, "goCollision", True)),
                managed_asset_metadata=managed_metadata
            )
        refresh_buildings_status()
    except Exception as exc:
        cmds.confirmDialog(
            title="Grade Optimizer · Экспорт здания",
            message=str(exc),
            button=["OK"]
        )
    finally:
        try:
            valid = [node for node in previous_selection if cmds.objExists(node)]
            if valid:
                cmds.select(valid, replace=True)
            else:
                cmds.select(clear=True)
        except Exception:
            pass


def _terrain_mesh_shape_path(component):
    """Resolve one component record to its exact Maya mesh shape path."""
    transform = component.get("dagPath")
    if not transform or not cmds.objExists(transform):
        return None
    shapes = cmds.listRelatives(transform, shapes=True, fullPath=True, type="mesh") or []
    wanted = str(component.get("shape") or "")
    for shape in shapes:
        if shape.rsplit("|", 1)[-1] == wanted:
            return shape
    return shapes[0] if shapes else None


def _is_component_under_root(component, root):
    transform = str(component.get("dagPath") or "")
    root = str(root or "").rstrip("|")
    return bool(transform and root and (transform == root or transform.startswith(root + "|")))



def find_working_group(node):
    """
    Find the enclosing MAYA_WORKING_SCENE ancestor for any mesh/transform path.

    The selected slopes may be distributed across arbitrary nested groups.
    Walk the actual Maya DAG parents instead of assuming a fixed hierarchy.
    """
    if not node:
        return None

    matches = cmds.ls(str(node), long=True) or []
    current = matches[0] if matches else str(node)
    if not cmds.objExists(current):
        return None

    # A mesh shape is below its transform; start at the transform so the
    # returned path always identifies the actual working-scene group.
    try:
        if cmds.nodeType(current) == "mesh":
            parents = cmds.listRelatives(current, parent=True, fullPath=True) or []
            if parents:
                current = parents[0]
    except Exception:
        pass

    while current and cmds.objExists(current):
        leaf = current.rsplit("|", 1)[-1]
        if leaf.startswith("MAYA_WORKING_SCENE"):
            return current
        parents = cmds.listRelatives(current, parent=True, fullPath=True) or []
        current = parents[0] if parents else None

    return None


def get_bridge_data(working_group):
    """
    Read the CAD Bridge v14 offset and uniform scale stored on a working group.
    Returns (offset_xyz, scale), or None when the Bridge metadata is absent.
    """
    if not working_group or not cmds.objExists(working_group):
        return None

    attribute_names = (
        "bridgeOriginalOffsetX",
        "bridgeOriginalOffsetY",
        "bridgeOriginalOffsetZ",
        "bridgeOriginalScale"
    )
    if not all(cmds.attributeQuery(name, node=working_group, exists=True)
               for name in attribute_names):
        return None

    try:
        offset = tuple(
            float(cmds.getAttr(working_group + "." + name))
            for name in attribute_names[:3]
        )
        scale = float(cmds.getAttr(working_group + ".bridgeOriginalScale"))
    except Exception:
        return None

    return offset, scale


def _bridge_context_for_export_root(source_root, components):
    """
    Read the CAD Bridge inverse for one selected DAG root.

    CAD Bridge v14 documents this exact relation:
        working_world = bridge_scale * (original_maya - bridge_offset)
    """
    relevant = [item for item in components if _is_component_under_root(item, source_root)]
    if not relevant:
        raise RuntimeError("В выделенной группе нет mesh-компонентов: " + source_root)

    groups = set()
    missing_group = []
    for component in relevant:
        working_group = find_working_group(component.get("dagPath"))
        if working_group:
            groups.add(working_group)
        else:
            missing_group.append(component.get("dagPath") or component.get("name") or "mesh")

    if not groups:
        return None
    if missing_group or len(groups) != 1:
        raise RuntimeError(
            "Одна экспортируемая группа содержит mesh из разных CAD Bridge-контекстов. "
            "Выдели отдельную ветку одной MAYA_WORKING_SCENE."
        )

    working_group = next(iter(groups))
    bridge_data = get_bridge_data(working_group)
    if not bridge_data:
        raise RuntimeError(
            "На %s отсутствуют bridgeOriginalOffset / bridgeOriginalScale. "
            "Экспорт остановлен, чтобы не записать CAD-смещённые координаты."
            % working_group.rsplit("|", 1)[-1]
        )
    offset, scale = bridge_data
    if abs(float(scale)) < 1e-9:
        raise RuntimeError("CAD Bridge scale равен нулю: " + working_group)

    return {
        "group": working_group,
        "offset": [float(value) for value in offset],
        "scale": float(scale)
    }


def _apply_inverse_bridge_to_root_matrix(export_root, bridge_context):
    """
    Remove the CAD Bridge ancestor transform from a temporary root.

    Maya's row-vector 4x4 layout stores translation in indices 12..14.
    Right-multiplying by the inverse uniform Bridge transform divides the
    3x3 basis by scale and maps translation back by /scale + offset.
    """
    if not bridge_context:
        return

    offset = bridge_context["offset"]
    scale = float(bridge_context["scale"])
    matrix = cmds.xform(export_root, query=True, worldSpace=True, matrix=True)
    if not matrix or len(matrix) != 16:
        raise RuntimeError("Maya не вернула корректную world matrix для " + export_root)

    corrected = list(matrix)
    for row in range(3):
        for column in range(3):
            index = row * 4 + column
            corrected[index] = float(matrix[index]) / scale

    corrected[12] = float(matrix[12]) / scale + offset[0]
    corrected[13] = float(matrix[13]) / scale + offset[1]
    corrected[14] = float(matrix[14]) / scale + offset[2]
    cmds.xform(export_root, worldSpace=True, matrix=corrected)


def _all_transform_nodes(root):
    descendants = cmds.listRelatives(
        root, allDescendents=True, fullPath=True, type="transform"
    ) or []
    return [root] + list(dict.fromkeys(descendants))


def _bake_export_root_to_world_meshes(source_root, suffix, bridge_context=None,
                                      stage_one=False):
    """
    Duplicate one selected branch, preserve the CAD Bridge working-world
    transform, and bake world-space mesh points into identity transforms.
    Original Maya nodes are never changed. Each mesh shape remains separate.

    Every selected branch keeps its authored hierarchy transforms. Their
    combined world-space positions are baked into identity transforms.
    """
    short_name = str(source_root).rsplit("|", 1)[-1]
    duplicate_name = "GO_EXPORT_%s_%03d" % (
        re.sub(r"[^A-Za-z0-9_]+", "_", short_name)[:40] or "MESH",
        int(suffix)
    )
    baked_root = cmds.duplicate(
        source_root, name=duplicate_name, returnRootsOnly=True
    )[0]

    # Maya may return a short name from duplicate/parent. Resolve the copied
    # root again after every DAG reparent so descendant filtering uses a full path.
    copied_roots = cmds.ls(baked_root, long=True) or []
    if len(copied_roots) != 1:
        raise RuntimeError(
            "Не удалось однозначно определить корень временной копии %s: %s"
            % (short_name, ", ".join(copied_roots) or "узел не найден")
        )
    baked_root = copied_roots[0]

    parents = cmds.listRelatives(baked_root, parent=True, fullPath=True) or []
    if parents:
        parent_result = cmds.parent(baked_root, world=True, absolute=True) or []
        if not parent_result:
            raise RuntimeError("Maya не смогла перенести временную копию %s в World." % short_name)
        copied_roots = cmds.ls(parent_result[0], long=True) or []
        if len(copied_roots) != 1:
            raise RuntimeError(
                "После переноса %s в World корень копии неоднозначен: %s"
                % (short_name, ", ".join(copied_roots) or "узел не найден")
            )
        baked_root = copied_roots[0]

    # Remove the CAD Bridge wrapper from the duplicated root before sampling
    # world-space vertices. This maps the working-scene coordinates back into
    # the same project coordinate frame used by the existing terrain and A1.gltf.
    # The original Maya hierarchy is untouched; only this temporary copy changes.
    if bridge_context:
        _apply_inverse_bridge_to_root_matrix(baked_root, bridge_context)

    transform_nodes = _all_transform_nodes(baked_root)
    # Preserve all Maya-authored transforms. The world-space vertex bake below
    # captures their combined positions without flattening nested scales or
    # zeroing ToSketchfab translation.

    # Capture world-space points after preserving the authored hierarchy
    # and removing only the CAD Bridge wrapper transform.
    mesh_components = collect_meshes(
        selection_only=True, selection_roots=[baked_root]
    )
    if not mesh_components:
        descendant_shapes = cmds.listRelatives(
            baked_root, allDescendents=True, fullPath=True, type="mesh"
        ) or []
        raise RuntimeError(
            "В копии %s не удалось найти экспортируемый polygon mesh. "
            "Корень: %s. Mesh shapes в DAG: %d. "
            "Возможно, в копии остались только intermediate shapes или пустая ветка."
            % (short_name, baked_root, len(descendant_shapes))
        )

    point_records = []
    for component in mesh_components:
        shape = _terrain_mesh_shape_path(component)
        if not shape:
            raise RuntimeError(
                "Не удалось разрешить mesh shape для %s." % component.get("name", short_name)
            )
        selection = om2.MSelectionList()
        selection.add(shape)
        dag_path = selection.getDagPath(0)
        dag_path.extendToShape()
        mesh_fn = om2.MFnMesh(dag_path)
        points_world = mesh_fn.getPoints(om2.MSpace.kWorld)
        point_records.append((shape, points_world))

    # Make every local transform identity. The captured world coordinates
    # are then written into object-space vertices; hierarchy / names / material
    # assignments remain, but the CAD wrapper no longer affects the FBX.
    identity = [
        1.0, 0.0, 0.0, 0.0,
        0.0, 1.0, 0.0, 0.0,
        0.0, 0.0, 1.0, 0.0,
        0.0, 0.0, 0.0, 1.0
    ]
    for node in transform_nodes:
        cmds.xform(node, objectSpace=True, matrix=identity)

    for shape, points_world in point_records:
        selection = om2.MSelectionList()
        selection.add(shape)
        dag_path = selection.getDagPath(0)
        dag_path.extendToShape()
        mesh_fn = om2.MFnMesh(dag_path)
        mesh_fn.setPoints(points_world, om2.MSpace.kObject)
        mesh_fn.updateSurface()

    cmds.select(baked_root, replace=True)
    print(
        "Temporary world-space export copy: %s | meshes: %d | CAD Bridge context: %s"
        % (baked_root, len(mesh_components), bool(bridge_context))
    )
    return baked_root


def _prepare_export_roots(source_roots, components, stage_one=False, label="ASSET"):
    """
    Build temporary, CAD-independent copies for the selected roots.
    Overlapping selected roots are pruned to prevent duplicate mesh export.
    """
    minimal_roots = []
    for root in sorted(source_roots, key=lambda value: (str(value).count("|"), str(value))):
        if any(root == parent or root.startswith(parent.rstrip("|") + "|") for parent in minimal_roots):
            continue
        minimal_roots.append(root)

    temporary_roots = []
    bridge_summaries = []
    export_roots = []
    try:
        for index, source_root in enumerate(minimal_roots, start=1):
            bridge_context = _bridge_context_for_export_root(source_root, components)
            baked_root = _bake_export_root_to_world_meshes(
                source_root,
                index,
                bridge_context=bridge_context,
                stage_one=stage_one
            )
            temporary_roots.append(baked_root)
            export_roots.append(baked_root)
            if bridge_context:
                bridge_summaries.append({
                    "workingGroup": bridge_context["group"],
                    "originalOffset": bridge_context["offset"],
                    "originalScale": bridge_context["scale"]
                })
        if not export_roots:
            raise RuntimeError("Не удалось подготовить временные FBX-копии для экспорта.")
        export_components = collect_meshes(
            selection_only=True, selection_roots=export_roots
        )
        if len(export_components) != len(components):
            raise RuntimeError(
                "После подготовки копий изменилось число mesh shapes: исходно %d, в копиях %d. "
                "Экспорт остановлен."
                % (len(components), len(export_components))
            )
        return export_roots, temporary_roots, export_components, bridge_summaries
    except Exception:
        existing = [node for node in temporary_roots if cmds.objExists(node)]
        if existing:
            cmds.delete(existing)
        raise


def replace_canonical_terrain(*_):
    """
    Replace assets/real-terrain.fbx + its JSON sidecar as one recoverable pair.
    This is deliberately separate from client-scene asset replacement.
    """
    repo = cmds.textFieldButtonGrp(WINDOW + "_repo", query=True, text=True).strip()
    remember_export_settings()
    if not os.path.isdir(repo):
        cmds.confirmDialog(title="Grade Optimizer", message="Укажи существующую локальную папку репозитория.", button=["OK"])
        return

    try:
        git_info = _inspect_git_worktree(repo)
        manifest_path = os.path.join(repo, "assets", "real-terrain.json")
        model_path = os.path.join(repo, "assets", "real-terrain.fbx")
        if not os.path.isfile(manifest_path) or not os.path.isfile(model_path):
            raise RuntimeError("Не найдена пара assets/real-terrain.json + assets/real-terrain.fbx. Сначала сделай Pull.")
        with open(manifest_path, "r", encoding="utf-8") as stream:
            manifest = json.load(stream)
        if (
            manifest.get("assetId") != "real-terrain"
            or manifest.get("category") != "terrain"
            or str(manifest.get("file") or "").replace("\\", "/") != "assets/real-terrain.fbx"
        ):
            raise RuntimeError("Манифест assets/real-terrain.json не прошёл проверку ID / category / file.")

        previous_selection = cmds.ls(selection=True, long=True) or []
        if not previous_selection:
            raise RuntimeError("Выдели только mesh основного рельефа внутри CAD-синхронизируемой группы.")
        export_roots = _selected_transforms()
        if not export_roots:
            raise RuntimeError("Не удалось определить transform-объекты из выделения Maya.")
        source_components = collect_meshes(selection_only=True, selection_roots=export_roots)
        if not source_components:
            raise RuntimeError("В выделении не найдены polygon mesh объекты.")

        # The source mesh may have any scene-specific name. The user explicitly
        # chooses the canonical terrain geometry; its Maya node name is not an
        # identifier for the published asset.
        selected_root_names = [
            str(root).rsplit("|", 1)[-1].split(":", 1)[-1].lower()
            for root in export_roots
        ]
        if any(name == "maya_working_scene" for name in selected_root_names):
            raise RuntimeError(
                "Выбрана вся MAYA_WORKING_SCENE. Выдели только основной mesh "
                "рельефа или отдельную группу, содержащую только его геометрию. "
                "Имя объекта в Maya может быть любым."
            )
        terrain_components = list(source_components)
        stage_components = [
            item for item in source_components
            if re.search(r"(stage[_ -]?[12]|slope|piste)", " ".join((
                str(item.get("dagPath") or ""),
                str(item.get("name") or ""),
                str(item.get("shape") or "")
            )).lower())
        ]
        if stage_components:
            raise RuntimeError(
                "Выделение содержит также геометрию Stage / slope (%d mesh). "
                "Для основного рельефа выбери только terrainShape или его отдельную группу."
                % len(stage_components)
            )

        # The selected terrain must be a dedicated branch, not a mixed
        # selection containing Stage / slope / unrelated meshes.
        if len(terrain_components) != len(source_components):
            raise RuntimeError(
                "В выделении %d mesh, из них %d относятся к terrain / ground. "
                "Выдели отдельную группу основного рельефа, без Stage 1 и других объектов."
                % (len(source_components), len(terrain_components))
            )
        source_components = terrain_components

        linear_unit = str(cmds.currentUnit(query=True, linear=True) or "").strip().lower()
        meters_per_unit = MAYA_LINEAR_UNIT_TO_METERS.get(linear_unit)
        if meters_per_unit is None:
            raise RuntimeError("Неизвестная линейная единица Maya: " + (linear_unit or "не указана"))

        existing_size = os.path.getsize(model_path)
        minimum_safe_size = max(16 * 1024, int(existing_size * 0.01))
        source_root_names = [root.rsplit("|", 1)[-1] for root in export_roots]
        bridge_note = (
            "CAD Bridge world transform сохраняется на временной копии; исходные объекты не меняются"
        )
        choice = cmds.confirmDialog(
            title="Grade Optimizer · Replace Canonical Terrain",
            message=(
                "Будет заменён ОСНОВНОЙ рельеф для A1.\n\n"
                "Файл: assets/real-terrain.fbx\n"
                "Объекты: %s\n"
                "Mesh shapes: %d\n"
                "Старый размер: %.2f MiB\n\n"
                "%s\n\n"
                "Stage 1 и клиентская сцена не изменяются.\n"
                "Отдельные mesh сохраняются отдельными объектами; объединения не будет.\n\n"
                "Продолжить?"
            ) % (
                ", ".join(source_root_names), len(source_components),
                existing_size / float(1024 * 1024), bridge_note
            ),
            button=["ЗАМЕНИТЬ ОСНОВНОЙ РЕЛЬЕФ", "ОТМЕНА"],
            defaultButton="ОТМЕНА",
            cancelButton="ОТМЕНА",
            dismissString="ОТМЕНА"
        )
        if choice != "ЗАМЕНИТЬ ОСНОВНОЙ РЕЛЬЕФ":
            return

        temporary_model_path = model_path + ".exporting.fbx"
        temporary_manifest_path = manifest_path + ".exporting.tmp"
        backup_model_path = model_path + ".go-backup"
        backup_manifest_path = manifest_path + ".go-backup"
        temporary_paths = [temporary_model_path, temporary_manifest_path]
        baked_nodes = []
        material_overrides = []
        conversion_summary = []
        try:
            for temporary_path in temporary_paths:
                if os.path.isfile(temporary_path):
                    os.remove(temporary_path)
            for backup_path in (backup_model_path, backup_manifest_path):
                if os.path.isfile(backup_path):
                    os.remove(backup_path)

            baked_nodes, _, baked_components, bridge_summaries = _prepare_export_roots(
                export_roots, source_components, stage_one=False, label="TERRAIN"
            )
            if not baked_components:
                raise RuntimeError("После CAD Bridge inverse не осталось polygon mesh объектов.")

            enable_fbx()
            set_option("FBXExportFileVersion -v FBX202000;")
            set_option("FBXExportSmoothingGroups -v true;")
            set_option("FBXExportHardEdges -v false;")
            set_option("FBXExportTangents -v true;")
            set_option("FBXExportMaterials -v true;")
            set_option("FBXExportTextures -v true;")
            set_option("FBXExportEmbeddedTextures -v true;")
            set_option("FBXExportCameras -v false;")
            set_option("FBXExportLights -v false;")

            material_overrides = prepare_fbx_compatible_materials(baked_components)
            path = safe_path(temporary_model_path).replace('"', '\\\\"')
            try:
                cmds.select(baked_nodes, replace=True)
                selected_for_fbx = cmds.ls(selection=True, long=True) or []
                if not selected_for_fbx:
                    raise RuntimeError("Не удалось выделить временные terrain-копии для FBXExport.")
                missing_roots = [root for root in baked_nodes if root not in selected_for_fbx]
                if missing_roots:
                    raise RuntimeError("Перед FBXExport потеряны временные terrain-копии: " + ", ".join(missing_roots))
                mel.eval('FBXExport -f "' + path + '" -s;')
            finally:
                conversion_summary = [
                    {
                        "sourceMaterial": item["sourceMaterial"],
                        "sourceType": item["sourceType"],
                        "exportMaterial": item["proxyMaterial"],
                        "colorAttribute": item["colorAttribute"]
                    }
                    for item in material_overrides
                ]
                restore_fbx_compatible_materials(material_overrides)

            if not os.path.isfile(temporary_model_path):
                raise RuntimeError("Maya не создала временный FBX основного рельефа.")
            new_size = os.path.getsize(temporary_model_path)
            if new_size < minimum_safe_size:
                raise RuntimeError(
                    "Новый terrain FBX подозрительно мал (%d bytes; минимум %d). "
                    "Старый основной рельеф сохранён."
                    % (new_size, minimum_safe_size)
                )

            bounds = [cmds.exactWorldBoundingBox(node) for node in baked_nodes]
            world_bounds = [
                min(box[0] for box in bounds),
                min(box[1] for box in bounds),
                min(box[2] for box in bounds),
                max(box[3] for box in bounds),
                max(box[4] for box in bounds),
                max(box[5] for box in bounds)
            ]
            updated_manifest = dict(manifest)
            terrain_metadata = dict(updated_manifest.get("mayaExport") or {})
            source_file = cmds.file(query=True, sceneName=True, shortName=True) or ""
            material_names = sorted({
                material
                for component in source_components
                for material in (component.get("materials") or [])
            })
            terrain_metadata.update({
                "pluginVersion": VERSION,
                "sourceScene": source_file,
                "mayaVersion": cmds.about(version=True),
                "linearUnit": linear_unit,
                "metersPerUnit": meters_per_unit,
                "modelSizeBytes": new_size,
                "meshComponentCount": len(baked_components),
                "exportedRootNames": source_root_names,
                "worldBounds": world_bounds,
                "materialNames": material_names,
                "components": baked_components,
                "sourceComponents": source_components,
                "nodeMetadata": collect_node_metadata(
                    selection_only=True, selection_roots=export_roots
                ),
                "cadBridge": {
                    "inverseApplied": bool(bridge_summaries),
                    "workingTransformPreserved": False,
                    "workingGroups": bridge_summaries,
                    "geometryBakedToMayaWorld": True
                },
                "fbxMaterialConversions": conversion_summary
            })
            updated_manifest["mayaExport"] = terrain_metadata
            updated_manifest["assetId"] = "real-terrain"
            updated_manifest["name"] = updated_manifest.get("name") or "Real Terrain"
            updated_manifest["file"] = "assets/real-terrain.fbx"
            updated_manifest["category"] = "terrain"
            updated_manifest["activeTerrain"] = True
            terrain_width_m = (world_bounds[3] - world_bounds[0]) * meters_per_unit
            terrain_depth_m = (world_bounds[5] - world_bounds[2]) * meters_per_unit
            terrain_diagonal_m = (terrain_width_m ** 2 + terrain_depth_m ** 2) ** 0.5
            if terrain_diagonal_m < 1000.0:
                raise RuntimeError(
                    "Размер экспортируемого основного рельефа подозрительно мал: "
                    "%.1f × %.1f m (диагональ %.1f m). Ожидается крупный CAD terrain. "
                    "Проверь CAD Bridge transforms; существующий FBX не заменён."
                    % (terrain_width_m, terrain_depth_m, terrain_diagonal_m)
                )
            updated_manifest["updatedAt"] = datetime.datetime.utcnow().replace(microsecond=0).isoformat() + "Z"
            with open(temporary_manifest_path, "w", encoding="utf-8") as stream:
                json.dump(updated_manifest, stream, ensure_ascii=False, indent=2)
                stream.write("\n")

            had_model = os.path.isfile(model_path)
            try:
                if had_model:
                    shutil.copy2(model_path, backup_model_path)
                shutil.copy2(manifest_path, backup_manifest_path)
                os.replace(temporary_model_path, model_path)
                os.replace(temporary_manifest_path, manifest_path)
            except Exception:
                if os.path.isfile(backup_model_path):
                    os.replace(backup_model_path, model_path)
                if os.path.isfile(backup_manifest_path):
                    os.replace(backup_manifest_path, manifest_path)
                raise
            finally:
                for backup_path in (backup_model_path, backup_manifest_path):
                    try:
                        if os.path.isfile(backup_path):
                            os.remove(backup_path)
                    except Exception:
                        pass

            try:
                git_result = _git_changes_for_paths(repo, [model_path, manifest_path])
                git_report = _format_git_export_report(git_info, git_result)
            except Exception as git_error:
                git_report = (
                    "Файлы уже заменены, но Git не смог проверить изменения: %s"
                    % git_error
                )
            message = (
                "Основной рельеф заменён.\n\n"
                + model_path
                + "\n\n" + manifest_path
                + "\n\n" + str(len(baked_components)) + " mesh shapes · %.1f MiB\n\nПРОВЕРКА GIT:\n" % (new_size / float(1024 * 1024))
                + git_report
            )
            cmds.confirmDialog(
                title="Grade Optimizer · Canonical Terrain Export Complete",
                message=message,
                button=["OK"]
            )
        finally:
            if material_overrides:
                restore_fbx_compatible_materials(material_overrides)
            for temporary_path in temporary_paths:
                try:
                    if os.path.isfile(temporary_path):
                        os.remove(temporary_path)
                except Exception:
                    pass
            if baked_nodes:
                try:
                    existing_nodes = [node for node in baked_nodes if cmds.objExists(node)]
                    if existing_nodes:
                        cmds.delete(existing_nodes)
                except Exception as cleanup_error:
                    cmds.warning("Не удалось удалить временные terrain-копии: " + str(cleanup_error))
            try:
                if previous_selection:
                    valid_selection = [node for node in previous_selection if cmds.objExists(node)]
                    if valid_selection:
                        cmds.select(valid_selection, replace=True)
                    else:
                        cmds.select(clear=True)
            except Exception:
                pass
    except Exception as exc:
        cmds.warning("[Grade Optimizer] Canonical terrain replacement failed: " + str(exc))
        cmds.confirmDialog(
            title="Grade Optimizer · Terrain export failed",
            message=str(exc) + "\n\nСуществующие assets/real-terrain.fbx и assets/real-terrain.json не заменены.",
            button=["OK"]
        )


def replace_selected_scene_asset(*_):
    asset = _selected_git_asset()
    if not asset:
        cmds.confirmDialog(title="Grade Optimizer", message="Сначала обнови список Git и выбери существующий FBX для замены.", button=["OK"])
        return
    if asset.get("_canonical_terrain"):
        replace_canonical_terrain()
        return
    source_file = asset.get("_relative_file", "")
    output_file = asset.get("_replacement_relative_file", source_file)
    conversion_note = ""
    if asset.get("_format_conversion"):
        conversion_note = (
            "\n\nВНИМАНИЕ: объект сейчас хранится как GLB, а Maya экспортирует FBX. "
            "После успешной замены scene.json будет переключён на FBX. "
            "Исходный GLB останется в папке как резервный файл; он не будет удалён."
        )
    message = (
        "Будет заменена существующая модель в локальном Git-репозитории.\n\n"
        "Объект: %s\nID: %s\nИсходный файл: %s\nFBX для записи: %s\n\n"
        "Геометрия и назначения материалов будут взяты из текущего выделения Maya.\n"
        "ID, категория, фаза, transform / масштаб, видимость, Collision и Forest blocker останутся прежними."
        "%s\n\nЭто изменит локальные файлы Git. Продолжить?"
    ) % (
        asset.get("name") or asset.get("id"), asset.get("id"),
        source_file, output_file, conversion_note
    )
    choice = cmds.confirmDialog(
        title="Grade Optimizer · Replace Git Geometry",
        message=message,
        button=["ЗАМЕНИТЬ FBX", "ОТМЕНА"],
        defaultButton="ОТМЕНА", cancelButton="ОТМЕНА", dismissString="ОТМЕНА"
    )
    if choice != "ЗАМЕНИТЬ FBX":
        return
    _export_scene(replace_asset_id=asset.get("id"))



def delete_selected_scene_asset(*_):
    """Remove one eligible client asset from scene.json and its referenced model file."""
    asset = _selected_git_asset()
    if not asset:
        cmds.confirmDialog(
            title="Grade Optimizer",
            message="Сначала обнови список моделей и выбери объект, который нужно удалить.",
            button=["OK"]
        )
        return

    block_reason = _asset_delete_block_reason(asset)
    if block_reason:
        cmds.confirmDialog(
            title="Grade Optimizer · Удаление недоступно",
            message=block_reason,
            button=["OK"]
        )
        return

    repo = cmds.textFieldButtonGrp(WINDOW + "_repo", query=True, text=True).strip()
    try:
        git_info = _inspect_git_worktree(repo)
        client_slug, scene_path, manifest, assets = _read_client_scene(repo)
        client_dir = os.path.dirname(scene_path)
        asset_id = str(asset.get("id") or "")
        matches = [
            item for item in assets
            if isinstance(item, dict) and str(item.get("id") or "") == asset_id
        ]
        if len(matches) != 1:
            raise RuntimeError("В scene.json объект не найден или его ID не уникален. Обнови список моделей.")
        target = matches[0]
        if _asset_delete_block_reason(target):
            raise RuntimeError(_asset_delete_block_reason(target))
        relative_file = str(target.get("file") or "").replace("\\", "/")
        if relative_file != str(asset.get("_relative_file") or ""):
            raise RuntimeError("Путь модели изменился после загрузки списка. Обнови список и повтори удаление.")
        shared_references = [
            item for item in assets
            if isinstance(item, dict)
            and str(item.get("id") or "") != asset_id
            and str(item.get("file") or "").replace("\\", "/").lower() == relative_file.lower()
        ]
        if shared_references:
            raise RuntimeError(
                "Этот FBX / GLB используется несколькими записями scene.json. "
                "Файл не удалён, чтобы не сломать другие модели."
            )
        model_path = _safe_existing_client_model_path(client_dir, relative_file, require_exists=True)
        models_root = os.path.realpath(os.path.join(client_dir, "models"))
        real_model_path = os.path.realpath(model_path)
        if os.path.commonpath([models_root, real_model_path]) != models_root:
            raise RuntimeError("Файл модели через ссылку выходит за пределы папки models.")
        temporary_manifest_path = scene_path + ".deleting.tmp"
        backup_manifest_path = scene_path + ".go-delete-backup"
        backup_model_path = model_path + ".go-delete-backup"
        if any(os.path.exists(path) for path in (temporary_manifest_path, backup_manifest_path, backup_model_path)):
            raise RuntimeError("Найдены временные файлы предыдущего удаления. Сначала проверь их вручную:\n%s" % relative_file)

        display_name = str(target.get("name") or asset_id)
        confirm = cmds.confirmDialog(
            title="Grade Optimizer · Удалить модель",
            message=(
                "Будут удалены модель и её запись из клиентской сцены.\n\n"
                "Проект: %s\nОбъект: %s\nID: %s\nФайл: %s\n\n"
                "Это локальное изменение Git. Сразу после операции GitHub Desktop покажет "
                "удалённый FBX / GLB и изменённый scene.json. Продолжить?"
            ) % (client_slug, display_name, asset_id, relative_file),
            button=["УДАЛИТЬ МОДЕЛЬ", "ОТМЕНА"],
            defaultButton="ОТМЕНА", cancelButton="ОТМЕНА", dismissString="ОТМЕНА"
        )
        if confirm != "УДАЛИТЬ МОДЕЛЬ":
            return

        next_assets = [item for item in assets if not (isinstance(item, dict) and str(item.get("id") or "") == asset_id)]
        if len(next_assets) != len(assets) - 1:
            raise RuntimeError("Не удалось однозначно исключить модель из scene.json.")
        manifest["assets"] = next_assets
        manifest["updatedAt"] = datetime.datetime.utcnow().replace(microsecond=0).isoformat() + "Z"

        with open(temporary_manifest_path, "w", encoding="utf-8") as stream:
            json.dump(manifest, stream, ensure_ascii=False, indent=2)
            stream.write("\n")

        model_moved = False
        manifest_replaced = False
        try:
            shutil.copy2(scene_path, backup_manifest_path)
            os.replace(model_path, backup_model_path)
            model_moved = True
            os.replace(temporary_manifest_path, scene_path)
            manifest_replaced = True
        except Exception:
            if manifest_replaced and os.path.isfile(backup_manifest_path):
                os.replace(backup_manifest_path, scene_path)
            elif os.path.isfile(backup_manifest_path):
                os.remove(backup_manifest_path)
            if model_moved and os.path.isfile(backup_model_path):
                os.replace(backup_model_path, model_path)
            raise

        cleanup_warning = ""
        for backup_path in (backup_model_path, backup_manifest_path):
            try:
                if os.path.isfile(backup_path):
                    os.remove(backup_path)
            except Exception as cleanup_error:
                cleanup_warning += "\nНе удалось убрать резервный файл %s: %s" % (backup_path, cleanup_error)

        refresh_git_asset_list()
        status_message = "Удалена модель: %s [%s]. Обновлены scene.json и %s." % (
            display_name, asset_id, relative_file
        )
        if cleanup_warning:
            status_message += cleanup_warning
        try:
            git_result = _git_changes_for_paths(repo, [model_path, scene_path])
            status_message += "\n\nПроверка Git:\n" + _format_git_export_report(git_info, git_result)
        except Exception as git_error:
            status_message += "\n\nGit не смог проверить изменения: " + str(git_error)
        if cmds.control(WINDOW + "_git_asset_status", exists=True):
            cmds.text(WINDOW + "_git_asset_status", edit=True, label=status_message)
        cmds.confirmDialog(
            title="Grade Optimizer · Модель удалена",
            message=status_message,
            button=["OK"]
        )
    except Exception as exc:
        try:
            temporary_path = locals().get("temporary_manifest_path", "")
            if temporary_path and os.path.isfile(temporary_path):
                os.remove(temporary_path)
        except Exception:
            pass
        cmds.confirmDialog(
            title="Grade Optimizer · Ошибка удаления",
            message=str(exc),
            button=["OK"]
        )


def _export_scene(replace_asset_id=None, asset_category=None, asset_phase=None,
                  asset_id_override=None, asset_name_override=None,
                  asset_collision_override=None, managed_asset_metadata=None):
    repo = cmds.textFieldButtonGrp(WINDOW + "_repo", query=True, text=True).strip()
    remember_export_settings()

    if not os.path.isdir(repo):
        cmds.confirmDialog(
            title="Grade Optimizer",
            message="Укажи существующую локальную папку репозитория.",
            button=["OK"]
        )
        return
    if not os.path.isfile(os.path.join(repo, "index.html")) or not os.path.isdir(os.path.join(repo, "assets")):
        cmds.confirmDialog(
            title="Grade Optimizer",
            message="Выбери корень репозитория Grade_Optimizer — папку с index.html и assets.",
            button=["OK"]
        )
        return
    try:
        git_info = _inspect_git_worktree(repo)
    except Exception as git_error:
        cmds.confirmDialog(title="Grade Optimizer · Git path error", message=str(git_error), button=["OK"])
        return

    previous_selection = cmds.ls(selection=True, long=True) or []
    if not previous_selection:
        cmds.confirmDialog(
            title="Grade Optimizer",
            message="Сначала выдели корневую группу или один/несколько mesh-объектов.",
            button=["OK"]
        )
        return

    # Capture the real DAG targets before material compatibility nodes are created.
    # Component selections (faces / vertices / edges) are normalized to whole meshes.
    export_roots = _selected_transforms()
    if not export_roots:
        cmds.confirmDialog(
            title="Grade Optimizer",
            message="Не удалось определить transform-объекты в выделении. Выдели группу или mesh в Outliner.",
            button=["OK"]
        )
        return

    components = collect_meshes(selection_only=True, selection_roots=export_roots)
    node_metadata = collect_node_metadata(selection_only=True, selection_roots=export_roots)
    if not components:
        cmds.confirmDialog(
            title="Grade Optimizer",
            message="В выделении не найдено polygon mesh объектов. Выдели группу или её mesh.",
            button=["OK"]
        )
        return

    target_phase = ""
    if replace_asset_id:
        _, _, _, existing_assets = _read_client_scene(repo)
        target_matches = [item for item in existing_assets
                          if isinstance(item, dict) and str(item.get("id") or "") == str(replace_asset_id)]
        if len(target_matches) != 1:
            cmds.confirmDialog(title="Grade Optimizer",
                               message="Объект для замены не найден или ID не уникален: " + str(replace_asset_id),
                               button=["OK"])
            return
        target_phase = str(target_matches[0].get("phase") or "")

    # The Maya selection is the sole source of export geometry for every target.
    # Asset phase and Maya node names must never rewrite or filter that selection.

    export_info = None
    temporary_paths = []
    material_overrides = []
    material_conversion_summary = []
    try:
        source_root_override = None
        export_info = prepare_client_asset_export(
            repo, components, node_metadata, replace_asset_id=replace_asset_id,
            source_root_name_override=source_root_override,
            asset_category_override=asset_category, asset_phase_override=asset_phase,
            asset_id_override=asset_id_override, asset_name_override=asset_name_override,
            asset_collision_override=asset_collision_override,
            managed_asset_metadata=managed_asset_metadata
        )
        target_entry = next(
            item for item in export_info["manifest"]["assets"]
            if isinstance(item, dict) and item.get("id") == export_info["asset_id"]
        )
        if target_entry.get("phase") == "analysis":
            colors = {}
            for component in components:
                for material in component.get("materials", []):
                    _, connection, color = _material_color_source(material)
                    if not connection and color is not None:
                        colors[material] = list(color)
            target_entry["mayaExport"]["materialColors"] = colors
        stage_one_export = str(target_entry.get("phase") or "") == "stage_1"
        if stage_one_export:
            # Record exactly the geometry collected from the current Maya selection.
            target_entry["mayaExport"]["components"] = list(components)
            target_entry["mayaExport"]["exportedRootName"] = (
                export_roots[0].rsplit("|", 1)[-1] if len(export_roots) == 1
                else ", ".join(root.rsplit("|", 1)[-1] for root in export_roots)
            )
        fbx_export_roots = list(export_roots)
        temporary_export_roots = []
        export_components = list(components)
        bridge_summaries = []
        if stage_one_export or any(find_working_group(item.get("dagPath")) for item in components):
            (
                fbx_export_roots,
                temporary_export_roots,
                export_components,
                bridge_summaries
            ) = _prepare_export_roots(
                export_roots,
                components,
                # Preserve the Maya-authored hierarchy transforms. The old
                # Stage 1 pass that zeroed ToSketchfab and reset every nested
                # scale collapsed distinct slopes onto one another.
                stage_one=False,
                label="STAGE1" if stage_one_export else "ASSET"
            )
            target_entry["mayaExport"]["geometryBakedToMayaWorld"] = True
            target_entry["mayaExport"]["stageOneHierarchyNormalizedAtExport"] = False
            if stage_one_export:
                target_entry["mayaExport"]["stageOneTransformPolicy"] = "preserve Maya hierarchy transforms; bake world-space vertices"
            target_entry["mayaExport"]["cadBridge"] = {
                "inverseApplied": bool(bridge_summaries),
                "workingTransformPreserved": False,
                "workingGroups": bridge_summaries
            }
        temporary_model_path = export_info["temporary_model_path"]
        temporary_manifest_path = export_info["temporary_manifest_path"]
        temporary_paths.extend([temporary_model_path, temporary_manifest_path])

        for temporary_path in temporary_paths:
            if os.path.isfile(temporary_path):
                os.remove(temporary_path)

        enable_fbx()
        # Preserve hierarchy, transforms, smoothing, tangents, materials and embedded textures.
        set_option("FBXExportFileVersion -v FBX202000;")
        set_option("FBXExportSmoothingGroups -v true;")
        set_option("FBXExportHardEdges -v false;")
        set_option("FBXExportTangents -v true;")
        set_option("FBXExportMaterials -v true;")
        set_option("FBXExportTextures -v true;")
        set_option("FBXExportEmbeddedTextures -v true;")
        set_option("FBXExportCameras -v false;")
        set_option("FBXExportLights -v false;")

        # FBXLoader in the browser supports Lambert / Phong shading models. Maya 2026
        # OpenPBR / Standard Surface nodes are temporarily bridged through Lambert
        # proxies on their existing shading groups, preserving per-face assignments.
        material_overrides = prepare_fbx_compatible_materials(export_components)
        path = safe_path(temporary_model_path).replace('"', '\\\\"')
        try:
            # Restore the exact, CAD-normalized temporary branch immediately
            # before FBXExport -s. Original Maya objects are never exported or moved.
            cmds.select(fbx_export_roots, replace=True)
            selected_for_fbx = cmds.ls(selection=True, long=True) or []
            if not selected_for_fbx:
                raise RuntimeError(
                    "Maya потеряла выделение перед FBXExport. Экспорт отменён без изменения исходного FBX."
                )
            missing_roots = [root for root in fbx_export_roots if root not in selected_for_fbx]
            if missing_roots:
                raise RuntimeError(
                    "Не удалось восстановить выделение перед FBXExport: "
                    + ", ".join(missing_roots)
                )
            # Selection-only is intentional: only the selected branch becomes this scene asset.
            mel.eval('FBXExport -f "' + path + '" -s;')
        finally:
            material_conversion_summary = [
                {
                    "sourceMaterial": item["sourceMaterial"],
                    "sourceType": item["sourceType"],
                    "exportMaterial": item["proxyMaterial"],
                    "colorAttribute": item["colorAttribute"]
                }
                for item in material_overrides
            ]
            restore_fbx_compatible_materials(material_overrides)

        if not os.path.isfile(temporary_model_path):
            raise RuntimeError("Maya не создала FBX. Проверь FBX Exporter и выделение.")
        size = os.path.getsize(temporary_model_path)
        if size <= 0:
            raise RuntimeError("Maya создала пустой FBX. Экспорт отменён.")

        # A replacement must not destroy a healthy asset with a header-only or
        # otherwise truncated export. Compare before writing the manifest or
        # swapping either file, so the previous FBX remains untouched on failure.
        previous_size = int(export_info.get("existing_size_bytes") or 0)
        if export_info["is_replacement"] and previous_size:
            minimum_safe_size = max(16 * 1024, int(previous_size * 0.01))
            if size < minimum_safe_size:
                raise RuntimeError(
                    "Замена остановлена: новый FBX подозрительно мал.\n\n"
                    "Старый файл: %s bytes\n"
                    "Новый файл: %s bytes\n"
                    "Минимум для безопасной замены: %s bytes\n\n"
                    "Корни выделения: %s\n"
                    "Mesh-объектов в выборке: %s\n\n"
                    "Исходная геометрия сохранена. Exporter теперь нормализует "
                    "выделение до целых transform-объектов; проверь, что выбрана "
                    "именно нужная ветка Outliner."
                    % (
                        previous_size, size, minimum_safe_size,
                        ", ".join(export_roots), len(components)
                    )
                )

        write_client_asset_manifest(export_info, size, material_conversion_summary)

        # Replace the FBX and scene manifest as one recoverable pair of files.
        backup_model_path = export_info["model_path"] + ".go-backup"
        backup_manifest_path = export_info["manifest_path"] + ".go-backup"
        had_model = os.path.isfile(export_info["model_path"])
        for backup_path in (backup_model_path, backup_manifest_path):
            if os.path.isfile(backup_path):
                os.remove(backup_path)
        try:
            if had_model:
                shutil.copy2(export_info["model_path"], backup_model_path)
            shutil.copy2(export_info["manifest_path"], backup_manifest_path)
            os.replace(temporary_model_path, export_info["model_path"])
            os.replace(temporary_manifest_path, export_info["manifest_path"])
        except Exception:
            if os.path.isfile(backup_model_path):
                os.replace(backup_model_path, export_info["model_path"])
            elif not had_model and os.path.isfile(export_info["model_path"]):
                os.remove(export_info["model_path"])
            if os.path.isfile(backup_manifest_path):
                os.replace(backup_manifest_path, export_info["manifest_path"])
            raise
        finally:
            for backup_path in (backup_model_path, backup_manifest_path):
                try:
                    if os.path.isfile(backup_path):
                        os.remove(backup_path)
                except Exception:
                    pass

        mib = size / float(1024 * 1024)
        action_label = (
            "Геометрия и материалы существующего объекта заменены."
            if export_info["is_replacement"]
            else "Новая геометрия добавлена в клиентскую сцену."
        )
        message = (
            action_label + "\n\n"
            + export_info["model_path"]
            + "\n\n" + export_info["manifest_path"]
            + "\n\nAsset ID: " + export_info["asset_id"]
            + " · " + str(len(export_roots)) + " selected roots · "
            + str(len(components)) + " mesh objects · "
            + str(len(set(m for c in components for m in c["materials"])))
            + " materials · %.1f MiB" % mib
        )
        if size >= 90 * 1024 * 1024:
            message += "\n\nВНИМАНИЕ: размер достиг 90 MiB — обычный Git не подходит."
        if asset_category == "building":
            message += "\n\nЗДАНИЕ: category=building · phase=always · visible=true. Объект показывается во всех очередях; Forest blocker включён."
        if material_conversion_summary:
            message += "\n\nСовместимость материалов: %d неподдерживаемых shader узлов временно переведены в Lambert. Назначения faces и исходные материалы Maya восстановлены." % len(material_conversion_summary)
        if 'temporary_export_roots' in locals() and temporary_export_roots:
            message += "\n\nCAD / Maya transforms baked into temporary copies: %d root(s). Исходная Maya-геометрия не изменена." % len(temporary_export_roots)
        message += "\n\nИсходный assets/real-terrain.fbx не изменён."
        try:
            git_result = _git_changes_for_paths(repo, [export_info["model_path"], export_info["manifest_path"]])
            git_report = _format_git_export_report(git_info, git_result)
        except Exception as git_error:
            git_report = (
                "Файлы уже записаны, но Git не смог проверить изменения: %s\n"
                "Открой GitHub Desktop для папки: %s"
                % (git_error, git_info["root"])
            )
        message += "\n\nПРОВЕРКА GIT:\n" + git_report
        refresh_git_asset_list()
        print("[Grade Optimizer] " + message.replace("\n", " | "))
        cmds.confirmDialog(
            title="Grade Optimizer · Scene asset export complete",
            message=message,
            button=["OK"]
        )
    except Exception as exc:
        for temporary_path in temporary_paths:
            try:
                if os.path.isfile(temporary_path):
                    os.remove(temporary_path)
            except Exception:
                pass
        cmds.warning("[Grade Optimizer] Scene asset export failed: " + str(exc))
        cmds.confirmDialog(
            title="Grade Optimizer · Export failed",
            message=str(exc),
            button=["OK"]
        )
    finally:
        if material_overrides:
            restore_fbx_compatible_materials(material_overrides)
        if 'temporary_export_roots' in locals() and temporary_export_roots:
            try:
                existing_temp_roots = [
                    node for node in temporary_export_roots if cmds.objExists(node)
                ]
                if existing_temp_roots:
                    cmds.delete(existing_temp_roots)
            except Exception as cleanup_error:
                cmds.warning("[Grade Optimizer] Could not remove temporary export copies: " + str(cleanup_error))
        try:
            if previous_selection:
                cmds.select(previous_selection, replace=True)
            else:
                cmds.select(clear=True)
        except Exception:
            pass


# ============================================================================
# SKI LIFTS — export reusable templates + exact route data from Builder JSON
# ============================================================================

CLIENT_DATA_SIDECAR_PATHS = {
    "slopeCurves": "data/slope-curves.json",
    "slopeAnalysis": "data/slope-analysis.json",
    "skiLifts": "data/ski-lifts.json",
    "parkingCurves": "data/parking-curves.json",
    "cadastralBoundary": "data/cadastral-boundary.json"
}


def _stage_client_scene_data_sidecars(manifest, client_dir):
    """Move dense client datasets out of scene.json into compact sidecar JSON files."""
    data_files = manifest.get("dataFiles") or {}
    if not isinstance(data_files, dict):
        raise RuntimeError("Поле dataFiles в scene.json должно быть JSON-объектом.")
    for key, relative in data_files.items():
        if key not in CLIENT_DATA_SIDECAR_PATHS:
            raise RuntimeError("Неизвестный тип данных в dataFiles: " + str(key))
        normalized = str(relative or "").replace("\\", "/")
        if not re.match(r"^data/[A-Za-z0-9_.-]+\.json$", normalized, re.IGNORECASE):
            raise RuntimeError("Недопустимый путь sidecar-файла: " + normalized)
        data_files[key] = normalized

    staged = []
    data_dir = os.path.join(client_dir, "data")
    if not os.path.isdir(data_dir):
        os.makedirs(data_dir)

    try:
        for key, relative_path in CLIENT_DATA_SIDECAR_PATHS.items():
            payload = manifest.get(key)
            if payload is None:
                continue

            final_path = os.path.abspath(os.path.join(client_dir, *relative_path.split("/")))
            temporary_path = final_path + ".exporting.tmp"
            record = {
                "key": key,
                "relative": relative_path,
                "temporary": temporary_path,
                "final": final_path,
                "size": 0
            }
            staged.append(record)
            if os.path.isfile(temporary_path):
                os.remove(temporary_path)

            with open(temporary_path, "w", encoding="utf-8") as stream:
                json.dump(payload, stream, ensure_ascii=False, separators=(",", ":"))
                stream.write("\n")

            record["size"] = os.path.getsize(temporary_path)
            if record["size"] > 90 * 1024 * 1024:
                raise RuntimeError(
                    "%s после компактного сохранения весит %.1f MiB. "
                    "Один файл данных должен быть меньше 90 MiB."
                    % (relative_path, record["size"] / float(1024 * 1024))
                )

            data_files[key] = relative_path
            manifest.pop(key, None)

        if data_files:
            manifest["dataFiles"] = data_files
        else:
            manifest.pop("dataFiles", None)
        return staged
    except Exception:
        for record in staged:
            try:
                if os.path.isfile(record["temporary"]):
                    os.remove(record["temporary"])
            except Exception:
                pass
        raise



LIFT_CHAIR_LOW_POLY_TRIANGLE_BUDGET = 2800

LIFT_TEMPLATE_ASSETS = (
    ("station", "lift_station", "Lift Station Template"),
    ("support", "lift_support", "Lift Support Template"),
    ("chair", "lift_chair", "Lift Chair Template")
)


def browse_lift_diagnostics(*_):
    result = cmds.fileDialog2(
        fileMode=1,
        caption="Выбери JSON из EXPORT · Lift Station Builder",
        fileFilter="JSON files (*.json)"
    ) or []
    if not result:
        return
    path = safe_path(result[0])
    if cmds.control(WINDOW + "_lift_diagnostics", exists=True):
        cmds.textFieldButtonGrp(WINDOW + "_lift_diagnostics", edit=True, text=path)
    _remember_option(OPTION_LIFT_DIAGNOSTICS, path)
    refresh_lift_diagnostics_status()


def remember_lift_diagnostics_path(*_):
    try:
        path = cmds.textFieldButtonGrp(WINDOW + "_lift_diagnostics", query=True, text=True).strip()
        _remember_option(OPTION_LIFT_DIAGNOSTICS, path)
        refresh_lift_diagnostics_status()
    except Exception:
        pass


def _read_lift_diagnostics(path):
    if not path or not os.path.isfile(path):
        raise RuntimeError("Выбери существующий JSON, сохранённый кнопкой ANALYZE LIFTS · SAVE JSON REPORT.")
    with open(path, "r", encoding="utf-8") as stream:
        report = json.load(stream)
    if not isinstance(report, dict) or int(report.get("reportSchemaVersion", 0)) != 1:
        raise RuntimeError("Неизвестная версия формата Lift Diagnostics JSON.")
    source_tool = report.get("sourceTool") or {}
    if str(source_tool.get("name") or "") != "Maya Toolkit Lift Station Builder":
        raise RuntimeError("Файл не распознан как отчёт Lift Station Builder.")
    summary = report.get("summary") or {}
    if summary.get("status") != "READY":
        raise RuntimeError(
            "Lift Diagnostics не имеет статус READY. Ошибки: %s · предупреждения: %s."
            % (summary.get("errorCount", "?"), summary.get("warningCount", "?"))
        )
    pairs = report.get("pairs")
    if not isinstance(pairs, list) or not pairs:
        raise RuntimeError("В JSON не найдены маршруты подъёмников.")
    if len(pairs) != int(summary.get("completePairCount", -1)):
        raise RuntimeError("Число полных пар не совпадает с массивом pairs.")
    templates = report.get("templates") or {}
    for key, asset_id, _label in LIFT_TEMPLATE_ASSETS:
        template = templates.get(key) or {}
        if not template.get("exists") or not template.get("path"):
            raise RuntimeError("В отчёте отсутствует готовый шаблон: " + key)
        if not template.get("transform", {}).get("worldMatrixMeters"):
            raise RuntimeError("У шаблона %s отсутствует worldMatrixMeters." % key)
    current_scene = cmds.file(query=True, sceneName=True) or ""
    report_scene = str((report.get("scene") or {}).get("path") or "")
    if current_scene and report_scene:
        if os.path.basename(current_scene).lower() != os.path.basename(report_scene).lower():
            raise RuntimeError(
                "Диагностический JSON создан из другой Maya-сцены.\n\n"
                "Текущая: %s\nВ отчёте: %s"
                % (os.path.basename(current_scene), os.path.basename(report_scene))
            )
    return report


def _resolve_lift_template_node(template):
    path = str(template.get("path") or "")
    if path and cmds.objExists(path):
        return (cmds.ls(path, long=True) or [path])[0]
    wanted_uuid = str(template.get("uuid") or "")
    if wanted_uuid:
        for candidate in cmds.ls(type="transform", long=True) or []:
            try:
                values = cmds.ls(candidate, uuid=True) or []
                if values and str(values[0]) == wanted_uuid:
                    return candidate
            except Exception:
                continue
    raise RuntimeError(
        "Не удалось найти Maya template root: %s\nUUID: %s"
        % (path or "(нет DAG path)", wanted_uuid or "(нет UUID)")
    )


def _lift_transform_local_point(matrix, local_position, local_units):
    """Transform a template-local point into project metres using Maya's reported matrix."""
    if not isinstance(matrix, list) or len(matrix) != 16:
        raise RuntimeError("Некорректная матрица станции в диагностическом JSON.")
    unit = str(local_units or "cm").lower()
    factor = MAYA_LINEAR_UNIT_TO_METERS.get(unit)
    if factor is None:
        raise RuntimeError("Неизвестная единица локальных guide points: " + unit)
    x, y, z = [float(value) * factor for value in local_position]
    m = [float(value) for value in matrix]
    # The diagnostic stores Maya's xform matrix with translation already in metres.
    # Its linear part acts on local positions converted from their declared local units.
    return [
        x * m[0] + y * m[4] + z * m[8] + m[12],
        x * m[1] + y * m[5] + z * m[9] + m[13],
        x * m[2] + y * m[6] + z * m[10] + m[14]
    ]


def _lift_cumulative_lengths(points):
    if not isinstance(points, list) or len(points) < 2:
        raise RuntimeError("У финального троса меньше двух точек.")
    cumulative = [0.0]
    for index in range(1, len(points)):
        a = points[index - 1]
        b = points[index]
        distance = math.sqrt(sum((float(b[axis]) - float(a[axis])) ** 2 for axis in range(3)))
        cumulative.append(cumulative[-1] + distance)
    if cumulative[-1] <= 1.0e-6:
        raise RuntimeError("Длина финального троса равна нулю.")
    return cumulative


def _lift_nearest_sample(points, target):
    best_index = -1
    best_distance_sq = None
    for index, point in enumerate(points):
        distance_sq = sum((float(point[axis]) - float(target[axis])) ** 2 for axis in range(3))
        if best_distance_sq is None or distance_sq < best_distance_sq:
            best_index = index
            best_distance_sq = distance_sq
    if best_index < 0:
        raise RuntimeError("Не удалось сопоставить станционный guide с Cable Curve.")
    return best_index, math.sqrt(best_distance_sq)


def _lift_expected_chair_count(branch_length, settings):
    offset = float(settings.get("end_offset_m", 15.0))
    phase = float(settings.get("phase_m", 0.0))
    first = offset + phase
    last = float(branch_length) - offset
    if last < first - 1.0e-6:
        return 0
    if str(settings.get("mode") or "spacing") == "count":
        return max(1, min(500, int(settings.get("count", 24))))
    spacing = float(settings.get("spacing_m", 45.0))
    if spacing <= 1.0e-8:
        raise RuntimeError("Chair spacing должен быть больше нуля.")
    return max(0, int(math.floor((last - first + 1.0e-6) / spacing)) + 1)


def _lift_chair_counts_for_branches(total_count, usable_lengths):
    """Mirror Builder's total-per-pair proportional allocation exactly."""
    lengths = [max(0.0, float(value)) for value in (usable_lengths or [])]
    allocations = [0] * len(lengths)
    active = [index for index, value in enumerate(lengths) if value > 1.0e-8]
    count = max(1, min(500, int(total_count)))
    if not active:
        return allocations
    if count < len(active):
        for index in sorted(active, key=lambda item: (-lengths[item], item))[:count]:
            allocations[index] = 1
        return allocations
    for index in active:
        allocations[index] = 1
    remaining = count - len(active)
    total_length = sum(lengths[index] for index in active)
    exact = {index: remaining * lengths[index] / total_length for index in active}
    floors = {index: int(math.floor(exact[index])) for index in active}
    for index in active:
        allocations[index] += floors[index]
    left = remaining - sum(floors.values())
    order = sorted(
        active,
        key=lambda index: (
            -(exact[index] - floors[index]),
            -lengths[index],
            index
        )
    )
    for index in order[:left]:
        allocations[index] += 1
    return allocations


def _lift_branch_ranges_from_builder(pair_name, cable):
    """Read exact spans emitted by Builder; never infer Entry/Exit ordering."""
    metadata = cable.get("branchRanges") or {}
    routes = metadata.get("routes") or {}
    if int(metadata.get("schemaVersion", 0)) != 1 or metadata.get("units") != "meters":
        raise RuntimeError(
            "%s: EXPORT не содержит точные Cable Branch Ranges из Lift Station Builder 1.5.49. "
            "Обнови Toolkit, повторно нажми CREATE CABLE CURVE для этой пары, "
            "затем заново сохрани EXPORT JSON." % pair_name
        )
    result = []
    for key in ("lower_to_upper", "upper_to_lower"):
        source = routes.get(key) or {}
        try:
            start = float(source["startDistanceMeters"])
            end = float(source["endDistanceMeters"])
            direction = int(source.get("direction", 1))
        except (KeyError, TypeError, ValueError, OverflowError):
            raise RuntimeError(
                "%s: в Cable Branch Ranges отсутствует корректная ветвь %s."
                % (pair_name, key)
            )
        if not (math.isfinite(start) and math.isfinite(end)) or abs(end - start) <= 1.0e-6:
            raise RuntimeError(
                "%s: некорректная длина Cable Branch %s." % (pair_name, key)
            )
        if direction not in (-1, 1):
            raise RuntimeError(
                "%s: направление Cable Branch %s должно быть +1 или -1."
                % (pair_name, key)
            )
        result.append({
            "id": key,
            "startDistanceMeters": min(start, end),
            "endDistanceMeters": max(start, end),
            "lengthMeters": abs(end - start),
            "direction": direction,
        })
    return result


def _lift_normalize_chair_direction(value):
    direction = str(value or "clockwise").strip().lower()
    return direction if direction in ("clockwise", "counterclockwise") else "clockwise"


def _lift_effective_chair_invert_front(distribution):
    """Combine the legacy front flip with the pair's clockwise / counter-clockwise choice."""
    settings = distribution if isinstance(distribution, dict) else {}
    return bool(settings.get("invert_front", False)) ^ (
        _lift_normalize_chair_direction(settings.get("direction")) == "counterclockwise"
    )


def _lift_chair_travel_direction(branch_direction, distribution):
    """Return the signed cable direction consumed by the WebGPU chair / passenger runtime."""
    base_direction = int(branch_direction or 1)
    if base_direction not in (-1, 1):
        raise ValueError("Cable branch direction must be -1 or +1.")
    # The sampled cable tangent is the Builder's unflipped chair-forward direction.
    # When the chair front is flipped, physical travel must flip with it.
    return base_direction * (
        -1 if _lift_effective_chair_invert_front(distribution) else 1
    )


def _build_ski_lifts_manifest(report):
    pairs = report.get("pairs") or []
    source_templates = report.get("templates") or {}
    settings_source = report.get("settings") or {}
    scene_unit = str((report.get("scene") or {}).get("linearUnit") or "cm").lower()
    if scene_unit not in MAYA_LINEAR_UNIT_TO_METERS:
        raise RuntimeError("Неизвестная единица измерения Maya в отчёте: " + scene_unit)

    first_distribution = None
    routes = []
    total_chairs = 0
    for pair in pairs:
        pair_name = str(pair.get("displayName") or ("Lift " + str(pair.get("id"))))
        distribution = dict(pair.get("chairDistribution") or {})
        if not distribution:
            raise RuntimeError("У %s отсутствуют настройки распределения кресел." % pair_name)
        normalized_distribution = {
            "mode": "count" if distribution.get("mode") == "count" else "spacing",
            "count": max(1, min(500, int(distribution.get("count", 40)))),
            "spacing_m": max(1.0, float(distribution.get("spacing_m", 12.0))),
            "end_offset_m": max(0.0, float(distribution.get("end_offset_m", 15.0))),
            "phase_m": max(0.0, float(distribution.get("phase_m", 0.0))),
            "direction": _lift_normalize_chair_direction(distribution.get("direction")),
            "invert_front": bool(distribution.get("invert_front", False)),
        }
        if first_distribution is None:
            first_distribution = normalized_distribution

        cable = pair.get("cable") or {}
        curves = cable.get("curves") or []
        if len(curves) != 1 or not curves[0].get("pointsMeters"):
            raise RuntimeError("У %s не найден единственный финальный Cable Curve." % pair_name)
        curve = curves[0]
        points = curve["pointsMeters"]
        cumulative = _lift_cumulative_lengths(points)
        endpoint_gap = math.dist(points[0], points[-1])
        if endpoint_gap > 0.01:
            raise RuntimeError("%s: финальный трос не замкнут (разрыв %.3f м)." % (pair_name, endpoint_gap))

        branch_ranges = _lift_branch_ranges_from_builder(pair_name, cable)
        for branch in branch_ranges:
            if branch["startDistanceMeters"] < -0.01 or branch["endDistanceMeters"] > cumulative[-1] + 0.1:
                raise RuntimeError(
                    "%s: Cable Branch %s выходит за длину финального троса %.2f м."
                    % (pair_name, branch["id"], cumulative[-1])
                )

        outputs = pair.get("chairOutputs") or []
        reported_chairs = sum(int(item.get("chairInstanceCount", 0)) for item in outputs)
        if not outputs or any(item.get("countSource") != "lsbChairInstanceCount" for item in outputs):
            raise RuntimeError("%s: нет подтверждённого chairInstanceCount из Builder 1.5.38+." % pair_name)

        excluded = (
            2.0 * normalized_distribution["end_offset_m"]
            + normalized_distribution["phase_m"]
        )
        usable_lengths = [
            max(0.0, branch["lengthMeters"] - excluded)
            for branch in branch_ranges
        ]
        if normalized_distribution["mode"] == "count":
            expected_branch_counts = _lift_chair_counts_for_branches(
                normalized_distribution["count"], usable_lengths
            )
            expected_chairs = sum(expected_branch_counts)
        else:
            expected_branch_counts = [
                _lift_expected_chair_count(branch["lengthMeters"], normalized_distribution)
                for branch in branch_ranges
            ]
            expected_chairs = sum(expected_branch_counts)
        if expected_chairs != reported_chairs:
            raise RuntimeError(
                "%s: расчёт по двум ветвям даёт %d кресел, а Maya сообщает %d. "
                "Проверь per-pair Chair settings и пересоздай Cable Curve."
                % (pair_name, expected_chairs, reported_chairs)
            )
        total_chairs += reported_chairs

        stations = {}
        for side in ("lower", "upper"):
            record = pair[side]
            raw_house_matrix = (
                ((record.get("house") or {}).get("transform") or {}).get("worldMatrixMeters")
            )
            try:
                house_matrix = [float(value) for value in raw_house_matrix]
            except (TypeError, ValueError):
                house_matrix = None
            if (
                not isinstance(house_matrix, list)
                or len(house_matrix) != 16
                or not all(math.isfinite(value) for value in house_matrix)
            ):
                raise RuntimeError(
                    "%s: EXPORT не содержит корректную мировую матрицу House для станции %s. "
                    "Обнови Lift Station Builder, заново выполни EXPORT и сохрани JSON."
                    % (pair_name, side)
                )
            controller_matrix = (
                ((record.get("controller") or {}).get("transform") or {}).get("worldMatrixMeters")
            )
            if (
                not isinstance(controller_matrix, list)
                or len(controller_matrix) != 16
                or not all(math.isfinite(float(value)) for value in controller_matrix)
            ):
                raise RuntimeError(
                    "%s: EXPORT не содержит мировую матрицу controller для станции %s. "
                    "Обнови Lift Station Builder, заново выполни EXPORT и сохрани JSON."
                    % (pair_name, side)
                )
            station_record = {
                "houseMirrored": bool(record.get("houseMirrored", False)),
                "worldMatrixMeters": list(record["stationTransform"]["worldMatrixMeters"]),
                "controllerWorldMatrixMeters": [float(value) for value in controller_matrix],
                "houseWorldMatrixMeters": house_matrix,
                "stationRoot": record.get("stationRoot", "")
            }
            stations[side] = station_record
        terrain_profile = pair.get("terrainProfile") or {}
        profile_settings = terrain_profile.get("settings") or {}
        fallback_corridor = settings_source.get("terrainCorridor") or {}
        profile_assigned = pair.get("terrainProfileId") is not None
        required_corridor_fields = (
            "width_5_m", "width_20_m", "along_step_m", "across_step_m"
        )
        if profile_assigned:
            missing = [
                key for key in required_corridor_fields
                if key not in profile_settings
            ]
            if missing:
                raise RuntimeError(
                    "%s: диагностический JSON не содержит сохранённые настройки "
                    "Terrain Stage (%s). Установи Maya Toolkit Lift Station Builder 1.5.40, "
                    "повторно выполни EXPORT и сохрани новый JSON."
                    % (pair_name, ", ".join(missing))
                )
            corridor_source = "terrainProfile"
            corridor_values = profile_settings
        else:
            missing = [
                key for key in required_corridor_fields
                if key not in fallback_corridor
            ]
            if missing:
                raise RuntimeError(
                    "%s: диагностический JSON не содержит активные настройки "
                    "Terrain Corridor (%s). Установи Maya Toolkit Lift Station Builder 1.5.40, "
                    "повторно выполни EXPORT и сохрани новый JSON."
                    % (pair_name, ", ".join(missing))
                )
            corridor_source = "builderUI"
            corridor_values = fallback_corridor
        corridor_settings = {
            "width5Meters": float(corridor_values["width_5_m"]),
            "width20Meters": float(corridor_values["width_20_m"]),
            "alongStepMeters": float(corridor_values["along_step_m"]),
            "acrossStepMeters": float(corridor_values["across_step_m"]),
            "source": corridor_source,
        }
        for key in ("width5Meters", "width20Meters", "alongStepMeters", "acrossStepMeters"):
            value = corridor_settings[key]
            if not math.isfinite(value) or value <= 0.0:
                raise RuntimeError(
                    "%s: некорректная настройка Terrain Corridor %s=%s."
                    % (pair_name, key, value)
                )

        supports = pair.get("supports") or {}
        regular = []
        station_lead = []
        for record in supports.get("regular") or []:
            transform = (record.get("transform") or {}).get("worldMatrixMeters")
            if transform and len(transform) == 16:
                regular.append({
                    "distanceMeters": float(record.get("distanceMeters", 0.0)),
                    "worldMatrixMeters": list(transform)
                })
        for record in supports.get("stationLead") or []:
            transform = (record.get("transform") or {}).get("worldMatrixMeters")
            if transform and len(transform) == 16:
                station_lead.append({
                    "side": str(record.get("side") or ""),
                    "distanceMeters": float(record.get("distanceMeters", 0.0)),
                    "worldMatrixMeters": list(transform),
                    "usesRegularSupportModel": bool(record.get("usesRegularSupportModel", False))
                })

        routes.append({
            "id": "lift_pair_%03d" % int(pair.get("id")),
            "pairId": int(pair.get("id")),
            "name": pair_name,
            "visible": True,
            "terrainProfileId": pair.get("terrainProfileId"),
            "terrainCorridor": corridor_settings,
            "stations": stations,
            "supports": {"regular": regular, "stationLead": station_lead},
            "cable": {
                "pointsMeters": [[float(v) for v in point] for point in points],
                "lengthMeters": float(curve.get("lengthMeters", cumulative[-1])),
                "closed": True,
                "branchRanges": branch_ranges
            },
            "chairCountAtExport": reported_chairs,
            "chairDistributionAtExport": normalized_distribution,
            "chairTravelDirection": _lift_chair_travel_direction(
                branch_ranges[0].get("direction", 1),
                normalized_distribution
            ),
            "chairBranchCountsAtExport": {
                branch_ranges[index]["id"]: int(expected_branch_counts[index])
                for index in range(len(branch_ranges))
            }
        })

    templates = {}
    for key, asset_id, label in LIFT_TEMPLATE_ASSETS:
        source = source_templates.get(key)
        if not isinstance(source, dict):
            raise RuntimeError("В Lift Builder Diagnostics отсутствует шаблон %s." % label)
        root_node_name = str(source.get("path") or "").rsplit("|", 1)[-1].strip()
        if not root_node_name:
            raise RuntimeError(
                "%s: Lift Builder не передал DAG path шаблона. Повтори ANALYZE LIFTS · SAVE JSON REPORT."
                % label
            )
        anchors = dict(source.get("anchors") or {})
        if key == "chair":
            # The WebGPU chair system needs these two template-local coordinates
            # to orient seats and preserve passenger boarding / ride positioning
            # after it replaces every imported chair mesh with low-poly geometry.
            for anchor_name in ("attach", "front"):
                anchor = anchors.get(anchor_name) or {}
                values = anchor.get("localPositionMeters")
                valid = isinstance(values, (list, tuple)) and len(values) == 3
                if valid:
                    try:
                        valid = all(math.isfinite(float(value)) for value in values)
                    except (TypeError, ValueError):
                        valid = False
                if not valid:
                    raise RuntimeError(
                        "Lift Chair Template: отсутствует корректный %s anchor "
                        "(localPositionMeters, 3 finite values). Исправь anchors в Lift Station Builder и сохрани новый JSON."
                        % anchor_name
                    )
        templates[key] = {
            "assetId": asset_id,
            "displayName": label,
            "rootNodeName": root_node_name,
            "assetUnitScaleToMeters": float((report.get("scene") or {}).get("unitScaleToMeters") or 0.01),
            "transform": dict(source.get("transform") or {}),
            "anchors": anchors
        }
    templates["station"]["houseScaleX"] = float(settings_source.get("stationHouseTemplateScaleX", 1.0) or 1.0)

    return {
        "schemaVersion": "1.0",
        "source": "maya-toolkit-lift-station-builder",
        "sourceToolVersion": str((report.get("sourceTool") or {}).get("version") or ""),
        "sourceScene": str((report.get("scene") or {}).get("path") or ""),
        "generatedAtUtc": str(report.get("generatedAtUtc") or ""),
        "units": "meters",
        "coordinateSystem": dict((report.get("scene") or {}).get("coordinateSystem") or {}),
        "templates": templates,
        "settings": {
            "visible": True,
            "speedKmh": 18.0,
            "supportLayout": dict(settings_source.get("supportLayout") or {}),
            "terrainCorridorDefaults": dict(settings_source.get("terrainCorridor") or {}),
            "distributionMode": first_distribution["mode"],
            "spacingMeters": first_distribution["spacing_m"],
            "countPerBranch": first_distribution["count"],
            "endOffsetMeters": first_distribution["end_offset_m"],
            "phaseMeters": first_distribution["phase_m"]
        },
        "routes": routes,
        "diagnostics": {
            "status": "READY",
            "pairCount": len(routes),
            "chairCount": total_chairs,
            "regularSupportCount": sum(len(route["supports"]["regular"]) for route in routes),
            "stationLeadSupportCount": sum(len(route["supports"]["stationLead"]) for route in routes)
        }
    }


def _export_lift_template_fbx(node, destination):
    components = collect_meshes(selection_only=True, selection_roots=[node])
    if not components:
        raise RuntimeError("В Lift template не найдены mesh-объекты: " + node)
    overrides = []
    try:
        enable_fbx()
        set_option("FBXExportFileVersion -v FBX202000;")
        set_option("FBXExportSmoothingGroups -v true;")
        set_option("FBXExportHardEdges -v false;")
        set_option("FBXExportTangents -v true;")
        set_option("FBXExportMaterials -v true;")
        set_option("FBXExportTextures -v true;")
        set_option("FBXExportEmbeddedTextures -v true;")
        set_option("FBXExportCameras -v false;")
        set_option("FBXExportLights -v false;")
        overrides = prepare_fbx_compatible_materials(components)
        cmds.select(node, replace=True)
        selected = cmds.ls(selection=True, long=True) or []
        if node not in selected:
            raise RuntimeError("Не удалось восстановить выделение Lift template перед FBXExport: " + node)
        path = safe_path(destination).replace('"', '\\"')
        mel.eval('FBXExport -f "' + path + '" -s;')
    finally:
        if overrides:
            restore_fbx_compatible_materials(overrides)
    if not os.path.isfile(destination) or os.path.getsize(destination) < 1024:
        raise RuntimeError("Maya не создала корректный FBX Lift template: " + destination)
    return os.path.getsize(destination), len(components)


def export_ski_lifts(*_):
    repo = cmds.textFieldButtonGrp(WINDOW + "_repo", query=True, text=True).strip()
    diagnostics_path = cmds.textFieldButtonGrp(WINDOW + "_lift_diagnostics", query=True, text=True).strip()
    remember_export_settings()
    _remember_option(OPTION_LIFT_DIAGNOSTICS, diagnostics_path)
    previous_selection = cmds.ls(selection=True, long=True) or []
    temporary_paths = []
    backup_paths = []
    try:
        if not os.path.isdir(repo) or not os.path.isfile(os.path.join(repo, "index.html")):
            raise RuntimeError("Укажи локальный корень Grade_Optimizer в блоке ПРОЕКТ И GIT.")
        git_info = _inspect_git_worktree(repo)
        report = _read_lift_diagnostics(diagnostics_path)
        lift_payload = _build_ski_lifts_manifest(report)
        client_slug, scene_path, manifest, assets = _read_client_scene(repo)
        client_dir = os.path.dirname(scene_path)
        model_dir = os.path.join(client_dir, "models")
        if not os.path.isdir(model_dir):
            os.makedirs(model_dir)

        meters_per_unit = MAYA_LINEAR_UNIT_TO_METERS.get(
            str(cmds.currentUnit(query=True, linear=True) or "").lower()
        )
        if meters_per_unit is None:
            raise RuntimeError("Неизвестная единица измерения текущей Maya-сцены.")

        export_records = []
        for key, asset_id, label in LIFT_TEMPLATE_ASSETS:
            template = (report.get("templates") or {}).get(key) or {}
            node = _resolve_lift_template_node(template)
            temporary_model = os.path.join(model_dir, asset_id + ".exporting.fbx")
            final_model = os.path.join(model_dir, asset_id + ".fbx")
            temporary_paths.append(temporary_model)
            if os.path.isfile(temporary_model):
                os.remove(temporary_model)
            model_size, mesh_count = _export_lift_template_fbx(node, temporary_model)
            entry = {
                "id": asset_id,
                "name": label,
                "file": "models/" + asset_id + ".fbx",
                "category": "lift",
                "phase": "always",
                "visible": False,
                "collision": False,
                "forestBlocker": False,
                "activeTerrain": False,
                "templateOnly": True,
                "transform": {
                    "position": [0.0, 0.0, 0.0],
                    "rotation": [0.0, 0.0, 0.0],
                    "scale": [meters_per_unit, meters_per_unit, meters_per_unit]
                },
                "nodeVisibility": [],
                "nodeMetadata": [],
                "mayaExport": {
                    "pluginVersion": VERSION,
                    "sourceScene": cmds.file(query=True, sceneName=True, shortName=True) or "",
                    "mayaVersion": cmds.about(version=True),
                    "linearUnit": cmds.currentUnit(query=True, linear=True),
                    "metersPerUnit": meters_per_unit,
                    "templateRole": key,
                    "templatePath": node,
                    "templateUuid": str(template.get("uuid") or ""),
                    "meshComponentCount": mesh_count,
                    "modelSizeBytes": model_size
                }
            }
            export_records.append({
                "assetId": asset_id,
                "label": label,
                "node": node,
                "temporary": temporary_model,
                "final": final_model,
                "size": model_size,
                "entry": entry
            })

        retained_assets = [
            item for item in assets
            if not (isinstance(item, dict) and str(item.get("id") or "") in
                    {record["assetId"] for record in export_records})
        ]
        manifest["assets"] = retained_assets + [record["entry"] for record in export_records]
        manifest["skiLifts"] = lift_payload
        sidecar_records = _stage_client_scene_data_sidecars(manifest, client_dir)
        for sidecar in sidecar_records:
            temporary_paths.append(sidecar["temporary"])
        manifest["schemaVersion"] = manifest.get("schemaVersion") or "1.0"
        manifest["clientId"] = client_slug
        manifest["updatedAt"] = datetime.datetime.utcnow().replace(microsecond=0).isoformat() + "Z"

        temporary_manifest = scene_path + ".ski-lifts.exporting.tmp"
        temporary_paths.append(temporary_manifest)
        with open(temporary_manifest, "w", encoding="utf-8") as stream:
            json.dump(manifest, stream, ensure_ascii=False, indent=2)
            stream.write("\n")
        manifest_size = os.path.getsize(temporary_manifest)
        if manifest_size > 10 * 1024 * 1024:
            raise RuntimeError(
                "scene.json после выноса больших данных весит %.1f MiB. "
                "Лимит — 10 MiB. Экспорт остановлен до замены файлов; "
                "проверь, что используется Maya Exporter 0.11.1."
                % (manifest_size / float(1024 * 1024))
            )

        # Commit model files and the manifest as one recoverable replacement set.
        transaction_files = [(record["temporary"], record["final"]) for record in export_records]
        transaction_files.extend((record["temporary"], record["final"]) for record in sidecar_records)
        transaction_files.append((temporary_manifest, scene_path))
        try:
            for _temporary, final_path in transaction_files:
                backup = final_path + ".ski-lifts-backup"
                if os.path.isfile(backup):
                    os.remove(backup)
                if os.path.isfile(final_path):
                    shutil.copy2(final_path, backup)
                backup_paths.append((backup, final_path, os.path.isfile(backup)))
            for temporary, final_path in transaction_files:
                os.replace(temporary, final_path)
        except Exception:
            for backup, final_path, had_backup in reversed(backup_paths):
                if had_backup and os.path.isfile(backup):
                    os.replace(backup, final_path)
                elif os.path.isfile(final_path):
                    try:
                        os.remove(final_path)
                    except Exception:
                        pass
            raise
        finally:
            for backup, _final_path, _had_backup in backup_paths:
                try:
                    if os.path.isfile(backup):
                        os.remove(backup)
                except Exception:
                    pass

        changed_paths = [record["final"] for record in export_records]
        changed_paths.extend(record["final"] for record in sidecar_records)
        changed_paths.append(scene_path)
        try:
            git_result = _git_changes_for_paths(repo, changed_paths)
            git_report = _format_git_export_report(git_info, git_result)
        except Exception as git_error:
            git_report = (
                "Файлы уже записаны, но Git не смог проверить изменения: %s\n"
                "Открой GitHub Desktop для папки: %s"
                % (git_error, git_info["root"])
            )
        size_lines = [
            "%s · %.1f MiB" % (record["assetId"], record["size"] / float(1024 * 1024))
            for record in export_records
        ]
        size_lines.extend(
            "%s · %.1f MiB" % (record["key"], record["size"] / float(1024 * 1024))
            for record in sidecar_records
        )
        size_summary = "\n".join(size_lines)
        message = (
            "Подъёмники экспортированы в clients/%s.\n\n"
            "Маршрутов: %d · кресел по диагностике: %d · обычных опор: %d · станционных опор: %d\n\n"
            "%s\n\nscene.json и sidecar-файлы обновлены атомарно вместе с тремя FBX.\n"
            "Кресло: сайт автоматически использует только low-poly геометрию ≤ %d треугольников; high-poly fallback отключён.\n\n"
            "ПРОВЕРКА GIT:\n%s"
        ) % (
            client_slug,
            lift_payload["diagnostics"]["pairCount"],
            lift_payload["diagnostics"]["chairCount"],
            lift_payload["diagnostics"]["regularSupportCount"],
            lift_payload["diagnostics"]["stationLeadSupportCount"],
            size_summary,
            LIFT_CHAIR_LOW_POLY_TRIANGLE_BUDGET,
            git_report
        )
        if cmds.control(WINDOW + "_lift_status", exists=True):
            cmds.text(WINDOW + "_lift_status", edit=True, label="ГОТОВО · %d маршрута · %d кресел" % (
                lift_payload["diagnostics"]["pairCount"], lift_payload["diagnostics"]["chairCount"]
            ))
        cmds.confirmDialog(title="Grade Optimizer · Ski Lifts export complete", message=message, button=["OK"])
        print("[Grade Optimizer] " + message.replace("\n", " | "))
    except Exception as exc:
        for temporary in temporary_paths:
            try:
                if os.path.isfile(temporary):
                    os.remove(temporary)
            except Exception:
                pass
        if cmds.control(WINDOW + "_lift_status", exists=True):
            cmds.text(WINDOW + "_lift_status", edit=True, label="ОШИБКА · " + str(exc).split("\n")[0])
        cmds.warning("[Grade Optimizer] Ski lift export failed: " + str(exc))
        cmds.confirmDialog(title="Grade Optimizer · Ski Lifts export failed", message=str(exc), button=["OK"])
    finally:
        try:
            if previous_selection:
                valid = [node for node in previous_selection if cmds.objExists(node)]
                if valid:
                    cmds.select(valid, replace=True)
                else:
                    cmds.select(clear=True)
            else:
                cmds.select(clear=True)
        except Exception:
            pass


def refresh_lift_diagnostics_status(*_):
    control = WINDOW + "_lift_status"
    if not cmds.control(control, exists=True):
        return
    try:
        path = cmds.textFieldButtonGrp(WINDOW + "_lift_diagnostics", query=True, text=True).strip()
        if not path:
            cmds.text(control, edit=True, label="Сначала выбери JSON из EXPORT.")
            return
        report = _read_lift_diagnostics(path)
        payload = _build_ski_lifts_manifest(report)
        diagnostics = payload["diagnostics"]
        cmds.text(
            control, edit=True,
            label="READY · %d маршрута · %d кресел · %d опор"
            % (diagnostics["pairCount"], diagnostics["chairCount"],
               diagnostics["regularSupportCount"] + diagnostics["stationLeadSupportCount"])
        )
    except Exception as exc:
        cmds.text(control, edit=True, label="Проверка JSON: " + str(exc).split("\n")[0])



def show():
    """Open the tabbed Maya exporter grouped by project workflow."""
    if cmds.window(WINDOW, exists=True):
        cmds.deleteUI(WINDOW)

    repo_default = _option_string(OPTION_REPO, "C:/zGit/GradeOptimizer/Grade_Optimizer")

    cmds.window(
        WINDOW,
        title="Grade Optimizer · Maya Exporter " + VERSION,
        sizeable=True,
        widthHeight=(760, 820)
    )
    cmds.scrollLayout(WINDOW + "_scroll", childResizable=True)
    cmds.columnLayout(
        adjustableColumn=True,
        rowSpacing=10,
        columnAttach=("both", 12)
    )

    # Compact header.
    cmds.rowLayout(
        numberOfColumns=2,
        adjustableColumn=1,
        columnWidth2=(480, 170)
    )
    cmds.columnLayout(adjustableColumn=True, rowSpacing=1)
    cmds.text(
        label="GRADE OPTIMIZER",
        align="left",
        height=27,
        font="boldLabelFont"
    )
    cmds.text(
        label="MAYA EXPORTER  ·  PROJECT WORKFLOWS",
        align="left",
        height=19
    )
    cmds.setParent("..")
    cmds.text(
        label="v" + VERSION,
        align="right",
        height=28,
        font="smallPlainLabelFont"
    )
    cmds.setParent("..")

    # Repository connection.
    cmds.frameLayout(
        WINDOW + "_project_frame",
        label="ПРОЕКТ И GIT",
        collapsable=True,
        collapse=False,
        marginWidth=10,
        marginHeight=8,
        borderStyle="etchedIn"
    )
    cmds.columnLayout(adjustableColumn=True, rowSpacing=6)
    cmds.textFieldButtonGrp(
        WINDOW + "_repo",
        label="Git repo",
        text=repo_default,
        buttonLabel="ОБЗОР…",
        buttonCommand=browse_repo,
        changeCommand=remember_export_settings,
        columnWidth3=(75, 500, 80)
    )
    cmds.rowLayout(
        numberOfColumns=2,
        adjustableColumn=1,
        columnWidth2=(500, 150)
    )
    cmds.text(
        WINDOW + "_repo_status",
        label="Git-папка ещё не проверена.",
        align="left",
        height=32,
        wordWrap=True
    )
    cmds.button(
        label="ПРОВЕРИТЬ GIT",
        height=30,
        command=check_git_repository
    )
    cmds.setParent("..")
    cmds.setParent("..")
    cmds.setParent("..")


    # A single tab workspace keeps the exporter compact; only the active workflow is shown.
    tabs = cmds.tabLayout(
        WINDOW + "_tabs",
        innerMarginWidth=8,
        innerMarginHeight=8
    )

    # TAB 1 — BUILDINGS (the main current workflow).
    cmds.setParent(tabs)
    buildings_tab = cmds.columnLayout(
        WINDOW + "_tab_buildings",
        adjustableColumn=True,
        rowSpacing=9,
        columnAttach=("both", 8)
    )
    cmds.text(
        label=(
            "ЗДАНИЯ КУРОРТА\n"
            "Ски-центр и термо-спа экспортируются как общие объекты категории «Здания». "
            "Они остаются в сцене во всех очередях и не привязаны к Stage 1 / Stage 2."
        ),
        align="left",
        height=54,
        wordWrap=True,
        font="smallPlainLabelFont"
    )
    cmds.frameLayout(
        WINDOW + "_buildings_actions_frame",
        label="01 · ОБЩАЯ СТРУКТУРА ЗДАНИЙ",
        collapsable=False,
        marginWidth=10,
        marginHeight=9,
        borderStyle="etchedIn"
    )
    cmds.columnLayout(adjustableColumn=True, rowSpacing=7)
    cmds.text(
        label=(
            "В Maya все здания находятся внутри одной группы BUILDINGS_GRP. "
            "Каждый дочерний BUILDING_* — отдельное здание со своим постоянным ID "
            "и отдельным FBX для Grade Optimizer / будущего Unreal."
        ),
        align="left",
        height=54,
        wordWrap=True
    )
    cmds.button(
        WINDOW + "_building_add",
        label="ДОБАВИТЬ ВЫДЕЛЕННУЮ МОДЕЛЬ В BUILDINGS",
        height=42,
        backgroundColor=(0.24, 0.40, 0.58),
        command=add_selected_building_to_collection
    )
    cmds.text(
        label=(
            "Один раз для каждого здания: выдели в Outliner всю корневую группу SkiCenter, SPA "
            "или другого здания. Группа BUILDINGS_GRP создастся автоматически. "
            "Для нового здания Exporter спросит постоянный ID; старый root SPA будет перенесён, "
            "а не создан заново."
        ),
        align="left",
        height=60,
        wordWrap=True
    )
    cmds.separator(height=5, style="in")
    cmds.button(
        WINDOW + "_buildings_refresh",
        label="ОБНОВИТЬ СПИСОК ЗДАНИЙ",
        height=30,
        command=refresh_buildings_status
    )
    cmds.text(
        WINDOW + "_buildings_status",
        label="Список зданий ещё не прочитан.",
        align="left",
        height=70,
        wordWrap=True,
        font="smallPlainLabelFont"
    )
    cmds.button(
        WINDOW + "_buildings_export",
        label="ЭКСПОРТИРОВАТЬ / ОБНОВИТЬ ВЫБРАННОЕ ЗДАНИЕ",
        height=44,
        backgroundColor=(0.20, 0.45, 0.32),
        command=export_selected_building
    )
    cmds.text(
        label=(
            "Выбери BUILDING_* в Outliner и нажми экспорт. Обновляется только это здание; "
            "ID, размещение, масштаб, поворот и настройки опубликованного asset сохраняются. "
            "Не выбирай BUILDINGS_GRP целиком: здания экспортируются по одному."
        ),
        align="left",
        height=52,
        wordWrap=True
    )
    cmds.setParent("..")
    cmds.setParent("..")

    cmds.frameLayout(
        WINDOW + "_buildings_inventory_frame",
        label="ОПУБЛИКОВАННЫЕ МОДЕЛИ · ЗАМЕНА / УДАЛЕНИЕ",
        collapsable=True,
        collapse=True,
        marginWidth=10,
        marginHeight=8,
        borderStyle="etchedIn"
    )
    cmds.columnLayout(adjustableColumn=True, rowSpacing=6)
    cmds.text(
        label=(
            "Здесь перечислены опубликованные модели всех категорий. Раскрой «Здания», "
            "выбери Ski Center или SPA и нажми «ЗАМЕНИТЬ». Удаление доступно только "
            "для незаблокированных объектов."
        ),
        align="left",
        height=42,
        wordWrap=True
    )
    cmds.treeView(
        WINDOW + "_git_asset_tree",
        height=230,
        width=650,
        allowMultiSelection=False,
        allowDragAndDrop=False,
        selectCommand=_git_asset_tree_select,
        selectionChangedCommand=_update_git_asset_details
    )
    cmds.text(
        WINDOW + "_git_asset_status",
        label="Список моделей ещё не загружен.",
        align="left",
        height=42,
        wordWrap=True
    )
    cmds.text(
        WINDOW + "_git_asset_info",
        label="Выбери опубликованную модель для просмотра деталей и замены.",
        align="left",
        height=42,
        wordWrap=True,
        font="smallPlainLabelFont"
    )
    cmds.rowLayout(
        numberOfColumns=2,
        adjustableColumn=1,
        columnWidth2=(420, 215)
    )
    cmds.button(
        WINDOW + "_replace_asset",
        label="ЗАМЕНИТЬ ВЫБРАННУЮ МОДЕЛЬ ИЗ MAYA",
        height=42,
        backgroundColor=(0.57, 0.31, 0.20),
        enable=False,
        command=replace_selected_scene_asset
    )
    cmds.button(
        WINDOW + "_delete_asset",
        label="УДАЛИТЬ ВЫБРАННУЮ МОДЕЛЬ",
        height=42,
        backgroundColor=(0.52, 0.20, 0.18),
        enable=False,
        command=delete_selected_scene_asset
    )
    cmds.setParent("..")
    cmds.text(
        label=(
            "Выбери модель в списке, затем нажми «ЗАМЕНИТЬ» или «УДАЛИТЬ». "
            "Удаление спрашивает подтверждение и убирает FBX / GLB вместе с записью scene.json. "
            "Основной рельеф, Stage 1 и шаблоны подъёмников защищены."
        ),
        align="left",
        height=46,
        wordWrap=True
    )
    cmds.setParent("..")
    cmds.setParent("..")
    cmds.setParent("..")

    # TAB 2 — SLOPES.
    cmds.setParent(tabs)
    slopes_tab = cmds.columnLayout(
        WINDOW + "_tab_slopes",
        adjustableColumn=True,
        rowSpacing=8,
        columnAttach=("both", 8)
    )
    cmds.text(
        label="СКЛОНЫ · ЦЕНТРАЛЬНЫЕ ЛИНИИ И ГРАНИЦЫ ОПТИМИЗАЦИИ",
        align="left",
        height=25,
        font="smallBoldLabelFont"
    )
    cmds.frameLayout(label="ИСХОДНИКИ ТЕРРАС", collapsable=True, collapse=True)
    cmds.columnLayout(adjustableColumn=True, rowSpacing=5)
    cmds.text(label="Выдели площадку вершины и полотна до стыка с рельефом. Без Terrain и откосов.",
              wordWrap=True, height=36)
    cmds.button(label="ЭКСПОРТИРОВАТЬ МЕШИ ДЛЯ ТЕРРАС", height=40,
                command=export_terrace_sources)
    cmds.setParent("..")
    cmds.setParent("..")
    # 01 — slope centerlines.
    cmds.frameLayout(
        WINDOW + "_slope_frame",
        label="01  ·  ЦЕНТРАЛЬНЫЕ ЛИНИИ СКЛОНОВ",
        collapsable=True,
        collapse=False,
        marginWidth=10,
        marginHeight=9,
        borderStyle="etchedIn"
    )
    cmds.columnLayout(adjustableColumn=True, rowSpacing=6)
    cmds.text(
        label=(
            "Для первичного экспорта выбери исходные NURBS-кривые. Для обновления "
            "уже спроецированных линий выбери Projected_Slope_Curves_GRP и нажми "
            "СИНХРОНИЗИРОВАТЬ PROJECTED GROUP. Углы, интервалы и сложность рассчитывает сайт."
        ),
        align="left",
        height=34,
        wordWrap=True
    )

    cmds.rowLayout(
        numberOfColumns=2,
        adjustableColumn=1,
        columnWidth2=(470, 165)
    )
    cmds.text(
        label="КРИВЫЕ ПРОЕКТА  ·  ОЧЕРЕДЬ → ГРУППА → КРИВАЯ",
        align="left",
        font="smallBoldLabelFont"
    )
    cmds.button(
        label="ОБНОВИТЬ ИЗ GIT",
        height=28,
        command=refresh_slope_curve_list
    )
    cmds.setParent("..")

    cmds.treeView(
        WINDOW + "_slope_curve_tree",
        height=245,
        width=650,
        allowMultiSelection=True,
        allowDragAndDrop=False,
        selectionChangedCommand=_update_slope_curve_details
    )
    cmds.text(
        WINDOW + "_slope_curve_status",
        label="Список кривых ещё не загружен.",
        align="left",
        height=38,
        wordWrap=True
    )
    cmds.text(
        WINDOW + "_slope_curve_info",
        label="Выбери одну или несколько кривых. Неизменившиеся G/H/U/T можно назначить общими для обеих очередей.",
        align="left",
        height=42,
        wordWrap=True,
        font="smallPlainLabelFont"
    )

    cmds.rowLayout(
        numberOfColumns=2,
        adjustableColumn=2,
        columnWidth2=(300, 335)
    )
    export_queue_menu = cmds.optionMenuGrp(
        WINDOW + "_slope_export_queue",
        label="Очередь новых",
        columnWidth2=(105, 160)
    )
    cmds.menuItem(parent=export_queue_menu + "|OptionMenu", label="Очередь 1")
    cmds.menuItem(parent=export_queue_menu + "|OptionMenu", label="Очередь 2")
    cmds.menuItem(parent=export_queue_menu + "|OptionMenu", label="Обе очереди (общая)")
    assign_queue_menu = cmds.optionMenuGrp(
        WINDOW + "_slope_assign_queue_menu",
        label="Назначить",
        columnWidth2=(75, 160)
    )
    cmds.menuItem(parent=assign_queue_menu + "|OptionMenu", label="Очередь 1")
    cmds.menuItem(parent=assign_queue_menu + "|OptionMenu", label="Очередь 2")
    cmds.menuItem(parent=assign_queue_menu + "|OptionMenu", label="Обе очереди (общая)")
    cmds.optionMenuGrp(
        WINDOW + "_slope_export_queue",
        edit=True,
        value="Очередь 1"
    )
    cmds.optionMenuGrp(
        WINDOW + "_slope_assign_queue_menu",
        edit=True,
        value="Очередь 1"
    )
    cmds.setParent("..")

    cmds.rowLayout(
        numberOfColumns=2,
        adjustableColumn=2,
        columnWidth2=(300, 335)
    )
    cmds.button(
        WINDOW + "_slope_assign_queue_button",
        label="НАЗНАЧИТЬ ОЧЕРЕДЬ В СПИСКЕ",
        height=32,
        enable=False,
        command=assign_selected_slope_curve_queue
    )
    cmds.button(
        WINDOW + "_slope_replace_curve",
        label="ЗАМЕНИТЬ ВЫБРАННУЮ ИЗ MAYA",
        height=32,
        enable=False,
        backgroundColor=(0.48, 0.31, 0.20),
        command=replace_selected_slope_curve
    )
    cmds.setParent("..")

    cmds.button(
        WINDOW + "_slope_replace_selected_by_name",
        label="СИНХРОНИЗИРОВАТЬ PROJECTED GROUP",
        height=36,
        backgroundColor=(0.42, 0.31, 0.22),
        command=replace_selected_slope_curves_by_name
    )
    cmds.text(
        label=(
            "Выдели в Maya только корень Projected_Slope_Curves_GRP и нажми "
            "СИНХРОНИЗИРОВАТЬ. Exporter использует pcmSourceCurveUUID / "
            "pcmSourceCurvePath и Queue / Group из Project Curves on Mesh. "
            "Существующие ID и одноимённые A1 для разных очередей сохраняются. "
            "«ПЕРЕЧИТАТЬ СПИСОК ИЗ GIT» только перечитывает scene.json."
        ),
        align="left",
        height=42,
        wordWrap=True
    )
    cmds.button(
        label="ЭКСПОРТИРОВАТЬ / СИНХРОНИЗИРОВАТЬ КРИВЫЕ",
        height=43,
        backgroundColor=(0.22, 0.43, 0.64),
        command=export_slope_centerlines
    )
    cmds.text(
        label="Синхронизация Projected_Slope_Curves_GRP обновляет найденные записи и добавляет новые кривые, которых ещё нет в scene.json. Для первичного экспорта исходных линий используй эту кнопку без projected-группы.",
        align="left",
        height=28,
        wordWrap=True
    )
    cmds.setParent("..")
    cmds.setParent("..")

    # 02 — optimization boundaries; separate from the shared centerline set.
    cmds.frameLayout(
        WINDOW + "_slope_optimization_frame",
        label="02  ·  ГРАНИЦЫ ОПТИМИЗАЦИИ СКЛОНОВ",
        collapsable=True,
        collapse=False,
        marginWidth=10,
        marginHeight=9,
        borderStyle="etchedIn"
    )
    cmds.columnLayout(adjustableColumn=True, rowSpacing=6)
    cmds.text(
        label=(
            "Экспортируй две открытые границы для каждого склона. Название стороны содержит имя склона: "
            "A1_Left / A1_Right. Внешняя Limit — дополнительная и необязательная."
        ),
        align="left",
        height=42,
        wordWrap=True
    )
    cmds.text(
        label=(
            "Outliner: Slope_Optimization_Boundaries_GRP непосредственно содержит четыре NURBS-кривые "
            "A1_Left / A1_Right / B1_Left / B1_Right. Отдельные группы для сторон не нужны — имя самой "
            "кривой задаёт склон и сторону. Старая структура A1 → Left / Right тоже поддерживается. "
            "Limit при первом тесте не создавай."
        ),
        align="left",
        height=74,
        wordWrap=True,
        font="smallPlainLabelFont"
    )
    cmds.button(
        WINDOW + "_slope_optimization_export",
        label="ЭКСПОРТИРОВАТЬ ВЫБРАННЫЕ ПАРЫ ГРАНИЦ",
        height=40,
        backgroundColor=(0.22, 0.43, 0.64),
        command=export_slope_optimization_boundaries
    )
    cmds.text(
        WINDOW + "_slope_optimization_status",
        label="Границы оптимизации ещё не экспортированы.",
        align="left",
        height=30,
        wordWrap=True
    )
    cmds.text(
        label=(
            "Центральные линии не копируются и не обрезаются: экспорт записывает "
            "centerlineId и рассчитанный диапазон по исходной полной линии. "
            "Без Limit движок ограничивает переходные лучи параметром max_skirt. Если обе боковые кривые направлены против центральной, их точки будут "
            "автоматически развёрнуты; если направления разные — экспорт остановится."
        ),
        align="left",
        height=58,
        wordWrap=True
    )
    cmds.setParent("..")
    cmds.setParent("..")
    cmds.setParent("..")

    # TAB 3 — ANALYSIS: three independently addressable H-mound comparison variants.
    cmds.setParent(tabs)
    analysis_tab = cmds.columnLayout(
        WINDOW + "_tab_analysis",
        adjustableColumn=True,
        rowSpacing=10,
        columnAttach=("both", 10)
    )
    cmds.text(
        label="АНАЛИЗ · СРАВНЕНИЕ ВАРИАНТОВ НАСЫПИ H",
        align="left",
        height=28,
        font="smallBoldLabelFont"
    )
    cmds.frameLayout(
        WINDOW + "_analysis_h_mound_frame",
        label="НАСЫПЬ H · ЭТАП 1 + AA + AB",
        collapsable=False,
        marginWidth=12,
        marginHeight=12,
        borderStyle="etchedIn"
    )
    cmds.columnLayout(adjustableColumn=True, rowSpacing=9)
    cmds.text(
        label=(
            "Выдели в Outliner одну корневую группу новой насыпи H — вместе со всеми "
            "вложенными mesh-объектами. Выбери AA или AB и нажми кнопку экспорта. "
            "Исходная Slopes_Stage1 и остальные варианты не изменяются."
        ),
        align="left",
        height=58,
        wordWrap=True
    )
    analysis_variant_menu = cmds.optionMenuGrp(
        WINDOW + "_analysis_h_variant",
        label="Вариант насыпи H",
        columnWidth2=(145, 420)
    )
    for variant_label in ANALYSIS_H_MOUND_VARIANTS:
        cmds.menuItem(
            parent=analysis_variant_menu + "|OptionMenu",
            label=variant_label
        )
    cmds.optionMenuGrp(
        WINDOW + "_analysis_h_variant",
        edit=True,
        value="AA"
    )
    cmds.button(
        WINDOW + "_analysis_h_export",
        label="ЭКСПОРТИРОВАТЬ / ОБНОВИТЬ ВАРИАНТ H",
        height=48,
        backgroundColor=(0.20, 0.45, 0.32),
        command=export_analysis_h_mound_variant
    )
    cmds.text(
        label=(
            "Первый экспорт варианта создаёт отдельную модель в фазе analysis. "
            "Повторный экспорт того же варианта заменяет только её FBX. Варианты H загружаются "
            "только во вкладке Анализ; ID и названия вариантов постоянные."
        ),
        align="left",
        height=60,
        wordWrap=True,
        font="smallPlainLabelFont"
    )
    cmds.setParent("..")
    cmds.setParent("..")
    cmds.setParent("..")

    # TAB 4 — CAD AND GENERAL PLAN.
    cmds.setParent(tabs)
    cad_tab = cmds.columnLayout(
        WINDOW + "_tab_cad",
        adjustableColumn=True,
        rowSpacing=8,
        columnAttach=("both", 8)
    )
    cmds.text(
        label=(
            "CAD / ГЕНПЛАН · ИСХОДНЫЕ КОНТУРЫ БЕЗ ИЗМЕНЕНИЯ ГЕОМЕТРИИ"
        ),
        align="left",
        height=25,
        font="smallBoldLabelFont"
    )
    # CAD parking contours — shared Overview overlay.
    cmds.frameLayout(
        WINDOW + "_parking_curves_frame",
        label="CAD PARKING · ПАРКОВКИ",
        collapsable=True,
        collapse=False,
        marginWidth=10,
        marginHeight=9,
        borderStyle="etchedIn"
    )
    cmds.columnLayout(adjustableColumn=True, rowSpacing=6)
    cmds.text(
        label=(
            "Выдели все NURBS-кривые из CAD, которые обозначают границы парковок, "
            "или одну общую группу. Поддерживаются открытые и замкнутые кривые."
        ),
        align="left",
        height=42,
        wordWrap=True
    )
    cmds.button(
        WINDOW + "_parking_curves_export",
        label="ЭКСПОРТИРОВАТЬ КОНТУРЫ ПАРКОВОК",
        height=42,
        backgroundColor=(0.22, 0.43, 0.64),
        command=export_parking_curves
    )
    cmds.text(
        label=(
            "Экспорт заменяет весь предыдущий набор parkingCurves. В Overview контуры "
            "показываются отдельным переключаемым слоем «Парковки»; в режиме лыжника, дрона и оптимизации скрываются."
        ),
        align="left",
        height=44,
        wordWrap=True
    )
    cmds.setParent("..")
    cmds.setParent("..")


    # CAD cadastral boundaries — one or multiple source curves.
    cmds.frameLayout(
        WINDOW + "_cadastral_boundary_frame",
        label="CADASTRAL BOUNDARY · КАДАСТРОВАЯ ГРАНИЦА",
        collapsable=True,
        collapse=False,
        marginWidth=10,
        marginHeight=9,
        borderStyle="etchedIn"
    )
    cmds.columnLayout(adjustableColumn=True, rowSpacing=6)
    cmds.text(
        label=(
            "Выдели новую группу кадастровых NURBS/Bezier-кривых или несколько новых "
            "кривых. Экспортируются все подходящие curve shapes из выбранной иерархии. "
            "Перед записью появится подтверждение полной замены; открытые и замкнутые "
            "кривые поддерживаются."
        ),
        align="left",
        height=58,
        wordWrap=True
    )
    cmds.button(
        WINDOW + "_cadastral_boundary_export",
        label="ПОЛНОСТЬЮ ЗАМЕНИТЬ КАДАСТРОВЫЕ ГРАНИЦЫ",
        height=42,
        backgroundColor=(0.22, 0.43, 0.64),
        command=export_cadastral_boundary_curve
    )
    cmds.text(
        label=(
            "Это операция ПОЛНОЙ ЗАМЕНЫ, не добавление: прежние cadastralBoundary "
            "записи целиком удаляются. Экспортируются только curve shapes из текущего "
            "выделения, каждая отдельной записью. Старый sidecar перезаписывается "
            "атомарно; при отмене или ошибке прежние данные остаются без изменений."
        ),
        align="left",
        height=52,
        wordWrap=True
    )
    cmds.setParent("..")
    cmds.setParent("..")
    cmds.setParent("..")

    # TAB 5 — OTHER SCENE OBJECTS.
    cmds.setParent(tabs)
    models_tab = cmds.columnLayout(
        WINDOW + "_tab_models",
        adjustableColumn=True,
        rowSpacing=8,
        columnAttach=("both", 8)
    )
    cmds.text(
        label=(
            "ОБЪЕКТЫ СЦЕНЫ · ДОБАВЛЕНИЕ ПРОИЗВОЛЬНЫХ FBX / GLB. "
            "Для зданий используй отдельные команды на вкладке «Здания»."
        ),
        align="left",
        height=38,
        wordWrap=True,
        font="smallPlainLabelFont"
    )
    # 03 — scene assets: new export and replacement share one compact workflow.
    cmds.frameLayout(
        WINDOW + "_asset_frame",
        label="03  ·  МОДЕЛИ СЦЕНЫ  ·  FBX / GLB",
        collapsable=True,
        collapse=False,
        marginWidth=10,
        marginHeight=9,
        borderStyle="etchedIn"
    )
    cmds.columnLayout(adjustableColumn=True, rowSpacing=6)
    cmds.text(
        label=(
            "Добавь выбранную Maya-иерархию как новую модель или замени "
            "уже опубликованную модель проекта."
        ),
        align="left",
        height=32,
        wordWrap=True
    )
    asset_category_menu = cmds.optionMenuGrp(
        WINDOW + "_asset_category",
        label="Категория новой модели",
        columnWidth2=(145, 475)
    )
    for category_label in (
        "Авто по имени Maya",
        "Рельеф / склоны"
    ):
        cmds.menuItem(parent=asset_category_menu + "|OptionMenu", label=category_label)
    cmds.optionMenuGrp(
        WINDOW + "_asset_category",
        edit=True,
        value="Авто по имени Maya"
    )
    cmds.text(
        label=(
            "Для альтернативной насыпи или геометрии склона выбери «Рельеф / склоны»: "
            "категория не будет зависеть от имени корневой группы в Maya. "
            "Авто сохраняет прежнее распознавание по имени."
        ),
        align="left",
        height=38,
        wordWrap=True
    )
    asset_phase_menu = cmds.optionMenuGrp(
        WINDOW + "_asset_phase",
        label="Очередь новой модели",
        columnWidth2=(145, 475)
    )
    for phase_label in (
        "Авто по имени Maya",
        "Очередь 1",
        "Очередь 2",
        "Во всех очередях"
    ):
        cmds.menuItem(parent=asset_phase_menu + "|OptionMenu", label=phase_label)
    cmds.optionMenuGrp(
        WINDOW + "_asset_phase",
        edit=True,
        value="Авто по имени Maya"
    )
    cmds.text(
        label=(
            "Авто распознаёт Stage1 / Stage2 и Queue1 / Queue2 в имени root. "
            "Для отдельной геометрии второй очереди выбери «Очередь 2» вручную, "
            "если имя группы не содержит номер стадии."
        ),
        align="left",
        height=42,
        wordWrap=True
    )
    cmds.rowLayout(
        numberOfColumns=2,
        adjustableColumn=1,
        columnWidth2=(405, 230)
    )
    cmds.button(
        label="ДОБАВИТЬ НОВУЮ МОДЕЛЬ",
        height=36,
        backgroundColor=(0.20, 0.45, 0.32),
        command=export_scene
    )
    cmds.button(
        label="ОБНОВИТЬ СПИСОК МОДЕЛЕЙ",
        height=32,
        command=refresh_git_asset_list
    )
    cmds.setParent("..")
    cmds.setParent("..")
    cmds.setParent("..")

    # TAB 6 — FOREST / SURVEY.
    cmds.setParent(tabs)
    forest_tab = cmds.columnLayout(
        WINDOW + "_tab_forest",
        adjustableColumn=True,
        rowSpacing=8,
        columnAttach=("both", 8)
    )
    cmds.text(
        label="ЛЕС · МАРКЕРЫ ПОСАДКИ TORO / QGIS",
        align="left",
        height=25,
        font="smallBoldLabelFont"
    )
    # 03 — survey markers; intentionally collapsed until needed.
    cmds.frameLayout(
        WINDOW + "_tree_marker_frame",
        label="04  ·  TORO SURVEY  ·  МАРКЕРЫ ДЕРЕВЬЕВ",
        collapsable=True,
        collapse=True,
        marginWidth=10,
        marginHeight=8,
        borderStyle="etchedIn"
    )
    cmds.columnLayout(adjustableColumn=True, rowSpacing=6)
    cmds.text(
        label=(
            "Выдели полный набор замкнутых NURBS-кружков или QGIS tree-spawn "
            "Locators. Открытые кривые склонов и обычные Locators игнорируются."
        ),
        align="left",
        height=42,
        wordWrap=True
    )
    cmds.button(
        label="ЭКСПОРТИРОВАТЬ ПОЛНЫЙ НАБОР МАРКЕРОВ",
        height=38,
        backgroundColor=(0.22, 0.43, 0.64),
        command=export_tree_marker_positions
    )
    cmds.text(
        WINDOW + "_tree_marker_status",
        label="Набор tree markers ещё не экспортирован.",
        align="left",
        height=30,
        wordWrap=True
    )
    cmds.text(
        label=(
            "Экспорт заменяет весь предыдущий набор treeMarkers текущим выделением. "
            "Для Locators сохраняются координаты, для NURBS-кружков — центр и радиус."
        ),
        align="left",
        height=42,
        wordWrap=True
    )
    cmds.setParent("..")
    cmds.setParent("..")
    cmds.setParent("..")

    # TAB 7 — SKI LIFTS.
    cmds.setParent(tabs)
    lifts_tab = cmds.columnLayout(
        WINDOW + "_tab_lifts",
        adjustableColumn=True,
        rowSpacing=8,
        columnAttach=("both", 8)
    )
    cmds.text(
        label="ПОДЪЁМНИКИ · ШАБЛОНЫ FBX И ДАННЫЕ МАРШРУТОВ",
        align="left",
        height=25,
        font="smallBoldLabelFont"
    )
    # 05 — ski lift templates and route data.
    cmds.frameLayout(
        WINDOW + "_ski_lifts_frame",
        label="05  ·  SKI LIFTS  ·  ПОДЪЁМНИКИ",
        collapsable=True,
        collapse=False,
        marginWidth=10,
        marginHeight=9,
        borderStyle="etchedIn"
    )
    cmds.columnLayout(adjustableColumn=True, rowSpacing=6)
    cmds.text(
        label=(
            "Выбери JSON из EXPORT (Lift Station Builder 1.5.38+). "
            "Exporter автоматически найдёт три template roots, выгрузит общие FBX "
            "и запишет маршруты, матрицы, опоры, House flags и ветви троса в skiLifts."
        ),
        align="left",
        height=54,
        wordWrap=True
    )
    cmds.textFieldButtonGrp(
        WINDOW + "_lift_diagnostics",
        label="Diagnostics JSON",
        text=_option_string(OPTION_LIFT_DIAGNOSTICS, ""),
        buttonLabel="ВЫБРАТЬ…",
        buttonCommand=browse_lift_diagnostics,
        changeCommand=remember_lift_diagnostics_path,
        columnWidth3=(120, 430, 90)
    )
    cmds.text(
        WINDOW + "_lift_status",
        label="Сначала выбери JSON из EXPORT.",
        align="left",
        height=30,
        wordWrap=True
    )
    cmds.button(
        WINDOW + "_lift_export",
        label="ЭКСПОРТИРОВАТЬ ПОДЪЁМНИКИ В GRADE OPTIMIZER",
        height=42,
        backgroundColor=(0.20, 0.45, 0.32),
        command=export_ski_lifts
    )
    cmds.text(
        label=(
            "Создаёт lift_station.fbx, lift_support.fbx, lift_chair.fbx и обновляет "
            "clients/<slug>/scene.json. Повторный экспорт заменяет только эти три шаблона и skiLifts."
        ),
        align="left",
        height=42,
        wordWrap=True
    )
    cmds.setParent("..")
    cmds.setParent("..")
    cmds.setParent("..")

    cmds.tabLayout(tabs, edit=True, tabLabel=(buildings_tab, "Здания"))
    cmds.tabLayout(tabs, edit=True, tabLabel=(slopes_tab, "Склоны"))
    cmds.tabLayout(tabs, edit=True, tabLabel=(analysis_tab, "Анализ"))
    cmds.tabLayout(tabs, edit=True, tabLabel=(cad_tab, "CAD / Генплан"))
    cmds.tabLayout(tabs, edit=True, tabLabel=(models_tab, "Модели"))
    cmds.tabLayout(tabs, edit=True, tabLabel=(forest_tab, "Лес"))
    cmds.tabLayout(tabs, edit=True, tabLabel=(lifts_tab, "Подъёмники"))
    cmds.tabLayout(tabs, edit=True, selectTabIndex=3)
    cmds.setParent("..")

    cmds.separator(height=7, style="in")
    cmds.text(
        label=(
            "Exporter записывает изменения в локальный Git working tree. "
            "Проверь FBX и scene.json в GitHub Desktop, затем выполни Commit → Push."
        ),
        align="left",
        height=38,
        wordWrap=True
    )

    cmds.setParent("..")
    cmds.setParent("..")
    cmds.showWindow(WINDOW)
    remember_export_settings()
    refresh_git_asset_list()
    refresh_buildings_status()
    refresh_slope_curve_list()
    refresh_slope_optimization_status()
    refresh_lift_diagnostics_status()
    return WINDOW


# Maya Script Editor: execute this file, then call show().
