// JS twin of etl/embed.py: hashed character trigrams, 256 dims, FNV-1a.
// Keep the two in sync: the browser embeds search text with this and runs
// the same Relate vector index query as the Python build.
export const DIM = 256;
const enc = new TextEncoder();

function fnv1a(s) {
  let h = 0x811c9dc5;
  for (const b of enc.encode(s)) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function embed(text) {
  const t = (text || "").toLowerCase().replace(/[^0-9a-zåäö]+/g, " ").trim();
  const vec = new Array(DIM).fill(0);
  for (const word of t.split(" ").filter(Boolean)) {
    const w = ` ${word} `;
    for (let i = 0; i < w.length - 2; i++) {
      const h = fnv1a(w.slice(i, i + 3));
      vec[h % DIM] += (h >>> 8) & 1 ? 1 : -1;
    }
  }
  const norm = Math.sqrt(vec.reduce((a, v) => a + v * v, 0)) || 1;
  return vec.map((v) => Math.round((v / norm) * 1e5) / 1e5);
}
