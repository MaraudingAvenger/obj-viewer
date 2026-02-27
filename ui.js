import JSZip from 'jszip';

const files = { obj: null, mtl: null, prj: null, xyz: null, zip: null };
const fileTexts = { obj: null, mtl: null, prj: null, xyz: null };

const typeConfig = {
  obj: { label: 'OBJ file', exts: ['.obj'] },
  mtl: { label: 'MTL file', exts: ['.mtl'] },
  prj: { label: 'PRJ file', exts: ['.prj'] },
  xyz: { label: 'XYZ file', exts: ['.xyz', '.txt'] },
  zip: { label: 'ZIP bundle', exts: ['.zip'] },
};

const persistedModels = new Set();

function getBaseName(name) {
  return name.split('/').pop();
}

function setSyncStatus(message) {
  const el = document.getElementById('model-sync-status');
  if (!el) return;
  el.textContent = message;
}

function sanitizeForServer(name) {
  return getBaseName(name).replace(/[^a-zA-Z0-9._-]/g, '_');
}

async function blobToBase64(blob) {
  const buffer = await blob.arrayBuffer();
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

async function ensureManifestLoaded() {
  if (persistedModels.size > 0) return;

  const res = await fetch('/api/models/manifest');
  if (!res.ok) {
    throw new Error('Could not read models manifest from Vite server.');
  }

  const data = await res.json();
  const names = Array.isArray(data.files) ? data.files : [];
  for (const name of names) {
    persistedModels.add(name);
  }
}

async function saveMissingFilesToModels(entries, setStatus) {
  if (!entries.length) {
    setSyncStatus('models/: no files to sync');
    return { saved: 0, present: 0 };
  }

  await ensureManifestLoaded();

  const missing = entries.filter((entry) => !persistedModels.has(sanitizeForServer(entry.name)));
  const presentCount = entries.length - missing.length;

  if (!missing.length) {
    setSyncStatus(`models/: saved 0, already present ${presentCount}`);
    return { saved: 0, present: presentCount };
  }

  const payloadFiles = [];
  for (const entry of missing) {
    const safeName = sanitizeForServer(entry.name);
    payloadFiles.push({
      name: safeName,
      contentBase64: await blobToBase64(entry.blob),
    });
  }

  const res = await fetch('/api/models/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ files: payloadFiles }),
  });

  if (!res.ok) {
    throw new Error('Failed to save missing files into models/.');
  }

  const result = await res.json();
  const saved = Array.isArray(result.saved) ? result.saved : [];
  const skipped = Array.isArray(result.skipped) ? result.skipped : [];

  for (const fileName of [...saved, ...skipped]) {
    persistedModels.add(fileName);
  }

  const presentTotal = presentCount + skipped.length;
  setSyncStatus(`models/: saved ${saved.length}, already present ${presentTotal}`);

  if (saved.length > 0) {
    setStatus(`Saved ${saved.length} new file(s) to models/.`);
  }

  return { saved: saved.length, present: presentTotal };
}

function setZoneText(zone, text) {
  const input = zone.querySelector('input');
  zone.textContent = text;
  if (input) zone.appendChild(input);
}

function markLoaded(type, name) {
  const zone = document.querySelector(`.file-btn[data-type="${type}"]`);
  if (!zone) return;
  zone.classList.add('loaded');
  zone.classList.remove('drag-over');
  setZoneText(zone, name);
}

function updateLoadButtonState() {
  document.getElementById('load-btn').disabled = !fileTexts.obj;
}

function detectTypeFromName(name) {
  const lower = name.toLowerCase();
  if (lower.endsWith('.obj')) return 'obj';
  if (lower.endsWith('.mtl')) return 'mtl';
  if (lower.endsWith('.prj')) return 'prj';
  if (lower.endsWith('.xyz') || lower.endsWith('.txt')) return 'xyz';
  return null;
}

function isTextureName(name) {
  const lower = name.toLowerCase();
  return lower.endsWith('.jpg') || lower.endsWith('.jpeg');
}

async function processZipFile(file, setStatus) {
  const zip = await JSZip.loadAsync(file);
  const candidates = [];

  zip.forEach((relativePath, entry) => {
    if (!entry.dir) candidates.push({ path: relativePath, entry });
  });

  const selected = { obj: null, mtl: null, prj: null, xyz: null };
  const textureEntries = [];

  for (const candidate of candidates) {
    if (isTextureName(candidate.path)) {
      textureEntries.push(candidate);
    }

    const type = detectTypeFromName(candidate.path);
    if (!type) continue;
    if (!selected[type]) selected[type] = candidate;
  }

  if (!selected.obj) {
    throw new Error('ZIP does not contain an .obj file.');
  }

  const extractedTypes = Object.keys(selected).filter((type) => selected[type]);
  const filesToPersist = [];

  for (const type of extractedTypes) {
    const { path, entry } = selected[type];
    const text = await entry.async('text');
    fileTexts[type] = text;
    files[type] = { name: path, fromZip: true };
    markLoaded(type, getBaseName(path));

    const blob = await entry.async('blob');
    filesToPersist.push({ name: path, blob });
  }

  for (const texture of textureEntries) {
    const blob = await texture.entry.async('blob');
    filesToPersist.push({ name: texture.path, blob });
  }

  await saveMissingFilesToModels(filesToPersist, setStatus);

  setStatus(
    `Loaded ZIP: ${file.name} (${extractedTypes.map((t) => t.toUpperCase()).join(', ')})` +
    (textureEntries.length ? ` + ${textureEntries.length} JPG` : '')
  );
  updateLoadButtonState();
}

async function processSelectedFile(type, file, setStatus) {
  if (!file) return;

  if (type === 'zip') {
    files.zip = file;
    markLoaded('zip', file.name);
    setStatus(`Reading ZIP: ${file.name}...`);
    await processZipFile(file, setStatus);
    return;
  }

  files[type] = file;
  const text = await file.text();
  fileTexts[type] = text;
  await saveMissingFilesToModels([{ name: file.name, blob: file }], setStatus);

  markLoaded(type, file.name);
  updateLoadButtonState();
  setStatus(`Loaded ${type.toUpperCase()}: ${file.name}`);
}

function wireDragDrop(setStatus) {
  document.querySelectorAll('.file-btn').forEach((zone) => {
    zone.addEventListener('dragenter', (e) => {
      e.preventDefault();
      zone.classList.add('drag-over');
    });

    zone.addEventListener('dragover', (e) => {
      e.preventDefault();
      zone.classList.add('drag-over');
    });

    zone.addEventListener('dragleave', (e) => {
      if (!zone.contains(e.relatedTarget)) zone.classList.remove('drag-over');
    });

    zone.addEventListener('drop', async (e) => {
      e.preventDefault();
      zone.classList.remove('drag-over');

      const file = e.dataTransfer?.files?.[0];
      if (!file) return;

      const type = zone.dataset.type;
      if (!type) return;

      try {
        await processSelectedFile(type, file, setStatus);
      } catch (err) {
        setStatus(`Failed to load ${type.toUpperCase()}: ${err.message}`);
      }
    });
  });
}

function wireInputSelection(setStatus) {
  document.querySelectorAll('.file-btn input').forEach((input) => {
    input.addEventListener('change', async (e) => {
      const target = e.target;
      const file = target.files?.[0];
      const type = target.dataset.type;
      if (!file || !type) return;

      try {
        await processSelectedFile(type, file, setStatus);
      } catch (err) {
        setStatus(`Failed to load ${type.toUpperCase()}: ${err.message}`);
      } finally {
        target.value = '';
      }
    });
  });
}

function wireSidebar() {
  const sidebar = document.getElementById('file-sidebar');
  const sidebarToggle = document.getElementById('sidebar-toggle');
  if (!sidebar || !sidebarToggle) return;

  sidebarToggle.setAttribute('aria-expanded', 'true');

  function collapse() {
    sidebar.classList.add('collapsed');
    sidebarToggle.setAttribute('aria-expanded', 'false');
  }

  sidebarToggle.addEventListener('click', () => {
    sidebar.classList.toggle('collapsed');
    const expanded = !sidebar.classList.contains('collapsed');
    sidebarToggle.setAttribute('aria-expanded', String(expanded));
  });

  return { collapse };
}

export function initUI({ setStatus, onLoadScene }) {
  setSyncStatus('models/: waiting for files');
  wireInputSelection(setStatus);
  wireDragDrop(setStatus);
  const sidebarCtrl = wireSidebar();

  const loadBtn = document.getElementById('load-btn');
  loadBtn.addEventListener('click', () => {
    onLoadScene({ ...fileTexts });
    sidebarCtrl?.collapse();
  });

  updateLoadButtonState();
}
