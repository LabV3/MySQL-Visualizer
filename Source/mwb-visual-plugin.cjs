const fs = require("fs");
const path = require("path");
const { BrowserWindow, Menu, ipcMain, dialog } = require("electron");
const { loadSavedConnections, listSchemas, introspectSchema } = require("./db-introspect.cjs");

const MENU_ITEM_ID = "__mwb_visual_open__";
const MENU_ITEM_LABEL = "Visualize Database";

let initialized = false;
let menuPatched = false;
let visualWindow = null;
let latestContext = {
    schema: "",
    table: "",
    connection: null,
    connections: [],
};

/**
 * Detect whether a native context menu belongs to a database schema, folder, table, or view.
 */
function isSchemaOrTableMenu(items) {
    if (!Array.isArray(items)) return false;
    const labels = new Set();

    const walk = (arr) => {
        for (const item of arr) {
            if (!item) continue;
            if (typeof item.label === "string") {
                labels.add(item.label.trim());
            }
            if (Array.isArray(item.submenu)) {
                walk(item.submenu);
            }
        }
    };
    walk(items);

    const definitiveMarkers = [
        "Select Rows",
        "Select Rows - Limit 1000",
        "Set As Current Database Schema",
        "Set as Default Schema",
        "Drop Schema...",
        "Dump to Disk",
        "Table Inspector",
        "Schema Inspector",
    ];

    return definitiveMarkers.some((marker) => labels.has(marker));
}

/**
 * Inspect the MySQL Workbench DOM at (x, y) to extract the right-clicked schema and optional table.
 */
async function detectContextFromWindow(browserWindow, request) {
    const connections = loadSavedConnections();
    const defaultConn = connections.find((c) => Number(c.port) === 44444) || connections[0] || {
        name: "MySQL",
        host: "127.0.0.1",
        port: 44444,
        user: "root",
    };

    let domInfo = { table: "", schema: "" };

    try {
        if (browserWindow && !browserWindow.isDestroyed()) {
            const x = Number.isFinite(request?.x) ? Math.round(request.x) : -1;
            const y = Number.isFinite(request?.y) ? Math.round(request.y) : -1;

            domInfo = await browserWindow.webContents.executeJavaScript(`
                (() => {
                    const result = { table: "", schema: "" };
                    try {
                        const target = (${x} >= 0 && ${y} >= 0) ? document.elementFromPoint(${x}, ${y}) : null;
                        let row = target ? target.closest(".tabulator-row, [role='treeitem'], .tree-item") : null;
                        if (!row) {
                            row = document.querySelector(".tabulator-row.tabulator-selected, [role='treeitem'][aria-selected='true']");
                        }
                        if (row && row.classList.contains("tabulator-row")) {
                            const getRowText = (r) => {
                                const cell = r.querySelector(".tabulator-cell");
                                return (cell ? cell.innerText : r.innerText || "").split("\\n")[0].trim();
                            };
                            const getLevel = (r) => {
                                const toggle = r.querySelector(".tabulator-data-tree-branch, .tabulator-tree-level");
                                if (toggle && toggle.style && toggle.style.marginLeft) {
                                    return parseFloat(toggle.style.marginLeft) || 0;
                                }
                                const cell = r.querySelector(".tabulator-cell");
                                if (cell) {
                                    const pad = parseFloat(getComputedStyle(cell).paddingLeft) || 0;
                                    const firstChild = cell.firstElementChild;
                                    const ml = firstChild ? (parseFloat(getComputedStyle(firstChild).marginLeft) || 0) : 0;
                                    return pad + ml;
                                }
                                return 0;
                            };

                            const clickedText = getRowText(row);
                            const clickedLevel = getLevel(row);
                            const folderNames = new Set([
                                "Tables", "Views", "Stored Procedures", "Functions",
                                "Events", "Triggers", "Columns", "Indexes", "Foreign Keys"
                            ]);
                            const rootNames = new Set(["SCHEMAS", "Schemas"]);

                            let cur = row.previousElementSibling;
                            let curLevel = clickedLevel;
                            const ancestors = [];

                            while (cur) {
                                if (cur.classList && cur.classList.contains("tabulator-row")) {
                                    const lvl = getLevel(cur);
                                    if (lvl < curLevel - 1) {
                                        ancestors.push(getRowText(cur));
                                        curLevel = lvl;
                                    }
                                }
                                cur = cur.previousElementSibling;
                            }

                            if (folderNames.has(clickedText)) {
                                // Right-clicked directly on a folder (e.g. "Tables")
                                if (ancestors.length > 0 && !rootNames.has(ancestors[0])) {
                                    result.schema = ancestors[0];
                                }
                            } else if (ancestors.length > 0 && folderNames.has(ancestors[0])) {
                                // Right-clicked on a table/view inside a folder
                                result.table = clickedText;
                                if (ancestors.length > 1 && !folderNames.has(ancestors[1]) && !rootNames.has(ancestors[1])) {
                                    result.schema = ancestors[1];
                                }
                            } else if (!rootNames.has(clickedText)) {
                                // Right-clicked directly on a schema row
                                result.schema = clickedText;
                            }
                        }
                    } catch (_e) {}
                    return result;
                })()
            `, true);
        }
    } catch (_err) {
        // Fallback silently
    }

    return {
        schema: domInfo?.schema || "",
        table: domInfo?.table || "",
        connection: defaultConn,
        connections,
    };
}

function registerIpcHandlers() {
    if (initialized) return;
    initialized = true;

    ipcMain.handle("mwb-visual:get-initial-context", async () => latestContext);
    ipcMain.handle("mwb-visual:list-schemas", async (_event, config) => listSchemas(config));
    ipcMain.handle("mwb-visual:introspect-schema", async (_event, { config, schema }) => introspectSchema(config, schema));

    ipcMain.handle("mwb-visual:export-file", async (_event, { defaultName, content, filters }) => {
        const win = visualWindow && !visualWindow.isDestroyed() ? visualWindow : undefined;
        const { canceled, filePath } = await dialog.showSaveDialog(win, {
            title: "Export Schema Diagram",
            defaultPath: defaultName,
            filters: filters || [{ name: "SVG Vector", extensions: ["svg"] }],
        });
        if (canceled || !filePath) return { saved: false };
        fs.writeFileSync(filePath, content, "utf8");
        return { saved: true, filePath };
    });
}

function openVisualWindow(context) {
    latestContext = context;
    registerIpcHandlers();

    if (visualWindow && !visualWindow.isDestroyed()) {
        visualWindow.focus();
        visualWindow.reload();
        return;
    }

    visualWindow = new BrowserWindow({
        width: 1440,
        height: 900,
        minWidth: 960,
        minHeight: 640,
        title: `MySQL Visualizer — ${context.schema || "Schema"}`,
        backgroundColor: "#0b0f17",
        autoHideMenuBar: true,
        webPreferences: {
            preload: path.join(__dirname, "ui-preload.cjs"),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: false,
        },
    });

    visualWindow.on("closed", () => {
        visualWindow = null;
    });

    visualWindow.loadFile(path.join(__dirname, "ui", "index.html"));
}

function ensureMenuHook() {
    if (menuPatched) return;
    menuPatched = true;

    const origBuild = Menu.buildFromTemplate.bind(Menu);
    Menu.buildFromTemplate = (template) => {
        if (Array.isArray(template)) {
            for (const item of template) {
                if (item && item.label === MENU_ITEM_LABEL) {
                    item.click = () => openVisualWindow(latestContext);
                }
            }
        }
        return origBuild(template);
    };
}

/**
 * Called right before MySQL Workbench's showNativeMenu(browserWindow, request).
 */
async function beforeShowNativeMenu(browserWindow, request) {
    registerIpcHandlers();
    ensureMenuHook();

    if (!request || !Array.isArray(request.items)) return;
    if (!isSchemaOrTableMenu(request.items)) return;
    if (request.items.some((i) => i && i.id === MENU_ITEM_ID)) return;

    latestContext = await detectContextFromWindow(browserWindow, request);

    request.items.push({ type: "separator" });
    request.items.push({
        id: MENU_ITEM_ID,
        label: MENU_ITEM_LABEL,
        enabled: true,
    });
}

module.exports = {
    beforeShowNativeMenu,
    openVisualWindow,
    detectContextFromWindow,
};
