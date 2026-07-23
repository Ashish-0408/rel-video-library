// electron/main.js
// Wraps the existing Express server (server.js) in a native desktop window,
// so the app can be launched with a double-click instead of a terminal command.
// This file changes nothing about how the server or website work - it just
// starts the same server in-process and points a window at it.

const { app, BrowserWindow, Menu, shell } = require("electron");
const path = require("path");
const { startServer } = require("../server");

let mainWindow = null;

async function createWindow() {
  const { port } = await startServer({ silent: false });

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 720,
    minHeight: 480,
    backgroundColor: "#17181c", // matches the app's dark theme - avoids a white flash on load
    title: "Reel — Video Library",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  // Open any link that isn't the app itself (e.g. a "docs" link) in the system browser
  // instead of inside the app window.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.loadURL(`http://localhost:${port}`);
  mainWindow.on("closed", () => { mainWindow = null; });
}

// A minimal menu bar - just enough for reload/zoom/devtools/quit, no unrelated defaults.
function buildMenu() {
  const template = [
    {
      label: "Reel",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { type: "separator" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "quit" }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(() => {
  buildMenu();
  createWindow();

  app.on("activate", () => {
    // macOS convention: re-open a window when the dock icon is clicked and none are open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  // Windows/Linux convention: quit the whole app (and stop the server) when the last window closes.
  if (process.platform !== "darwin") app.quit();
});
