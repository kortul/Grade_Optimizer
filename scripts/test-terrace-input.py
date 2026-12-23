"""Run without Maya using a mesh API fixture."""
import ast
import json
import os
import tempfile
from pathlib import Path
from types import SimpleNamespace as NS

source = ast.parse(Path("maya/grade_optimizer_exporter.py").read_text(encoding="utf8"))
source.body = [n for n in source.body if isinstance(n, ast.FunctionDef)
               and n.name in ("_terrace_source", "_write_terrace_sources")]
exec(compile(source, "exporter", "exec"))
mesh = NS(getPoints=lambda space: [NS(x=x, y=y, z=0) for x,y in
                                   [(0,0),(100,0),(100,600),(0,600)]],
          getVertices=lambda: ([4], [0,1,2,3]),
          getTriangles=lambda: ([2], [0,1,2,0,2,3]))
om2 = NS(MSelectionList=lambda: NS(add=lambda p: None, getDagPath=lambda i: i),
         MFnMesh=lambda dag: mesh, MSpace=NS(kWorld=1))
find_working_group = lambda path: None
with tempfile.TemporaryDirectory() as folder:
    target = Path(folder) / "input.json"
    _write_terrace_sources(target, ["|A|run","|B|run","|A|run"])
    saved = target.read_bytes()
    a,b = json.loads(saved)["meshes"]
    assert a["sourcePath"] != b["sourcePath"]
    assert a["vertices"][2] == [1,6,0]
    assert a["faceCounts"] == [4] and a["triangleIndices"] == [0,1,2,0,2,3]
    mesh.getTriangles = lambda: ([0], [])
    try:
        _write_terrace_sources(target, ["|bad"])
    except RuntimeError:
        assert target.read_bytes() == saved and list(Path(folder).iterdir()) == [target]
    else:
        raise AssertionError("Invalid triangulation accepted")
