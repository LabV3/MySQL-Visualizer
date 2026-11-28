<div align="center">

<img src="assets/hero-banner.png" alt="MySQL Visualizer Hero Banner" width="840" />

# 🗄️ MySQL Visualizer
### Modern Interactive ER & Schema Designer Plugin for MySQL Workbench 26.x

[![MySQL Workbench](https://img.shields.io/badge/MySQL%20Workbench-26.x%20(Electron)-00758F?style=flat-square&logo=mysql&logoColor=white)](https://www.mysql.com/products/workbench/)
[![Electron](https://img.shields.io/badge/Runtime-Electron%20%2F%20Node.js-47848F?style=flat-square&logo=electron&logoColor=white)](https://www.electronjs.org/)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%20%7C%2011-0078D6?style=flat-square&logo=windows&logoColor=white)](#)
[![Build](https://img.shields.io/badge/Release-build.bat-2ea44f?style=flat-square)](#build--install)

<p align="center">
  <b>A clean, modern database schema visualizer &amp; ER designer built directly into MySQL Workbench's right-click context menu.</b><br>
  Inspired by phpMyAdmin's Designer view — rebuilt with a crisp dark/light UI, smooth Bezier foreign-key curves, and zero 1999 clutter.
</p>

[Features](#-features) • [Preview](#-preview) • [Build & Install](#-build--install) • [Controls & Shortcuts](#-controls--shortcuts) • [Project Structure](#-project-structure)

</div>

---

## ✨ Features

- **Direct Right-Click Integration**: Right-click any **database schema** or **table** in the MySQL Workbench Schema Tree and click **`Visualize Database`**.
- **Full Schema Introspection**: Automatically reads all tables, columns, data types, nullability, Primary Keys (`PK`), Foreign Keys (`FK`), Unique (`UNI`), and Indexed (`MUL`) columns via `INFORMATION_SCHEMA`.
- **Interactive Bezier Relations**: Color-coded foreign-key curves anchored to exact column rows, with hover highlighting and `ON DELETE` rule tooltips.
- **Fresh Auto-Layout**: Computes a clean topological hierarchy on every open (drag tables freely during your session; reopening resets cleanly to the auto-layout).
- **Modern Canvas UX**: Smooth pan & cursor-centered zoom, live table/column search (`Ctrl+K`), optional 20px grid snap (off by default), live minimap, Dark/Light theme toggle, and standalone **SVG Export**.
- **Auto-Detected Workbench Connection**: Reads saved connections (including custom ports like `44444`) from `%APPDATA%\MySQL\Workbench\connections.xml`.

---

## 🎨 Preview

<p align="center">
  <img src="assets/preview-banner.png" alt="MySQL Visualizer Interactive Canvas" width="800" />
</p>

---

## 🚀 Build & Install

### 1. Build Release Package
Run `build.bat` in the repository root to verify syntax, install production dependencies (`mysql2`), and package everything into `release\MySQL-Visualizer\` + `release\MySQL-Visualizer-v1.0.0.zip`:

```cmd
git clone https://github.com/LabV3/MySQL-Visualizer.git
cd MySQL-Visualizer
build.bat
```

### 2. Install into MySQL Workbench
Run `install.ps1` from the release folder (or `scripts\install.ps1`). It automatically handles UAC elevation and clears the `ReadOnly` attribute on `main.cjs` before adding the 2-line hook:

```powershell
cd release\MySQL-Visualizer
.\install.ps1
```

Then restart **MySQL Workbench**, right-click any database or table, and select **`Visualize Database`**.

### 3. Uninstall
```powershell
.\uninstall.ps1
```

---

## ⌨️ Controls & Shortcuts

| Action | Control |
| :--- | :--- |
| **Pan Canvas** | Left-click or middle-click drag on empty canvas |
| **Zoom** | Mouse wheel (centered on cursor) or toolbar `-` / `+` |
| **Move Table** | Drag table header (toggle grid snap in toolbar) |
| **Filter Tables / Columns** | `Ctrl + K` |
| **Highlight Relations** | Hover over any relation curve or column row |
| **Collapse Table** | Click the chevron in a table card header |
| **Export Diagram** | Click **Export SVG** in the toolbar |

---

## 📁 Project Structure

```text
MySQL-Visualizer/
├── build.bat                  # Verifies syntax & builds release/ folder + .zip
├── package.json               # Node dependencies (mysql2)
├── assets/                    # README visuals
├── scripts/
│   ├── install.ps1            # Registers plugin hook in MySQL Workbench main.cjs
│   └── uninstall.ps1          # Restores original main.cjs from backup
└── Source/
    ├── mwb-visual-plugin.cjs  # Electron main-process context menu hook & IPC host
    ├── db-introspect.cjs      # INFORMATION_SCHEMA & connections.xml reader
    ├── ui-preload.cjs         # Secure contextBridge preload
    └── ui/
        ├── index.html         # Designer UI markup
        ├── styles.css         # Dark/Light theme styling
        └── app.js             # Canvas, topological auto-layout, SVG relations & export
```

---

## 📜 License

GPL-2.0 — Created and maintained by [LabV3](https://github.com/LabV3).
