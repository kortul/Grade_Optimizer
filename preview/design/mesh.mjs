// Illustrative local geometry only. Heights are metres above the sample datum.
export function sampleMesh(i = 0) {
  const positions = [], indices = [];
  const offset = Math.sin(i * 1.8);
  for (let row = 0; row <= 60; row++) {
    const z = row * 2 - 60;
    for (let col = 0; col <= 50; col++) {
      const x = col * 2 - 50;
      const ridge = (x - 9 * Math.sin(z / 18) - offset * 6) / (33 + offset * 4);
      const r = Math.hypot(ridge, (z + 11 - offset * 5) / 46);
      const t = Math.max(0, Math.min(1,(1.12 - r) / .95));
      const h = (19 - 1.0 * offset) * t * t * (3 - 2 * t);
      positions.push(x, h, z);
      const k = row * 51 + col;
      if (row && col) indices.push(k - 52, k - 1, k - 51, k - 51, k - 1, k);
    }
  }
  return { positions, indices };
}
