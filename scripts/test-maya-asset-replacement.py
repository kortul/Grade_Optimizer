#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Regression tests for the Maya Exporter's client-model replacement inventory."""
import importlib.util
import json
import math
from pathlib import Path
import sys
import tempfile
import types


def _load_exporter_with_maya_stubs():
    """The inventory and manifest helpers do not need a running Maya session."""
    maya_package = types.ModuleType("maya")
    maya_package.__path__ = []
    cmds_module = types.ModuleType("maya.cmds")
    mel_module = types.ModuleType("maya.mel")
    api_package = types.ModuleType("maya.api")
    api_package.__path__ = []
    open_maya_module = types.ModuleType("maya.api.OpenMaya")

    maya_package.cmds = cmds_module
    maya_package.mel = mel_module
    maya_package.api = api_package
    api_package.OpenMaya = open_maya_module
    sys.modules.update({
        "maya": maya_package,
        "maya.cmds": cmds_module,
        "maya.mel": mel_module,
        "maya.api": api_package,
        "maya.api.OpenMaya": open_maya_module,
    })

    exporter_path = Path(__file__).resolve().parents[1] / "maya" / "grade_optimizer_exporter.py"
    spec = importlib.util.spec_from_file_location("grade_optimizer_exporter_test", str(exporter_path))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)

    cmds_module.currentUnit = lambda **kwargs: "cm"
    cmds_module.file = lambda **kwargs: "stage1_replacement.ma"
    cmds_module.about = lambda **kwargs: "2026"
    module._selected_transforms = lambda: []
    return module


def _write_bytes(path, payload):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(payload)


def _distance_squared_to_segment(point, start, end):
    ab = [float(end[i]) - float(start[i]) for i in range(3)]
    ap = [float(point[i]) - float(start[i]) for i in range(3)]
    denominator = sum(value * value for value in ab)
    if denominator <= 1e-24:
        return sum(value * value for value in ap)
    t = max(0.0, min(1.0, sum(ap[i] * ab[i] for i in range(3)) / denominator))
    return sum((ap[i] - t * ab[i]) ** 2 for i in range(3))


def _distance_to_polyline(point, polyline):
    return math.sqrt(min(
        _distance_squared_to_segment(point, polyline[index], polyline[index + 1])
        for index in range(len(polyline) - 1)
    ))


def test_parking_curve_simplification(exporter):
    tolerance = exporter.PARKING_CURVE_SIMPLIFICATION_TOLERANCE_METERS
    straight = [[index * 0.01, 0.0, 0.0] for index in range(1001)]
    straight_result = exporter._simplify_parking_curve_points(straight, tolerance)
    assert len(straight_result) == 2, "straight oversampled curves should collapse to endpoints"

    corner = [[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [1.0, 0.0, 1.0]]
    assert exporter._simplify_parking_curve_points(corner, tolerance) == corner

    curved = [
        [index * 0.01, 0.025 * math.sin(index * 0.035), 0.015 * math.sin(index * 0.021)]
        for index in range(1001)
    ]
    curved_result = exporter._simplify_parking_curve_points(curved, tolerance)
    assert curved_result[0] == curved[0] and curved_result[-1] == curved[-1]
    assert len(curved_result) < len(curved), "smooth curves should be simplified"
    assert all(_distance_to_polyline(point, curved_result) <= tolerance + 1e-9 for point in curved)

    closed = [
        [math.cos(index * math.tau / 256.0), 0.0, math.sin(index * math.tau / 256.0)]
        for index in range(257)
    ]
    closed_result = exporter._simplify_parking_curve_points(closed, tolerance)
    assert closed_result[0] == closed[0] and closed_result[-1] == closed[-1]
    assert len(closed_result) >= 5, "closed contours must retain their loop shape"
    assert all(_distance_to_polyline(point, closed_result) <= tolerance + 1e-9 for point in closed)

    assert exporter._simplify_parking_curve_points([], tolerance) == []
    try:
        exporter._simplify_parking_curve_points(straight, -0.01)
    except ValueError:
        pass
    else:
        raise AssertionError("negative simplification tolerances must be rejected")



def test_orphaned_known_sidecars_survive_unrelated_scene_writes(exporter):
    """A stale scene.json must rediscover sidecar files that still exist on disk."""
    with tempfile.TemporaryDirectory() as temporary:
        repo = Path(temporary)
        client_dir = repo / "clients" / "alpine-resort"
        data_dir = client_dir / "data"
        data_dir.mkdir(parents=True)
        parking_payload = {
            "schemaVersion": "1.0",
            "source": "maya-nurbs-bezier-parking-curves",
            "curves": [{
                "id": "parking_test",
                "name": "Parking test",
                "points": [[0.0, 0.0, 0.0], [1.0, 0.0, 0.0]]
            }]
        }
        parking_path = data_dir / "parking-curves.json"
        parking_path.write_text(
            json.dumps(parking_payload, ensure_ascii=False),
            encoding="utf-8"
        )
        scene_path = client_dir / "scene.json"
        scene_path.write_text(json.dumps({
            "schemaVersion": "1.0",
            "clientId": "alpine-resort",
            "assets": [],
            # Simulate an older/stale manifest that lost the parkingCurves key.
            "dataFiles": {"slopeCurves": "data/slope-curves.json"}
        }), encoding="utf-8")

        slug, loaded_scene_path, manifest, assets = exporter._read_client_scene(str(repo))
        assert slug == "alpine-resort"
        assert loaded_scene_path == str(scene_path)
        assert assets == []
        assert manifest["parkingCurves"] == parking_payload
        assert manifest["dataFiles"]["parkingCurves"] == "data/parking-curves.json"

        exporter._write_scene_manifest_atomic(
            str(scene_path), manifest, ".sidecar-preservation.tmp"
        )
        saved_manifest = json.loads(scene_path.read_text(encoding="utf-8"))
        saved_parking = json.loads(parking_path.read_text(encoding="utf-8"))
        assert saved_manifest["dataFiles"]["parkingCurves"] == "data/parking-curves.json"
        assert saved_parking == parking_payload

def main():
    exporter = _load_exporter_with_maya_stubs()
    test_parking_curve_simplification(exporter)
    test_orphaned_known_sidecars_survive_unrelated_scene_writes(exporter)

    # Batch slope-curve replacement resolves selected projected curves by
    # unique short name, while retaining the matching scene.json record index.
    slope_records = [
        {"id": "slope_c", "name": "C", "sourcePath": "|Original_Curves|C"},
        {"id": "slope_u1", "name": "U1", "sourcePath": "|Original_Curves|U1"},
    ]
    matches, errors = exporter._match_selected_slope_curves_by_name(
        ["|Projected_Slope_Curves_GRP|ns:C", "|Projected_Slope_Curves_GRP|U1"],
        slope_records,
    )
    assert not errors, errors
    assert matches == [
        ("|Projected_Slope_Curves_GRP|ns:C", 0),
        ("|Projected_Slope_Curves_GRP|U1", 1),
    ]

    # Missing and ambiguous names must be reported rather than guessed.
    matches, errors = exporter._match_selected_slope_curves_by_name(
        ["|Projected_Slope_Curves_GRP|MISSING"], slope_records
    )
    assert not matches and len(errors) == 1 and "MISSING" in errors[0]

    ambiguous_records = [
        {"id": "a1", "name": "A1", "sourcePath": "|Original_A|A1"},
        {"id": "a1_duplicate", "name": "A1", "sourcePath": "|Original_B|A1"},
    ]
    matches, errors = exporter._match_selected_slope_curves_by_name(
        ["|Projected_Slope_Curves_GRP|A1"], ambiguous_records
    )
    assert not matches and len(errors) == 1 and "неоднозначно" in errors[0]

    matches, errors = exporter._match_selected_slope_curves_by_name(
        ["|Projected_A|C", "|Projected_B|C"], slope_records
    )
    assert not matches and len(errors) == 1 and "одну и ту же кривую назначения" in errors[0]

    # Identically named Queue 1 / Queue 2 curves are matched by their exact
    # full DAG paths, not collapsed into one short-name bucket.
    same_name_records = [
        {
            "id": "a1",
            "name": "A1",
            "sourcePath": "|Projected_Slope_Curves_GRP|Queue_1|A1",
            "sourceUuid": "uuid-queue-1-a1",
        },
        {
            "id": "a1_queue2",
            "name": "A1",
            "sourcePath": "|Projected_Slope_Curves_GRP|Queue_2|A1",
            "sourceUuid": "uuid-queue-2-a1",
        },
    ]
    matches, errors = exporter._match_selected_slope_curves_by_name(
        [
            "|Projected_Slope_Curves_GRP|Queue_1|A1",
            "|Projected_Slope_Curves_GRP|Queue_2|A1",
        ],
        same_name_records,
    )
    assert not errors, errors
    assert matches == [
        ("|Projected_Slope_Curves_GRP|Queue_1|A1", 0),
        ("|Projected_Slope_Curves_GRP|Queue_2|A1", 1),
    ]

    # Project Curves provenance disambiguates same-named original curves,
    # even when their generated outputs have different UUIDs and DAG paths.
    provenance_records = [
        {
            "id": "source_a1_q1", "name": "A1",
            "sourcePath": "|Old_Projected|Queue_1|A1",
            "sourceUuid": "old-projected-uuid-q1",
            "projectorSourcePath": "|Source_Q1|A1",
            "projectorSourceUuid": "source-uuid-q1",
        },
        {
            "id": "source_a1_q2", "name": "A1",
            "sourcePath": "|Old_Projected|Queue_2|A1",
            "sourceUuid": "old-projected-uuid-q2",
            "projectorSourcePath": "|Source_Q2|A1",
            "projectorSourceUuid": "source-uuid-q2",
        },
    ]
    projected_curves = [
        "|Projected_Slope_Curves_GRP|Queue_1|A1",
        "|Projected_Slope_Curves_GRP|Queue_2|A1",
    ]
    provenance_by_path = {
        projected_curves[0]: {
            "sourceUuid": "source-uuid-q1", "sourcePath": "|Source_Q1|A1",
            "sourceName": "A1", "projectedUuid": "new-projected-uuid-q1",
            "projectedPath": projected_curves[0],
        },
        projected_curves[1]: {
            "sourceUuid": "source-uuid-q2", "sourcePath": "|Source_Q2|A1",
            "sourceName": "A1", "projectedUuid": "new-projected-uuid-q2",
            "projectedPath": projected_curves[1],
        },
    }
    original_provenance_reader = exporter._slope_curve_provenance
    exporter._slope_curve_provenance = lambda curve: provenance_by_path[curve]
    try:
        matches, errors = exporter._match_selected_slope_curves_by_name(
            projected_curves, provenance_records
        )
    finally:
        exporter._slope_curve_provenance = original_provenance_reader
    assert not errors, errors
    assert matches == [(projected_curves[0], 0), (projected_curves[1], 1)]

    # Curves not yet present in the sidecar are added during root-group sync,
    # rather than aborting the whole operation.
    new_curve = "|Projected_Slope_Curves_GRP|Queue_2|B0"
    original_provenance_reader = exporter._slope_curve_provenance
    exporter._slope_curve_provenance = lambda curve: {
        "sourceUuid": "source-uuid-b0",
        "sourcePath": "|Source_Curves|B0",
        "sourceName": "B0",
        "projectedUuid": "projected-uuid-b0",
        "projectedPath": new_curve,
    }
    try:
        matches, errors = exporter._match_selected_slope_curves_by_name(
            [new_curve], provenance_records, allow_new=True
        )
    finally:
        exporter._slope_curve_provenance = original_provenance_reader
    assert not errors, errors
    assert matches == [(new_curve, None)]

    # When only Queue 1 A1 exists in an older sidecar but the selected root
    # now contains Queue 1 and Queue 2 variants, update the old entry once and
    # add the second variant instead of colliding both against one record.
    one_old_a1 = [{
        "id": "a1", "name": "A1",
        "sourcePath": "|Old_Project_Output|Queue_1|A1",
        "sourceUuid": "old-output-a1-q1",
        "queue": "queue1", "outlinerGroup": "Mound 1 Center",
    }]
    a1_q1 = "|Projected_Slope_Curves_GRP|Queue_1|A1"
    a1_q2 = "|Projected_Slope_Curves_GRP|Queue_2|A1"
    a1_provenance = {
        a1_q1: {
            "sourceUuid": "source-a1-q1", "sourcePath": "|Source_Q1|A1",
            "sourceName": "A1", "projectedUuid": "new-output-a1-q1",
            "projectedPath": a1_q1,
        },
        a1_q2: {
            "sourceUuid": "source-a1-q2", "sourcePath": "|Source_Q2|A1",
            "sourceName": "A1", "projectedUuid": "new-output-a1-q2",
            "projectedPath": a1_q2,
        },
    }
    original_provenance_reader = exporter._slope_curve_provenance
    original_group_reader = exporter._slope_curve_group_metadata
    exporter._slope_curve_provenance = lambda curve: a1_provenance[curve]
    exporter._slope_curve_group_metadata = lambda curve, **kwargs: (
        {"queue": "queue1", "group": "Mound 1 Center"}
        if curve == a1_q1 else {"queue": "queue2", "group": "Mound 2"}
    )
    try:
        matches, errors = exporter._match_selected_slope_curves_by_name(
            [a1_q1, a1_q2], one_old_a1, allow_new=True
        )
    finally:
        exporter._slope_curve_provenance = original_provenance_reader
        exporter._slope_curve_group_metadata = original_group_reader
    assert not errors, errors
    assert matches == [(a1_q1, 0), (a1_q2, None)]

    # A projected curve can move from Queue_2 to Shared while keeping its
    # transform UUID. UUID matching survives the changed DAG path.
    cmds = exporter.cmds
    original_ls_for_matcher = getattr(cmds, "ls", None)
    uuid_by_path = {"|Projected_Slope_Curves_GRP|Shared|A1": "uuid-queue-2-a1"}
    cmds.ls = lambda node, uuid=False, **kwargs: (
        [uuid_by_path[node]] if uuid and node in uuid_by_path else []
    )
    try:
        matches, errors = exporter._match_selected_slope_curves_by_name(
            ["|Projected_Slope_Curves_GRP|Shared|A1"],
            same_name_records,
        )
    finally:
        if original_ls_for_matcher is None:
            delattr(cmds, "ls")
        else:
            cmds.ls = original_ls_for_matcher
    assert not errors, errors
    assert matches == [("|Projected_Slope_Curves_GRP|Shared|A1", 1)]

    assert exporter._slope_curve_export_id(
        "A1", "queue2", [{"id": "a1"}]
    ) == "a1_queue2"

    # Project Curve on Meshes writes queue/group tags to both the generated
    # curve and its queue/category ancestors. The exporter must prefer the DAG
    # grouping so a re-parented/reprojected curve goes to the right scene queue.
    cmds = exporter.cmds
    original_attribute_query = getattr(cmds, "attributeQuery", None)
    original_get_attr = getattr(cmds, "getAttr", None)
    original_list_relatives = getattr(cmds, "listRelatives", None)
    attribute_values = {
        "|Projected_Slope_Curves_GRP|Queue_1": {"pcmQueue": "queue1"},
        "|Projected_Slope_Curves_GRP|Queue_1|Mound_1_Center": {
            "pcmQueue": "queue1",
            "pcmGroup": "Mound 1 Center",
        },
        "|Projected_Slope_Curves_GRP|Queue_2": {"pcmQueue": "queue2"},
        "|Projected_Slope_Curves_GRP|Queue_2|Mound_2": {
            "pcmQueue": "queue2",
            "pcmGroup": "Mound 2",
        },
        "|Projected_Slope_Curves_GRP|Queue_1|Mound_1_Center|A1": {
            "pcmQueue": "queue1",
            "pcmGroup": "Mound 1 Center",
        },
        "|Projected_Slope_Curves_GRP|Queue_2|Mound_2|H1": {
            "pcmQueue": "queue2",
            "pcmGroup": "Mound 2",
        },
    }
    parent_paths = {
        "|Projected_Slope_Curves_GRP|Queue_1|Mound_1_Center|A1": [
            "|Projected_Slope_Curves_GRP|Queue_1|Mound_1_Center"
        ],
        "|Projected_Slope_Curves_GRP|Queue_1|Mound_1_Center": [
            "|Projected_Slope_Curves_GRP|Queue_1"
        ],
        "|Projected_Slope_Curves_GRP|Queue_1": [
            "|Projected_Slope_Curves_GRP"
        ],
        "|Projected_Slope_Curves_GRP|Queue_2|Mound_2|H1": [
            "|Projected_Slope_Curves_GRP|Queue_2|Mound_2"
        ],
        "|Projected_Slope_Curves_GRP|Queue_2|Mound_2": [
            "|Projected_Slope_Curves_GRP|Queue_2"
        ],
        "|Projected_Slope_Curves_GRP|Queue_2": [
            "|Projected_Slope_Curves_GRP"
        ],
        "|Projected_Slope_Curves_GRP": [],
    }
    cmds.attributeQuery = lambda attribute, node, exists=False: attribute in attribute_values.get(node, {})
    cmds.getAttr = lambda plug: attribute_values[plug.rsplit(".", 1)[0]][plug.rsplit(".", 1)[1]]
    cmds.listRelatives = lambda node, parent=False, fullPath=False, **kwargs: (
        parent_paths.get(node, []) if parent else []
    )
    queue_one_metadata = exporter._slope_curve_group_metadata(
        "|Projected_Slope_Curves_GRP|Queue_1|Mound_1_Center|A1"
    )
    assert queue_one_metadata == {"queue": "queue1", "group": "Mound 1 Center"}
    queue_two_metadata = exporter._slope_curve_group_metadata(
        "|Projected_Slope_Curves_GRP|Queue_2|Mound_2|H1"
    )
    assert queue_two_metadata == {"queue": "queue2", "group": "Mound 2"}
    if original_attribute_query is None:
        delattr(cmds, "attributeQuery")
    else:
        cmds.attributeQuery = original_attribute_query
    if original_get_attr is None:
        delattr(cmds, "getAttr")
    else:
        cmds.getAttr = original_get_attr
    if original_list_relatives is None:
        delattr(cmds, "listRelatives")
    else:
        cmds.listRelatives = original_list_relatives
    with tempfile.TemporaryDirectory(prefix="go-maya-replacement-") as temp_root:
        repo = Path(temp_root)
        client_dir = repo / "clients" / "test-resort"
        models = client_dir / "models"
        models.mkdir(parents=True)
        scene_path = client_dir / "scene.json"

        glb_payload = b"glb-source-model"
        old_fbx_payload = b"old-fbx-model-for-replacement"
        regular_fbx_payload = b"existing-fbx-model"
        _write_bytes(models / "slopes_stage1.glb", glb_payload)
        _write_bytes(models / "slopes_stage1.fbx", old_fbx_payload)
        _write_bytes(models / "station.fbx", regular_fbx_payload)
        _write_bytes(models / "unsupported.obj", b"obj-model")

        manifest = {
            "schemaVersion": "1.0",
            "clientId": "test-resort",
            "assets": [
                {
                    "id": "slopes_stage1",
                    "name": "Slopes_Stage1",
                    "file": "models/slopes_stage1.glb",
                    "category": "slope",
                    "phase": "stage_1",
                    "activeTerrain": False,
                    "visible": True,
                    "transform": {"position": [0, 0, 0], "rotation": [0, 0, 0], "scale": [0.01, 0.01, 0.01]},
                    "collision": False,
                    "forestBlocker": True,
                    "nodeVisibility": [],
                    "nodeMetadata": [],
                },
                {
                    "id": "station",
                    "name": "Station",
                    "file": "models/station.fbx",
                    "category": "building",
                    "phase": "always",
                },
                {
                    "id": "unsupported",
                    "name": "Unsupported",
                    "file": "models/unsupported.obj",
                    "category": "prop",
                },
                {
                    "id": "missing",
                    "name": "Missing FBX",
                    "file": "models/missing.fbx",
                    "category": "prop",
                },
            ],
        }
        scene_path.write_text(json.dumps(manifest), encoding="utf-8")

        client_slug, assets, unsupported_count, missing_count = exporter.list_replaceable_client_assets(str(repo))
        assert client_slug == "test-resort"
        assert {asset["id"] for asset in assets} == {"slopes_stage1", "station"}
        assert unsupported_count == 1, "unsupported formats should be counted but excluded"
        assert missing_count == 1, "missing source models should be counted but excluded"

        stage1 = next(asset for asset in assets if asset["id"] == "slopes_stage1")
        assert stage1["_relative_file"] == "models/slopes_stage1.glb"
        assert stage1["_replacement_relative_file"] == "models/slopes_stage1.fbx"
        assert stage1["_format_conversion"] == "GLB → FBX"
        assert stage1["_model_path"] == str(models / "slopes_stage1.glb")
        assert stage1["_replacement_model_path"] == str(models / "slopes_stage1.fbx")
        assert stage1["_size_bytes"] == len(glb_payload)
        assert "GLB → FBX" in stage1["_label"]

        station = next(asset for asset in assets if asset["id"] == "station")
        assert station["_relative_file"] == "models/station.fbx"
        assert station["_replacement_relative_file"] == "models/station.fbx"
        assert station["_format_conversion"] == ""

        # A GLB replacement keeps the same asset ID and Web Editor settings,
        # writes a same-stem FBX, and changes only the manifest's file pointer.
        export_info = exporter.prepare_client_asset_export(
            str(repo),
            [{"name": "New_Stage1_Root", "materials": ["Snow_MAT"]}],
            [],
            replace_asset_id="slopes_stage1",
        )
        assert export_info["asset_id"] == "slopes_stage1"
        assert export_info["source_relative_file"] == "models/slopes_stage1.glb"
        assert export_info["relative_file"] == "models/slopes_stage1.fbx"
        assert export_info["format_conversion"] == "GLB → FBX"
        assert export_info["model_path"] == str(models / "slopes_stage1.fbx")
        assert export_info["existing_size_bytes"] == len(old_fbx_payload)
        assert export_info["source_size_bytes"] == len(glb_payload)
        stage1_entry = next(asset for asset in export_info["manifest"]["assets"] if asset["id"] == "slopes_stage1")
        assert stage1_entry["file"] == "models/slopes_stage1.fbx"
        assert stage1_entry["name"] == "Slopes_Stage1"
        assert stage1_entry["category"] == "slope"
        assert stage1_entry["phase"] == "stage_1"
        assert stage1_entry["activeTerrain"] is False
        assert stage1_entry["forestBlocker"] is True
        assert stage1_entry["transform"]["scale"] == [0.01, 0.01, 0.01]
        assert (models / "slopes_stage1.glb").read_bytes() == glb_payload, "the original GLB must be preserved"
        assert export_info["temporary_model_path"].endswith(".fbx.exporting.fbx")

        # An ordinary FBX target retains its existing output path.
        station_info = exporter.prepare_client_asset_export(
            str(repo),
            [{"name": "New_Station_Root", "materials": []}],
            [],
            replace_asset_id="station",
        )
        assert station_info["relative_file"] == "models/station.fbx"
        assert station_info["format_conversion"] == ""
        assert station_info["model_path"] == str(models / "station.fbx")

        # Paths outside the client models directory must remain rejected.
        try:
            exporter._resolve_replacement_fbx_target(str(client_dir), "../outside.glb")
        except RuntimeError:
            pass
        else:
            raise AssertionError("path traversal must be rejected")

    print("✓ Maya exporter: projected curve queue and Outliner-group hierarchy is exported correctly")
    print("✓ Maya exporter: batch slope-curve replacement matches projected NURBS curves by unique name")
    print("✓ Maya exporter: missing and ambiguous slope-curve names safely abort batch matching")
    print("✓ Maya exporter: GLB assets appear in replacement inventory and convert safely to sibling FBX")
    print("✓ Maya exporter: Stage1 ID, phase, placement and Web Editor flags survive GLB→FBX replacement")
    print("✓ Maya exporter: original GLB remains available as rollback; FBX replacements keep their path")


if __name__ == "__main__":
    main()
