#!/usr/bin/env python3
"""Regression test for corner-preserving CAD polyline simplification."""
import ast
import math
from pathlib import Path

source = Path("maya/grade_optimizer_exporter.py").read_text(encoding="utf-8")
module = ast.parse(source, filename="grade_optimizer_exporter.py")
wanted = {
    "_point_segment_distance_squared_3d",
    "_turn_angle_degrees_3d",
    "_simplify_parking_curve_points",
}
nodes = [
    node for node in module.body
    if isinstance(node, ast.FunctionDef) and node.name in wanted
]
assert {node.name for node in nodes} == wanted, "Exporter geometry helpers are incomplete."
namespace = {
    "math": math,
    "PARKING_CURVE_SIMPLIFICATION_TOLERANCE_METERS": 0.01,
    "CAD_CURVE_PRESERVED_TURN_ANGLE_DEGREES": 8.0,
}
exec(compile(ast.Module(body=nodes, type_ignores=[]),
             "grade_optimizer_curve_helpers", "exec"), namespace)

simplify = namespace["_simplify_parking_curve_points"]
turn_angle = namespace["_turn_angle_degrees_3d"]
distance_squared = namespace["_point_segment_distance_squared_3d"]

# Two 90-degree bends sit only 2.5 mm from the end-to-end chord.
# Plain 1 cm RDP would erase them; the corner-aware version must keep them.
sharp = [
    (0.0, 0.0, 0.0),
    (0.25, 0.0, 0.0),
    (0.50, 0.0, 0.0),
    (0.50, 0.005, 0.0),
    (0.75, 0.005, 0.0),
    (1.0, 0.005, 0.0),
]
assert turn_angle(sharp[1], sharp[2], sharp[3]) > 89.0
assert turn_angle(sharp[2], sharp[3], sharp[4]) > 89.0
simplified = simplify(sharp)
assert sharp[2] in simplified, "The first sharp corner was smoothed away."
assert sharp[3] in simplified, "The second sharp corner was smoothed away."
assert simplified[0] == sharp[0] and simplified[-1] == sharp[-1]
assert len(simplified) == 4, "Only the two corners and endpoints should remain."

# Verify redundant samples on a nearly straight curve are still removed.
straight = [
    (index * 0.1, 0.0001 * math.sin(index * 0.07), 0.0)
    for index in range(201)
]
straight_result = simplify(straight)
assert len(straight_result) <= 3, "Straight CAD samples were not simplified."
maximum_error_squared = 0.0
segment_index = 0
for point in straight:
    while (segment_index + 1 < len(straight_result) - 1 and
           point[0] > straight_result[segment_index + 1][0]):
        segment_index += 1
    maximum_error_squared = max(
        maximum_error_squared,
        distance_squared(
            point, straight_result[segment_index],
            straight_result[min(segment_index + 1, len(straight_result) - 1)]
        )
    )
assert math.sqrt(maximum_error_squared) <= 0.01 + 1e-9

print("✓ CAD curve simplification preserves sharp corners and reduces straight samples")
