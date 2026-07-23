// public/app.js
// All frontend logic: fetching data from the API, rendering grids, search/filter/sort,
// the video player modal, the group wallpaper editor, profiles, tags, continue-watching,
// and the duplicate finder. No build step, no framework.

const state = {
  view: "groups",       // "groups" | "all" | "favorites" | "duplicates"
  currentGroupId: null,  // set when drilled into a group
  search: "",
  lengthRange: null,     // [min, max] or null
  source: "",            // selected source folder, or "" for all
  tag: "",                // selected tag, or "" for all
  sort: "name",
  userId: localStorage.getItem("reel_user_id") || "default",
  groups: [],
  videos: [],
  duplicates: [],
  sources: [],
  users: [],
  scrollPositions: {}    // contextKey -> last scrollY, so navigating back restores your place
};

const el = (id) => document.getElementById(id);

// ---------- scroll position memory ----------
// Every distinct "place" in the app (Groups list, a specific group, All Videos, Favorites,
// search results) gets its own remembered scroll position, so backing out of a group or
// switching tabs and coming back doesn't dump you back at the top of the page.

function contextKey() {
  if (state.search) return "search";
  if (state.view === "groups" && state.currentGroupId) return `group:${state.currentGroupId}`;
  return state.view;
}

function saveScroll() {
  state.scrollPositions[contextKey()] = window.scrollY;
}

function restoreScroll() {
  const y = state.scrollPositions[contextKey()] || 0;
  window.scrollTo(0, y);
}

// ---------- formatting helpers ----------

function formatDuration(seconds) {
  if (!seconds) return "0:00";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatSize(bytes) {
  if (!bytes) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb > 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(0)} MB`;
}

function formatTotalDuration(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return `${h}h ${m}m`;
}

function escapeHtml(str) {
  const d = document.createElement("div");
  d.textContent = str;
  return d.innerHTML;
}

function withUser(params = {}) {
  return { ...params, userId: state.userId };
}

function qs(params) {
  const usp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") usp.set(k, v);
  }
  return usp.toString();
}

// ---------- data loading ----------

async function loadStats() {
  const stats = await fetch("/api/stats").then((r) => r.json());
  el("statVideos").textContent = `${stats.videoCount} video${stats.videoCount === 1 ? "" : "s"}`;
  el("statGroups").textContent = `${stats.groupCount} group${stats.groupCount === 1 ? "" : "s"}`;
  el("statDuration").textContent = formatTotalDuration(stats.totalDuration);
}

async function loadGroups() {
  const params = qs({ source: state.source || undefined, tag: state.tag || undefined });
  state.groups = await fetch(`/api/groups?${params}`).then((r) => r.json());
}

async function loadSources() {
  state.sources = await fetch("/api/sources").then((r) => r.json());
  const sel = el("sourceFilter");
  const previousValue = sel.value;
  sel.innerHTML = `<option value="">All folders</option>` + state.sources
    .map((s) => `<option value="${escapeHtml(s.folder)}">${escapeHtml(s.label)} (${s.videoCount})</option>`)
    .join("");
  sel.classList.toggle("hidden", state.sources.length <= 1);
  if (previousValue) sel.value = previousValue;
}

async function loadTags() {
  const tags = await fetch("/api/tags").then((r) => r.json());
  const sel = el("tagFilter");
  const previousValue = sel.value;
  sel.innerHTML = `<option value="">Any</option>` + tags
    .map((t) => `<option value="${escapeHtml(t.tag)}">${escapeHtml(t.tag)} (${t.count})</option>`)
    .join("");
  if (previousValue) sel.value = previousValue;
}

async function loadVideos() {
  const params = withUser({
    search: state.search || undefined,
    groupId: state.view === "groups" && state.currentGroupId ? state.currentGroupId : undefined,
    minDuration: state.lengthRange ? state.lengthRange[0] : undefined,
    maxDuration: state.lengthRange ? state.lengthRange[1] : undefined,
    source: state.source || undefined,
    tag: state.tag || undefined,
    sort: state.sort,
    favorite: state.view === "favorites" ? "true" : undefined
  });
  state.videos = await fetch(`/api/videos?${qs(params)}`).then((r) => r.json());
}

async function loadDuplicates() {
  state.duplicates = await fetch(`/api/duplicates?${qs(withUser())}`).then((r) => r.json());
}

async function loadContinueWatching() {
  return fetch(`/api/continue-watching?${qs(withUser())}`).then((r) => r.json());
}

async function loadUsers() {
  state.users = await fetch("/api/users").then((r) => r.json());
  const me = state.users.find((u) => u.id === state.userId) || state.users.find((u) => u.id === "default");
  if (me) {
    el("profileName").textContent = me.name;
    el("profileDot").style.background = me.color;
  }
}

async function loadForCurrentView() {
  if (state.view === "duplicates") { await loadDuplicates(); return; }
  await Promise.all([loadGroups(), loadVideos()]);
}

async function refreshAll() {
  await Promise.all([loadStats(), loadGroups(), loadSources(), loadTags(), loadUsers()]);
  await loadForCurrentView();
  render();
}

// A single place to change state, reload, and preserve scroll position across the switch.
function navigate(mutate) {
  saveScroll();
  mutate();
  loadForCurrentView().then(() => {
    render();
    restoreScroll();
  });
}

// ---------- rendering ----------

function render() {
  const groupsGrid = el("groupsGrid");
  const videosGrid = el("videosGrid");
  const duplicatesList = el("duplicatesList");
  const backRow = el("groupBackRow");
  const empty = el("emptyState");
  const dupEmpty = el("duplicatesEmptyState");
  const continueSection = el("continueWatchingSection");

  const isDuplicates = state.view === "duplicates";
  const showGroupsGrid = state.view === "groups" && !state.currentGroupId && !state.search && !isDuplicates;

  groupsGrid.classList.toggle("hidden", !showGroupsGrid);
  videosGrid.classList.toggle("hidden", showGroupsGrid || isDuplicates);
  duplicatesList.classList.toggle("hidden", !isDuplicates);
  backRow.classList.toggle("hidden", !(state.view === "groups" && state.currentGroupId));
  empty.classList.add("hidden");
  dupEmpty.classList.add("hidden");

  if (isDuplicates) {
    renderDuplicates();
    dupEmpty.classList.toggle("hidden", state.duplicates.length > 0);
    continueSection.classList.add("hidden");
    return;
  }

  if (showGroupsGrid) {
    renderGroups();
    empty.classList.toggle("hidden", state.groups.length > 0);
    renderContinueWatching();
  } else {
    renderVideos();
    empty.classList.toggle("hidden", state.videos.length > 0);
    continueSection.classList.add("hidden");
    if (state.currentGroupId) {
      const g = state.groups.find((g) => g.id === state.currentGroupId);
      el("currentGroupName").textContent = g ? g.name : "";
    }
  }
}

async function renderContinueWatching() {
  const list = await loadContinueWatching();
  const section = el("continueWatchingSection");
  const row = el("continueWatchingRow");
  section.classList.toggle("hidden", list.length === 0);
  row.innerHTML = "";
  for (const v of list) {
    const card = document.createElement("div");
    card.className = "continue-card";
    const pct = Math.min(100, Math.round((v.progress / v.duration) * 100));
    card.innerHTML = `
      <div class="video-thumb-wrap">
        <img src="${v.thumbnailUrl}" alt="">
        <span class="duration-badge">${formatDuration(v.duration - v.progress)} left</span>
        <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
      </div>
      <div class="video-info"><div class="video-name">${escapeHtml(v.fileName)}</div></div>
    `;
    card.addEventListener("click", () => openVideoModal(v));
    row.appendChild(card);
  }
}

function renderGroups() {
  const grid = el("groupsGrid");
  grid.innerHTML = "";
  for (const g of state.groups) {
    const card = document.createElement("div");
    card.className = "group-card";
    card.innerHTML = `
      ${g.wallpaperUrl ? `<img src="${g.wallpaperUrl}" alt="">` : `<div class="no-wallpaper"></div>`}
      <button class="edit-dot" title="Edit group" data-edit="${g.id}">✎</button>
      <div class="group-info">
        <div class="group-name">${escapeHtml(g.name)}</div>
        <div class="group-count">${g.videoCount} video${g.videoCount === 1 ? "" : "s"} · ${formatTotalDuration(g.totalDuration)}</div>
      </div>
    `;
    card.addEventListener("click", (e) => {
      if (e.target.closest("[data-edit]")) return;
      navigate(() => { state.currentGroupId = g.id; });
    });
    card.querySelector("[data-edit]").addEventListener("click", (e) => {
      e.stopPropagation();
      openGroupModal(g);
    });
    grid.appendChild(card);
  }
}

function videoCardHtml(v) {
  const hasProgress = v.progress > 5 && v.duration && v.progress < v.duration - 10;
  const pct = hasProgress ? Math.min(100, Math.round((v.progress / v.duration) * 100)) : 0;
  return `
    <div class="video-thumb-wrap" data-hover-thumb>
      <img src="${v.thumbnailUrl}" alt="" data-poster="${v.thumbnailUrl}">
      <span class="res-badge">${v.resolutionLabel || ""}</span>
      <button class="fav-toggle" title="Toggle favorite">${v.favorite ? "★" : "☆"}</button>
      <span class="duration-badge">${formatDuration(v.duration)}</span>
      ${hasProgress ? `<div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>` : ""}
    </div>
    <div class="video-info">
      <div class="video-name" title="${escapeHtml(v.fileName)}">${escapeHtml(v.fileName)}</div>
      <div class="video-sub">${formatSize(v.size)} · ${v.watched ? "watched" : "unwatched"}${v.sourceLabel ? ` · ${escapeHtml(v.sourceLabel)}` : ""}</div>
      ${v.tags && v.tags.length ? `<div class="video-tags">${v.tags.map((t) => `<span class="mini-tag">${escapeHtml(t)}</span>`).join("")}</div>` : ""}
    </div>
  `;
}

function renderVideos() {
  const grid = el("videosGrid");
  grid.innerHTML = "";
  for (const v of state.videos) {
    const card = document.createElement("div");
    card.className = "video-card";
    card.innerHTML = videoCardHtml(v);

    // Hover-to-preview: cycle through filmstrip frames while the mouse is over the thumbnail.
    const thumbWrap = card.querySelector("[data-hover-thumb]");
    const img = thumbWrap.querySelector("img");
    let hoverTimer = null;
    if (v.filmstripUrls && v.filmstripUrls.length) {
      thumbWrap.addEventListener("mouseenter", () => {
        let i = 0;
        hoverTimer = setInterval(() => {
          img.src = v.filmstripUrls[i % v.filmstripUrls.length];
          i++;
        }, 500);
      });
      thumbWrap.addEventListener("mouseleave", () => {
        clearInterval(hoverTimer);
        img.src = img.dataset.poster;
      });
    }
    card.querySelector(".fav-toggle").addEventListener("click", async (e) => {
      e.stopPropagation();
      await fetch(`/api/videos/${v.id}/favorite?${qs(withUser())}`, { method: "POST" });
      loadVideos().then(render);
    });
    card.addEventListener("click", () => openVideoModal(v));
    grid.appendChild(card);
  }
}

function renderDuplicates() {
  const list = el("duplicatesList");
  list.innerHTML = "";
  for (const group of state.duplicates) {
    const block = document.createElement("div");
    block.className = "duplicate-group";
    block.innerHTML = `<div class="duplicate-group-header">${formatSize(group.size)} · ${group.videos.length} matching files</div>`;
    const row = document.createElement("div");
    row.className = "duplicate-row";
    for (const v of group.videos) {
      const item = document.createElement("div");
      item.className = `duplicate-item${v.hidden ? " is-hidden" : ""}`;
      item.innerHTML = `
        <img src="${v.thumbnailUrl}" alt="">
        <div class="duplicate-info">
          <div class="video-name" title="${escapeHtml(v.fileName)}">${escapeHtml(v.fileName)}</div>
          <div class="video-sub">${formatDuration(v.duration)} · ${escapeHtml(v.sourceLabel || "")}</div>
          <div class="duplicate-path" title="${escapeHtml(v.filePath)}">${escapeHtml(v.filePath)}</div>
        </div>
        <div class="duplicate-actions">
          <button class="btn btn-ghost copy-path-btn">Copy path</button>
          <button class="btn btn-ghost hide-btn">${v.hidden ? "Unhide" : "Hide from library"}</button>
        </div>
      `;
      item.querySelector(".copy-path-btn").addEventListener("click", () => {
        navigator.clipboard.writeText(v.filePath).catch(() => {});
      });
      item.querySelector(".hide-btn").addEventListener("click", async () => {
        await fetch(`/api/videos/${v.id}/hidden`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ hidden: !v.hidden })
        });
        loadDuplicates().then(render);
        loadStats();
      });
      row.appendChild(item);
    }
    block.appendChild(row);
    list.appendChild(block);
  }
  const note = document.createElement("p");
  note.className = "duplicate-note";
  note.textContent = "Matches are based on identical file size and near-identical length. Hiding a file only removes it from this library view — it stays on your computer. Delete files you don't want directly in your file explorer.";
  if (state.duplicates.length) list.appendChild(note);
}

// ---------- video modal ----------

let currentVideo = null;
let progressSaveTimer = null;
let lastProgressSaveAt = 0;

// Tries to build a link that opens VLC's mobile app directly on THIS device (not the server).
// These rely on URL schemes the VLC apps register - well-documented and widely used, but
// exact behavior can vary a little by VLC app version, which is why "Copy stream link" (a
// guaranteed-to-work fallback via VLC's own Network Stream feature) always sits next to it.
function detectMobileOS() {
  const ua = navigator.userAgent || navigator.vendor || "";
  if (/iPad|iPhone|iPod/.test(ua) && !window.MSStream) return "ios";
  if (/android/i.test(ua)) return "android";
  return null;
}

function buildVlcDeviceLink(streamUrl, os) {
  if (os === "ios") return `vlc://${streamUrl}`;
  if (os === "android") {
    const withoutScheme = streamUrl.replace(/^https?:\/\//, "");
    const scheme = streamUrl.startsWith("https") ? "https" : "http";
    const fallback = encodeURIComponent("https://play.google.com/store/apps/details?id=org.videolan.vlc");
    return `intent://${withoutScheme}#Intent;scheme=${scheme};package=org.videolan.vlc;type=video/*;S.browser_fallback_url=${fallback};end`;
  }
  return null;
}

function openVideoModal(v) {
  currentVideo = v;
  el("modalTitle").textContent = v.fileName;
  el("modalMeta").innerHTML = `
    <span>${formatDuration(v.duration)}</span>
    <span>${v.resolutionLabel || "?"}</span>
    <span>${formatSize(v.size)}</span>
    <span>${v.codec || ""}</span>
    ${v.sourceLabel ? `<span>${escapeHtml(v.sourceLabel)}</span>` : ""}
  `;

  const player = el("playerVideo");
  player.src = `/api/videos/${v.id}/stream`;
  // Resume where you left off, as long as it's meaningfully mid-video.
  const resumeAt = v.progress > 5 && v.duration && v.progress < v.duration - 10 ? v.progress : 0;
  const onLoadedMeta = () => {
    if (resumeAt) player.currentTime = resumeAt;
    player.removeEventListener("loadedmetadata", onLoadedMeta);
  };
  player.addEventListener("loadedmetadata", onLoadedMeta);

  lastProgressSaveAt = 0;
  player.ontimeupdate = () => {
    const now = Date.now();
    if (now - lastProgressSaveAt > 5000 && player.currentTime > 1) {
      lastProgressSaveAt = now;
      fetch(`/api/videos/${v.id}/progress`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ position: player.currentTime, userId: state.userId })
      }).catch(() => {});
    }
  };

  el("favBtn").textContent = v.favorite ? "★" : "☆";
  el("favBtn").classList.toggle("active", v.favorite);
  el("watchedBtn").textContent = v.watched ? "✔" : "◻";
  el("watchedBtn").classList.toggle("active", v.watched);
  el("vlcBtn").textContent = "Open in VLC (this computer)";
  el("vlcBtn").disabled = false;

  // The stream URL needs to be absolute (with whatever host/port you're currently browsing
  // via) so it also works correctly when you're on your phone hitting the LAN/.local address.
  const streamUrl = new URL(`/api/videos/${v.id}/stream`, window.location.href).href;
  const deviceLink = buildVlcDeviceLink(streamUrl, detectMobileOS());
  const deviceBtn = el("vlcDeviceBtn");
  deviceBtn.classList.toggle("hidden", !deviceLink);
  if (deviceLink) deviceBtn.href = deviceLink;

  el("copyLinkBtn").onclick = () => {
    navigator.clipboard.writeText(streamUrl).then(() => {
      const btn = el("copyLinkBtn");
      const original = btn.textContent;
      btn.textContent = "Copied!";
      setTimeout(() => { btn.textContent = original; }, 1500);
    }).catch(() => alert(`Couldn't copy automatically. Here's the link:\n\n${streamUrl}`));
  };

  renderTagChips(v.tags || []);

  const strip = el("filmstrip");
  strip.innerHTML = "";
  for (const url of v.filmstripUrls) {
    const img = document.createElement("img");
    img.src = url;
    img.addEventListener("click", async () => {
      const framePath = url.replace(/^\/data\//, "");
      await fetch(`/api/videos/${v.id}/thumbnail`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ framePath })
      });
      loadVideos().then(render);
    });
    strip.appendChild(img);
  }

  el("videoModal").classList.remove("hidden");
}

function renderTagChips(tags) {
  const wrap = el("tagChips");
  wrap.innerHTML = "";
  for (const t of tags) {
    const chip = document.createElement("span");
    chip.className = "tag-chip";
    chip.innerHTML = `${escapeHtml(t)} <button class="tag-remove" title="Remove tag">✕</button>`;
    chip.querySelector(".tag-remove").addEventListener("click", () => saveTags(tags.filter((x) => x !== t)));
    wrap.appendChild(chip);
  }
}

async function saveTags(tags) {
  if (!currentVideo) return;
  const updated = await fetch(`/api/videos/${currentVideo.id}/tags`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tags })
  }).then((r) => r.json());
  currentVideo = updated;
  renderTagChips(updated.tags || []);
  loadTags();
  loadVideos().then(render);
}

el("tagInput").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || !currentVideo) return;
  const value = e.target.value.trim();
  if (!value) return;
  const tags = [...new Set([...(currentVideo.tags || []), value])];
  saveTags(tags);
  e.target.value = "";
});

function closeVideoModal() {
  el("videoModal").classList.add("hidden");
  const player = el("playerVideo");
  // Save final position immediately on close so it isn't lost between the 5-second autosaves.
  if (currentVideo && player.currentTime > 1) {
    fetch(`/api/videos/${currentVideo.id}/progress`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ position: player.currentTime, userId: state.userId })
    }).catch(() => {}).finally(() => loadForCurrentView().then(render));
  }
  player.pause();
  player.ontimeupdate = null;
  player.removeAttribute("src");
  player.load();
  currentVideo = null;
}

el("modalClose").addEventListener("click", closeVideoModal);
el("videoModal").querySelector(".modal-backdrop").addEventListener("click", closeVideoModal);

el("vlcBtn").addEventListener("click", async () => {
  if (!currentVideo) return;
  const btn = el("vlcBtn");
  btn.disabled = true;
  btn.textContent = "Opening…";
  try {
    const res = await fetch(`/api/videos/${currentVideo.id}/open-vlc`, { method: "POST" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Could not open VLC");
    btn.textContent = "Opened ✓";
    setTimeout(() => { btn.textContent = "Open in VLC"; btn.disabled = false; }, 2000);
  } catch (err) {
    alert(err.message);
    btn.textContent = "Open in VLC";
    btn.disabled = false;
  }
});

el("favBtn").addEventListener("click", async () => {
  if (!currentVideo) return;
  const updated = await fetch(`/api/videos/${currentVideo.id}/favorite?${qs(withUser())}`, { method: "POST" }).then((r) => r.json());
  currentVideo = updated;
  el("favBtn").textContent = updated.favorite ? "★" : "☆";
  el("favBtn").classList.toggle("active", updated.favorite);
  loadVideos().then(render);
});

el("watchedBtn").addEventListener("click", async () => {
  if (!currentVideo) return;
  const updated = await fetch(`/api/videos/${currentVideo.id}/watched?${qs(withUser())}`, { method: "POST" }).then((r) => r.json());
  currentVideo = updated;
  el("watchedBtn").textContent = updated.watched ? "✔" : "◻";
  el("watchedBtn").classList.toggle("active", updated.watched);
  loadVideos().then(render);
});

// ---------- group modal ----------

let editingGroup = null;

function openGroupModal(g) {
  editingGroup = g;
  el("groupNameInput").value = g.name;
  el("wallpaperPreview").innerHTML = g.wallpaperUrl ? `<img src="${g.wallpaperUrl}">` : "";

  const picker = el("groupFramePicker");
  picker.innerHTML = "";
  fetch(`/api/videos?groupId=${g.id}`).then((r) => r.json()).then((vids) => {
    for (const v of vids) {
      for (const url of v.filmstripUrls.slice(0, 2)) {
        const img = document.createElement("img");
        img.src = url;
        img.title = v.fileName;
        img.addEventListener("click", () => {
          el("wallpaperPreview").innerHTML = `<img src="${url}">`;
          el("wallpaperPreview").dataset.pendingFrame = url.replace(/^\/data\//, "");
        });
        picker.appendChild(img);
      }
    }
  });

  el("groupModal").classList.remove("hidden");
}

function closeGroupModal() {
  el("groupModal").classList.add("hidden");
  delete el("wallpaperPreview").dataset.pendingFrame;
  editingGroup = null;
}

el("groupModalClose").addEventListener("click", closeGroupModal);
el("groupModal").querySelector(".modal-backdrop").addEventListener("click", closeGroupModal);

el("wallpaperUpload").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file || !editingGroup) return;
  const fd = new FormData();
  fd.append("wallpaper", file);
  const updated = await fetch(`/api/groups/${editingGroup.id}/wallpaper/upload`, { method: "POST", body: fd }).then((r) => r.json());
  el("wallpaperPreview").innerHTML = `<img src="${updated.wallpaperUrl}">`;
});

el("saveGroupBtn").addEventListener("click", async () => {
  if (!editingGroup) return;
  const newName = el("groupNameInput").value.trim();
  if (newName) await fetch(`/api/groups/${editingGroup.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: newName })
  });

  const pendingFrame = el("wallpaperPreview").dataset.pendingFrame;
  if (pendingFrame) {
    await fetch(`/api/groups/${editingGroup.id}/wallpaper/from-frame`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ framePath: pendingFrame })
    });
  }
  closeGroupModal();
  refreshAll();
});

// ---------- profile switcher ----------

function openProfileModal() {
  renderProfileList();
  el("profileModal").classList.remove("hidden");
}

function closeProfileModal() {
  el("profileModal").classList.add("hidden");
}

function renderProfileList() {
  const list = el("profileList");
  list.innerHTML = "";
  for (const u of state.users) {
    const row = document.createElement("div");
    row.className = `profile-row${u.id === state.userId ? " active" : ""}`;
    row.innerHTML = `
      <span class="profile-dot" style="background:${u.color}"></span>
      <span class="profile-row-name">${escapeHtml(u.name)}</span>
      ${u.id === state.userId ? '<span class="profile-current">current</span>' : ""}
      ${u.id !== "default" ? '<button class="profile-delete" title="Delete profile">✕</button>' : ""}
    `;
    row.addEventListener("click", (e) => {
      if (e.target.closest(".profile-delete")) return;
      state.userId = u.id;
      localStorage.setItem("reel_user_id", u.id);
      closeProfileModal();
      refreshAll();
    });
    const delBtn = row.querySelector(".profile-delete");
    if (delBtn) {
      delBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        await fetch(`/api/users/${u.id}`, { method: "DELETE" });
        if (state.userId === u.id) {
          state.userId = "default";
          localStorage.setItem("reel_user_id", "default");
        }
        loadUsers().then(renderProfileList);
      });
    }
    list.appendChild(row);
  }
}

el("profileBadge").addEventListener("click", openProfileModal);
el("profileModalClose").addEventListener("click", closeProfileModal);
el("profileModal").querySelector(".modal-backdrop").addEventListener("click", closeProfileModal);

el("addProfileBtn").addEventListener("click", addProfile);
el("newProfileName").addEventListener("keydown", (e) => { if (e.key === "Enter") addProfile(); });

async function addProfile() {
  const input = el("newProfileName");
  const name = input.value.trim();
  if (!name) return;
  const colors = ["#e8a94b", "#4fc7b5", "#e8637a", "#8b9be8", "#9be86b"];
  const color = colors[Math.floor(Math.random() * colors.length)];
  const user = await fetch("/api/users", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, color })
  }).then((r) => r.json());
  input.value = "";
  await loadUsers();
  state.userId = user.id;
  localStorage.setItem("reel_user_id", user.id);
  renderProfileList();
  closeProfileModal();
  refreshAll();
}

// ---------- toolbar wiring ----------

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    navigate(() => {
      state.view = tab.dataset.view;
      state.currentGroupId = null;
    });
  });
});

el("groupBackBtn").addEventListener("click", () => {
  navigate(() => { state.currentGroupId = null; });
});

let searchDebounce = null;
el("searchInput").addEventListener("input", (e) => {
  clearTimeout(searchDebounce);
  searchDebounce = setTimeout(() => {
    navigate(() => {
      state.search = e.target.value.trim();
      // A non-empty search always searches across everything, ignoring the current group drill-down.
      if (state.search) state.currentGroupId = null;
    });
  }, 250);
});

el("lengthFilter").addEventListener("change", (e) => {
  navigate(() => {
    state.lengthRange = e.target.value ? e.target.value.split("-").map(Number) : null;
  });
});

el("sourceFilter").addEventListener("change", (e) => {
  navigate(() => { state.source = e.target.value; });
});

el("tagFilter").addEventListener("change", (e) => {
  navigate(() => { state.tag = e.target.value; });
});

el("sortSelect").addEventListener("change", (e) => {
  navigate(() => { state.sort = e.target.value; });
});

// ---------- jump to top / bottom ----------

el("scrollTopBtn").addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
el("scrollBottomBtn").addEventListener("click", () =>
  window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" })
);

// ---------- rescan ----------

let pollTimer = null;

el("rescanBtn").addEventListener("click", async () => {
  const force = el("forceRescanCheckbox").checked;
  if (force && !confirm("This re-processes every video, not just new ones, so it'll take about as long as your first scan. Continue?")) return;
  await fetch("/api/scan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ force })
  });
  el("scanBanner").classList.remove("hidden");
  pollTimer = setInterval(pollScanStatus, 700);
});

async function pollScanStatus() {
  const status = await fetch("/api/scan/status").then((r) => r.json());
  if (status.total > 0) {
    const pct = Math.round((status.current / status.total) * 100);
    el("scanFill").style.width = `${pct}%`;
    el("scanText").textContent = `Scanning [${status.current}/${status.total}] ${status.fileName}`;
  } else {
    el("scanText").textContent = "Scanning…";
  }
  if (!status.running) {
    clearInterval(pollTimer);
    el("scanBanner").classList.add("hidden");
    if (status.error) alert(`Scan finished with an error: ${status.error}`);
    refreshAll();
  }
}

// ---------- init ----------

refreshAll();
