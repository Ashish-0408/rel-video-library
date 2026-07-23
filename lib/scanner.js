// lib/scanner.js
// Walks the configured video folder, reads metadata for every video with ffprobe,
// generates a poster thumbnail + a "filmstrip" of preview frames with ffmpeg,
// groups videos by filename similarity, and saves everything into data/library.json.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const ffmpeg = require("fluent-ffmpeg");
const ffmpegPath = require("ffmpeg-static");
const ffprobePath = require("ffprobe-static").path;

const db = require("./db");
const { groupVideos } = require("./grouping");

ffmpeg.setFfmpegPath(ffmpegPath);
ffmpeg.setFfprobePath(ffprobePath);

function loadConfig() {
  const configPath = path.join(__dirname, "..", "config.json");
  const config = JSON.parse(fs.readFileSync(configPath, "utf-8"));
  // Backwards compatible with older configs that used a single "videoFolder" string.
  if (!config.videoFolders && config.videoFolder) config.videoFolders = [config.videoFolder];
  config.videoFolders = (config.videoFolders || []).filter(Boolean);
  return config;
}

function walk(dir, extensions, results = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    console.error(`Could not read folder ${dir}:`, err.message);
    return results;
  }
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(fullPath, extensions, results);
    } else if (extensions.includes(path.extname(entry.name).toLowerCase())) {
      results.push(fullPath);
    }
  }
  return results;
}

function idFor(filePath) {
  return crypto.createHash("md5").update(filePath).digest("hex");
}

function probeVideo(filePath) {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(filePath, (err, data) => {
      if (err) return reject(err);
      const videoStream = data.streams.find((s) => s.codec_type === "video");
      resolve({
        duration: data.format.duration ? Math.round(data.format.duration) : 0,
        width: videoStream ? videoStream.width : null,
        height: videoStream ? videoStream.height : null,
        codec: videoStream ? videoStream.codec_name : null
      });
    });
  });
}

function extractFrame(filePath, timestampSeconds, outputDir, fileName) {
  return new Promise((resolve, reject) => {
    ffmpeg(filePath)
      .on("end", () => resolve(path.join(outputDir, fileName)))
      .on("error", (err) => reject(err))
      .screenshots({
        timestamps: [timestampSeconds],
        filename: fileName,
        folder: outputDir,
        size: "480x?"
      });
  });
}

async function generateThumbnails(filePath, id, duration, config) {
  const outDir = path.join(db.DATA_DIR, "thumbnails", id);
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  const safeDuration = Math.max(duration, 1);
  const posterTime = Math.min(Math.max(Math.floor(safeDuration * 0.1), 1), safeDuration - 1 || 1);
  await extractFrame(filePath, posterTime, outDir, "poster.jpg");

  const frameCount = config.filmstripFrameCount || 6;
  const filmstrip = [];
  for (let i = 0; i < frameCount; i++) {
    const t = Math.max(1, Math.floor(((i + 1) / (frameCount + 1)) * safeDuration));
    const fname = `frame_${i}.jpg`;
    try {
      await extractFrame(filePath, t, outDir, fname);
      filmstrip.push(`thumbnails/${id}/${fname}`);
    } catch (err) {
      console.warn(`  Could not extract frame ${i} for ${path.basename(filePath)}: ${err.message}`);
    }
  }
  return { poster: `thumbnails/${id}/poster.jpg`, filmstrip };
}

function formatResolution(width, height) {
  if (!width || !height) return "Unknown";
  if (height >= 2160) return "4K";
  if (height >= 1440) return "1440p";
  if (height >= 1080) return "1080p";
  if (height >= 720) return "720p";
  if (height >= 480) return "480p";
  return `${width}x${height}`;
}

async function scanLibrary(onProgress = () => {}, { force = false } = {}) {
  const config = loadConfig();
  const folders = config.videoFolders;

  if (!folders.length) {
    throw new Error(
      `No video folders configured. Edit config.json and add at least one path to "videoFolders".`
    );
  }

  const existingFolders = folders.filter((f) => fs.existsSync(f));
  const missingFolders = folders.filter((f) => !fs.existsSync(f));
  if (missingFolders.length) {
    console.warn(`Skipping folder(s) that don't exist: ${missingFolders.join(", ")}`);
  }
  if (!existingFolders.length) {
    throw new Error(
      `None of the folders in "videoFolders" exist on this computer: ${folders.join(", ")}. Check config.json.`
    );
  }

  const existingDb = db.load();
  // filePaths carries along which configured source folder each file came from,
  // so every video can be tagged with (and later filtered/shown by) its source.
  const filePaths = [];
  for (const folder of existingFolders) {
    const sourceLabel = path.basename(path.resolve(folder)) || folder;
    for (const p of walk(folder, config.videoExtensions)) {
      filePaths.push({ filePath: p, sourceFolder: folder, sourceLabel });
    }
  }
  const newVideos = {};

  for (let i = 0; i < filePaths.length; i++) {
    const { filePath, sourceFolder, sourceLabel } = filePaths[i];
    const id = idFor(filePath);
    const fileName = path.basename(filePath);
    const stat = fs.statSync(filePath);
    onProgress({ current: i + 1, total: filePaths.length, fileName });

    const existing = existingDb.videos[id];
    // Skip re-probing/re-thumbnailing unchanged files (same size + mtime) to make rescans fast,
    // unless a full regenerate was explicitly requested (e.g. after changing filmstripFrameCount).
    if (!force && existing && existing.size === stat.size && existing.mtimeMs === stat.mtimeMs) {
      newVideos[id] = existing;
      continue;
    }

    try {
      const meta = await probeVideo(filePath);
      const { poster, filmstrip } = await generateThumbnails(filePath, id, meta.duration, config);
      newVideos[id] = {
        id,
        filePath,
        fileName,
        sourceFolder,
        sourceLabel,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
        addedAt: existing ? existing.addedAt : Date.now(),
        duration: meta.duration,
        width: meta.width,
        height: meta.height,
        resolutionLabel: formatResolution(meta.width, meta.height),
        codec: meta.codec,
        thumbnail: poster,
        filmstrip,
        customThumbnail: existing ? existing.customThumbnail || null : null,
        tags: existing ? existing.tags || [] : [],
        hidden: existing ? !!existing.hidden : false,
        groupId: existing ? existing.groupId : null
      };
    } catch (err) {
      console.error(`Failed to process ${fileName}: ${err.message}`);
    }
  }

  // Re-run grouping across the full current set of videos.
  const groupInput = Object.values(newVideos).map((v) => ({ id: v.id, fileName: v.fileName }));
  const clusters = groupVideos(groupInput, config.groupSimilarityThreshold);

  // Preserve existing group ids/wallpapers/names when a cluster's videos match an old group closely.
  const newGroups = {};
  for (const cluster of clusters) {
    let matchedOldGroup = null;
    for (const oldGroup of Object.values(existingDb.groups || {})) {
      const overlap = cluster.videoIds.filter((id) => oldGroup.videoIds.includes(id)).length;
      if (overlap > 0 && overlap >= cluster.videoIds.length / 2) {
        matchedOldGroup = oldGroup;
        break;
      }
    }
    const groupId = matchedOldGroup ? matchedOldGroup.id : crypto.randomUUID();
    newGroups[groupId] = {
      id: groupId,
      name: matchedOldGroup ? matchedOldGroup.name : cluster.name,
      wallpaper: matchedOldGroup ? matchedOldGroup.wallpaper : null,
      videoIds: cluster.videoIds
    };
    for (const vid of cluster.videoIds) {
      if (newVideos[vid]) newVideos[vid].groupId = groupId;
    }
  }

  const newDb = {
    videos: newVideos,
    groups: newGroups,
    // Profiles and their favorites/watched/progress are keyed by video ID, not tied to
    // the scan itself - they must always be carried forward, or every rescan would wipe them.
    users: existingDb.users || {},
    userState: existingDb.userState || {},
    lastScan: Date.now()
  };
  db.save(newDb);
  return newDb;
}

// Allow running "node lib/scanner.js --standalone" directly from the terminal.
if (require.main === module) {
  const force = process.argv.includes("--force");
  if (force) console.log("Force mode: re-processing every video, including unchanged ones.\n");
  scanLibrary(({ current, total, fileName }) => {
    process.stdout.write(`\rScanning [${current}/${total}] ${fileName}`.padEnd(80));
  }, { force })
    .then((result) => {
      console.log(`\nDone. ${Object.keys(result.videos).length} videos in ${Object.keys(result.groups).length} groups.`);
    })
    .catch((err) => {
      console.error("\nScan failed:", err.message);
      process.exit(1);
    });
}

module.exports = { scanLibrary };
