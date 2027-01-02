import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import {
  getSupermarketTileMaps,
  getWoodCrateMaps,
  getCuttingBoardMaps,
  getPaintedWallMaps,
  getConveyorBeltMaps,
  getGroceryBoxMaps,
  getWeaponMetalMaps,
  getFruitSkinMaps,
  createWaterCausticsPlane,
  FresnelFloorReflectorShader
} from '../graphics/proceduralMaterials.js';

function makeSignTexture(title, subtitle, bgColor = '#14532d', accentColor = '#ffde1a') {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, 512, 160);

  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 496, 144);

  ctx.fillStyle = accentColor;
  ctx.font = 'bold 34px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(subtitle, 256, 56);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 54px "Segoe UI", Arial, sans-serif';
  ctx.fillText(title, 256, 120);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function smoothMat(color, extra = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.55,
    metalness: 0.08,
    ...extra
  });
}

export function buildSupermarketMap(scene) {
  const mapGroup = new THREE.Group();
  const colliders = [];

  function addBox(w, h, d, x, y, z, mat, { collide = true, castShadow = true, receiveShadow = true } = {}) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mapGroup.add(mesh);
    if (collide) {
      colliders.push({
        minX: x - w / 2,
        maxX: x + w / 2,
        minY: y - h / 2,
        minZ: z - d / 2,
        maxZ: z + d / 2,
        maxY: y + h / 2
      });
    }
    return mesh;
  }

  function addHangingSign(x, y, z, w, h, title, subtitle, bg = '#0f3d2e', accent = '#ffde1a', rotY = 0) {
    const signGroup = new THREE.Group();
    const tex = makeSignTexture(title, subtitle, bg, accent);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: new THREE.Color(accent),
      emissiveMap: tex,
      emissiveIntensity: 1.05,
      roughness: 0.4
    });
    const board = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.14), [
      smoothMat(0x1e293b),
      smoothMat(0x1e293b),
      smoothMat(0x1e293b),
      smoothMat(0x1e293b),
      mat,
      mat
    ]);
    signGroup.add(board);

    const wireMat = smoothMat(0x64748b, { metalness: 0.6 });
    const wireGeo = new THREE.CylinderGeometry(0.03, 0.03, 10 - y, 4);
    const wireL = new THREE.Mesh(wireGeo, wireMat);
    wireL.position.set(-w * 0.38, (10 - y) / 2, 0);
    const wireR = new THREE.Mesh(wireGeo, wireMat);
    wireR.position.set(w * 0.38, (10 - y) / 2, 0);
    signGroup.add(wireL, wireR);

    signGroup.position.set(x, y, z);
    signGroup.rotation.y = rotY;
    mapGroup.add(signGroup);
  }

  // ---- FLOOR WITH PROCEDURAL NOISE + NORMAL + ROUGHNESS + AO MAPS ----
  const tileMaps = getSupermarketTileMaps();
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(66, 74),
    new THREE.MeshStandardMaterial({
      map: tileMaps.map,
      normalMap: tileMaps.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: tileMaps.roughnessMap,
      roughness: 0.72,
      aoMap: tileMaps.aoMap,
      aoMapIntensity: 0.75,
      metalness: 0.12
    })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  mapGroup.add(floor);

  // Produce department green floor mat (subtle wet finish)
  const produceFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(46, 16),
    new THREE.MeshStandardMaterial({
      color: 0xdcfce7,
      normalMap: tileMaps.normalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughnessMap: tileMaps.roughnessMap,
      roughness: 0.38,
      aoMap: tileMaps.aoMap,
      aoMapIntensity: 0.5,
      transparent: true,
      opacity: 0.65
    })
  );
  produceFloor.rotation.x = -Math.PI / 2;
  produceFloor.position.set(0, 0.004, 27);
  produceFloor.receiveShadow = true;
  mapGroup.add(produceFloor);

  // ---- REAL-TIME PLANAR REFLECTION LAYER ON POLISHED TILE FLOOR ----
  const floorReflector = new Reflector(new THREE.PlaneGeometry(64, 72), {
    clipBias: 0.003,
    textureWidth: 256,
    textureHeight: 256,
    color: 0xe2e8f0,
    multisample: 0,
    shader: FresnelFloorReflectorShader
  });
  floorReflector.rotation.x = -Math.PI / 2;
  floorReflector.position.y = 0.009;
  floorReflector.material.transparent = true;
  floorReflector.material.depthWrite = false;
  floorReflector.material.uniforms.uOpacity.value = 0.27;
  floorReflector.visible = false; // Off by default for 60+ FPS; enabled in High/Settings
  mapGroup.add(floorReflector);

  // ---- ANIMATED WATER CAUSTICS IN WET PRODUCE MIST & FROZEN ZONE ----
  const produceCaustics = createWaterCausticsPlane(22, 13, 0x7dd3fc);
  produceCaustics.position.set(0, 0.015, 27.5);
  mapGroup.add(produceCaustics);

  const frozenCaustics = createWaterCausticsPlane(8, 38, 0x38e8ff);
  frozenCaustics.position.set(27.5, 0.015, 0);
  mapGroup.add(frozenCaustics);

  // Ceiling & blooming fluorescent light strips
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(66, 74),
    smoothMat(0xdbe4ef, { roughness: 0.9 })
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = 10;
  mapGroup.add(ceiling);

  const lightPanelMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xe0f2fe,
    emissiveIntensity: 1.45,
    roughness: 0.2
  });
  for (let lz = -28; lz <= 28; lz += 14) {
    for (let lx = -20; lx <= 20; lx += 13) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.14, 1.1), lightPanelMat);
      strip.position.set(lx, 9.9, lz);
      mapGroup.add(strip);
    }
  }

  // ---- PERIMETER SUPERMARKET WALLS ----
  const wallMaps = getPaintedWallMaps();
  const wallMat = new THREE.MeshStandardMaterial({
    map: wallMaps.map,
    normalMap: wallMaps.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: wallMaps.roughnessMap,
    aoMap: wallMaps.aoMap,
    aoMapIntensity: 0.65,
    roughness: 0.85
  });
  const trimMat = smoothMat(0x1e3a8a, { roughness: 0.42, normalMap: wallMaps.normalMap });
  addBox(66, 10, 1.2, 0, 5, -37, wallMat, { castShadow: false });
  addBox(66, 10, 1.2, 0, 5, 37, wallMat, { castShadow: false });
  addBox(1.2, 10, 74, -33, 5, 0, wallMat, { castShadow: false });
  addBox(1.2, 10, 74, 33, 5, 0, wallMat, { castShadow: false });
  addBox(64.5, 0.7, 0.2, 0, 8.2, -36.3, trimMat, { collide: false, castShadow: false });
  addBox(64.5, 0.7, 0.2, 0, 8.2, 36.3, trimMat, { collide: false, castShadow: false });

  // ---- PRODUCE / FRUIT AISLE (SPAWN AREA: z = +18 to +35) ----
  const woodMaps = getWoodCrateMaps();
  const boardMaps = getCuttingBoardMaps();
  const steelMaps = getWeaponMetalMaps();
  const pkgMaps = getGroceryBoxMaps();
  const beltMaps = getConveyorBeltMaps();

  const woodMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: woodMaps.map,
    normalMap: woodMaps.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: woodMaps.roughnessMap,
    roughness: 0.8,
    aoMap: woodMaps.aoMap,
    aoMapIntensity: 0.75
  });
  const darkWoodMat = new THREE.MeshStandardMaterial({
    color: 0xb8895a,
    map: woodMaps.map,
    normalMap: woodMaps.normalMap,
    roughnessMap: woodMaps.roughnessMap,
    aoMap: woodMaps.aoMap,
    aoMapIntensity: 0.82
  });
  const fruitMaps = getFruitSkinMaps();
  const crateColors = [0xff3b4e, 0xffe135, 0xff7a00, 0x6ec72d, 0x8b5cf6, 0xff9b26];
  const produceInstances = crateColors.map(() => []);

  function buildProduceStand(x, z, w, d, colorIdx) {
    addBox(w, 1.05, d, x, 0.525, z, woodMat);
    addBox(w * 0.92, 0.25, d * 0.92, x, 1.15, z, darkWoodMat, { collide: false });
    const countX = Math.max(2, Math.floor(w / 0.8));
    const countZ = Math.max(2, Math.floor(d / 0.8));
    const list = produceInstances[colorIdx];
    for (let ix = 0; ix < countX; ix++) {
      for (let iz = 0; iz < countZ; iz++) {
        const fx = x - w * 0.34 + (ix / Math.max(1, countX - 1)) * w * 0.68;
        const fz = z - d * 0.32 + (iz / Math.max(1, countZ - 1)) * d * 0.64;
        list.push(new THREE.Vector3(fx, 1.38 + ((ix + iz) % 2) * 0.08, fz));
      }
    }
  }

  buildProduceStand(-6.5, 30.5, 3.6, 2.8, 0);
  buildProduceStand(-6.5, 24.5, 3.6, 2.8, 1);
  buildProduceStand(6.5, 30.5, 3.6, 2.8, 2);
  buildProduceStand(6.5, 24.5, 3.6, 2.8, 3);
  buildProduceStand(-14.5, 27.5, 3.4, 4.4, 4);
  buildProduceStand(14.5, 27.5, 3.4, 4.4, 5);

  const produceOrbGeo = new THREE.SphereGeometry(0.22, 12, 10);
  const dummyObj = new THREE.Object3D();
  crateColors.forEach((col, cIdx) => {
    const pts = produceInstances[cIdx];
    if (!pts.length) return;
    const fMat = new THREE.MeshStandardMaterial({
      color: col,
      normalMap: fruitMaps.normalMap,
      roughnessMap: fruitMaps.roughnessMap,
      roughness: 0.3
    });
    const inst = new THREE.InstancedMesh(produceOrbGeo, fMat, pts.length);
    pts.forEach((p, idx) => {
      dummyObj.position.copy(p);
      dummyObj.updateMatrix();
      inst.setMatrixAt(idx, dummyObj.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    mapGroup.add(inst);
  });

  const archMat = smoothMat(0x15803d, { roughness: 0.5 });
  addBox(1.4, 5.4, 1.4, -4.6, 2.7, 19.5, archMat);
  addBox(1.4, 5.4, 1.4, 4.6, 2.7, 19.5, archMat);
  addBox(10.6, 1.1, 1.4, 0, 5.5, 19.5, archMat, { collide: false });
  addHangingSign(0, 5.5, 18.7, 8.8, 1.7, 'FRUIT AISLE 1', 'EXIT TO SUPERMARKET', '#14532d', '#ffde1a');

  // ---- MAIN GROCERY AISLES ----
  const shelfFrameMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    normalMap: steelMaps.normalMap,
    roughnessMap: steelMaps.roughnessMap,
    aoMap: steelMaps.aoMap,
    roughness: 0.4,
    metalness: 0.55
  });
  const shelfBoardMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    normalMap: steelMaps.normalMap,
    roughnessMap: steelMaps.roughnessMap,
    roughness: 0.34,
    metalness: 0.2
  });
  const productPalette = [0xef4444, 0x3b82f6, 0xf59e0b, 0x10b981, 0xec4899, 0x8b5cf6, 0xf97316, 0x06b6d4];
  const productMats = productPalette.map(
    (col) =>
      new THREE.MeshStandardMaterial({
        color: col,
        map: pkgMaps.map,
        normalMap: pkgMaps.normalMap,
        roughnessMap: pkgMaps.roughnessMap,
        roughness: 0.36
      })
  );

  const shelfBoxTransforms = productPalette.map(() => []);
  const shelfCanTransforms = productPalette.map(() => []);

  function buildGroceryGondola(x, zCenter, lengthZ) {
    const widthX = 2.4;
    const heightY = 3.5;
    addBox(widthX, heightY, lengthZ, x, heightY / 2, zCenter, shelfFrameMat);

    for (const sy of [0.9, 1.85, 2.8]) {
      addBox(widthX + 0.36, 0.12, lengthZ - 0.2, x, sy, zCenter, shelfBoardMat, { collide: false, castShadow: false });
      const steps = Math.floor(lengthZ / 1.35);
      for (let i = 0; i < steps; i++) {
        const pz = zCenter - lengthZ / 2 + 0.8 + i * 1.35;
        const mIdxA = (i + Math.abs(Math.round(x))) % productPalette.length;
        const mIdxB = (i + 3 + Math.abs(Math.round(x))) % productPalette.length;

        if (i % 2 === 0) {
          shelfBoxTransforms[mIdxA].push(new THREE.Vector3(x - widthX / 2 - 0.04, sy + 0.34, pz));
          shelfCanTransforms[mIdxB].push(new THREE.Vector3(x + widthX / 2 + 0.04, sy + 0.32, pz));
        } else {
          shelfCanTransforms[mIdxA].push(new THREE.Vector3(x - widthX / 2 - 0.04, sy + 0.34, pz));
          shelfBoxTransforms[mIdxB].push(new THREE.Vector3(x + widthX / 2 + 0.04, sy + 0.32, pz));
        }
      }
    }

    const endMat = smoothMat(0x1d4ed8, { roughness: 0.45 });
    addBox(2.2, 1.2, 0.9, x, 0.6, zCenter + lengthZ / 2 + 0.55, endMat);
    addBox(2.2, 1.2, 0.9, x, 0.6, zCenter - lengthZ / 2 - 0.55, endMat);
  }

  for (const ax of [-18, -6, 6, 18]) {
    buildGroceryGondola(ax, 8.5, 9.2);
    buildGroceryGondola(ax, -8.5, 9.2);
  }

  // Batch all 288 decorative shelf packages into 16 fast InstancedMesh draw calls!
  const shelfBoxGeo = new THREE.BoxGeometry(0.42, 0.56, 0.7);
  const shelfCanGeo = new THREE.CylinderGeometry(0.18, 0.2, 0.54, 10);
  productMats.forEach((pMat, idx) => {
    const boxes = shelfBoxTransforms[idx];
    if (boxes.length) {
      const inst = new THREE.InstancedMesh(shelfBoxGeo, pMat, boxes.length);
      boxes.forEach((pt, k) => {
        dummyObj.position.copy(pt);
        dummyObj.updateMatrix();
        inst.setMatrixAt(k, dummyObj.matrix);
      });
      inst.instanceMatrix.needsUpdate = true;
      mapGroup.add(inst);
    }
    const cans = shelfCanTransforms[idx];
    if (cans.length) {
      const inst = new THREE.InstancedMesh(shelfCanGeo, pMat, cans.length);
      cans.forEach((pt, k) => {
        dummyObj.position.copy(pt);
        dummyObj.updateMatrix();
        inst.setMatrixAt(k, dummyObj.matrix);
      });
      inst.instanceMatrix.needsUpdate = true;
      mapGroup.add(inst);
    }
  });

  addHangingSign(-12, 6.2, 0, 5.4, 1.5, 'AISLE 2 • SNACKS', 'CHIPS & COOKIES', '#1e3a8a', '#38e8ff');
  addHangingSign(0, 6.2, 0, 5.4, 1.5, 'AISLE 3 • DRINKS', 'JUICE & SODA', '#1e3a8a', '#ffde1a');
  addHangingSign(12, 6.2, 0, 5.4, 1.5, 'AISLE 4 • CEREAL', 'BREAKFAST & PANTRY', '#1e3a8a', '#38e8ff');

  // ---- EAST WALL: FROZEN & DAIRY CHILLERS ----
  const coolerMat = smoothMat(0x0f172a, { metalness: 0.55, roughness: 0.3 });
  const glassCoolerMat = new THREE.MeshStandardMaterial({
    color: 0x67e8f9,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.4,
    roughness: 0.14,
    metalness: 0.35
  });
  for (let cz = -16; cz <= 16; cz += 11) {
    addBox(2.2, 4.2, 9, 31.3, 2.1, cz, coolerMat);
    addBox(0.18, 2.8, 8.2, 30.1, 2.2, cz, glassCoolerMat, { collide: false });
  }
  addHangingSign(27, 5.8, 0, 6.0, 1.4, 'DAIRY & FROZEN', 'ICE COLD AISLE', '#0c4a6e', '#67e8f9', Math.PI / 2);

  // ---- WEST WALL: BAKERY & DELI ----
  const bakeryCounterMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: woodMaps.map,
    normalMap: woodMaps.normalMap,
    roughnessMap: woodMaps.roughnessMap,
    aoMap: woodMaps.aoMap,
    roughness: 0.68
  });
  const bakeryTopMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    normalMap: tileMaps.normalMap,
    roughnessMap: tileMaps.roughnessMap,
    roughness: 0.28
  });
  for (let bz = -14; bz <= 14; bz += 14) {
    addBox(2.6, 1.4, 10, -30.5, 0.7, bz, bakeryCounterMat);
    addBox(2.8, 0.2, 10.2, -30.5, 1.45, bz, bakeryTopMat, { collide: false });
  }
  addHangingSign(-27, 5.8, 0, 6.0, 1.4, 'FRESH BAKERY', 'WARM BREAD & DELI', '#7c2d12', '#fde047', -Math.PI / 2);

  // ---- NORTH SIDE: CHECKOUT LANES ----
  const beltMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: beltMaps.map,
    normalMap: beltMaps.normalMap,
    roughnessMap: beltMaps.roughnessMap,
    roughness: 0.72
  });
  const laneBodyMat = new THREE.MeshStandardMaterial({
    color: 0x0284c7,
    normalMap: steelMaps.normalMap,
    roughnessMap: steelMaps.roughnessMap,
    roughness: 0.34,
    metalness: 0.35
  });
  const registerMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    normalMap: steelMaps.normalMap,
    roughnessMap: steelMaps.roughnessMap,
    roughness: 0.26,
    metalness: 0.62
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xffde1a,
    emissive: 0xffbe0b,
    emissiveIntensity: 1.45
  });

  for (const cx of [-15, -5, 5, 15]) {
    addBox(1.8, 1.1, 6.2, cx, 0.55, -26, laneBodyMat);
    addBox(1.2, 0.14, 5.4, cx, 1.15, -26, beltMat, { collide: false });
    addBox(0.7, 0.65, 0.7, cx + 0.35, 1.45, -27.4, registerMat, { collide: false });
    addBox(0.14, 2.2, 0.14, cx - 0.65, 2.2, -23.4, registerMat, { collide: false });
    const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.45, 0.55), beaconMat);
    beacon.position.set(cx - 0.65, 3.4, -23.4);
    mapGroup.add(beacon);
  }
  addHangingSign(0, 6.6, -24, 11.5, 1.9, 'FRESH MART CHECKOUT', 'EXPRESS LANES 1 - 4', '#0f172a', '#ffde1a');

  // ---- SCATTERED SHOPPING CARTS & PRODUCE CRATE STEPS ----
  function addShoppingCart(x, z, rotY = 0) {
    const cart = new THREE.Group();
    const metal = smoothMat(0x94a3b8, { metalness: 0.85, roughness: 0.22 });
    const handleMat = smoothMat(0xef4444, { roughness: 0.35 });

    const basket = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.65, 1.6), metal);
    basket.position.y = 0.85;
    basket.castShadow = true;
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.12, 1.5), metal);
    base.position.y = 0.25;
    const handle = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.1, 0.1), handleMat);
    handle.position.set(0, 1.22, 0.82);

    cart.add(basket, base, handle);
    cart.position.set(x, 0, z);
    cart.rotation.y = rotY;
    mapGroup.add(cart);

    colliders.push({
      minX: x - 0.85,
      maxX: x + 0.85,
      minY: 0,
      minZ: z - 0.95,
      maxZ: z + 0.95,
      maxY: 1.3
    });
  }

  addShoppingCart(-11.5, 16.5, 0.4);
  addShoppingCart(11.5, 16.5, -0.5);
  addShoppingCart(0, -17.5, 0.2);
  addShoppingCart(-22.5, -2.5, 1.1);
  addShoppingCart(22.5, 3.0, -0.9);
  addShoppingCart(-10.5, -29.5, 0.1);
  addShoppingCart(10.5, -29.5, -0.2);

  addBox(2.6, 0.65, 2.2, -10.5, 0.325, 22.5, woodMat);
  addBox(2.6, 0.65, 2.2, 10.5, 0.325, 22.5, woodMat);

  // ---- GIANT WOODEN CUTTING-BOARD BRIDGES OVER AISLES (y = 3.1m) ----
  const bridgeMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: boardMaps.map,
    normalMap: boardMaps.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: boardMaps.roughnessMap,
    aoMap: boardMaps.aoMap,
    roughness: 0.48
  });
  addBox(3.4, 0.3, 28, -12, 2.95, 0, bridgeMat);
  addBox(3.4, 0.3, 28, 12, 2.95, 0, bridgeMat);
  // Small side handle cutouts visually framing cutting boards
  addBox(1.2, 0.25, 1.2, -12, 3.1, 14.2, darkWoodMat, { collide: false });
  addBox(1.2, 0.25, 1.2, 12, 3.1, 14.2, darkWoodMat, { collide: false });

  // ---- TOASTER SLOT JUMP PADS (launch onto Cutting-Board Bridges!) ----
  const jumpPads = [];
  const chromeMat = smoothMat(0xdbe3ee, { metalness: 0.88, roughness: 0.18 });
  const coilGlowMat = new THREE.MeshStandardMaterial({
    color: 0xff7a00,
    emissive: 0xff5500,
    emissiveIntensity: 1.5
  });
  const toastMat = smoothMat(0xd99b52, { roughness: 0.8 });

  for (const [tx, tz] of [[-12, 16.5], [12, 16.5], [-12, -16.5], [12, -16.5]]) {
    const toaster = new THREE.Group();
    const shell = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.72, 1.6), chromeMat);
    shell.position.y = 0.36;
    shell.castShadow = true;
    const slotGlow = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.12, 0.95), coilGlowMat);
    slotGlow.position.y = 0.73;
    const toastA = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.35, 0.22), toastMat);
    toastA.position.set(0, 0.85, -0.22);
    const toastB = toastA.clone();
    toastB.position.z = 0.22;
    toaster.add(shell, slotGlow, toastA, toastB);
    toaster.position.set(tx, 0, tz);
    mapGroup.add(toaster);
    jumpPads.push({ x: tx, z: tz, radius: 1.55, boostY: 14.2, toastA, toastB });
  }

  // ---- CENTRAL BLENDER PIT HAZARD (x = 0, z = 0) ----
  const blenderGroup = new THREE.Group();
  const pitRim = new THREE.Mesh(
    new THREE.TorusGeometry(2.75, 0.3, 14, 42),
    new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x38e8ff,
      emissiveIntensity: 1.25,
      metalness: 0.7,
      roughness: 0.2
    })
  );
  pitRim.rotation.x = Math.PI / 2;
  pitRim.position.y = 0.16;

  const pitDarkWell = new THREE.Mesh(
    new THREE.CylinderGeometry(2.6, 2.2, 0.45, 32),
    smoothMat(0x0b1220, { roughness: 0.4, metalness: 0.6 })
  );
  pitDarkWell.position.y = -0.15;

  const blenderBlades = new THREE.Group();
  const bladeMat = smoothMat(0xe2e8f0, { metalness: 0.95, roughness: 0.12 });
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.08, 0.34), bladeMat);
    b.rotation.y = (i / 4) * Math.PI;
    b.rotation.x = 0.22;
    blenderBlades.add(b);
  }
  blenderBlades.position.y = 0.09;

  const blenderGlowRing = new THREE.Mesh(
    new THREE.RingGeometry(1.1, 2.55, 32),
    new THREE.MeshBasicMaterial({ color: 0xff4655, transparent: true, opacity: 0.38, side: THREE.DoubleSide })
  );
  blenderGlowRing.rotation.x = -Math.PI / 2;
  blenderGlowRing.position.y = 0.05;

  blenderGroup.add(pitRim, pitDarkWell, blenderBlades, blenderGlowRing);
  mapGroup.add(blenderGroup);

  const blenderPit = { x: 0, z: 0, hazardRadius: 2.35, depositRadius: 4.1 };

  // ---- SPILLED MILK PUDDLES (Neutral high-speed slip zones!) ----
  const milkPuddles = [];
  const milkMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    roughness: 0.08,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.9,
    depthWrite: false
  });
  for (const [mx, mz, mr] of [[-22.5, 0, 2.3], [22.5, 0, 2.3], [-4.5, 13.5, 1.9], [4.5, -13.5, 1.9]]) {
    const puddle = new THREE.Mesh(new THREE.CircleGeometry(mr, 20), milkMat);
    puddle.rotation.x = -Math.PI / 2;
    puddle.position.set(mx, 0.025, mz);
    mapGroup.add(puddle);
    milkPuddles.push({ x: mx, z: mz, radius: mr });
  }

  scene.add(mapGroup);

  const playerSpawn = new THREE.Vector3(0, 1.7, 29.5);
  const botSpawnPoints = [
    new THREE.Vector3(-12, 1.0, 11),
    new THREE.Vector3(12, 1.0, 11),
    new THREE.Vector3(-6, 1.0, 3),
    new THREE.Vector3(-24, 1.0, -6),
    new THREE.Vector3(24, 1.0, -6),
    new THREE.Vector3(-12, 1.0, -18),
    new THREE.Vector3(12, 1.0, -18),
    new THREE.Vector3(0, 1.0, -29)
  ];

  function getAisleName(x, z) {
    if (Math.hypot(x, z) < 5.5) return 'CENTRAL BLENDER PIT';
    if (z > 18.5) return 'PRODUCE & FRUIT AISLE';
    if (z < -20) return 'CHECKOUT LANES';
    if (x < -23) return 'BAKERY & DELI';
    if (x > 23) return 'FROZEN & DAIRY';
    if (Math.abs(z) < 2.6) return 'CENTRAL CROSS-AISLE';
    if (x < -12) return 'AISLE 2 • SNACKS';
    if (x < 0) return 'AISLE 3 • DRINKS';
    if (x < 12) return 'AISLE 4 • CEREAL';
    return 'AISLE 5 • PANTRY';
  }

  function setGraphicsQuality({ reflections = false, caustics = true } = {}) {
    floorReflector.visible = Boolean(reflections);
    produceCaustics.visible = Boolean(caustics);
    frozenCaustics.visible = Boolean(caustics);
  }

  function updateEffects(elapsed) {
    if (produceCaustics.visible) {
      produceCaustics.material.uniforms.uTime.value = elapsed;
      frozenCaustics.material.uniforms.uTime.value = elapsed * 0.85;
    }
    blenderBlades.rotation.y = elapsed * 11;
    blenderGlowRing.material.opacity = 0.28 + Math.sin(elapsed * 5) * 0.12;
  }

  return {
    mapGroup,
    colliders,
    jumpPads,
    blenderPit,
    milkPuddles,
    playerSpawn,
    botSpawnPoints,
    bounds: { minX: -31.5, maxX: 31.5, minZ: -35.5, maxZ: 35.5 },
    getAisleName,
    setGraphicsQuality,
    updateEffects
  };
}
