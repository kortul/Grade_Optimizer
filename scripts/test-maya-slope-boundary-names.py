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
