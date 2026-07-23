# Reel — your own local video library website

A website that runs entirely on your own computer (nothing is uploaded anywhere) and lets you:

- Browse all videos in a folder (and its subfolders)
- Automatically **group related videos together by filename** (e.g. episodes of the same show, or "Trip Day 1 / Day 2") and set a custom **wallpaper image** for each group so you can recognize it at a glance
- **Search** videos by name, and filter by **length**
- See **preview frames** pulled from inside each video, so you know what it's about without opening it — including a hover-to-preview effect on thumbnails
- Play videos directly in the browser
- Mark videos as **favorites** or **watched**
- Rescan the folder any time you add new videos

It's built with Node.js + a plain HTML/CSS/JS frontend — no accounts, no cloud, no build tools required.

---

## Table of contents

1. [What you need before starting](#1-what-you-need-before-starting)
2. [Install Node.js](#2-install-nodejs)
3. [Get the project files onto your computer](#3-get-the-project-files-onto-your-computer)
4. [Install the project's dependencies](#4-install-the-projects-dependencies)
5. [Point the app at your videos folder](#5-point-the-app-at-your-videos-folder)
6. [Run the app](#6-run-the-app)
7. [Using the website](#7-using-the-website)
8. [Everything the app can do (feature list)](#8-everything-the-app-can-do-feature-list)
9. [How the automatic grouping works](#9-how-the-automatic-grouping-works)
10. [Troubleshooting](#10-troubleshooting)
11. [Running it as a desktop app](#11-running-it-as-a-desktop-app)
12. [Project file structure](#12-project-file-structure)
13. [Ideas for going further](#13-ideas-for-going-further)

---

## 1. What you need before starting

- A Windows, Mac, or Linux computer
- A folder somewhere on your computer that has video files in it (`.mp4`, `.mkv`, `.avi`, `.mov`, `.webm`, `.flv`, `.wmv`, `.m4v`, `.mpg`, `.mpeg`)
- About 15 minutes

You do **not** need to know how to code. You do **not** need to separately install ffmpeg — the project installs its own copy automatically as part of step 4.

---

## 2. Install Node.js

Node.js is the free program that runs the website's backend on your computer.

1. Go to **https://nodejs.org**
2. Download the **LTS** version (the button that says "Recommended for Most Users")
3. Run the installer and click through with the default options (just keep clicking "Next" / "Continue")
4. Once it's done, confirm it worked:
   - **Windows:** Press the Windows key, type `cmd`, press Enter to open Command Prompt
   - **Mac:** Press `Cmd + Space`, type `terminal`, press Enter
   - **Linux:** Open your Terminal app
5. In the window that opens, type this and press Enter:

   ```
   node -v
   ```

   You should see something like `v20.11.0`. If you see "command not found," restart your computer and try again (this refreshes the system's list of installed programs).

---

## 3. Get the project files onto your computer

You should already have a folder called **`video-library`** containing this README and all the project files. Place that whole folder somewhere easy to find, for example:

- Windows: `C:\Users\YourName\video-library`
- Mac/Linux: `/Users/YourName/video-library`

---

## 4. Install the project's dependencies

"Dependencies" are the small helper libraries the app needs (the web server framework, the tool that reads video files, etc). You install them all with one command.

1. Open your Terminal / Command Prompt (from step 2)
2. Navigate into the project folder. Type `cd ` (with a space after it), then drag the `video-library` folder from your file explorer into the terminal window (this pastes its full path), then press Enter. It should look like:

   ```
   cd C:\Users\YourName\video-library
   ```

3. Now install everything with:

   ```
   npm install
   ```

4. Wait for it to finish (30 seconds to a couple of minutes depending on your internet). You'll see a new `node_modules` folder appear inside `video-library` — that's normal, that's where the installed libraries live. This step also downloads a private copy of **ffmpeg** (the video-processing engine), so you don't need to install that separately.

---

## 5. Point the app at your videos folder

1. Open the file `config.json` (inside the `video-library` folder) in any text editor — Notepad, TextEdit, VS Code, whatever you have.
2. Find this section:

   ```json
   "videoFolders": [
     "C:/Users/YourName/Videos",
     "D:/Movies"
   ],
   ```

3. Replace the paths with the **real folder(s) on your computer** where your videos are. A few tips:
   - You can list **as many folders as you want** — one entry per line, separated by commas. This is how you add multiple video sources (e.g. an internal drive folder *and* an external hard drive folder). Delete the second line if you only have one folder.
   - Use forward slashes `/` even on Windows, e.g. `"C:/Users/Ashish/Videos"`
   - On Mac/Linux it'll look like `"/Users/ashish/Movies"` or `"/home/ashish/Videos"`
   - Each folder is scanned **recursively** (including every subfolder inside it)
   - If a listed folder doesn't exist (e.g. an external drive isn't plugged in), the app just skips it with a warning instead of failing — so it's safe to list a folder that isn't always connected
4. Save the file.

Once you have more than one folder configured, a **Folder** dropdown appears in the toolbar so you can filter the library down to just one source at a time, and each video shows which folder it came from.

Optional settings in the same file:
- `"port"` — which local port the website runs on (default `4300`). Only change this if `4300` is already used by something else on your computer.
- `"hostname"` — the friendly `.local` name used for phone/tablet access (default `reel`, meaning `http://reel.local:4300`). Change it if you'd rather use something else, or if you run more than one copy of this app on your network.
- `"filmstripFrameCount"` — how many preview frames to pull out of each video (default `6`).
- `"groupSimilarityThreshold"` — how aggressively to group similarly-named videos together (0 to 1, default `0.55`). Higher = stricter matching, fewer/smaller groups. Lower = looser matching, bigger groups.
- `"vlcPath"` — leave blank to auto-detect a normal VLC install; only set this if VLC is installed somewhere unusual (see [section 7f](#7f-playing-videos-in-vlc-instead-of-the-browser)).

---

## 6. Run the app

Back in your terminal (still inside the `video-library` folder), type:

```
npm start
```

You should see something like:

```
  Video Library running at http://localhost:4300

  Watching 1 folder(s):
    - C:/Users/YourName/Videos

  From your phone or another device on the same WiFi, try:
    http://192.168.1.42:4300
    http://reel.local:4300  (works out of the box on iPhone/Mac;
                              on Android/Windows, use the IP address above instead)

  Open one of the URLs above in your browser. Click "Rescan Library" the first time.
```

Now open your web browser (Chrome, Edge, Firefox, Safari — any of them) and go to:

```
http://localhost:4300
```

**On your phone or tablet**, as long as it's connected to the same WiFi as your computer, you can open the site there too — see [section 7a](#7a-accessing-it-from-your-phone) below.

The site will load with an empty library. Click the **"Rescan Library"** button in the top right. The app will now walk through your video folder, read each video's length/resolution, and cut out preview thumbnails. A progress bar shows you what it's doing. This first scan is the slowest part — after that, rescans are fast because unchanged files are skipped.

**Important:** Keep the terminal window open while you use the site — closing it stops the server. When you're done, click into the terminal and press `Ctrl + C` to stop it. Next time, just run `npm start` again from inside the folder (you don't need to redo steps 3–4).

---

## 7. Using the website

- **Groups tab** (default view): shows a tile for every group of related videos, with its wallpaper image (if you've set one) and a video count. Click a tile to see the videos inside.
- **All Videos tab**: every video in your library, regardless of grouping.
- **Favorites tab**: only videos you've starred.
- **Duplicates tab**: see [section 7d](#7d-finding-duplicate-files) below.
- **Search bar**: type any part of a filename *or a tag* to filter instantly, across the current view.
- **Folder / Tag / Length dropdowns**: narrow the library down by source folder, tag, or length (under 5 min, 5–20 min, 20–60 min, over an hour).
- **Sort dropdown**: by name, length, size, or recently added.
- **Clicking a video** opens a player where you can watch it, star it as a favorite, mark it watched, add/remove tags, and click any of its preview frames to make that frame the video's thumbnail.
- **Clicking the pencil icon on a group tile** lets you rename the group and set its wallpaper — either by uploading your own image or by picking one of the preview frames already pulled from a video in that group.
- **Jump-to-top / jump-to-bottom buttons** in the bottom-right corner of the screen for quickly scrolling a long list.
- Navigating around — opening a group, switching tabs, then going back — returns you to the same scroll position you left, instead of dumping you back at the top.
- **Rescan Library button**: run this again any time you add, remove, or rename video files. This is a fast scan — it skips videos it's already processed.
- **Force regenerate checkbox** (next to Rescan): check this before clicking Rescan to re-process *every* video from scratch, including ones already in your library — use this after changing a setting like `filmstripFrameCount` in `config.json` that only affects how thumbnails are generated. It's slower (about as long as your first-ever scan), but never touches your groups, wallpapers, favorites, tags, or profiles — only thumbnails/filmstrips get regenerated.

### 7a. Accessing it from your phone

The server listens on your whole local network, not just this computer, so any phone, tablet, or laptop on the **same WiFi** can open the site too. When you run `npm start`, the terminal prints the exact addresses to use — there are two kinds:

- **IP address** (e.g. `http://192.168.1.42:4300`) — always works, on every device and OS. If it ever changes (some home routers reassign IPs), just check the terminal output again.
- **`.local` domain** (e.g. `http://reel.local:4300`) — a friendlier name that doesn't require you to look up your computer's IP each time. This works out of the box on **iPhone/iPad and Mac** (they support Bonjour/mDNS natively). On **Android and Windows devices**, `.local` names often aren't resolved automatically, so use the IP address instead — it's just as fast and always reliable.

Your computer needs to stay on and running `npm start` for other devices to reach it — this is a local server, not something hosted on the internet.

### 7b. Profiles (if more than one person will use it)

Click the badge in the top-right corner (it starts out named "Everyone") to open the profile switcher. Profiles keep **favorites, watched status, and continue-watching** separate per person, while the library itself — the videos, groups, wallpapers, and tags — stays shared for everyone.

There are no passwords; anyone using the computer can switch profiles freely. This is meant for separating "what have I watched" between people in the same household, not for restricting access to anyone.

To add a profile: open the switcher, type a name, click **Add**. To delete one: click the ✕ next to it (you can't delete the default "Everyone" profile). Your current profile is remembered on this browser/device between visits.

### 7c. Tags

Open any video and scroll to the **Tags** section to add freeform tags or genres — type a word and press Enter. Tags are shared library-wide (not per-profile), so they're a good fit for things like genre, event names, or "needs-review." Use the **Tag** dropdown in the toolbar, or just type a tag into the search bar, to filter by tag.

### 7d. Continue Watching

While a video is playing, the app quietly saves your position every few seconds. As long as you're at least a few seconds in and haven't finished, that video shows up in a **Continue Watching** row at the top of the Groups tab, with a progress bar and how much time is left. Click it to jump straight back in where you left off. Finishing a video (or getting within the last 10 seconds) automatically marks it watched and clears it from this row.

This is tracked per-profile, so everyone sees their own continue-watching row.

### 7e. Finding duplicate files

The **Duplicates** tab flags videos that are likely the same file appearing more than once — matched by **identical file size** and **near-identical length**. For each match it shows both files' names, folder, and full path.

This is intentionally read-only and non-destructive: hiding a match with the **Hide from library** button only removes it from Reel's view (the file stays exactly where it is on disk), and **Copy path** copies the full file path so you can find and delete it yourself in File Explorer/Finder if you decide it really is a duplicate. Reel never deletes anything from your computer.

### 7f. Playing videos in VLC instead of the browser

The built-in player works for most `.mp4` files, but browsers are picky about codecs — some `.mkv`, `.avi`, or oddly-encoded files may not play in-browser at all. Open any video and you'll see three VLC-related buttons; which one to use depends on which device you're actually watching on:

- **Open in VLC (this computer)** — launches VLC on whichever computer is running the server. Use this when you're sitting at that computer. Reel finds VLC in the usual install locations automatically (`Program Files\VideoLAN\VLC` on Windows, `/Applications/VLC.app` on Mac, `/usr/bin/vlc` on Linux); if yours is somewhere unusual, set `"vlcPath"` in `config.json` to the full path of the VLC executable.
- **Open in VLC (this device)** — only appears when you're browsing from a phone with VLC installed (iOS or Android). This hands the video's network stream link straight to your phone's VLC app, so it plays right there on the phone over WiFi — no casting to the desktop involved.
- **Copy stream link** — copies a direct link to the video that works from any device. If the button above doesn't trigger VLC for some reason (app version differences, etc.), open VLC yourself, go to **Network Stream** (sometimes called "Open Network"), and paste the link in.

**Important:** clicking "Open in VLC (this computer)" from your phone opens VLC on the *desktop*, not the phone — that's intentional (handy for casting to a TV/desktop from your phone), but if you actually want to watch on the phone, use "Open in VLC (this device)" or "Copy stream link" instead.

---

## 8. Everything the app can do (feature list)

Things you asked for:
- ✅ Browse all videos in a folder (recursively, including subfolders)
- ✅ Automatic grouping of related videos by filename
- ✅ Custom wallpaper per group (upload an image, or use a frame pulled from one of the group's videos)
- ✅ Search by name
- ✅ Filter/sort by length (and file size, and date added)
- ✅ Preview frames pulled from inside each video so you can tell what it's about at a glance

Extra features included because they round out a video library app nicely:
- ✅ **Hover-to-preview** — hover your mouse over any video thumbnail and it cycles through the extracted preview frames like a mini slideshow, so you don't even need to click in
- ✅ **In-browser playback** with proper seeking/scrubbing support (the server streams video in chunks so you can jump to any point instantly, even in large files)
- ✅ **Pick your own thumbnail** — click any preview frame in a video's detail view to make it the thumbnail shown in the grid
- ✅ **Favorites** — star videos to quickly find them again in the Favorites tab
- ✅ **Watched marker** — track what you've already seen
- ✅ **Smart rescanning** — unchanged files are skipped on rescan (matched by file size + modified date), so adding a few new videos to a large library rescans in seconds, not minutes
- ✅ **Group renaming** — the auto-generated group name is just a starting point; rename any group
- ✅ **Library stats bar** — total video count, group count, and total watch-time at a glance
- ✅ Fully responsive layout that works on a phone or tablet on your home network too
- ✅ **Multiple video folder sources** — point the app at more than one folder (e.g. an internal drive and an external one) and filter by source in the toolbar
- ✅ **`.local` domain access from mobile** — the app advertises a friendly `http://reel.local:4300` address over your network in addition to printing your computer's IP address, so you don't have to look up an IP every time
- ✅ **Faster mobile playback** — the server sends the correct video format header for each file type and streams in larger chunks, which fixes slow starts/buffering on some mobile browsers that are picky about this
- ✅ **Scroll position memory + jump buttons** — going into a group, switching tabs, or searching and then backing out returns you right where you left off, and floating "jump to top / bottom" buttons make long libraries easy to navigate
- ✅ **Tags/genres** — add freeform tags to any video and filter or search by them
- ✅ **Continue Watching** — the app remembers your playback position and surfaces unfinished videos in a row at the top of the Groups tab
- ✅ **Duplicate finder** — flags likely-duplicate files (matched by size + length) so you can review and clean up your collection, without ever touching files on disk itself
- ✅ **Profiles** — separate favorites, watched status, and continue-watching per person, with no login required
- ✅ **Desktop app option** — launch it as a native window with a double-click instead of a terminal command (see [section 11](#11-running-it-as-a-desktop-app))
- ✅ **Open in VLC** — for files the browser's built-in player struggles with, open them in VLC instead — either on the computer running the server, or directly on your phone if it has VLC installed

---

## 9. How the automatic grouping works

The app looks at every filename, strips out the noise (file extension, resolution tags like `1080p`, codec tags like `x264`, release years, season/episode markers like `S01E02`, bracketed release-group tags), and compares what's left.

- Files that clean down to the **exact same base name** are grouped immediately — this is how it catches TV episodes (`My.Show.S01E01.mkv` and `My.Show.S01E02.mkv` both become "My Show") and sequels/parts (`Vacation Trip Day 1.mp4`, `Vacation Trip Day 2.mp4` become "Vacation Trip Day").
- Anything left over is compared using a text-similarity score, and sufficiently similar names are merged into the same group too.
- A video with a totally unique name becomes its own single-video "group," which is normal and expected.

If a group's grouping looks wrong, you have two options:
- Rename the file itself to be more consistent with its siblings, then rescan
- Adjust `groupSimilarityThreshold` in `config.json` (lower = more merging, higher = less)

---

## 10. Troubleshooting

**"npm warn allow-scripts ... ffmpeg-static ... not yet covered by allowScripts"**
This is a newer npm security feature, not an error — your install still succeeded. It means npm skipped running `ffmpeg-static`'s install script, which is what downloads the actual ffmpeg program. Without it, thumbnail generation will fail. Fix it with:

```
npm approve-scripts --allow-scripts-pending
```

Approve `ffmpeg-static` when asked, then run `npm install` again. Confirm it worked by checking that `node_modules/ffmpeg-static/ffmpeg` (or `ffmpeg.exe` on Windows) exists.

**"npm install" fails or hangs**
Make sure you have an internet connection (it needs to download packages the first time) and that you're in the right folder (`cd` into `video-library` first).

**The browser says "This site can't be reached"**
Make sure the terminal window running `npm start` is still open and didn't show an error. Double-check you're going to `http://localhost:4300` (or whatever port you set in `config.json`).

**"No video folders configured" / "None of the folders ... exist" error when I click Rescan**
Open `config.json` and double-check the paths in `videoFolders` are correct, use forward slashes, and actually exist on your computer. A single missing folder (like an unplugged external drive) is just skipped with a warning — this error only appears if *none* of them can be found.

**Rescan seems stuck / very slow**
The first scan has to read and generate thumbnails for every single video, which takes real processing time — expect roughly 1–3 seconds per video depending on your computer. Progress is shown in the banner at the top. Subsequent rescans are much faster since unchanged videos are skipped.

**A video won't play / shows a black screen**
Not every codec is fully supported by every browser. Most `.mp4` (H.264) files work everywhere. Try opening the site in Chrome if another browser struggles, click **Open in VLC** in the video's detail view instead, or convert the file to `.mp4` with a free tool like HandBrake.

**"Open in VLC" says it couldn't find VLC**
Make sure VLC is actually installed on the computer running the server (not just on your phone, if you're browsing from there). If it's installed somewhere non-standard, set `"vlcPath"` in `config.json` to the full path of the VLC program itself and restart the server.

**I want to access this from my phone, on the same WiFi**
1. Find your computer's local IP address (Windows: `ipconfig`, Mac/Linux: `ifconfig` or `ip addr`, look for something like `192.168.1.42`)
2. On your phone's browser (connected to the same WiFi), go to `http://192.168.1.42:4300` (using your computer's actual IP)
3. Keep in mind: this only works while your computer is on, running the app, and on the same network.

**Port 4300 is already in use**
Change `"port": 4300` in `config.json` to something else, like `4400`, save, and restart with `npm start`.

---

## 11. Running it as a desktop app

If you'd rather not open a terminal every time, you have two options, from lightest to most complete:

### Option A: double-click launcher (no extra install)

Inside the `video-library` folder:
- **Windows:** double-click `start.bat`
- **Mac/Linux:** double-click `start.command` (on Mac, the first time you may need to right-click → Open, since it's from an unidentified developer; on Linux, run `chmod +x start.command` once first)

Either one starts the server and opens your browser to it automatically. A terminal window still appears in the background (that's the server running) — closing it stops the app, same as before, but you never have to type a command.

### Option B: a real desktop app window (via Electron)

This packages the site into its own native window, like a normal installed program, with no browser or visible terminal at all.

1. Install the extra desktop-app pieces (one-time, ~200MB):
   ```
   npm install
   ```
   (if you already ran this for the regular setup, it already installed everything needed — `electron` is listed as a dependency in `package.json`)
2. Launch the desktop window:
   ```
   npm run desktop
   ```

That opens Reel in its own window. Playback, search, everything works exactly the same — it's the same server and website, just wrapped in a native window instead of a browser tab.

**Building an installable .exe/.app/.AppImage:** if you want an actual installer you can double-click without running any npm command at all, run:
```
npm run dist
```
This uses `electron-builder` to produce a native installer for whatever operating system you run it *on* (a Windows PC produces a `.exe`, a Mac produces a `.app`/`.dmg`, Linux produces an `.AppImage`) — you generally can't cross-build a Windows installer from a Mac or vice versa without extra tooling. The finished installer appears in a new `dist/` folder. This step can take a few minutes and needs a decent amount of free disk space.

---

## 12. Project file structure

```
video-library/
├── config.json          ← you edit this: your video folder path(s) & settings
├── package.json          ← lists the libraries the app depends on
├── server.js              ← the web server and all API endpoints
├── start.bat               ← double-click launcher (Windows)
├── start.command            ← double-click launcher (Mac/Linux)
├── electron/
│   └── main.js                ← desktop app window wrapper (Option B above)
├── lib/
│   ├── db.js               ← simple JSON-file storage (no database software needed)
│   ├── grouping.js          ← the filename-similarity grouping algorithm
│   └── scanner.js            ← walks your folders, reads video metadata, extracts thumbnails
├── public/
│   ├── index.html            ← the page structure
│   ├── style.css              ← all visual styling
│   └── app.js                  ← all frontend behavior (search, filters, player, profiles, etc)
└── data/                        ← created automatically; stores your library index,
    ├── library.json                thumbnails, wallpapers, tags, and per-profile state.
    ├── thumbnails/                  Safe to delete if you want to force a completely
    └── wallpapers/                   clean rescan (you'll lose favorites/tags/progress).
```

---

## 13. Ideas for going further

If you want to keep extending this yourself:
- A "shuffle / random video" button
- Smarter duplicate detection using an audio/video fingerprint instead of just size + duration
- Export/import your library data (tags, favorites, wallpapers) to move it to another computer
- Real per-profile PINs, if you want more than an honor-system separation between people
- Auto-rescan on a schedule (e.g. every night) instead of only when you click the button

Have fun with your library!
