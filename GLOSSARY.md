# Grade Optimizer

Grade Optimizer is an interactive 3D platform for spatial planning and analysis of ski resorts. It brings terrain, slope alternatives, and resort infrastructure into a shared project environment so teams can inspect and compare spatial options.

## Language

**Grade Optimizer**:
The platform used to explore, plan, analyze, and compare the spatial design of a ski resort.
_Avoid_: 3D viewer, Sketchfab clone, geotechnical calculation system.

**Source Geometry**:
The authored 3D shape of project objects, maintained in the project's designated modelling source. Maya is the current source for resort terrain, slopes, and other authored geometry.
_Avoid_: Browser-authored replacement geometry when referring to the canonical source.

**Scene Composition**:
The set of project assets and the way they are organized, placed, categorized, and configured together. It is distinct from the underlying authored shape of each asset.
_Avoid_: Source geometry.

**Engineering Analysis**:
A class of project capabilities intended to evaluate engineering properties such as geotechnical suitability, soil stability, and structural safety. Results must be grounded in traceable inputs and clearly identified methods, assumptions, and limits.
_Avoid_: Visual inspection, unqualified geometry metrics.
