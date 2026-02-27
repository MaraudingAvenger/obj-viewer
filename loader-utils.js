import * as THREE from 'three';

export const MODEL_TEXTURE_BASE_PATH = '/models/';
export const GIS_SOURCE_UP_AXIS = 'z';

export function parsePRJ(text) {
  if (!text) return null;
  const info = {};

  const projMatch = text.match(/PROJCS\["([^"]+)"/);
  const geogMatch = text.match(/GEOGCS\["([^"]+)"/);
  info.projectedCS = projMatch ? projMatch[1] : null;
  info.geographicCS = geogMatch ? geogMatch[1] : null;

  const datumMatch = text.match(/DATUM\["([^"]+)"/);
  info.datum = datumMatch ? datumMatch[1] : null;

  const unitMatches = [...text.matchAll(/UNIT\["([^"]+)",\s*([\d.eE+-]+)/g)];
  if (unitMatches.length > 0) {
    const last = unitMatches[unitMatches.length - 1];
    info.linearUnit = last[1];
    info.linearUnitFactor = parseFloat(last[2]);
  }

  const eastingMatch = text.match(/PARAMETER\["false_easting",\s*([\d.eE+-]+)/);
  const northingMatch = text.match(/PARAMETER\["false_northing",\s*([\d.eE+-]+)/);
  info.falseEasting = eastingMatch ? parseFloat(eastingMatch[1]) : 0;
  info.falseNorthing = northingMatch ? parseFloat(northingMatch[1]) : 0;

  console.log('[PRJ] Projection info:', info);
  return info;
}

export function parseXYZ(text) {
  if (!text) return null;

  const positions = [];
  const colors = [];
  let hasColor = false;
  let hasIntensity = false;
  let skipped = 0;

  const lines = text.trim().split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (line.startsWith('#') || line.startsWith('//')) {
      skipped++;
      continue;
    }

    const numbers = line.match(/[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?/g);
    if (!numbers || numbers.length < 3) {
      skipped++;
      continue;
    }

    const x = parseFloat(numbers[0]);
    const y = parseFloat(numbers[1]);
    const z = parseFloat(numbers[2]);

    if (isNaN(x) || isNaN(y) || isNaN(z)) {
      skipped++;
      continue;
    }

    positions.push(x, y, z);

    if (numbers.length >= 6) {
      const r = parseFloat(numbers[3]);
      const g = parseFloat(numbers[4]);
      const b = parseFloat(numbers[5]);
      if (!isNaN(r) && !isNaN(g) && !isNaN(b)) {
        hasColor = true;
        const scale = r > 1 || g > 1 || b > 1 ? 1 / 255 : 1;
        colors.push(r * scale, g * scale, b * scale);
      } else {
        colors.push(0.4, 0.7, 1.0);
      }
    } else if (numbers.length >= 4) {
      const intensity = parseFloat(numbers[3]);
      if (!isNaN(intensity)) {
        hasIntensity = true;
        const normalized = intensity > 1
          ? Math.min(intensity / 65535, 1)
          : Math.min(Math.max(intensity, 0), 1);
        const v = 0.2 + normalized * 0.8;
        colors.push(v * 0.5, v * 0.75, v);
      } else {
        colors.push(0.4, 0.7, 1.0);
      }
    } else {
      colors.push(0.4, 0.7, 1.0);
    }
  }

  console.log(`[XYZ] Parsed ${positions.length / 3} points, skipped ${skipped} lines`);
  if (hasColor) console.log('[XYZ] RGB color columns detected.');
  if (!hasColor && hasIntensity) console.log('[XYZ] Intensity column detected and mapped to color ramp.');

  if (positions.length === 0) return null;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeBoundingSphere();

  const material = new THREE.PointsMaterial({
    size: 0.03,
    vertexColors: true,
    sizeAttenuation: true,
  });

  const points = new THREE.Points(geometry, material);
  points.name = 'xyz_pointcloud';
  return points;
}

export function recenterGroup(group) {
  group.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(group);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());

  const offset = new THREE.Vector3(-center.x, -center.y, -center.z);

  group.traverse((child) => {
    if (child.geometry) {
      child.geometry.translate(offset.x, offset.y, offset.z);
      child.geometry.computeBoundingBox();
      child.geometry.computeBoundingSphere();
    }
  });

  const newBox = new THREE.Box3().setFromObject(group);
  const newCenter = newBox.getCenter(new THREE.Vector3());
  const newSize = newBox.getSize(new THREE.Vector3());

  return { box: newBox, center: newCenter, size: newSize, offset };
}

export function applySourceUpAxis(group, sourceUpAxis) {
  if (!group || sourceUpAxis === 'y') return;
  if (sourceUpAxis === 'z') {
    group.rotateX(-Math.PI / 2);
    return;
  }
  if (sourceUpAxis === 'x') {
    group.rotateZ(Math.PI / 2);
  }
}

export function forEachMaterial(material, handler) {
  if (!material) return;
  if (Array.isArray(material)) material.forEach((mat) => handler(mat));
  else handler(material);
}

export function patchMaterialForTerrain(mat) {
  if (!mat) return;
  if (mat.color) {
    const c = mat.color;
    if (c.r < 0.02 && c.g < 0.02 && c.b < 0.02) {
      mat.color.set(0x8899aa);
    }
  }
  mat.side = THREE.DoubleSide;
  mat.needsUpdate = true;
}
