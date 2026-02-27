import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import {
  MODEL_TEXTURE_BASE_PATH,
  GIS_SOURCE_UP_AXIS,
  parsePRJ,
  parseXYZ,
  recenterGroup,
  applySourceUpAxis,
  forEachMaterial,
  patchMaterialForTerrain,
} from './loader-utils.js';

export function createRenderer(setStatus = () => {}) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1a1a2e);

  const camera = new THREE.PerspectiveCamera(
    50,
    window.innerWidth / window.innerHeight,
    0.01,
    6000
  );
  camera.position.set(0, 2, 5);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  document.body.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 0.01;
  controls.maxDistance = 100000;

  const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
  scene.add(ambientLight);

  const hemiLight = new THREE.HemisphereLight(0x87ceeb, 0x362a1f, 0.6);
  hemiLight.position.set(0, 50, 0);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff5e6, 1.0);
  keyLight.position.set(5, 10, 7);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 0.5;
  keyLight.shadow.camera.far = 50;
  keyLight.shadow.camera.left = -15;
  keyLight.shadow.camera.right = 15;
  keyLight.shadow.camera.top = 15;
  keyLight.shadow.camera.bottom = -15;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xb0c4de, 0.4);
  fillLight.position.set(-5, 3, -5);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0xffc0cb, 0.3);
  rimLight.position.set(0, 5, -10);
  scene.add(rimLight);

  const pointLight = new THREE.PointLight(0xffa500, 0.3, 30);
  pointLight.position.set(2, 3, 2);
  scene.add(pointLight);

  const groundGeo = new THREE.PlaneGeometry(100, 100);
  const groundMat = new THREE.ShadowMaterial({ opacity: 0.3 });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const grid = new THREE.GridHelper(20, 40, 0x444466, 0x333355);
  grid.material.opacity = 0.3;
  grid.material.transparent = true;
  scene.add(grid);

  let loadedGroup = null;

  function loadModel(fileTexts) {
    if (!fileTexts.obj) {
      setStatus('No OBJ file selected.');
      return;
    }

    setStatus('Loading model…');

    if (loadedGroup) {
      scene.remove(loadedGroup);
      loadedGroup.traverse((child) => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) {
          if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
          else child.material.dispose();
        }
      });
      loadedGroup = null;
    }

    const prjInfo = parsePRJ(fileTexts.prj);

    loadedGroup = new THREE.Group();
    loadedGroup.name = 'model_root';
    const modelMeshGroup = new THREE.Group();
    modelMeshGroup.name = 'model_mesh_group';
    const xyzGroup = new THREE.Group();
    xyzGroup.name = 'xyz_group';
    loadedGroup.add(modelMeshGroup);
    loadedGroup.add(xyzGroup);

    let materials = null;
    if (fileTexts.mtl) {
      try {
        const mtlLoader = new MTLLoader();
        materials = mtlLoader.parse(fileTexts.mtl, MODEL_TEXTURE_BASE_PATH);
        materials.preload();
      } catch (err) {
        console.warn('[MTL] Failed to parse:', err);
      }
    }

    const objLoader = new OBJLoader();
    if (materials) objLoader.setMaterials(materials);

    let object;
    try {
      object = objLoader.parse(fileTexts.obj);
    } catch (err) {
      setStatus('Error parsing OBJ: ' + err.message);
      console.error(err);
      return;
    }

    object.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
        if (materials) forEachMaterial(child.material, patchMaterialForTerrain);
        else {
          child.material = new THREE.MeshStandardMaterial({
            color: 0x8899aa,
            metalness: 0.2,
            roughness: 0.6,
            side: THREE.DoubleSide,
          });
        }
      }
    });

    modelMeshGroup.add(object);

    const xyzPoints = parseXYZ(fileTexts.xyz);
    if (xyzPoints) xyzGroup.add(xyzPoints);

    applySourceUpAxis(modelMeshGroup, GIS_SOURCE_UP_AXIS);
    if (xyzPoints) applySourceUpAxis(xyzGroup, GIS_SOURCE_UP_AXIS);

    const { box, center, size, offset } = recenterGroup(modelMeshGroup);

    if (xyzPoints?.geometry) {
      xyzPoints.geometry.translate(offset.x, offset.y, offset.z);
      xyzPoints.geometry.computeBoundingBox();
      xyzPoints.geometry.computeBoundingSphere();
    }

    scene.add(loadedGroup);

    const maxDim = Math.max(size.x, size.y, size.z);
    const safeDim = maxDim > 0 ? maxDim : 1;

    const fov = camera.fov * (Math.PI / 180);
    const dims = [
      { axis: 'x', val: size.x },
      { axis: 'y', val: size.y },
      { axis: 'z', val: size.z },
    ];
    dims.sort((a, b) => a.val - b.val);
    const thinRatio = dims[0].val / dims[2].val;
    const faceDim = Math.max(dims[1].val, dims[2].val);
    const dist = Math.abs(faceDim / (2 * Math.tan(fov / 2))) * 1.5;

    if (thinRatio < 0.01) {
      const thinAxis = dims[0].axis;
      if (thinAxis === 'z') {
        camera.position.set(center.x, center.y, center.z + dist);
        camera.up.set(0, 1, 0);
      } else if (thinAxis === 'y') {
        camera.position.set(center.x, center.y + dist, center.z);
        camera.up.set(0, 0, -1);
      } else {
        camera.position.set(center.x + dist, center.y, center.z);
        camera.up.set(0, 1, 0);
      }
    } else {
      camera.position.set(
        center.x + dist * 0.5,
        center.y + dist * 0.4,
        center.z + dist
      );
      camera.up.set(0, 1, 0);
    }

    controls.target.copy(center);
    camera.near = Math.max(0.001, safeDim * 0.0001);
    camera.far = safeDim * 200;
    camera.updateProjectionMatrix();

    controls.minDistance = safeDim * 0.01;
    controls.maxDistance = safeDim * 50;
    controls.update();

    ground.position.y = box.min.y;
    ground.scale.set(safeDim * 2, safeDim * 2, 1);

    grid.position.y = box.min.y;
    const gridScale = safeDim / 10;
    grid.scale.set(gridScale, gridScale, gridScale);

    const shadowPad = safeDim * 1.5;
    keyLight.shadow.camera.left = -shadowPad;
    keyLight.shadow.camera.right = shadowPad;
    keyLight.shadow.camera.top = shadowPad;
    keyLight.shadow.camera.bottom = -shadowPad;
    keyLight.shadow.camera.near = 0.1;
    keyLight.shadow.camera.far = safeDim * 10;
    keyLight.shadow.camera.updateProjectionMatrix();
    keyLight.position.set(center.x + safeDim, center.y + safeDim * 2, center.z + safeDim);

    fillLight.position.set(-1, 0.3, -1).normalize().multiplyScalar(safeDim * 2);
    rimLight.position.set(0, 0.5, -1).normalize().multiplyScalar(safeDim * 2);
    pointLight.position.copy(center).add(new THREE.Vector3(safeDim * 0.5, safeDim, 0));
    pointLight.distance = safeDim * 5;

    const vertexCount = (() => {
      let count = 0;
      loadedGroup.traverse((c) => {
        if (c.geometry) {
          count += c.geometry.index
            ? c.geometry.index.count
            : c.geometry.attributes.position?.count || 0;
        }
      });
      return count;
    })();

    const xyzCount = xyzPoints ? xyzPoints.geometry.attributes.position.count : 0;

    setStatus(
      `Model loaded — ${vertexCount.toLocaleString()} vertices` +
      (xyzCount ? ` + ${xyzCount.toLocaleString()} XYZ points` : '') +
      (prjInfo ? ` | CRS: ${prjInfo.projectedCS || prjInfo.geographicCS || '?'}` : '') +
      ` | Size: ${size.x.toFixed(1)} × ${size.y.toFixed(1)} × ${size.z.toFixed(1)}`
    );
  }

  function animate() {
    requestAnimationFrame(animate);
    controls.update();
    renderer.render(scene, camera);
  }
  animate();

  function onResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }

  window.addEventListener('resize', onResize);

  return {
    loadModel,
  };
}
