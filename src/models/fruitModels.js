import * as THREE from 'three';
import {
  getFruitSkinMaps,
  getRealisticFruitTextures,
  getFabricMaps,
  getWeaponMetalMaps,
  applyFruitSurfaceShader
} from '../graphics/proceduralMaterials.js';

function smoothMat(color, extra = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.42,
    metalness: 0.08,
    ...extra
  });
}

function realisticFruitMat(style, fallbackColor, { rimColor = fallbackColor, sssColor = fallbackColor, rimStrength = 0.4, sssStrength = 0.5, clearcoat = 0.55, clearcoatRoughness = 0.22, normalScale = 0.55, extra = {} } = {}) {
  const tex = getRealisticFruitTextures(style);
  const mat = new THREE.MeshPhysicalMaterial({
    color: tex.map ? 0xffffff : fallbackColor,
    map: tex.map || null,
    normalMap: tex.normalMap,
    normalScale: new THREE.Vector2(normalScale, normalScale),
    roughnessMap: tex.roughnessMap,
    roughness: 0.45,
    aoMap: tex.aoMap,
    aoMapIntensity: 0.55,
    clearcoat,
    clearcoatRoughness,
    metalness: 0.03,
    ...extra
  });
  return applyFruitSurfaceShader(mat, { rimColor, rimStrength, sssColor, sssStrength });
}

function weaponMat(color, metalness = 0.82, roughness = 0.26, extra = {}) {
  const maps = getWeaponMetalMaps();
  const mat = new THREE.MeshPhysicalMaterial({
    color,
    normalMap: maps.normalMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughnessMap: maps.roughnessMap,
    aoMap: maps.aoMap,
    aoMapIntensity: 0.65,
    metalness,
    roughness,
    clearcoat: 0.22,
    clearcoatRoughness: 0.3,
    ...extra
  });
  return applyFruitSurfaceShader(mat, {
    rimColor: 0x93c5fd,
    rimStrength: 0.32,
    sssStrength: 0.0
  });
}

function polymerMat(color, roughness = 0.62) {
  const maps = getFabricMaps();
  return new THREE.MeshStandardMaterial({
    color,
    normalMap: maps.normalMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
    roughnessMap: maps.roughnessMap,
    roughness,
    metalness: 0.12
  });
}

function clothMat(color, roughness = 0.8) {
  const maps = getFabricMaps();
  return new THREE.MeshStandardMaterial({
    color,
    normalMap: maps.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: maps.roughnessMap,
    aoMap: maps.aoMap,
    aoMapIntensity: 0.5,
    roughness,
    metalness: 0.05
  });
}

function addFruitEyes(group, { eyeY = 0.08, eyeZ = 0.35, eyeSpread = 0.13 } = {}) {
  const eyeWhiteMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    roughness: 0.12,
    clearcoat: 0.9,
    clearcoatRoughness: 0.08
  });
  const irisMat = smoothMat(0x1f2937, { roughness: 0.15 });
  const pupilMat = smoothMat(0x05070a, { roughness: 0.08 });

  const eyeGeo = new THREE.SphereGeometry(0.068, 16, 12);
  const irisGeo = new THREE.SphereGeometry(0.04, 14, 10);
  const pupilGeo = new THREE.SphereGeometry(0.022, 10, 8);

  for (const side of [-1, 1]) {
    const eye = new THREE.Group();
    const w = new THREE.Mesh(eyeGeo, eyeWhiteMat);
    const ir = new THREE.Mesh(irisGeo, irisMat);
    ir.position.z = 0.036;
    const pu = new THREE.Mesh(pupilGeo, pupilMat);
    pu.position.z = 0.058;
    eye.add(w, ir, pu);
    eye.position.set(side * eyeSpread, eyeY, eyeZ);
    group.add(eye);
  }

  const browMat = smoothMat(0x111827, { roughness: 0.6 });
  for (const side of [-1, 1]) {
    const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.015, 0.09, 4, 8), browMat);
    brow.rotation.z = Math.PI / 2 - side * 0.16;
    brow.position.set(side * eyeSpread, eyeY + 0.095, eyeZ + 0.025);
    group.add(brow);
  }
}

/**
 * Realistic CS2 / Valorant-inspired tactical firearms with fluted barrels, rails, optics & polymers.
 */
function buildTacticalWeapon(accentColor, weaponType = 'rifle') {
  const gun = new THREE.Group();
  const gunSteel = weaponMat(0x1e2430, 0.86, 0.24);
  const darkSteel = weaponMat(0x12161f, 0.9, 0.28);
  const chromeSteel = weaponMat(0x8c99ad, 0.92, 0.18);
  const gripPoly = polymerMat(0x171b24, 0.72);
  const accentTrim = weaponMat(accentColor, 0.6, 0.25);
  const glowMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: 1.35,
    roughness: 0.15
  });

  if (weaponType === 'pistol') {
    // Sleek realistic USP-S / tactical sidearm
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.064, 0.34), gunSteel);
    slide.position.set(0, 0.052, 0.05);
    const slideTopBevel = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.034, 0.34, 12, 1, false, 0, Math.PI), gunSteel);
    slideTopBevel.rotation.set(Math.PI / 2, Math.PI / 2, 0);
    slideTopBevel.position.set(0, 0.084, 0.05);

    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.044, 0.3), gripPoly);
    frame.position.set(0, 0.005, 0.04);

    // Cylindrical baffled suppressor
    const suppressor = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.25, 18), darkSteel);
    suppressor.rotation.x = Math.PI / 2;
    suppressor.position.set(0, 0.048, 0.34);
    const supRing = new THREE.Mesh(new THREE.TorusGeometry(0.031, 0.004, 8, 16), chromeSteel);
    supRing.position.set(0, 0.048, 0.23);

    const barrelPort = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.015, 0.07), chromeSteel);
    barrelPort.position.set(0, 0.082, 0.08);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.155, 0.08), gripPoly);
    grip.position.set(0, -0.082, -0.07);
    grip.rotation.x = 0.25;
    const triggerGuard = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.006, 6, 12), darkSteel);
    triggerGuard.rotation.y = Math.PI / 2;
    triggerGuard.position.set(0, -0.035, 0.025);

    const tritiumRear = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.016, 0.014), glowMat);
    tritiumRear.position.set(0, 0.098, -0.09);
    const tritiumFront = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.018, 0.018), glowMat);
    tritiumFront.position.set(0, 0.098, 0.19);
    const underTacLight = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.095, 12), darkSteel);
    underTacLight.rotation.x = Math.PI / 2;
    underTacLight.position.set(0, -0.028, 0.14);

    gun.add(slide, slideTopBevel, frame, suppressor, supRing, barrelPort, grip, triggerGuard, tritiumRear, tritiumFront, underTacLight);
    gun.userData.muzzleZ = 0.47;
  } else if (weaponType === 'smg') {
    // Realistic MP9 / Spectre tactical submachine gun
    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.084, 0.1, 0.44), gunSteel);
    upper.position.set(0, 0.035, 0.04);
    const handguard = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.046, 0.24, 14), darkSteel);
    handguard.rotation.x = Math.PI / 2;
    handguard.position.set(0, 0.035, 0.28);
    const suppressor = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.24, 18), darkSteel);
    suppressor.rotation.x = Math.PI / 2;
    suppressor.position.set(0, 0.035, 0.48);

    // Picatinny rail & reflex optic
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.014, 0.42), darkSteel);
    rail.position.set(0, 0.092, 0.05);
    const opticHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.085, 16, 1, true), darkSteel);
    opticHousing.rotation.x = Math.PI / 2;
    opticHousing.position.set(0, 0.132, 0.0);
    const opticGlass = new THREE.Mesh(
      new THREE.CircleGeometry(0.027, 16),
      new THREE.MeshBasicMaterial({ color: 0x38e8ff, transparent: true, opacity: 0.2, side: THREE.DoubleSide })
    );
    opticGlass.position.set(0, 0.132, 0.0);
    const opticDot = new THREE.Mesh(new THREE.SphereGeometry(0.004, 8, 8), glowMat);
    opticDot.position.set(0, 0.132, 0.0);

    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.22, 0.062), accentTrim);
    mag.position.set(0, -0.11, 0.13);
    mag.rotation.x = -0.14;
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.15, 0.072), gripPoly);
    grip.position.set(0, -0.09, -0.11);
    grip.rotation.x = 0.26;
    const stockBar = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.2, 10), chromeSteel);
    stockBar.rotation.x = Math.PI / 2;
    stockBar.position.set(0, 0.04, -0.24);
    const stockPad = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.11, 0.035), gripPoly);
    stockPad.position.set(0, 0.01, -0.34);

    gun.add(upper, handguard, suppressor, rail, opticHousing, opticGlass, opticDot, mag, grip, stockBar, stockPad);
    gun.userData.muzzleZ = 0.61;
  } else if (weaponType === 'heavy') {
    // Realistic Benelli M4 / tactical combat shotgun
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.11, 0.44), gunSteel);
    receiver.position.set(0, 0.025, 0.02);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.028, 0.54, 16), darkSteel);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.058, 0.46);
    const magTube = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.46, 16), chromeSteel);
    magTube.rotation.x = Math.PI / 2;
    magTube.position.set(0, 0.005, 0.42);
    const pump = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.2, 14), gripPoly);
    pump.rotation.x = Math.PI / 2;
    pump.position.set(0, 0.005, 0.36);
    const barrelClamp = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.09, 0.04), accentTrim);
    barrelClamp.position.set(0, 0.032, 0.62);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.16, 0.08), gripPoly);
    grip.position.set(0, -0.09, -0.13);
    grip.rotation.x = 0.28;
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.12, 0.24), gripPoly);
    stock.position.set(0, -0.01, -0.29);

    gun.add(receiver, barrel, magTube, pump, barrelClamp, grip, stock);
    gun.userData.muzzleZ = 0.74;
  } else {
    // Realistic M4 / AK-hybrid Tactical Assault Rifle (Vandal / Phantom inspired)
    const lowerReceiver = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.085, 0.42), darkSteel);
    lowerReceiver.position.set(0, 0.0, 0.02);
    const upperReceiver = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.046, 0.44, 14), gunSteel);
    upperReceiver.rotation.x = Math.PI / 2;
    upperReceiver.position.set(0, 0.052, 0.03);

    // M-LOK Octagonal Handguard + Fluted Steel Barrel + Ported Muzzle Brake
    const handguard = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.044, 0.36, 8), darkSteel);
    handguard.rotation.x = Math.PI / 2;
    handguard.position.set(0, 0.05, 0.42);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.021, 0.3, 16), chromeSteel);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.05, 0.66);
    const muzzleBrake = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.026, 0.085, 12), darkSteel);
    muzzleBrake.rotation.x = Math.PI / 2;
    muzzleBrake.position.set(0, 0.05, 0.79);

    // Top Picatinny Rail
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.015, 0.68), darkSteel);
    rail.position.set(0, 0.098, 0.18);

    // Charging handle & ejection port detail
    const port = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.026, 0.11), chromeSteel);
    port.position.set(0, 0.052, 0.07);
    const accentStripe = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.018, 0.24), accentTrim);
    accentStripe.position.set(0, 0.01, 0.05);

    // Foregrip, Curved Magazine, Pistol Grip, Trigger Guard, Telescoping Stock
    const foregrip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.11, 10), gripPoly);
    foregrip.position.set(0, -0.04, 0.38);
    foregrip.rotation.x = -0.25;
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.21, 0.082), accentTrim);
    mag.position.set(0, -0.11, 0.11);
    mag.rotation.x = -0.2;
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.155, 0.078), gripPoly);
    grip.position.set(0, -0.095, -0.14);
    grip.rotation.x = 0.28;
    const triggerGuard = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.005, 6, 12), darkSteel);
    triggerGuard.rotation.y = Math.PI / 2;
    triggerGuard.position.set(0, -0.05, -0.04);

    const bufferTube = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.24, 12), gunSteel);
    bufferTube.rotation.x = Math.PI / 2;
    bufferTube.position.set(0, 0.035, -0.26);
    const buttstock = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.14, 0.16), gripPoly);
    buttstock.position.set(0, -0.01, -0.34);

    // Detailed Magnified Tactical Sniper / ACOG Scope
    const opticMountA = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.028, 0.036), darkSteel);
    opticMountA.position.set(0, 0.115, -0.04);
    const opticMountB = opticMountA.clone();
    opticMountB.position.z = 0.08;
    const scopeMainTube = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.24, 18), darkSteel);
    scopeMainTube.rotation.x = Math.PI / 2;
    scopeMainTube.position.set(0, 0.152, 0.02);
    const scopeOcularBell = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.03, 0.075, 18), darkSteel);
    scopeOcularBell.rotation.x = Math.PI / 2;
    scopeOcularBell.position.set(0, 0.152, -0.115);
    const scopeObjBell = new THREE.Mesh(new THREE.CylinderGeometry(0.029, 0.042, 0.09, 18), darkSteel);
    scopeObjBell.rotation.x = Math.PI / 2;
    scopeObjBell.position.set(0, 0.152, 0.17);
    const scopeTurretTop = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.024, 12), chromeSteel);
    scopeTurretTop.position.set(0, 0.184, 0.02);
    const scopeTurretSide = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.024, 12), chromeSteel);
    scopeTurretSide.rotation.z = Math.PI / 2;
    scopeTurretSide.position.set(0.034, 0.152, 0.02);
    const opticLens = new THREE.Mesh(
      new THREE.CircleGeometry(0.034, 18),
      new THREE.MeshBasicMaterial({ color: 0x38e8ff, transparent: true, opacity: 0.35, side: THREE.DoubleSide })
    );
    opticLens.position.set(0, 0.152, -0.153);
    const opticDot = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 8, 8), glowMat);
    opticDot.position.set(0, 0.152, -0.145);

    gun.add(
      lowerReceiver,
      upperReceiver,
      handguard,
      barrel,
      muzzleBrake,
      rail,
      port,
      accentStripe,
      foregrip,
      mag,
      grip,
      triggerGuard,
      bufferTube,
      buttstock,
      opticMountA,
      opticMountB,
      scopeMainTube,
      scopeOcularBell,
      scopeObjBell,
      scopeTurretTop,
      scopeTurretSide,
      opticLens,
      opticDot
    );
    gun.userData.muzzleZ = 0.84;
  }

  const flashMat = new THREE.MeshBasicMaterial({
    color: 0xfff3a1,
    transparent: true,
    opacity: 0.95
  });
  const muzzleFlash = new THREE.Group();
  const f1 = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.22, 6), flashMat);
  f1.rotation.x = Math.PI / 2;
  f1.position.z = 0.09;
  const f2 = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), flashMat);
  f2.scale.set(1.5, 0.45, 1.5);
  muzzleFlash.add(f1, f2);
  muzzleFlash.position.set(0, 0.05, gun.userData.muzzleZ + 0.03);
  muzzleFlash.visible = false;
  gun.add(muzzleFlash);
  gun.userData.muzzleFlash = muzzleFlash;

  gun.traverse((obj) => {
    if (obj.isMesh && obj !== muzzleFlash && !obj.material.transparent) {
      obj.castShadow = true;
    }
  });
  return gun;
}

/**
 * Realistic beveled melee blades using ExtrudeGeometry + metallic steel PBR.
 */
export function buildMeleeWeapon(accentColor, meleeStyle = 'karambit') {
  const melee = new THREE.Group();
  const steelMat = weaponMat(0xdbe3ee, 0.94, 0.16);
  const darkSteel = weaponMat(0x1e2530, 0.82, 0.28);
  const g10Handle = polymerMat(0x141820, 0.78);
  const edgeTrim = weaponMat(accentColor, 0.75, 0.2);

  if (meleeStyle === 'cleaver') {
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.026, 0.15, 12), g10Handle);
    grip.position.set(0, -0.09, 0);
    const shape = new THREE.Shape();
    shape.moveTo(-0.04, 0);
    shape.lineTo(0.09, 0);
    shape.lineTo(0.095, 0.26);
    shape.lineTo(-0.04, 0.24);
    shape.closePath();
    const bladeGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2 });
    bladeGeo.center();
    const blade = new THREE.Mesh(bladeGeo, steelMat);
    blade.rotation.y = Math.PI / 2;
    blade.position.set(0, 0.12, 0.025);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.022, 0.08), edgeTrim);
    guard.position.set(0, -0.015, 0.01);
    melee.add(grip, blade, guard);
  } else if (meleeStyle === 'butterfly') {
    const hA = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.12, 4, 8), g10Handle);
    hA.position.set(-0.015, -0.09, 0);
    hA.rotation.z = 0.07;
    const hB = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.12, 4, 8), edgeTrim);
    hB.position.set(0.015, -0.09, 0);
    hB.rotation.z = -0.07;

    const shape = new THREE.Shape();
    shape.moveTo(-0.022, 0);
    shape.lineTo(0.026, 0);
    shape.lineTo(0.02, 0.21);
    shape.lineTo(0, 0.27);
    shape.lineTo(-0.02, 0.2);
    shape.closePath();
    const bladeGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.007, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2 });
    bladeGeo.center();
    const blade = new THREE.Mesh(bladeGeo, steelMat);
    blade.rotation.y = Math.PI / 2;
    blade.position.set(0, 0.13, 0.01);
    melee.add(hA, hB, blade);
  } else if (meleeStyle === 'kunai') {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.008, 10, 20), edgeTrim);
    ring.position.set(0, -0.15, 0);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.14, 12), g10Handle);
    shaft.position.set(0, -0.05, 0);
    const blade = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.26, 4), steelMat);
    blade.scale.set(0.35, 1, 1);
    blade.position.set(0, 0.14, 0);
    melee.add(ring, shaft, blade);
  } else if (meleeStyle === 'tactical') {
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.14, 12), g10Handle);
    grip.position.set(0, -0.09, 0);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.018, 0.088), darkSteel);
    guard.position.set(0, -0.01, 0.01);
    const shape = new THREE.Shape();
    shape.moveTo(-0.024, 0);
    shape.lineTo(0.032, 0);
    shape.lineTo(0.032, 0.18);
    shape.lineTo(0, 0.27);
    shape.lineTo(-0.024, 0.21);
    shape.closePath();
    const bladeGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.007, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2 });
    bladeGeo.center();
    const blade = new THREE.Mesh(bladeGeo, steelMat);
    blade.rotation.y = Math.PI / 2;
    blade.position.set(0, 0.13, 0.01);
    melee.add(grip, guard, blade);
  } else if (meleeStyle === 'durian') {
    // High-damage spiky Durian Flail / Mace!
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.2, 12), g10Handle);
    handle.position.set(0, -0.09, 0);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.03, 12), darkSteel);
    collar.position.set(0, 0.02, 0);
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.09, 8), steelMat);
    chain.position.set(0, 0.075, 0.02);
    chain.rotation.x = 0.25;

    const durianMat = smoothMat(0x84a92c, { roughness: 0.55 });
    const spikeMat = smoothMat(0xc4d94b, { roughness: 0.45 });
    const durianBall = new THREE.Group();
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.095, 16, 12), durianMat);
    durianBall.add(core);
    for (let i = 0; i < 14; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / 14);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const dir = new THREE.Vector3(
        Math.sin(phi) * Math.cos(theta),
        Math.cos(phi),
        Math.sin(phi) * Math.sin(theta)
      );
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.065, 5), spikeMat);
      spike.position.copy(dir).multiplyScalar(0.105);
      spike.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      durianBall.add(spike);
    }
    durianBall.position.set(0, 0.19, 0.05);
    melee.add(handle, collar, chain, durianBall);
  } else {
    // Realistic curved Karambit
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.01, 10, 20), edgeTrim);
    ring.position.set(0, -0.14, -0.02);
    const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.09, 4, 10), g10Handle);
    grip.position.set(0, -0.05, 0);
    grip.rotation.x = 0.22;

    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.quadraticCurveTo(0.08, 0.08, 0.15, 0.19);
    shape.quadraticCurveTo(0.06, 0.14, -0.018, 0.03);
    shape.closePath();
    const bladeGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.007, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2 });
    bladeGeo.center();
    const blade = new THREE.Mesh(bladeGeo, steelMat);
    blade.rotation.y = -Math.PI / 2;
    blade.position.set(0, 0.09, 0.065);
    melee.add(ring, grip, blade);
  }

  melee.traverse((obj) => {
    if (obj.isMesh) obj.castShadow = true;
  });
  return melee;
}

function buildIPhone() {
  const phone = new THREE.Group();
  const frame = new THREE.Mesh(
    new THREE.BoxGeometry(0.19, 0.35, 0.026),
    weaponMat(0x111827, 0.85, 0.2)
  );
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.16, 0.31),
    new THREE.MeshStandardMaterial({
      color: 0x38e8ff,
      emissive: 0x38e8ff,
      emissiveIntensity: 1.35,
      roughness: 0.12
    })
  );
  screen.position.z = 0.014;
  const camBump = new THREE.Mesh(
    new THREE.BoxGeometry(0.075, 0.075, 0.014),
    weaponMat(0x334155, 0.88, 0.22)
  );
  camBump.position.set(-0.04, 0.11, -0.017);
  phone.add(frame, screen, camBump);
  return phone;
}

function buildSeedBike() {
  const bike = new THREE.Group();
  const seedMat = realisticFruitMat('avocado', 0x6b3e1d, { rimColor: 0xa16207, sssStrength: 0.2, clearcoat: 0.5 });
  const frameMat = weaponMat(0x2e5e22, 0.65, 0.3);
  const darkMat = weaponMat(0x1e293b, 0.8, 0.28);

  const wheelGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.16, 20);
  wheelGeo.rotateZ(Math.PI / 2);
  const frontWheel = new THREE.Mesh(wheelGeo, seedMat);
  frontWheel.position.set(0, 0.28, 0.48);

  const backWheel = new THREE.Mesh(wheelGeo, seedMat);
  backWheel.position.set(0, 0.28, -0.48);

  const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.98), frameMat);
  chassis.position.set(0, 0.42, 0);

  const handlebar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.64, 12), darkMat);
  handlebar.rotation.z = Math.PI / 2;
  handlebar.position.set(0, 0.84, 0.4);

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.46, 10), darkMat);
  stem.position.set(0, 0.62, 0.4);
  stem.rotation.x = -0.25;

  bike.add(frontWheel, backWheel, chassis, handlebar, stem);
  bike.userData = { frontWheel, backWheel };
  return bike;
}

/**
 * Builds realistic sculpted high-detail Fruit Heads with genuine skin textures, stems, leaves & clearcoat!
 */
function buildFruitHead(fruitId) {
  const head = new THREE.Group();
  const refs = {};

  switch (fruitId) {
    case 'banana': {
      const bMat = realisticFruitMat('banana', 0xffe135, { rimColor: 0xfff59d, sssColor: 0xffd54f, clearcoat: 0.35, normalScale: 0.45 });
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.34, -0.1),
        new THREE.Vector3(0, -0.12, 0.05),
        new THREE.Vector3(0, 0.14, 0.08),
        new THREE.Vector3(0, 0.36, 0.0),
        new THREE.Vector3(0, 0.52, -0.14)
      ]);
      const tubeGeo = new THREE.TubeGeometry(curve, 28, 0.19, 18, false);
      // Taper both tips of the banana cleanly
      const pos = tubeGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        const t = THREE.MathUtils.clamp((y + 0.34) / 0.86, 0, 1);
        const taper = Math.sin(Math.pow(t, 0.8) * Math.PI) * 0.85 + 0.32;
        pos.setX(i, pos.getX(i) * taper);
      }
      tubeGeo.computeVertexNormals();
      const bananaMesh = new THREE.Mesh(tubeGeo, bMat);
      bananaMesh.castShadow = true;

      const tipMat = smoothMat(0x4b2e16, { roughness: 0.85 });
      const topTip = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.06, 0.12, 12), tipMat);
      topTip.position.set(0, 0.55, -0.17);
      topTip.rotation.x = 0.65;
      const botTip = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 10), tipMat);
      botTip.position.set(0, -0.35, -0.11);
      head.add(bananaMesh, topTip, botTip);
      addFruitEyes(head, { eyeY: 0.1, eyeZ: 0.22, eyeSpread: 0.1 });
      break;
    }

    case 'apple': {
      // Sculpted LatheGeometry Apple Profile (real top & bottom dimple!)
      const pts = [
        new THREE.Vector2(0.01, -0.26),
        new THREE.Vector2(0.14, -0.33),
        new THREE.Vector2(0.3, -0.25),
        new THREE.Vector2(0.38, -0.02),
        new THREE.Vector2(0.36, 0.22),
        new THREE.Vector2(0.24, 0.34),
        new THREE.Vector2(0.11, 0.32),
        new THREE.Vector2(0.01, 0.23)
      ];
      const appleGeo = new THREE.LatheGeometry(pts, 32);
      const appleMesh = new THREE.Mesh(
        appleGeo,
        realisticFruitMat('apple', 0xff2b3d, { rimColor: 0xff8fa3, sssColor: 0xff5252, clearcoat: 0.78, normalScale: 0.35 })
      );
      appleMesh.castShadow = true;

      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.032, 0.18, 10), smoothMat(0x5a381e, { roughness: 0.85 }));
      stem.position.set(0, 0.34, 0);
      stem.rotation.z = -0.18;

      const leafGeo = new THREE.SphereGeometry(0.11, 14, 10);
      leafGeo.scale(1.5, 0.18, 0.75);
      const leaf = new THREE.Mesh(leafGeo, smoothMat(0x2ea043, { roughness: 0.4 }));
      leaf.position.set(0.13, 0.38, 0.03);
      leaf.rotation.z = 0.42;

      head.add(appleMesh, stem, leaf);
      addFruitEyes(head, { eyeY: 0.06, eyeZ: 0.34, eyeSpread: 0.13 });
      break;
    }

    case 'mango': {
      const geo = new THREE.SphereGeometry(0.35, 32, 24);
      const pos = geo.attributes.position;
      const colors = [];
      const cLow = new THREE.Color(0xffd43b);
      const cMid = new THREE.Color(0xff7b24);
      const cTop = new THREE.Color(0xe63946);
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        pos.setY(i, y * 1.24);
        pos.setX(i, pos.getX(i) * (0.94 - y * 0.15));
        pos.setZ(i, pos.getZ(i) * 0.88);
        const t = THREE.MathUtils.clamp((y + 0.35) / 0.7, 0, 1);
        const col = t < 0.5 ? cLow.clone().lerp(cMid, t * 2) : cMid.clone().lerp(cTop, (t - 0.5) * 2);
        colors.push(col.r, col.g, col.b);
      }
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geo.computeVertexNormals();

      const mangoMesh = new THREE.Mesh(
        geo,
        realisticFruitMat('mango', 0xffffff, {
          rimColor: 0xffd166,
          sssColor: 0xffb703,
          clearcoat: 0.65,
          extra: { vertexColors: true }
        })
      );
      mangoMesh.castShadow = true;
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), smoothMat(0x2ecc71, { roughness: 0.4 }));
      leaf.scale.set(1.5, 0.2, 0.65);
      leaf.position.set(0.1, 0.44, 0);
      leaf.rotation.z = -0.5;
      head.add(mangoMesh, leaf);
      addFruitEyes(head, { eyeY: 0.08, eyeZ: 0.29, eyeSpread: 0.12 });
      break;
    }

    case 'avocado': {
      const skinMat = realisticFruitMat('avocado', 0x264b1d, { rimColor: 0x86efac, sssStrength: 0.25, clearcoat: 0.15, normalScale: 1.0 });
      const fleshMat = smoothMat(0xa3dc47, { roughness: 0.35 });
      const seedMat = new THREE.MeshPhysicalMaterial({ color: 0x5c3317, roughness: 0.22, clearcoat: 0.85, clearcoatRoughness: 0.12 });

      const outerGeo = new THREE.SphereGeometry(0.36, 28, 22);
      outerGeo.scale(0.92, 1.24, 0.72);
      const outer = new THREE.Mesh(outerGeo, skinMat);
      outer.castShadow = true;

      const fleshGeo = new THREE.SphereGeometry(0.31, 24, 18);
      fleshGeo.scale(0.86, 1.15, 0.52);
      const flesh = new THREE.Mesh(fleshGeo, fleshMat);
      flesh.position.z = 0.095;

      const seed = new THREE.Mesh(new THREE.SphereGeometry(0.145, 22, 16), seedMat);
      seed.position.set(0, -0.1, 0.22);
      head.add(outer, flesh, seed);
      refs.bellySeed = seed;
      addFruitEyes(head, { eyeY: 0.16, eyeZ: 0.26, eyeSpread: 0.11 });
      break;
    }

    case 'tomato': {
      const geo = new THREE.SphereGeometry(0.37, 36, 24);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        const angle = Math.atan2(z, x);
        const rib = 1 + Math.cos(angle * 5) * 0.045;
        pos.setXYZ(i, x * 1.08 * rib, y * 0.86, z * 1.06 * rib);
      }
      geo.computeVertexNormals();

      const body = new THREE.Mesh(
        geo,
        realisticFruitMat('tomato', 0xdc2626, { rimColor: 0xff6b6b, sssColor: 0xff4d4d, clearcoat: 0.92, clearcoatRoughness: 0.1 })
      );
      body.castShadow = true;
      head.add(body);
      refs.mainMesh = body;

      const calyxMat = smoothMat(0x2ea043, { roughness: 0.5 });
      for (let i = 0; i < 5; i++) {
        const angle = (i / 5) * Math.PI * 2;
        const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.18, 8), calyxMat);
        leaf.position.set(Math.cos(angle) * 0.09, 0.32, Math.sin(angle) * 0.09);
        leaf.rotation.z = -Math.cos(angle) * 1.25;
        leaf.rotation.x = Math.sin(angle) * 1.25;
        head.add(leaf);
      }
      addFruitEyes(head, { eyeY: 0.05, eyeZ: 0.35, eyeSpread: 0.13 });
      break;
    }

    case 'pomegranate': {
      const body = new THREE.Mesh(
        new THREE.SphereGeometry(0.37, 28, 22),
        realisticFruitMat('pomegranate', 0xb81945, { rimColor: 0xf472b6, sssColor: 0xff3366, clearcoat: 0.45, normalScale: 0.6 })
      );
      body.castShadow = true;
      head.add(body);

      const crownMat = smoothMat(0x9e1239, { roughness: 0.55 });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.15, 8), crownMat);
        spike.position.set(Math.cos(a) * 0.1, 0.38, Math.sin(a) * 0.1);
        spike.rotation.z = -Math.cos(a) * 0.32;
        spike.rotation.x = Math.sin(a) * 0.32;
        head.add(spike);
      }

      const arilMat = new THREE.MeshPhysicalMaterial({
        color: 0xff2b5e,
        emissive: 0xff1e56,
        emissiveIntensity: 1.25,
        clearcoat: 1.0,
        roughness: 0.1
      });
      for (const [x, y, z] of [[0.23, -0.05, 0.25], [0.28, -0.11, 0.19], [0.18, -0.14, 0.28]]) {
        const aril = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), arilMat);
        aril.position.set(x, y, z);
        head.add(aril);
      }
      addFruitEyes(head, { eyeY: 0.06, eyeZ: 0.33, eyeSpread: 0.12 });
      break;
    }

    case 'grapes': {
      const gMat = realisticFruitMat('grapes', 0x6d28d9, { rimColor: 0xc4b5fd, sssColor: 0xa78bfa, clearcoat: 0.3, sssStrength: 0.85 });
      const cluster = new THREE.Group();
      const grapeGeo = new THREE.SphereGeometry(0.145, 16, 12);
      const nodes = [
        [0, 0.24, 0, 1.05], [-0.15, 0.19, 0.09, 1.0], [0.15, 0.19, 0.09, 1.0], [0, 0.17, -0.14, 1.0],
        [-0.17, 0.04, -0.03, 0.96], [0.17, 0.04, -0.03, 0.96], [0, 0.05, 0.16, 1.04],
        [-0.11, -0.1, 0.1, 0.92], [0.11, -0.1, 0.1, 0.92], [0, -0.12, -0.09, 0.92], [0, -0.24, 0.02, 0.88]
      ];
      for (const [x, y, z, s] of nodes) {
        const g = new THREE.Mesh(grapeGeo, gMat);
        g.position.set(x, y, z);
        g.scale.setScalar(s);
        g.castShadow = true;
        cluster.add(g);
      }
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.036, 0.18, 10), smoothMat(0x5a3e1b, { roughness: 0.85 }));
      stem.position.set(0, 0.42, 0);
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 8), smoothMat(0x2ea043));
      leaf.scale.set(1.4, 0.2, 0.8);
      leaf.position.set(0.13, 0.42, 0.03);
      cluster.add(stem, leaf);
      head.add(cluster);
      addFruitEyes(head, { eyeY: 0.08, eyeZ: 0.31, eyeSpread: 0.12 });
      break;
    }

    case 'orange':
    default: {
      const body = new THREE.Mesh(
        new THREE.SphereGeometry(0.37, 32, 24),
        realisticFruitMat('orange', 0xff7a00, { rimColor: 0xfde047, sssColor: 0xffaa00, clearcoat: 0.72, normalScale: 0.95 })
      );
      body.castShadow = true;
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8), smoothMat(0x2ecc71, { roughness: 0.4 }));
      leaf.scale.set(1.5, 0.2, 0.7);
      leaf.position.set(0.11, 0.39, 0);
      leaf.rotation.z = -0.5;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.1, 10), smoothMat(0x3f6212));
      stem.position.set(0, 0.38, 0);
      head.add(body, leaf, stem);
      addFruitEyes(head, { eyeY: 0.06, eyeZ: 0.35, eyeSpread: 0.13 });
      break;
    }
  }

  return { head, refs };
}

const ACCENT_MAP = {
  banana: 0xffe135,
  apple: 0xff3b4e,
  mango: 0xff9b26,
  avocado: 0x6ec72d,
  tomato: 0xf02e2e,
  pomegranate: 0xc81d4e,
  grapes: 0x8b5cf6,
  orange: 0xff7a00
};

/**
 * Builds a realistic sculpted CS2-style tactical humanoid body with the selected realistic Fruit as the head/face.
 */
export function createFruitCharacter(
  fruitId,
  { includeBlaster = true, weaponType = 'rifle', meleeStyle = 'karambit' } = {}
) {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const accent = ACCENT_MAP[fruitId] || 0x38e8ff;
  const suitDark = clothMat(0x1e2532, 0.82);
  const pantsMat = clothMat(0x273244, 0.86);
  const vestMat = clothMat(0x2d3748, 0.72);
  const accentTrim = smoothMat(accent, { roughness: 0.38, metalness: 0.2 });
  const bootMat = polymerMat(0x0f172a, 0.58);
  const gloveMat = polymerMat(0x111827, 0.62);

  function makeLeg(sideX) {
    const legPivot = new THREE.Group();
    legPivot.position.set(sideX, 0.78, 0);

    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.082, 0.38, 14), pantsMat);
    thigh.position.y = -0.18;
    thigh.castShadow = true;

    const kneePad = new THREE.Mesh(new THREE.SphereGeometry(0.088, 12, 10), bootMat);
    kneePad.scale.set(1, 0.85, 1.15);
    kneePad.position.set(0, -0.36, 0.03);

    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.068, 0.34, 14), pantsMat);
    shin.position.y = -0.52;
    shin.castShadow = true;

    const boot = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.14, 6, 12), bootMat);
    boot.rotation.x = Math.PI / 2;
    boot.position.set(0, -0.71, 0.045);
    boot.castShadow = true;

    legPivot.add(thigh, kneePad, shin, boot);
    return legPivot;
  }

  const leftLeg = makeLeg(-0.14);
  const rightLeg = makeLeg(0.14);
  bodyGroup.add(leftLeg, rightLeg);

  // Tactical Torso & Kevlar Plate Carrier
  const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.2, 0.14, 16), bootMat);
  waist.scale.set(1.05, 1, 0.72);
  waist.position.set(0, 0.84, 0);

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.21, 0.52, 16), suitDark);
  torso.scale.set(1.06, 1, 0.68);
  torso.position.set(0, 1.12, 0);
  torso.castShadow = true;

  const vest = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.38, 0.28), vestMat);
  vest.position.set(0, 1.15, 0);
  vest.castShadow = true;

  const chestStripe = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.075, 0.295), accentTrim);
  chestStripe.position.set(0, 1.22, 0);

  const pouchL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.07), bootMat);
  pouchL.position.set(-0.13, 0.94, 0.16);
  const pouchR = pouchL.clone();
  pouchR.position.x = 0.13;

  const pauldronGeo = new THREE.SphereGeometry(0.11, 14, 10);
  pauldronGeo.scale(0.95, 0.75, 1.15);
  const pauldronL = new THREE.Mesh(pauldronGeo, accentTrim);
  pauldronL.position.set(-0.29, 1.31, 0);
  const pauldronR = new THREE.Mesh(pauldronGeo, accentTrim);
  pauldronR.position.set(0.29, 1.31, 0);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.115, 0.14, 14), bootMat);
  neck.position.set(0, 1.42, 0);

  bodyGroup.add(waist, torso, vest, chestStripe, pouchL, pouchR, pauldronL, pauldronR, neck);

  // Cylindrical Tactical Sleeves + Gloved Hands
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.29, 1.3, 0);
  const lUpper = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.24, 6, 12), suitDark);
  lUpper.position.set(0.05, -0.12, 0.15);
  lUpper.rotation.set(-0.75, 0, -0.32);
  const lGlove = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 10), gloveMat);
  lGlove.position.set(0.16, -0.2, 0.32);
  leftArm.add(lUpper, lGlove);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.29, 1.3, 0);
  const rUpper = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.24, 6, 12), suitDark);
  rUpper.position.set(-0.04, -0.13, 0.14);
  rUpper.rotation.set(-0.68, 0, 0.18);
  const rGlove = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 10), gloveMat);
  rGlove.position.set(-0.07, -0.22, 0.28);
  rightArm.add(rUpper, rGlove);

  bodyGroup.add(leftArm, rightArm);

  const { head, refs: headRefs } = buildFruitHead(fruitId);
  head.position.set(0, 1.72, 0.02);
  bodyGroup.add(head);

  const extraRefs = { ...headRefs, head, leftLeg, rightLeg, leftArm, rightArm, vest, torso };

  if (fruitId === 'apple') {
    const iphone = buildIPhone();
    iphone.position.set(-0.36, 1.24, 0.36);
    iphone.rotation.set(-0.25, 0.35, 0.1);
    bodyGroup.add(iphone);
    extraRefs.iphone = iphone;

    const shield = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.15, 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.78 })
    );
    shield.position.y = 1.1;
    shield.visible = false;
    bodyGroup.add(shield);
    extraRefs.shieldMesh = shield;
  }

  if (fruitId === 'tomato') {
    const bandCyan = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.028, 8, 20), smoothMat(0x5bcefa));
    bandCyan.rotation.x = Math.PI / 2;
    bandCyan.position.y = 1.43;
    const bandPink = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.026, 8, 20), smoothMat(0xf5a9b8));
    bandPink.rotation.x = Math.PI / 2;
    bandPink.position.y = 1.38;
    const bandWhite = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.024, 8, 20), smoothMat(0xffffff));
    bandWhite.rotation.x = Math.PI / 2;
    bandWhite.position.y = 1.33;
    bodyGroup.add(bandCyan, bandPink, bandWhite);

    const modeRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.55, 0.032, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0xff2d2d })
    );
    modeRing.rotation.x = Math.PI / 2;
    modeRing.position.y = 0.06;
    bodyGroup.add(modeRing);
    extraRefs.modeRing = modeRing;
  }

  if (fruitId === 'grapes') {
    const armorMat = realisticFruitMat('grapes', 0x7c3aed, { rimColor: 0xc4b5fd, sssColor: 0xa78bfa, sssStrength: 1.0 });
    const armorNodes = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const ag = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 12), armorMat);
      ag.position.set(Math.cos(a) * 0.42, 1.12 + ((i % 3) - 1) * 0.2, Math.sin(a) * 0.38);
      ag.visible = false;
      bodyGroup.add(ag);
      armorNodes.push(ag);
    }
    extraRefs.armorNodes = armorNodes;
  }

  if (fruitId === 'avocado') {
    const bike = buildSeedBike();
    bike.visible = false;
    root.add(bike);
    extraRefs.seedBike = bike;
  }

  if (includeBlaster) {
    const blaster = buildTacticalWeapon(accent, weaponType);
    blaster.position.set(0.2, 1.07, 0.35);
    blaster.rotation.y = 0.06;
    blaster.scale.setScalar(0.95);
    bodyGroup.add(blaster);
    extraRefs.blaster = blaster;

    const meleePreview = buildMeleeWeapon(accent, meleeStyle);
    meleePreview.position.set(0.26, 1.12, 0.38);
    meleePreview.rotation.set(0.55, 0.25, -0.3);
    meleePreview.scale.setScalar(1.35);
    meleePreview.visible = false;
    bodyGroup.add(meleePreview);
    extraRefs.meleePreview = meleePreview;
  }

  root.userData = {
    fruitId,
    bodyGroup,
    ...extraRefs
  };

  return root;
}

export function animateFruitCharacter(
  charRoot,
  time,
  {
    isMoving = false,
    bikeActive = false,
    megaGrapes = false,
    grapeArmorVisibleCount = 8,
    shieldActive = false,
    powerCasting = false,
    tomatoMode = 'power'
  } = {}
) {
  const ud = charRoot.userData;
  if (!ud || !ud.bodyGroup) return;

  const bob = isMoving ? Math.abs(Math.sin(time * 12)) * 0.06 : Math.sin(time * 2.8) * 0.025;
  ud.bodyGroup.position.y = bikeActive ? 0.35 + Math.sin(time * 16) * 0.03 : bob;

  if (ud.leftLeg && ud.rightLeg) {
    const swing = isMoving && !bikeActive ? Math.sin(time * 11) * 0.55 : 0;
    ud.leftLeg.rotation.x = swing;
    ud.rightLeg.rotation.x = -swing;
  }

  if (ud.leftArm) {
    const targetArmX = powerCasting || shieldActive ? -1.05 : 0;
    ud.leftArm.rotation.x = THREE.MathUtils.lerp(ud.leftArm.rotation.x, targetArmX, 0.25);
  }

  if (ud.head) {
    ud.head.rotation.y = isMoving ? 0 : Math.sin(time * 1.4) * 0.1;
  }

  if (ud.seedBike) {
    ud.seedBike.visible = bikeActive;
    if (ud.bellySeed) ud.bellySeed.visible = !bikeActive;
    if (bikeActive && ud.seedBike.userData.frontWheel) {
      ud.seedBike.userData.frontWheel.rotation.x += 0.35;
      ud.seedBike.userData.backWheel.rotation.x += 0.35;
    }
  }

  if (ud.shieldMesh) {
    ud.shieldMesh.visible = shieldActive;
    if (shieldActive) {
      ud.shieldMesh.rotation.y = time * 2.2;
      ud.shieldMesh.rotation.x = time * 1.1;
    }
  }

  if (ud.iphone) {
    ud.iphone.position.set(shieldActive ? -0.22 : -0.36, shieldActive ? 1.42 : 1.24, shieldActive ? 0.48 : 0.36);
    ud.iphone.scale.setScalar(shieldActive ? 1.45 : 1);
  }

  if (ud.armorNodes) {
    ud.armorNodes.forEach((node, idx) => {
      node.visible = megaGrapes && idx < grapeArmorVisibleCount;
    });
  }

  const targetScale = megaGrapes ? 1.28 : 1.0;
  ud.bodyGroup.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), 0.15);

  if (ud.modeRing) {
    const color = tomatoMode === 'power' ? 0xff2d2d : 0x22c55e;
    ud.modeRing.material.color.setHex(color);
  }

  if (ud.mainMesh) {
    const stealth = tomatoMode === 'stealth';
    if (stealth) {
      ud.mainMesh.material.color.setHex(0x4ade80);
      ud.mainMesh.material.emissive.setHex(0x14532d);
      ud.mainMesh.material.emissiveIntensity = 0.25;
      ud.mainMesh.material.transparent = true;
      ud.mainMesh.material.opacity = 0.38;
    } else {
      ud.mainMesh.material.color.setHex(0xffffff);
      ud.mainMesh.material.emissive.setHex(0xff2d2d);
      ud.mainMesh.material.emissiveIntensity = 0.22;
      ud.mainMesh.material.transparent = false;
      ud.mainMesh.material.opacity = 1.0;
    }
  }
}

/**
 * Builds distinct 3D fruit-arsenal weapons (Watermelon Cannon, Banana Boomerang, Citrus Acid, Sticky Puree, Seed Rifle).
 */
export function buildArsenalWeapon(arsenalId, accentColor, weaponType = 'rifle') {
  if (arsenalId === 'watermelon') {
    const gun = new THREE.Group();
    const brass = weaponMat(0xb45309, 0.8, 0.26);
    const steel = weaponMat(0x1f2937, 0.85, 0.28);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.125, 0.62, 18), steel);
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, 0.04, 0.24);
    const band1 = new THREE.Mesh(new THREE.TorusGeometry(0.116, 0.015, 8, 18), brass);
    band1.position.set(0, 0.04, 0.45);
    const band2 = band1.clone();
    band2.position.z = 0.08;
    const melonLoaded = new THREE.Mesh(new THREE.SphereGeometry(0.095, 16, 12), smoothMat(0x15803d, { roughness: 0.3 }));
    melonLoaded.scale.set(1, 1, 1.25);
    melonLoaded.position.set(0, 0.04, 0.56);
    const scopeRail = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.16, 14), steel);
    scopeRail.rotation.x = Math.PI / 2;
    scopeRail.position.set(0, 0.175, 0.15);
    const scopeGlass = new THREE.Mesh(
      new THREE.CircleGeometry(0.022, 14),
      new THREE.MeshBasicMaterial({ color: 0x38e8ff, transparent: true, opacity: 0.38, side: THREE.DoubleSide })
    );
    scopeGlass.position.set(0, 0.175, 0.068);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.08), polymerMat(0x111827));
    grip.position.set(0, -0.09, -0.04);
    grip.rotation.x = 0.24;
    const flash = new THREE.Group();
    const f1 = new THREE.Mesh(
      new THREE.ConeGeometry(0.11, 0.32, 6),
      new THREE.MeshBasicMaterial({ color: 0xfff3a1, transparent: true, opacity: 0.92 })
    );
    f1.rotation.x = Math.PI / 2;
    flash.add(f1);
    flash.position.set(0, 0.04, 0.66);
    flash.visible = false;
    gun.add(tube, band1, band2, melonLoaded, scopeRail, scopeGlass, grip, flash);
    gun.userData = { muzzleZ: 0.62, muzzleFlash: flash };
    return gun;
  }

  if (arsenalId === 'boomerang') {
    const gun = new THREE.Group();
    const bananaMat = realisticFruitMat('banana', 0xffe135);
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.18, 0.04, 0.12),
      new THREE.Vector3(-0.07, 0.05, 0.26),
      new THREE.Vector3(0.09, 0.05, 0.25),
      new THREE.Vector3(0.2, 0.04, 0.08)
    ]);
    const rang = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.032, 10, false), bananaMat);
    const launcherGrip = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.14, 0.075), polymerMat(0x181c24));
    launcherGrip.position.set(0, -0.06, 0.08);
    launcherGrip.rotation.x = 0.22;
    const flash = new THREE.Group();
    flash.visible = false;
    gun.add(rang, launcherGrip, flash);
    gun.userData = { muzzleZ: 0.35, muzzleFlash: flash, rangMesh: rang };
    return gun;
  }

  if (arsenalId === 'citrus') {
    const gun = new THREE.Group();
    const steel = weaponMat(0x334155, 0.8, 0.28);
    const brass = weaponMat(0xf59e0b, 0.78, 0.22);
    const acidTank = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.065, 0.28, 16),
      new THREE.MeshPhysicalMaterial({ color: 0xa3e635, emissive: 0x84cc16, emissiveIntensity: 0.8, roughness: 0.12, clearcoat: 1 })
    );
    acidTank.rotation.x = Math.PI / 2;
    acidTank.position.set(0, 0.06, 0.12);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.095, 0.44), steel);
    body.position.set(0, 0.01, 0.12);
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.042, 0.24, 14), brass);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.set(0, 0.03, 0.46);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.15, 0.076), polymerMat(0x111827));
    grip.position.set(0, -0.09, -0.06);
    grip.rotation.x = 0.24;
    const flash = new THREE.Group();
    flash.visible = false;
    gun.add(acidTank, body, nozzle, grip, flash);
    gun.userData = { muzzleZ: 0.6, muzzleFlash: flash };
    return gun;
  }

  if (arsenalId === 'puree') {
    const gun = new THREE.Group();
    const dark = weaponMat(0x1e2532, 0.82, 0.26);
    const jarMat = new THREE.MeshPhysicalMaterial({
      color: 0xff6b35,
      emissive: 0xff4d6d,
      emissiveIntensity: 0.7,
      roughness: 0.14,
      clearcoat: 1
    });
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.5, 14), dark);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.03, 0.28);
    const jamDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.14, 16), jarMat);
    jamDrum.rotation.z = Math.PI / 2;
    jamDrum.position.set(0, -0.04, 0.14);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.1, 0.36), dark);
    body.position.set(0, 0.03, 0.02);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.15, 0.076), polymerMat(0x111827));
    grip.position.set(0, -0.09, -0.08);
    grip.rotation.x = 0.24;
    const flash = new THREE.Group();
    flash.visible = false;
    gun.add(barrel, jamDrum, body, grip, flash);
    gun.userData = { muzzleZ: 0.56, muzzleFlash: flash };
    return gun;
  }

  return buildTacticalWeapon(accentColor, weaponType);
}

export function createFirstPersonViewmodel(fruit, arsenalId = null) {
  const vm = new THREE.Group();
  const activeArsenal = arsenalId || fruit.arsenalId || 'rifle';

  const sleeveMat = clothMat(0x1e2532, 0.8);
  const cuffMat = smoothMat(fruit.color, { roughness: 0.4 });
  const gloveMat = polymerMat(0x0f172a, 0.62);

  // ---- SLOT 1: FRUIT ARSENAL WEAPON ----
  const gunPivot = new THREE.Group();
  gunPivot.position.set(0.29, -0.24, -0.45);

  const gun = buildArsenalWeapon(activeArsenal, fruit.juiceColor, fruit.weaponType || 'rifle');
  gun.rotation.y = Math.PI;
  gunPivot.add(gun);

  const rightArm = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.056, 0.4, 14), sleeveMat);
  rightArm.rotation.set(Math.PI / 2 + 0.18, 0, 0.18);
  rightArm.position.set(0.06, -0.13, 0.28);

  const rightCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.056, 0.04, 14), cuffMat);
  rightCuff.rotation.set(Math.PI / 2 + 0.18, 0, 0.18);
  rightCuff.position.set(0.025, -0.1, 0.13);

  const rightGlove = new THREE.Mesh(new THREE.SphereGeometry(0.052, 14, 12), gloveMat);
  rightGlove.scale.set(0.95, 0.9, 1.25);
  rightGlove.position.set(0.0, -0.09, 0.08);

  const leftArm = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.052, 0.42, 14), sleeveMat);
  leftArm.rotation.set(Math.PI / 2 + 0.2, 0, -0.55);
  leftArm.position.set(-0.22, -0.16, 0.04);

  const leftGlove = new THREE.Mesh(new THREE.SphereGeometry(0.05, 14, 12), gloveMat);
  leftGlove.scale.set(0.95, 0.9, 1.25);
  leftGlove.position.set(-0.04, -0.08, -0.19);

  gunPivot.add(rightArm, rightCuff, rightGlove, leftArm, leftGlove);
  vm.add(gunPivot);

  // ---- SLOT 2: REALISTIC MELEE KNIFE ----
  const meleePivot = new THREE.Group();
  meleePivot.position.set(0.28, -0.26, -0.44);
  meleePivot.visible = false;

  const meleeMesh = buildMeleeWeapon(fruit.juiceColor, fruit.meleeStyle || 'karambit');
  meleeMesh.position.set(0, 0.04, -0.04);
  meleeMesh.rotation.set(-0.42, -0.25, 0.25);
  meleeMesh.scale.setScalar(1.22);

  const mArm = rightArm.clone();
  mArm.position.set(0.05, -0.14, 0.22);
  const mCuff = rightCuff.clone();
  mCuff.position.set(0.02, -0.1, 0.08);
  const mGlove = rightGlove.clone();
  mGlove.position.set(0.0, -0.07, -0.02);

  meleePivot.add(meleeMesh, mArm, mCuff, mGlove);
  vm.add(meleePivot);

  // ---- LEFT POWER CASTING HAND ----
  const powerHandPivot = new THREE.Group();
  powerHandPivot.position.set(-0.34, -0.55, -0.42);
  powerHandPivot.visible = false;

  const pArm = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.052, 0.4, 14), sleeveMat);
  pArm.rotation.set(Math.PI / 2 + 0.15, 0, 0.2);
  pArm.position.set(-0.04, -0.06, 0.18);
  const pCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.054, 0.04, 14), cuffMat);
  pCuff.rotation.set(Math.PI / 2 + 0.15, 0, 0.2);
  pCuff.position.set(-0.01, -0.02, 0.04);
  const pGlove = new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 10), gloveMat);
  pGlove.position.set(0, 0, -0.02);
  const powerOrb = new THREE.Mesh(
    new THREE.SphereGeometry(0.065, 16, 12),
    new THREE.MeshStandardMaterial({
      color: fruit.juiceColor,
      emissive: fruit.juiceColor,
      emissiveIntensity: 1.4,
      roughness: 0.18
    })
  );
  powerOrb.position.set(0.02, 0.07, -0.09);
  powerHandPivot.add(pArm, pCuff, pGlove, powerOrb);
  vm.add(powerHandPivot);

  let leftPhone = null;
  if (fruit.id === 'apple') {
    leftPhone = buildIPhone();
    leftPhone.position.set(-0.34, -0.32, -0.44);
    leftPhone.rotation.set(-0.15, 0.3, -0.1);
    vm.add(leftPhone);
  }

  let bikeBars = null;
  if (fruit.id === 'avocado') {
    bikeBars = new THREE.Group();
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.72, 12), weaponMat(0x1f2937));
    bar.rotation.z = Math.PI / 2;
    const gripL = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.14, 12), smoothMat(0x6ec72d));
    gripL.rotation.z = Math.PI / 2;
    gripL.position.x = -0.32;
    const gripR = gripL.clone();
    gripR.position.x = 0.32;
    const frontSeed = new THREE.Mesh(new THREE.SphereGeometry(0.16, 18, 14), realisticFruitMat('avocado', 0x5c3317));
    frontSeed.position.set(0, -0.22, -0.22);
    bikeBars.add(bar, gripL, gripR, frontSeed);
    bikeBars.position.set(0, -0.26, -0.52);
    bikeBars.visible = false;
    vm.add(bikeBars);
  }

  vm.userData = {
    gunPivot,
    gun,
    meleePivot,
    meleeMesh,
    powerHandPivot,
    powerOrb,
    leftPhone,
    bikeBars,
    muzzleFlash: gun.userData.muzzleFlash
  };
  return vm;
}
