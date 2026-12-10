#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Pure naming tests for Maya slope-boundary groups; does not require Autodesk Maya."""
import importlib.util
import os
import sys
import types


ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXPORTER_PATH = os.path.join(ROOT, "maya", "grade_optimizer_exporter.py")

maya = types.ModuleType("maya")
maya.__path__ = []
cmds = types.ModuleType("maya.cmds")
mel = types.ModuleType("maya.mel")
api = types.ModuleType("maya.api")
api.__path__ = []
om2 = types.ModuleType("maya.api.OpenMaya")
maya.cmds = cmds
maya.mel = mel
maya.api = api
api.OpenMaya = om2
sys.modules.setdefault("maya", maya)
sys.modules.setdefault("maya.cmds", cmds)
sys.modules.setdefault("maya.mel", mel)
sys.modules.setdefault("maya.api", api)
sys.modules.setdefault("maya.api.OpenMaya", om2)

spec = importlib.util.spec_from_file_location("grade_optimizer_exporter_test", EXPORTER_PATH)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


# Queue 2 naming must override an inherited/stale Queue 1 assignment.
# This uses a tiny cmds mock, so it runs in CI without Autodesk Maya.
_queue_attributes = {
    "|Projected_Slope_Curves_GRP|Queue1|S2_A1": {
        "pcmQueue": "queue1",
        "pcmGroup": "Pistes",
        "pcmSourceCurve": "A1",
        "pcmSourceCurvePath": "|Source_Curves|A1",
    },
    "|Projected_Slope_Curves_GRP|Queue1|A1": {
        "pcmQueue": "queue1",
        "pcmGroup": "Pistes",
        "pcmSourceCurve": "A1",
        "pcmSourceCurvePath": "|Source_Curves|S2_A1",
    },
}
_queue_parents = {
    "|Projected_Slope_Curves_GRP|Queue1|S2_A1": ["|Projected_Slope_Curves_GRP|Queue1"],
    "|Projected_Slope_Curves_GRP|Queue1|A1": ["|Projected_Slope_Curves_GRP|Queue1"],
    "|Projected_Slope_Curves_GRP|Queue1": ["|Projected_Slope_Curves_GRP"],
    "|Projected_Slope_Curves_GRP": [],
}


def _fake_attribute_query(attribute, node, exists=False):
    return attribute in _queue_attributes.get(node, {})


def _fake_get_attr(plug):
    node, attribute = plug.rsplit(".", 1)
    return _queue_attributes.get(node, {}).get(attribute)


def _fake_list_relatives(node, parent=True, fullPath=True):
    return _queue_parents.get(node, [])


cmds.attributeQuery = _fake_attribute_query
cmds.getAttr = _fake_get_attr
cmds.listRelatives = _fake_list_relatives

for queue2_curve in (
    "|Projected_Slope_Curves_GRP|Queue1|S2_A1",
    "|Projected_Slope_Curves_GRP|Queue1|A1",
):
    metadata = module._slope_curve_group_metadata(queue2_curve)
    if metadata["queue"] != "queue2":
        raise AssertionError(
            "%s: S2_ must override inherited pcmQueue=queue1 / Queue1 parent; got %r"
            % (queue2_curve, metadata["queue"])
        )

assert module._slope_curve_is_queue2_variant(
    "A1", {"sourceName": "A1", "sourcePath": "|Source_Curves|S2_A1"}
)
assert module._slope_curve_display_name("S2_A1") == "A1"
assert module._slope_curve_export_id("S2_A1", "queue2", [{"id": "a1"}]) == "s2_a1"

cases = {
    "|Slope_Optimization_Boundaries_GRP|A1_Left|curveShape": ("A1", "left"),
    "|Slope_Optimization_Boundaries_GRP|A1_Right|curveShape": ("A1", "right"),
    "|Slope_Optimization_Boundaries_GRP|B1_Left_GRP|curveShape": ("B1", "left"),
    "|Slope_Optimization_Boundaries_GRP|B1_Right": ("B1", "right"),
    "|Slope_Optimization_Boundaries_GRP|A1_Left": ("A1", "left"),
    "|Slope_Optimization_Boundaries_GRP|A1|Left": ("A1", "left"),
    "|Slope_Optimization_Boundaries_GRP|A1|Right": ("A1", "right"),
    "|MAYA_WORKING_SCENE|Slope_Optimization_Boundaries_GRP|ns:A1_Left|curve": ("A1", "left"),
    "|MAYA_WORKING_SCENE|Slope_Optimization_Boundaries_GRP|A1|nested|Left": ("A1", "left"),
    "|Slope_Optimization_Boundaries_GRP|A1_Limit|curveShape": ("A1", "limit"),
}
for path, expected in cases.items():
    actual = module._slope_boundary_identity(path)
    if actual != expected:
        raise AssertionError("%s: expected %r, got %r" % (path, expected, actual))

try:
    module._slope_boundary_identity("|Slope_Optimization_Boundaries_GRP|Left")
except RuntimeError:
    pass
else:
    raise AssertionError("A bare Left under the shared root must not silently become a slope")

print("✓ Maya slope-boundary names: combined, direct-curve, namespaced, nested legacy and optional Limit")
print("✓ Maya slope queues: S2_ overrides Queue 1 parent/metadata, retains A1 display name and gets a separate s2_a1 ID")
