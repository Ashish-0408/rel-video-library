// lib/grouping.js
// Groups videos together automatically based on how similar their file names are.
//
// Strategy:
// 1. "Clean" each filename: strip the extension, swap dots/underscores for spaces,
//    remove season/episode markers (S01E02, 1x02), quality/codec tags (1080p, x264, HEVC),
//    release-group brackets ([XYZ]), years in parentheses, and trailing numbers.
// 2. Videos that clean down to the exact same base name are grouped immediately
//    (this nails TV episodes and numbered sequels like "Trip Day 1", "Trip Day 2").
// 3. Anything left over is compared pairwise using token (word) similarity
//    (Dice coefficient). Names that are similar enough (>= threshold) are merged
//    into the same group using a union-find structure.
// 4. Videos that don't match anything else become their own single-video group.

const TAG_PATTERNS = [
  /\b(19|20)\d{2}\b/g,                         // years
  /\bs\d{1,2}e\d{1,3}\b/gi,                     // S01E02
  /\b\d{1,2}x\d{1,3}\b/gi,                      // 1x02
  /\bep(isode)?\.?\s?\d{1,3}\b/gi,              // Episode 3 / Ep.3
  /\b(part|pt)\.?\s?\d{1,3}\b/gi,               // Part 2
  /\b(1080p|720p|480p|2160p|4k|uhd)\b/gi,       // resolution tags
  /\b(x264|x265|hevc|h264|h265|avc|aac|dts|bluray|blu-ray|webrip|web-dl|webdl|hdrip|dvdrip|brrip)\b/gi,
  /\[[^\]]*\]/g,                                // [ReleaseGroup]
  /\([^)]*\)/g,                                 // (anything in parens)
  /\{[^}]*\}/g                                  // {anything in braces}
];

function cleanName(fileName) {
  let name = fileName.replace(/\.[^/.]+$/, ""); // strip extension
  name = name.replace(/[._]+/g, " ");            // dots/underscores -> spaces
  for (const pattern of TAG_PATTERNS) {
    name = name.replace(pattern, " ");
  }
  name = name.replace(/\s+\d{1,3}\s*$/, " ");    // trailing standalone number (e.g. "Clip 04")
  name = name.replace(/[-_]+/g, " ");
  name = name.replace(/\s+/g, " ").trim().toLowerCase();
  return name || fileName.toLowerCase();
}

function tokenize(name) {
  return name.split(" ").filter(Boolean);
}

// Dice coefficient over bigrams of characters - robust for short strings.
function similarity(a, b) {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
  const bigrams = (s) => {
    const map = new Map();
    for (let i = 0; i < s.length - 1; i++) {
      const bg = s.substring(i, i + 2);
      map.set(bg, (map.get(bg) || 0) + 1);
    }
    return map;
  };
  const mapA = bigrams(a);
  const mapB = bigrams(b);
  let intersection = 0;
  for (const [bg, count] of mapA) {
    if (mapB.has(bg)) intersection += Math.min(count, mapB.get(bg));
  }
  const totalA = [...mapA.values()].reduce((s, v) => s + v, 0);
  const totalB = [...mapB.values()].reduce((s, v) => s + v, 0);
  if (totalA + totalB === 0) return 0;
  return (2 * intersection) / (totalA + totalB);
}

class UnionFind {
  constructor(items) {
    this.parent = new Map(items.map((i) => [i, i]));
  }
  find(x) {
    if (this.parent.get(x) !== x) this.parent.set(x, this.find(this.parent.get(x)));
    return this.parent.get(x);
  }
  union(a, b) {
    const ra = this.find(a), rb = this.find(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }
}

/**
 * @param {Array<{id: string, fileName: string}>} videos
 * @param {number} threshold similarity threshold (0-1) for fuzzy grouping
 * @returns {Array<{name: string, videoIds: string[]}>}
 */
function groupVideos(videos, threshold = 0.55) {
  const cleaned = videos.map((v) => ({ id: v.id, fileName: v.fileName, clean: cleanName(v.fileName) }));
  const uf = new UnionFind(cleaned.map((v) => v.id));

  // Pass 1: exact clean-name matches
  const byClean = new Map();
  for (const v of cleaned) {
    if (!byClean.has(v.clean)) byClean.set(v.clean, []);
    byClean.get(v.clean).push(v.id);
  }
  for (const ids of byClean.values()) {
    for (let i = 1; i < ids.length; i++) uf.union(ids[0], ids[i]);
  }

  // Pass 2: fuzzy match remaining distinct clean names against each other
  const uniqueClean = [...byClean.keys()];
  for (let i = 0; i < uniqueClean.length; i++) {
    for (let j = i + 1; j < uniqueClean.length; j++) {
      if (similarity(uniqueClean[i], uniqueClean[j]) >= threshold) {
        uf.union(byClean.get(uniqueClean[i])[0], byClean.get(uniqueClean[j])[0]);
      }
    }
  }

  // Collect clusters
  const clusters = new Map();
  for (const v of cleaned) {
    const root = uf.find(v.id);
    if (!clusters.has(root)) clusters.set(root, []);
    clusters.get(root).push(v.id);
  }

  // Build friendly group names from the longest common cleaned name in the cluster
  const idToClean = new Map(cleaned.map((v) => [v.id, v.clean]));
  const idToFile = new Map(cleaned.map((v) => [v.id, v.fileName]));
  const groups = [];
  for (const ids of clusters.values()) {
    const names = ids.map((id) => idToClean.get(id));
    const shortest = names.reduce((a, b) => (a.length <= b.length ? a : b));
    let groupName = shortest
      .split(" ")
      .map((w) => (w.length ? w[0].toUpperCase() + w.slice(1) : w))
      .join(" ")
      .trim();
    if (!groupName) groupName = idToFile.get(ids[0]).replace(/\.[^/.]+$/, "");
    groups.push({ name: groupName, videoIds: ids });
  }
  return groups;
}

module.exports = { cleanName, similarity, groupVideos };
