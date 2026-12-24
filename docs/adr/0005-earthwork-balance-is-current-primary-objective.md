# Minimize net material surplus or deficit as the current earthwork objective

For the current resort earthwork optimization, the primary objective is to reduce the amount of material that must be imported from outside the site or exported from it. Excavated material should be reused for fill wherever that is practical. A design with a local surplus or deficit may therefore still be good when nearby slopes or earthwork areas can exchange material at a reasonable transport cost.

This decision does **not** mean that every slope, construction phase, or the resort as a whole must independently reach a zero balance. Nor does it yet define the correct accounting boundary. The practical optimization needs to consider where cut and fill occur, whether the material is suitable for reuse, when it is available, and how far it must be moved. A surplus on one slope may be useful to a neighbouring slope; the same surplus may be uneconomical if the receiving area is far away.

The current agreed priority is to avoid costly external import and export. The method for balancing local exchanges against internal haul distance and total earthwork remains open for further product and algorithm design. Total earthwork volume and other design qualities may act as secondary criteria or constraints, but they must not silently outweigh the agreed priority. This is a current project objective, not a permanent rule for every future optimization problem; future methods may also include transport costs, material suitability, construction sequencing, environmental constraints, and other weighted objectives.

## Pending clarification: temporary haul roads

The preliminary customer-facing position is **not to assume that new temporary haul roads may be built solely to improve internal material redistribution**. This is not a final constraint: the customer will be asked to confirm it. Until then, optimization scenarios must not silently rely on newly constructed temporary roads; treat their availability as an unresolved assumption. Existing or already planned routes, and travel across otherwise passable terrain, still need to be distinguished in the haul-routing model.

## Pending clarification: off-road haul routes and vehicle capability

Whether haul trucks may travel directly over natural terrain without a built road is **undecided**. The project expects to use specialized KAMAZ dump trucks with good uphill capability, so route feasibility must eventually reflect the actual vehicle class and terrain rather than assume ordinary road-truck limits. However, no passability thresholds, maximum gradients, surface constraints, or route permissions have been agreed yet.

Fuel consumption, operating cost, and other detailed transport economics are explicitly deferred to a later stage. Do not invent these values or use them as current optimization criteria. For now, keep off-road movement as an unresolved modeling question and distinguish physical vehicle capability from the separate question of whether a route is permitted or operationally acceptable.
