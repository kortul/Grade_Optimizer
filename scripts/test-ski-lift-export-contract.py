"""Focused tests for the Maya -> Grade Optimizer ski-lift export contract.

The production exporter is loaded by Maya, so this test extracts only its
pure-Python branch/count helpers from the source AST and runs them without
mocking the Maya scene or importing Maya modules.
"""
import ast
import math
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "maya" / "grade_optimizer_exporter.py"
SCHEMA_PATH = ROOT / "scene-manifest.schema.json"
SAMPLE_LIFTS_PATH = ROOT / "clients" / "alpine-resort" / "data" / "ski-lifts.json"
TREE = ast.parse(SOURCE.read_text(encoding="utf-8"))
WANTED = {
    "_lift_chair_counts_for_branches",
    "_lift_branch_ranges_from_builder",
    "_lift_expected_chair_count",
    "_lift_normalize_chair_direction",
    "_lift_effective_chair_invert_front",
    "_lift_chair_travel_direction",
}
NODES = [
    node for node in TREE.body
    if isinstance(node, ast.FunctionDef) and node.name in WANTED
]
assert {node.name for node in NODES} == WANTED

NAMESPACE = {"math": math}
exec(compile(ast.Module(body=NODES, type_ignores=[]), str(SOURCE), "exec"), NAMESPACE)
split_count = NAMESPACE["_lift_chair_counts_for_branches"]
read_ranges = NAMESPACE["_lift_branch_ranges_from_builder"]
spacing_count = NAMESPACE["_lift_expected_chair_count"]
normalize_direction = NAMESPACE["_lift_normalize_chair_direction"]
effective_invert_front = NAMESPACE["_lift_effective_chair_invert_front"]
travel_direction = NAMESPACE["_lift_chair_travel_direction"]


def test_total_pair_count_is_split_across_branches():
    assert split_count(40, [100.0, 50.0]) == [26, 14]
    assert sum(split_count(41, [75.0, 25.0])) == 41
    assert split_count(1, [25.0, 20.0]) == [1, 0]
    assert split_count(40, [0.0, 25.0]) == [0, 40]


def test_authoritative_builder_ranges_do_not_depend_on_cv_start_order():
    cable = {
        "branchRanges": {
            "schemaVersion": 1,
            "units": "meters",
            "coordinateFrame": "final-cable-polyline",
            "routes": {
                "lower_to_upper": {
                    "startDistanceMeters": 135.0,
                    "endDistanceMeters": 415.0,
                    "direction": 1,
                },
                "upper_to_lower": {
                    "startDistanceMeters": 620.0,
                    "endDistanceMeters": 930.0,
                    "direction": 1,
                },
            },
        }
    }
    ranges = read_ranges("Stage1_Center_Left", cable)
    assert ranges == [
        {
            "id": "lower_to_upper",
            "startDistanceMeters": 135.0,
            "endDistanceMeters": 415.0,
            "lengthMeters": 280.0,
            "direction": 1,
        },
        {
            "id": "upper_to_lower",
            "startDistanceMeters": 620.0,
            "endDistanceMeters": 930.0,
            "lengthMeters": 310.0,
            "direction": 1,
        },
    ]


def test_old_reports_without_builder_branch_ranges_are_rejected_with_upgrade_message():
    try:
        read_ranges("Lift Pair", {"curves": []})
    except RuntimeError as exc:
        message = str(exc)
        assert "1.5.49" in message
        assert "CREATE CABLE CURVE" in message
    else:
        raise AssertionError("Exporter must not guess branch order from a legacy report.")


def _resolve_schema_ref(root, reference):
    node = root
    for part in reference.removeprefix("#/").split("/"):
        part = part.replace("~1", "/").replace("~0", "~")
        node = node[part]
    return node


def _assert_schema_object_keys(value, schema, root_schema, path):
    if "$ref" in schema:
        schema = _resolve_schema_ref(root_schema, schema["$ref"])
    if isinstance(value, dict) and schema.get("type") == "object":
        properties = schema.get("properties") or {}
        unknown = set(value) - set(properties)
        if schema.get("additionalProperties") is False:
            assert not unknown, "{} has undeclared properties: {}".format(path, sorted(unknown))
        missing = set(schema.get("required") or []) - set(value)
        assert not missing, "{} is missing required properties: {}".format(path, sorted(missing))
        for key, child in value.items():
            if key in properties:
                _assert_schema_object_keys(
                    child, properties[key], root_schema, "{}.{}".format(path, key)
                )
    elif isinstance(value, list) and schema.get("type") == "array":
        item_schema = schema.get("items") or {}
        for index, child in enumerate(value):
            _assert_schema_object_keys(
                child, item_schema, root_schema, "{}[{}]".format(path, index)
            )


def test_checked_in_ski_lift_manifest_matches_declared_schema_keys():
    schema = __import__("json").loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    sample = __import__("json").loads(SAMPLE_LIFTS_PATH.read_text(encoding="utf-8"))
    ski_schema = schema["properties"]["skiLifts"]
    _assert_schema_object_keys(sample, ski_schema, schema, "skiLifts")
    for route in sample.get("routes", []):
        distribution = route.get("chairDistributionAtExport") or {}
        branch_ranges = route.get("cable", {}).get("branchRanges") or []
        assert branch_ranges, "Every published lift route must include cable branch ranges."
        effective_flip = bool(distribution.get("invert_front", False)) ^ (
            distribution.get("direction", "clockwise") == "counterclockwise"
        )
        expected_direction = int(branch_ranges[0].get("direction", 1)) * (
            -1 if effective_flip else 1
        )
        assert route.get("chairTravelDirection") == expected_direction, (
            "{} chair travel must follow its exported front orientation".format(route.get("name"))
        )

    route_schema = schema["$defs"]["liftRoute"]["properties"]
    distribution_schema = schema["$defs"]["liftDistribution"]["properties"]
    branch_schema = schema["$defs"]["liftBranchRange"]["properties"]
    assert all(key in route_schema for key in (
        "terrainCorridor", "chairTravelDirection", "chairBranchCountsAtExport"
    ))
    assert all(key in distribution_schema for key in ("direction", "invert_front"))
    assert "direction" in branch_schema


def test_pair_chair_direction_is_preserved_and_maps_to_runtime_sign():
    # Keep the pre-existing default unchanged: CLOCKWISE matches the old
    # Invert Front behavior. Counter-clockwise reverses it for this pair only.
    assert normalize_direction(None) == "clockwise"
    assert normalize_direction("not-a-direction") == "clockwise"
    assert normalize_direction("counterclockwise") == "counterclockwise"

    clockwise = {"direction": "clockwise", "invert_front": False}
    counterclockwise = {"direction": "counterclockwise", "invert_front": False}
    inverted = {"direction": "clockwise", "invert_front": True}
    both_flipped = {"direction": "counterclockwise", "invert_front": True}

    assert effective_invert_front(clockwise) is False
    assert effective_invert_front(counterclockwise) is True
    assert effective_invert_front(inverted) is True
    assert effective_invert_front(both_flipped) is False

    assert travel_direction(1, clockwise) == 1
    assert travel_direction(1, counterclockwise) == -1
    assert travel_direction(1, inverted) == -1
    assert travel_direction(1, both_flipped) == 1
    assert travel_direction(-1, clockwise) == -1
    assert travel_direction(-1, counterclockwise) == 1


def test_spacing_count_remains_independent_for_each_branch():
    settings = {
        "mode": "spacing",
        "end_offset_m": 15.0,
        "phase_m": 0.0,
        "spacing_m": 12.0,
    }
    assert spacing_count(120.0, settings) == 8
    assert spacing_count(30.0, settings) == 1


if __name__ == "__main__":
    test_total_pair_count_is_split_across_branches()
    test_authoritative_builder_ranges_do_not_depend_on_cv_start_order()
    test_old_reports_without_builder_branch_ranges_are_rejected_with_upgrade_message()
    test_spacing_count_remains_independent_for_each_branch()
    test_pair_chair_direction_is_preserved_and_maps_to_runtime_sign()
    test_checked_in_ski_lift_manifest_matches_declared_schema_keys()
    print("Ski-lift export contract tests passed.")
