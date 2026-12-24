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

**Resort Region**:
The geographical destination or valley represented by the single Grade Optimizer project on this website. It contains the primary resort and may also contain neighbouring resorts represented for comparison.
_Avoid_: Independent Grade Optimizer project, single ski resort.

**Resort**:
A distinct ski-area entity within a **Resort Region**, with its own terrain, slopes, infrastructure, and derived analysis data.
_Avoid_: Project, region.

**Primary Resort**:
The resort within the **Resort Region** that is owned by the project team and receives the main design, planning, and optimization work. Resort Peski and Korobitsyno Resort Kray are names for this same resort.
_Avoid_: Competitor, reference resort.

**Comparison Resort**:
A neighbouring resort represented inside the same **Resort Region** to compare terrain, pistes, slope angles, and other resort characteristics with the **Primary Resort**. It is reference context, not a separate Grade Optimizer project.
_Avoid_: Separate project, client workspace.

**Region Workspace**:
The one and only Grade Optimizer workspace on this website, representing the **Resort Region**. It contains the **Primary Resort** and any **Comparison Resorts**; it is not a workspace per resort. The existing `alpine-resort` identifier is an internal compatibility key, not the region's public name.
_Avoid_: Client workspace, separate resort project.

**Competitor Photogrammetry Model**:
A lightweight 3D scan of a **Comparison Resort**, shown as geographic context in the shared **Resort Region** overview. It is a visual representation, not by itself the authoritative source for piste analytics or simulation.
_Avoid_: Full competitor workspace, analytical terrain model.

**Resort Activation**:
The explicit user action that switches attention from the **Primary Resort** to a **Comparison Resort** and loads that resort's detailed data or capabilities on demand.
_Avoid_: Automatic eager loading, new Grade Optimizer project.

**Comparison Resort Geometry**:
The geometry data for a **Comparison Resort**, including its slope surfaces and piste centerlines. It is a resort-specific dataset positioned in the common coordinate frame of the **Resort Region**.
_Avoid_: Photogrammetry-only representation, generic terrain backdrop.

**Project Administrator**:
The person responsible for managing the Region Workspace, its scene configuration, persistence, and publication.
_Avoid_: Viewer, geometry author (unless the same person performs both roles).

**Project Author**:
A person responsible for creating and updating authored resort geometry in the designated modelling source and exporting it into Grade Optimizer.
_Avoid_: Scene Editor, viewer.

**Analyst**:
A person who inspects project geometry, measurements, comparisons, and analytical outputs to inform project decisions.
_Avoid_: Geometry author (unless the same person performs both roles).

**Viewer**:
A stakeholder who reviews the published resort scene and project information without changing the authored project.
_Avoid_: Editor, project author.

**Terrain Grading**:
The planning and modification of terrain elevations and surface geometry to shape ski slopes, earthworks, and related resort landforms.
_Avoid_: Generic visual styling, geotechnical certification.

**Optimization**:
The process of evaluating alternatives against explicit design goals and constraints to identify or generate a preferred solution. In Grade Optimizer this includes both analyst-guided comparison and, as a future capability, automated generation or improvement of design alternatives.
_Avoid_: Merely displaying geometry, changing appearance without an objective.

**Construction Phase**:
A planned stage of resort development, such as Queue 1 or Queue 2, that groups the assets and infrastructure intended for that stage of construction.
_Avoid_: Design variant, revision.

**Design Variant**:
An alternative design of a defined scope, such as a slope, mound, or larger part of the resort, that can be evaluated against other alternatives. A variant is distinct from a construction phase and may exist within a phase.
_Avoid_: Construction phase, queue, version number used only for software releases.

**Variant Comparison**:
The evaluation of two or more **Design Variants** using consistent geometry, measurements, analytical methods, and stated assumptions.
_Avoid_: Visual toggle without comparable data.

**Earthwork Balance**:
The difference between the amount of material excavated (**Cut**) and the amount required for embankments (**Fill**). A balance close to zero means the design can reuse excavated material to satisfy fill demand with little surplus to remove or deficit to import, subject to material suitability and practical constraints.
_Avoid_: Total earthwork volume, excavation volume alone.

**Surplus Material**:
Excavated material that remains after the planned fill demand has been met and would otherwise need to be stockpiled, reused elsewhere, or removed from the site.
_Avoid_: Cut volume, negative balance without stating the convention.

**Material Deficit**:
The amount by which fill demand exceeds the excavated material available for reuse and would otherwise require imported material or a design adjustment.
_Avoid_: Fill volume, positive balance without stating the convention.
