// server.js
// The whole backend for the local Video Library app.
// Run with: npm start  (or it's required in-process by electron/main.js for the desktop app)

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const multer = require("multer");
const { spawn } = require("child_process");

const db = require("./lib/db");
const { scanLibrary } = require("./lib/scanner");

const config = JSON.parse(fs.readFileSync(path.join(__dirname, "config.json"), "utf-8"));
const DEFAULT_USER_ID = "default";

let scanState = { running: false, current: 0, total: 0, fileName: "" };

// ---------- helpers ----------

// Serving the right Content-Type (instead of always "video/mp4") matters a lot on mobile:
// several mobile browsers refuse to progressively buffer, or fall back to a slow
// full-file download, when the declared type doesn't match the actual container.
const MIME_TYPES = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".mkv": "video/x-matroska",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".avi": "video/x-msvideo",
  ".wmv": "video/x-ms-wmv",
  ".flv": "video/x-flv",
  ".mpg": "video/mpeg",
  ".mpeg": "video/mpeg"
};
function mimeTypeFor(filePath) {
  return MIME_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream";
}

// A larger read buffer means fewer, bigger reads per second - noticeably better
// throughput over WiFi/mobile data than Node's small default chunk size.
const STREAM_CHUNK = 1024 * 1024; // 1 MB

// Every video's "personal" fields (favorite/watched/continue-watching progress) live in a
// per-user bucket, separate from the shared library data (name, tags, thumbnails, etc).
// Get-or-create keeps callers simple; profiles never need an explicit "sign up" step.
function ensureUser(data, userId) {
  if (!data.users[userId]) {
    data.users[userId] = {
      id: userId,
      name: userId === DEFAULT_USER_ID ? "Everyone" : userId,
      color: "#4fc7b5",
      createdAt: Date.now()
    };
  }
  if (!data.userState[userId]) data.userState[userId] = {};
  return data.users[userId];
}

function userStateFor(data, userId, videoId) {
  const bucket = (data.userState[userId] && data.userState[userId][videoId]) || {};
  return {
    favorite: !!bucket.favorite,
    watched: !!bucket.watched,
    progress: bucket.progress || 0,
    progressUpdatedAt: bucket.progressUpdatedAt || null
  };
}

function resolveUserId(req) {
  return (req.query.userId || (req.body && req.body.userId) || req.headers["x-user-id"] || DEFAULT_USER_ID).toString();
}

function videoWithComputedFields(v, data, userId) {
  const personal = userStateFor(data, userId, v.id);
  return {
    ...v,
    ...personal,
    thumbnailUrl: v.customThumbnail ? `/data/${v.customThumbnail}` : `/data/${v.thumbnail}`,
    filmstripUrls: (v.filmstrip || []).map((f) => `/data/${f}`)
  };
}

function groupWithComputedFields(g, allVideos, sourceFilter) {
  let videos = g.videoIds.map((id) => allVideos[id]).filter(Boolean).filter((v) => !v.hidden);
  if (sourceFilter) videos = videos.filter((v) => v.sourceFolder === sourceFilter);
  return {
    ...g,
    wallpaperUrl: g.wallpaper ? `/data/${g.wallpaper}` : null,
    videoCount: videos.length,
    totalDuration: videos.reduce((s, v) => s + (v.duration || 0), 0)
  };
}

// Finds a real VLC install without requiring the user to add it to PATH themselves.
// A "vlcPath" set in config.json always wins; otherwise we check the usual install
// spots per OS, and fall back to relying on PATH ("vlc") as a last resort.
function getVlcCandidates() {
  const candidates = [];
  if (config.vlcPath) candidates.push(config.vlcPath);
  if (process.platform === "win32") {
    const pf = process.env["ProgramFiles"] || "C:\\Program Files";
    const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
    candidates.push(path.join(pf, "VideoLAN", "VLC", "vlc.exe"));
    candidates.push(path.join(pf86, "VideoLAN", "VLC", "vlc.exe"));
  } else if (process.platform === "darwin") {
    candidates.push("/Applications/VLC.app/Contents/MacOS/VLC");
  } else {
    candidates.push("/usr/bin/vlc", "/usr/local/bin/vlc", "/snap/bin/vlc");
  }
  candidates.push("vlc"); // rely on PATH lookup as the final fallback
  return candidates.filter((c) => c === "vlc" || fs.existsSync(c));
}

// Tries each VLC candidate in turn (they're already filtered to ones that exist,
// except the bare "vlc" PATH fallback, which we can only confirm by trying it).
function launchVlc(filePath, candidates, onResult, idx = 0) {
  if (idx >= candidates.length) {
    return onResult(new Error('Could not find VLC. Install it, or set "vlcPath" in config.json to its full location.'));
  }
  const proc = spawn(candidates[idx], [filePath], { detached: true, stdio: "ignore" });
  let settled = false;
  proc.once("error", () => {
    if (!settled) { settled = true; launchVlc(filePath, candidates, onResult, idx + 1); }
  });
  proc.once("spawn", () => {
    if (!settled) { settled = true; proc.unref(); onResult(null, candidates[idx]); }
  });
}

function getLanAddresses() {
  const os = require("os");
  const interfaces = os.networkInterfaces();
  const addresses = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === "IPv4" && !iface.internal) addresses.push(iface.address);
    }
  }
  return addresses;
}

// ---------- app setup ----------

function createApp() {
  const app = express();
  app.use(express.json());
  app.use(express.static(path.join(__dirname, "public")));
  app.use("/data/thumbnails", express.static(path.join(db.DATA_DIR, "thumbnails"), { maxAge: "7d" }));
  app.use("/data/wallpapers", express.static(path.join(db.DATA_DIR, "wallpapers"), { maxAge: "1h" }));

  // ---------- API: users / profiles ----------
  // No passwords - these are just named "who's watching" profiles to keep favorites,
  // watched status, and continue-watching separate per person on the same household library.

  app.get("/api/users", (req, res) => {
    const data = db.load();
    ensureUser(data, DEFAULT_USER_ID);
    db.save(data);
    res.json(Object.values(data.users));
  });

  app.post("/api/users", (req, res) => {
    const { name, color } = req.body;
    if (!name || !name.trim()) return res.status(400).json({ error: "name is required" });
    const data = db.load();
    const id = crypto.randomUUID();
    data.users[id] = { id, name: name.trim(), color: color || "#e8a94b", createdAt: Date.now() };
    data.userState[id] = {};
    db.save(data);
    res.json(data.users[id]);
  });

  app.patch("/api/users/:id", (req, res) => {
    const data = db.load();
    const u = data.users[req.params.id];
    if (!u) return res.status(404).json({ error: "Profile not found" });
    if (typeof req.body.name === "string" && req.body.name.trim()) u.name = req.body.name.trim();
    if (typeof req.body.color === "string") u.color = req.body.color;
    db.save(data);
    res.json(u);
  });

  app.delete("/api/users/:id", (req, res) => {
    if (req.params.id === DEFAULT_USER_ID) return res.status(400).json({ error: "Can't delete the default profile" });
    const data = db.load();
    delete data.users[req.params.id];
    delete data.userState[req.params.id];
    db.save(data);
    res.json({ deleted: true });
  });

  // ---------- API: videos ----------

  app.get("/api/videos", (req, res) => {
    const data = db.load();
    const userId = resolveUserId(req);
    let videos = Object.values(data.videos);

    const { search, groupId, minDuration, maxDuration, sort, favorite, watched, source, tag, includeHidden } = req.query;

    if (!includeHidden) videos = videos.filter((v) => !v.hidden);
    if (search) {
      const q = search.toLowerCase();
      videos = videos.filter((v) => v.fileName.toLowerCase().includes(q) || (v.tags || []).some((t) => t.toLowerCase().includes(q)));
    }
    if (groupId) videos = videos.filter((v) => v.groupId === groupId);
    if (source) videos = videos.filter((v) => v.sourceFolder === source);
    if (tag) videos = videos.filter((v) => (v.tags || []).includes(tag));
    if (minDuration) videos = videos.filter((v) => v.duration >= Number(minDuration));
    if (maxDuration) videos = videos.filter((v) => v.duration <= Number(maxDuration));

    let withPersonal = videos.map((v) => videoWithComputedFields(v, data, userId));
    if (favorite === "true") withPersonal = withPersonal.filter((v) => v.favorite);
    if (watched === "false") withPersonal = withPersonal.filter((v) => !v.watched);

    const sorters = {
      name: (a, b) => a.fileName.localeCompare(b.fileName),
      "name-desc": (a, b) => b.fileName.localeCompare(a.fileName),
      duration: (a, b) => a.duration - b.duration,
      "duration-desc": (a, b) => b.duration - a.duration,
      size: (a, b) => a.size - b.size,
      "size-desc": (a, b) => b.size - a.size,
      newest: (a, b) => b.addedAt - a.addedAt,
      oldest: (a, b) => a.addedAt - b.addedAt
    };
    withPersonal.sort(sorters[sort] || sorters["name"]);

    res.json(withPersonal);
  });

  app.get("/api/videos/:id", (req, res) => {
    const data = db.load();
    const v = data.videos[req.params.id];
    if (!v) return res.status(404).json({ error: "Video not found" });
    res.json(videoWithComputedFields(v, data, resolveUserId(req)));
  });

  app.post("/api/videos/:id/favorite", (req, res) => {
    const data = db.load();
    const v = data.videos[req.params.id];
    if (!v) return res.status(404).json({ error: "Video not found" });
    const userId = resolveUserId(req);
    ensureUser(data, userId);
    const bucket = data.userState[userId][v.id] || {};
    bucket.favorite = !bucket.favorite;
    data.userState[userId][v.id] = bucket;
    db.save(data);
    res.json(videoWithComputedFields(v, data, userId));
  });

  app.post("/api/videos/:id/watched", (req, res) => {
    const data = db.load();
    const v = data.videos[req.params.id];
    if (!v) return res.status(404).json({ error: "Video not found" });
    const userId = resolveUserId(req);
    ensureUser(data, userId);
    const bucket = data.userState[userId][v.id] || {};
    bucket.watched = !bucket.watched;
    // Marking watched clears "continue watching"; un-marking doesn't restore a position.
    if (bucket.watched) { bucket.progress = 0; bucket.progressUpdatedAt = null; }
    data.userState[userId][v.id] = bucket;
    db.save(data);
    res.json(videoWithComputedFields(v, data, userId));
  });

  // Called periodically by the player while watching, so playback position survives closing the tab.
  app.post("/api/videos/:id/progress", (req, res) => {
    const data = db.load();
    const v = data.videos[req.params.id];
    if (!v) return res.status(404).json({ error: "Video not found" });
    const { position } = req.body;
    if (typeof position !== "number" || position < 0) return res.status(400).json({ error: "position must be a non-negative number" });
    const userId = resolveUserId(req);
    ensureUser(data, userId);
    const bucket = data.userState[userId][v.id] || {};
    bucket.progress = position;
    bucket.progressUpdatedAt = Date.now();
    // Finishing a video (within 10s of the end) marks it watched automatically and clears progress.
    if (v.duration && position >= v.duration - 10) {
      bucket.watched = true;
      bucket.progress = 0;
      bucket.progressUpdatedAt = null;
    }
    data.userState[userId][v.id] = bucket;
    db.save(data);
    res.json({ saved: true });
  });

  app.get("/api/continue-watching", (req, res) => {
    const data = db.load();
    const userId = resolveUserId(req);
    const videos = Object.values(data.videos)
      .filter((v) => !v.hidden)
      .map((v) => videoWithComputedFields(v, data, userId))
      .filter((v) => v.progress > 5 && v.duration && v.progress < v.duration - 10)
      .sort((a, b) => (b.progressUpdatedAt || 0) - (a.progressUpdatedAt || 0));
    res.json(videos.slice(0, 20));
  });

  // Use one of the already-extracted filmstrip frames as this video's own thumbnail.
  app.post("/api/videos/:id/thumbnail", (req, res) => {
    const { framePath } = req.body; // e.g. "thumbnails/<id>/frame_2.jpg"
    const data = db.load();
    const v = data.videos[req.params.id];
    if (!v) return res.status(404).json({ error: "Video not found" });
    v.customThumbnail = framePath || null;
    db.save(data);
    res.json(videoWithComputedFields(v, data, resolveUserId(req)));
  });

  // Tags/genres are shared library metadata (describe the content), not per-user.
  app.post("/api/videos/:id/tags", (req, res) => {
    const { tags } = req.body;
    if (!Array.isArray(tags)) return res.status(400).json({ error: "tags must be an array of strings" });
    const data = db.load();
    const v = data.videos[req.params.id];
    if (!v) return res.status(404).json({ error: "Video not found" });
    v.tags = [...new Set(tags.map((t) => t.toString().trim().toLowerCase()).filter(Boolean))].slice(0, 20);
    db.save(data);
    res.json(videoWithComputedFields(v, data, resolveUserId(req)));
  });

  app.get("/api/tags", (req, res) => {
    const data = db.load();
    const counts = new Map();
    for (const v of Object.values(data.videos)) {
      for (const t of v.tags || []) counts.set(t, (counts.get(t) || 0) + 1);
    }
    res.json([...counts.entries()].map(([tag, count]) => ({ tag, count })).sort((a, b) => a.tag.localeCompare(b.tag)));
  });

  // Soft-hide a video from the library (e.g. to dismiss a duplicate) without touching the file on disk.
  app.post("/api/videos/:id/hidden", (req, res) => {
    const data = db.load();
    const v = data.videos[req.params.id];
    if (!v) return res.status(404).json({ error: "Video not found" });
    v.hidden = typeof req.body.hidden === "boolean" ? req.body.hidden : !v.hidden;
    db.save(data);
    res.json(videoWithComputedFields(v, data, resolveUserId(req)));
  });

  // Likely-duplicate files: same byte-exact size AND near-identical duration, but different paths.
  // This never touches or deletes anything on disk - it only flags candidates for you to review.
  app.get("/api/duplicates", (req, res) => {
    const data = db.load();
    const userId = resolveUserId(req);
    const videos = Object.values(data.videos).filter((v) => !v.hidden);
    const bySize = new Map();
    for (const v of videos) {
      if (!bySize.has(v.size)) bySize.set(v.size, []);
      bySize.get(v.size).push(v);
    }
    const groupsOut = [];
    for (const [size, group] of bySize) {
      if (group.length < 2) continue;
      // Within a same-size bucket, cluster by duration (within 2 seconds) to rule out coincidental size matches.
      const used = new Set();
      for (let i = 0; i < group.length; i++) {
        if (used.has(group[i].id)) continue;
        const cluster = [group[i]];
        used.add(group[i].id);
        for (let j = i + 1; j < group.length; j++) {
          if (used.has(group[j].id)) continue;
          if (Math.abs((group[j].duration || 0) - (group[i].duration || 0)) <= 2) {
            cluster.push(group[j]);
            used.add(group[j].id);
          }
        }
        if (cluster.length > 1) {
          groupsOut.push({
            size,
            videos: cluster.map((v) => videoWithComputedFields(v, data, userId))
          });
        }
      }
    }
    groupsOut.sort((a, b) => b.size - a.size);
    res.json(groupsOut);
  });

  // Stream a video file to the <video> tag, supporting seeking (HTTP range requests).
  app.get("/api/videos/:id/stream", (req, res) => {
    const data = db.load();
    const v = data.videos[req.params.id];
    if (!v || !fs.existsSync(v.filePath)) return res.status(404).send("Video not found");

    const stat = fs.statSync(v.filePath);
    const fileSize = stat.size;
    const range = req.headers.range;
    const contentType = mimeTypeFor(v.filePath);

    if (!range) {
      res.writeHead(200, {
        "Content-Length": fileSize,
        "Content-Type": contentType,
        "Accept-Ranges": "bytes", // tells the player up front that it's allowed to seek
        "Cache-Control": "no-cache"
      });
      return fs.createReadStream(v.filePath, { highWaterMark: STREAM_CHUNK }).pipe(res);
    }

    const parts = range.replace(/bytes=/, "").split("-");
    const start = parseInt(parts[0], 10) || 0;
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    if (start >= fileSize || end >= fileSize || start > end) {
      res.writeHead(416, { "Content-Range": `bytes */${fileSize}` });
      return res.end();
    }
    const chunkSize = end - start + 1;

    res.writeHead(206, {
      "Content-Range": `bytes ${start}-${end}/${fileSize}`,
      "Accept-Ranges": "bytes",
      "Content-Length": chunkSize,
      "Content-Type": contentType,
      "Cache-Control": "no-cache"
    });
    fs.createReadStream(v.filePath, { start, end, highWaterMark: STREAM_CHUNK }).pipe(res);
  });

  // Launches the real VLC application (installed on whichever computer is running this
  // server) directly on the video file. Note: this opens VLC on the SERVER's machine/screen,
  // not on the device that clicked the button - handy for "cast to the desktop from my phone",
  // but worth knowing if you're browsing from a phone and expected VLC to open there instead.
  app.post("/api/videos/:id/open-vlc", (req, res) => {
    const data = db.load();
    const v = data.videos[req.params.id];
    if (!v || !fs.existsSync(v.filePath)) return res.status(404).json({ error: "Video not found" });

    const candidates = getVlcCandidates();
    launchVlc(v.filePath, candidates, (err, usedPath) => {
      if (err) return res.status(500).json({ error: err.message });
      res.json({ opened: true, via: usedPath });
    });
  });

  // ---------- API: groups ----------

  app.get("/api/groups", (req, res) => {
    const data = db.load();
    const { source, tag } = req.query;
    let groups = Object.values(data.groups).map((g) => groupWithComputedFields(g, data.videos, source));
    if (tag) {
      // A group only counts as matching a tag filter if at least one of its videos has that tag.
      groups = groups.filter((g) =>
        g.videoIds.some((id) => (data.videos[id]?.tags || []).includes(tag))
      );
    }
    if (source) groups = groups.filter((g) => g.videoCount > 0);
    groups.sort((a, b) => a.name.localeCompare(b.name));
    res.json(groups);
  });

  app.patch("/api/groups/:id", (req, res) => {
    const data = db.load();
    const g = data.groups[req.params.id];
    if (!g) return res.status(404).json({ error: "Group not found" });
    if (typeof req.body.name === "string" && req.body.name.trim()) g.name = req.body.name.trim();
    db.save(data);
    res.json(groupWithComputedFields(g, data.videos));
  });

  // Set a group's wallpaper by copying one of a video's already-extracted frames.
  app.post("/api/groups/:id/wallpaper/from-frame", (req, res) => {
    const { framePath } = req.body;
    const data = db.load();
    const g = data.groups[req.params.id];
    if (!g) return res.status(404).json({ error: "Group not found" });
    if (!framePath) return res.status(400).json({ error: "framePath is required" });

    const srcPath = path.join(db.DATA_DIR, framePath);
    if (!fs.existsSync(srcPath)) return res.status(404).json({ error: "Frame not found" });

    const destName = `${g.id}.jpg`;
    const destPath = path.join(db.DATA_DIR, "wallpapers", destName);
    fs.copyFileSync(srcPath, destPath);
    g.wallpaper = `wallpapers/${destName}`;
    db.save(data);
    res.json(groupWithComputedFields(g, data.videos));
  });

  // Set a group's wallpaper by uploading an image from your computer.
  const upload = multer({
    storage: multer.diskStorage({
      destination: (req, file, cb) => cb(null, path.join(db.DATA_DIR, "wallpapers")),
      filename: (req, file, cb) => cb(null, `${req.params.id}${path.extname(file.originalname) || ".jpg"}`)
    }),
    limits: { fileSize: 15 * 1024 * 1024 },
    fileFilter: (req, file, cb) => cb(null, file.mimetype.startsWith("image/"))
  });

  app.post("/api/groups/:id/wallpaper/upload", upload.single("wallpaper"), (req, res) => {
    const data = db.load();
    const g = data.groups[req.params.id];
    if (!g) return res.status(404).json({ error: "Group not found" });
    if (!req.file) return res.status(400).json({ error: "No image uploaded" });
    g.wallpaper = `wallpapers/${req.file.filename}`;
    db.save(data);
    res.json(groupWithComputedFields(g, data.videos));
  });

  // ---------- API: library-wide ----------

  app.get("/api/sources", (req, res) => {
    const data = db.load();
    const videos = Object.values(data.videos);
    const bySource = new Map();
    for (const folder of config.videoFolders || (config.videoFolder ? [config.videoFolder] : [])) {
      bySource.set(folder, { folder, label: path.basename(path.resolve(folder)) || folder, videoCount: 0, exists: fs.existsSync(folder) });
    }
    for (const v of videos) {
      if (v.sourceFolder && bySource.has(v.sourceFolder)) bySource.get(v.sourceFolder).videoCount++;
    }
    res.json([...bySource.values()]);
  });

  app.get("/api/stats", (req, res) => {
    const data = db.load();
    const videos = Object.values(data.videos).filter((v) => !v.hidden);
    res.json({
      videoCount: videos.length,
      groupCount: Object.keys(data.groups).length,
      totalDuration: videos.reduce((s, v) => s + (v.duration || 0), 0),
      totalSize: videos.reduce((s, v) => s + (v.size || 0), 0),
      lastScan: data.lastScan
    });
  });

  app.get("/api/scan/status", (req, res) => res.json(scanState));

  app.post("/api/scan", async (req, res) => {
    if (scanState.running) return res.status(409).json({ error: "A scan is already running" });
    const force = !!(req.body && req.body.force);
    scanState = { running: true, current: 0, total: 0, fileName: "" };
    res.json({ started: true });
    try {
      await scanLibrary(({ current, total, fileName }) => {
        scanState = { running: true, current, total, fileName };
      }, { force });
    } catch (err) {
      console.error("Scan failed:", err.message);
      scanState.error = err.message;
    } finally {
      scanState.running = false;
    }
  });

  return app;
}

// ---------- startup ----------

function startServer({ silent = false } = {}) {
  const app = createApp();
  const PORT = process.env.PORT || config.port || 4300;

  return new Promise((resolve) => {
    const server = app.listen(PORT, () => {
      const folders = config.videoFolders || (config.videoFolder ? [config.videoFolder] : []);
      const lanAddresses = getLanAddresses();
      const hostnameLabel = (config.hostname || "reel").replace(/[^a-z0-9-]/gi, "-");

      if (!silent) {
        console.log(`\n  Video Library running at http://localhost:${PORT}\n`);
        console.log(`  Watching ${folders.length} folder(s):`);
        folders.forEach((f) => console.log(`    - ${f}`));

        console.log(`\n  From your phone or another device on the same WiFi, try:`);
        lanAddresses.forEach((addr) => console.log(`    http://${addr}:${PORT}`));
        console.log(`    http://${hostnameLabel}.local:${PORT}  (works out of the box on iPhone/Mac;`);
        console.log(`                                    on Android/Windows, use the IP address above instead)`);
        console.log(`\n  Open one of the URLs above in your browser. Click "Rescan Library" the first time.\n`);
      }

      // Advertise a friendly "<hostname>.local" address over mDNS/Bonjour so phones that
      // support it (iPhone, Mac, some Android setups) can reach the site by name instead of IP.
      try {
        const { Bonjour } = require("bonjour-service");
        const bonjour = new Bonjour();
        bonjour.publish({ name: "Reel Video Library", type: "http", port: Number(PORT), host: `${hostnameLabel}.local` });
        process.on("SIGINT", () => { bonjour.unpublishAll(() => process.exit(0)); });
      } catch (err) {
        if (!silent) console.log(`  (Could not start .local domain broadcasting: ${err.message} - IP addresses above still work.)`);
      }

      resolve({ server, port: PORT });
    });
  });
}

// Listening on 0.0.0.0 (the default) means the site is already reachable from other
// devices on the same WiFi/LAN, not just this computer - no extra config needed.
if (require.main === module) {
  startServer();
}

module.exports = { startServer, createApp };
