# RViz (Three.js OBJ + GIS Viewer)

Web viewer for GIS terrain model bundles using Three.js and Vite.

It supports:
- `.obj` geometry
- `.mtl` materials
- `.prj` projection metadata (displayed in status)
- `.xyz` point clouds (including optional RGB/intensity columns)
- `.zip` bundles containing the above plus `.jpg/.jpeg` textures

The UI is a right-side collapsible panel with drag-and-drop zones for both ZIP bundles and individual files.

## Project Structure

- `index.html` — app shell + sidebar layout
- `styles.css` — all page styling
- `main.js` — composition root (wires UI + renderer)
- `ui.js` — sidebar interactions, drag/drop, ZIP parsing, models-folder sync
- `renderer.js` — Three.js scene setup + model loading/rendering
- `loader-utils.js` — parsing and geometry/material helper functions
- `vite.config.js` — Vite dev middleware for `models/` manifest/upload API
- `models/` — persistent asset storage (source files + textures)

## How It Works

1. User drops/selects either a ZIP bundle or individual files.
2. `ui.js` extracts and reads file text needed for rendering (`obj`, `mtl`, `prj`, `xyz`).
3. Before rendering, `ui.js` checks `models/` via Vite middleware:
	- `GET /api/models/manifest`
	- `POST /api/models/upload`
4. Missing files are saved into `models/` (including `.jpg/.jpeg` from ZIPs).
5. `renderer.js` loads the scene with OBJ/MTL and optional XYZ cloud.
6. Sidebar sync line shows `saved` vs `already present` counts.

## ZIP Bundle Behavior

From a ZIP, the app currently selects the first match of each model type:
- first `.obj`
- first `.mtl`
- first `.prj`
- first `.xyz` or `.txt`

All `.jpg/.jpeg` files in the ZIP are also extracted and persisted to `models/`.

## Rendering Notes (GIS)

- Source up-axis is treated as Z-up and converted to Three.js Y-up.
- Camera fit is based on mesh bounds (XYZ cloud is aligned but not used to dominate framing).
- Model geometry is recentered to improve precision with large projected coordinates.
- MTL materials are patched for robust visibility (double-sided and near-black fallback).

## Development

Install dependencies:

`npm install`

Run dev server:

`npx vite`

Build:

`npx vite build`

## Dependencies

- `three`
- `jszip`
- `vite` (dev/build)

## Important Limitation

`models/` persistence is implemented via Vite dev middleware in `vite.config.js`.

This works in local dev (`npx vite`), but in static production hosting there is no server middleware by default. For production persistence, provide an equivalent backend API for manifest/upload behavior.
