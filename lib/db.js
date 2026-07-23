// lib/db.js
// A tiny "database" that just reads/writes a JSON file on disk.
// No external database software required - perfect for a local, single-user app.

const fs = require("fs");
const path = require("path");

const DATA_DIR = path.join(__dirname, "..", "data");
const DB_FILE = path.join(DATA_DIR, "library.json");

const EMPTY_DB = {
  videos: {},   // id -> video object
  groups: {},   // id -> group object
  users: {},    // id -> { id, name, color, createdAt } - simple named profiles, no passwords
  userState: {}, // userId -> videoId -> { favorite, watched, progress, progressUpdatedAt }
  lastScan: null
};

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const thumbs = path.join(DATA_DIR, "thumbnails");
  const wallpapers = path.join(DATA_DIR, "wallpapers");
  if (!fs.existsSync(thumbs)) fs.mkdirSync(thumbs, { recursive: true });
  if (!fs.existsSync(wallpapers)) fs.mkdirSync(wallpapers, { recursive: true });
}

function load() {
  ensureDataDir();
  if (!fs.existsSync(DB_FILE)) {
    save(EMPTY_DB);
    return structuredClone(EMPTY_DB);
  }
  try {
    const raw = fs.readFileSync(DB_FILE, "utf-8");
    const parsed = JSON.parse(raw);
    // Fill in any fields older data files (from a previous version of the app) won't have.
    return { ...structuredClone(EMPTY_DB), ...parsed };
  } catch (err) {
    console.error("Could not read data/library.json, starting fresh:", err.message);
    return structuredClone(EMPTY_DB);
  }
}

function save(db) {
  ensureDataDir();
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), "utf-8");
}

module.exports = { load, save, DATA_DIR, DB_FILE };
