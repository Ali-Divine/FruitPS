import * as THREE from 'three';

function hash2(ix, iy) {
  const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function noise2(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

export function fbm2(x, y, octaves = 4) {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    val += amp * noise2(x * freq, y * freq);
    freq *= 2.02;
    amp *= 0.5;
  }
  return val;
}

function buildMapsFromHeightfield(
  size,
  heightFn,
  { repeat = [1, 1], normalStrength = 2.6, roughnessFn, aoFn, colorFn } = {}
) {
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      heights[y * size + x] = heightFn(x / size, y / size);
    }
  }

  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = size;
  normalCanvas.height = size;
  const nCtx = normalCanvas.getContext('2d');
  const nImg = nCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');
  const rImg = rCtx.createImageData(size, size);

  const aoCanvas = document.createElement('canvas');
  aoCanvas.width = size;
  aoCanvas.height = size;
  const aCtx = aoCanvas.getContext('2d');
  const aImg = aCtx.createImageData(size, size);

  let colorCanvas = null;
  let cCtx = null;
  let cImg = null;
  if (colorFn) {
    colorCanvas = document.createElement('canvas');
    colorCanvas.width = size;
    colorCanvas.height = size;
    cCtx = colorCanvas.getContext('2d');
    cImg = cCtx.createImageData(size, size);
  }

  const sampleH = (x, y) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heights[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const u = x / size;
      const v = y / size;
      const h = heights[y * size + x];

      const dx = (sampleH(x + 1, y) - sampleH(x - 1, y)) * normalStrength;
      const dy = (sampleH(x, y + 1) - sampleH(x, y - 1)) * normalStrength;
      const len = Math.hypot(-dx, -dy, 1);
      nImg.data[idx] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      nImg.data[idx + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
      nImg.data[idx + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      nImg.data[idx + 3] = 255;

      const rough = THREE.MathUtils.clamp(roughnessFn ? roughnessFn(u, v, h) : 0.5, 0.04, 1.0);
      const rByte = Math.round(rough * 255);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      const ao = THREE.MathUtils.clamp(aoFn ? aoFn(u, v, h) : 0.65 + h * 0.35, 0.1, 1.0);
      const aByte = Math.round(ao * 255);
      aImg.data[idx] = aByte;
      aImg.data[idx + 1] = aByte;
      aImg.data[idx + 2] = aByte;
      aImg.data[idx + 3] = 255;

      if (colorFn) {
        const [cr, cg, cb] = colorFn(u, v, h);
        cImg.data[idx] = Math.round(THREE.MathUtils.clamp(cr, 0, 255));
        cImg.data[idx + 1] = Math.round(THREE.MathUtils.clamp(cg, 0, 255));
        cImg.data[idx + 2] = Math.round(THREE.MathUtils.clamp(cb, 0, 255));
        cImg.data[idx + 3] = 255;
      }
    }
  }

  nCtx.putImageData(nImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  aCtx.putImageData(aImg, 0, 0);
  if (cCtx) cCtx.putImageData(cImg, 0, 0);

  const configureTex = (canvas, isSRGB = false) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
    tex.anisotropy = 4;
    tex.channel = 0;
    if (isSRGB) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    map: colorCanvas ? configureTex(colorCanvas, true) : null,
    normalMap: configureTex(normalCanvas, false),
    roughnessMap: configureTex(roughCanvas, false),
    aoMap: configureTex(aoCanvas, false)
  };
}

let cachedTileMaps = null;
export function getSupermarketTileMaps() {
  if (cachedTileMaps) return cachedTileMaps;
  cachedTileMaps = buildMapsFromHeightfield(
    512,
    (u, v) => {
      const gx = (u * 4) % 1;
      const gy = (v * 4) % 1;
      const grout = gx < 0.036 || gy < 0.036 || gx > 0.964 || gy > 0.964;
      const speck = fbm2(u * 44, v * 44, 4);
      const chip = fbm2(u * 96 + 2.1, v * 96 + 5.7, 2);
      return grout ? 0.14 : 0.72 + speck * 0.18 + chip * 0.08;
    },
    {
      repeat: [22, 24],
      normalStrength: 2.4,
      roughnessFn: (u, v) => {
        const gx = (u * 4) % 1;
        const gy = (v * 4) % 1;
        const grout = gx < 0.036 || gy < 0.036 || gx > 0.964 || gy > 0.964;
        if (grout) return 0.94;
        const scuff = fbm2(u * 18 + 7.1, v * 18 + 3.4, 3);
        return 0.11 + scuff * 0.24;
      },
      aoFn: (u, v) => {
        const gx = (u * 4) % 1;
        const gy = (v * 4) % 1;
        const nearGrout = Math.min(gx, 1 - gx, gy, 1 - gy);
        return THREE.MathUtils.clamp(0.42 + nearGrout * 7.2, 0.42, 1.0);
      },
      colorFn: (u, v) => {
        const gx = (u * 4) % 1;
        const gy = (v * 4) % 1;
        const grout = gx < 0.036 || gy < 0.036 || gx > 0.964 || gy > 0.964;
        if (grout) return [162, 174, 190];
        const grain = fbm2(u * 34, v * 34, 4);
        const chip = fbm2(u * 88 + 4.3, v * 88 + 1.9, 2);
        const terrazzoDark = chip > 0.76 ? -36 : chip < 0.22 ? 12 : 0;
        const base = 224 + grain * 24 + terrazzoDark;
        return [base, base + 4, base + 9];
      }
    }
  );
  return cachedTileMaps;
}

let cachedWoodMaps = null;
export function getWoodCrateMaps() {
  if (cachedWoodMaps) return cachedWoodMaps;
  cachedWoodMaps = buildMapsFromHeightfield(
    256,
    (u, v) => {
      const plankGap = ((v * 4) % 1) < 0.05 ? 0.1 : 0.72;
      const ring = Math.sin(v * 70 + fbm2(u * 8, v * 28, 3) * 6.5) * 0.12;
      const grain = fbm2(u * 8, v * 42, 4);
      return plankGap * (0.64 + grain * 0.26 + ring);
    },
    {
      repeat: [2, 2],
      normalStrength: 3.1,
      roughnessFn: (u, v, h) => 0.52 + (1 - h) * 0.36,
      aoFn: (u, v) => (((v * 4) % 1) < 0.06 ? 0.34 : 0.94),
      colorFn: (u, v, h) => {
        const seam = ((v * 4) % 1) < 0.05;
        if (seam) return [72, 42, 18];
        const fiber = Math.sin(v * 70 + fbm2(u * 8, v * 28, 3) * 6.5) * 0.5 + 0.5;
        const tone = 0.65 + fiber * 0.25 + h * 0.15;
        return [165 * tone, 104 * tone, 48 * tone];
      }
    }
  );
  return cachedWoodMaps;
}

let cachedButcherMaps = null;
export function getCuttingBoardMaps() {
  if (cachedButcherMaps) return cachedButcherMaps;
  cachedButcherMaps = buildMapsFromHeightfield(
    256,
    (u, v) => {
      const strip = ((u * 8) % 1) < 0.025 ? 0.45 : 0.78;
      const fineGrain = fbm2(u * 12, v * 48, 3);
      return strip * (0.75 + fineGrain * 0.25);
    },
    {
      repeat: [2, 6],
      normalStrength: 2.0,
      roughnessFn: (u, v, h) => 0.38 + (1 - h) * 0.28,
      aoFn: (u) => (((u * 8) % 1) < 0.03 ? 0.68 : 0.96),
      colorFn: (u, v) => {
        const stripId = Math.floor(u * 8);
        const stripTone = (stripId % 3 === 0 ? 1.0 : stripId % 3 === 1 ? 0.86 : 0.94);
        const grain = fbm2(u * 12, v * 48, 3);
        const f = stripTone * (0.82 + grain * 0.24);
        return [212 * f, 148 * f, 84 * f];
      }
    }
  );
  return cachedButcherMaps;
}

let cachedWallMaps = null;
export function getPaintedWallMaps() {
  if (cachedWallMaps) return cachedWallMaps;
  cachedWallMaps = buildMapsFromHeightfield(
    256,
    (u, v) => {
      const roller = fbm2(u * 54, v * 54, 4);
      const panel = ((u * 3) % 1) < 0.015 ? 0.32 : 0.75;
      return panel * (0.78 + roller * 0.22);
    },
    {
      repeat: [12, 3],
      normalStrength: 1.6,
      roughnessFn: (u, v, h) => 0.72 + (1 - h) * 0.2,
      aoFn: (u) => (((u * 3) % 1) < 0.02 ? 0.58 : 0.95),
      colorFn: (u, v) => {
        const stipple = fbm2(u * 48, v * 48, 3);
        const seam = ((u * 3) % 1) < 0.015 ? -18 : 0;
        const c = 234 + stipple * 14 + seam;
        return [c, c + 3, c + 7];
      }
    }
  );
  return cachedWallMaps;
}

let cachedConveyorMaps = null;
export function getConveyorBeltMaps() {
  if (cachedConveyorMaps) return cachedConveyorMaps;
  cachedConveyorMaps = buildMapsFromHeightfield(
    128,
    (u, v) => {
      const rib = ((v * 18) % 1) < 0.22 ? 0.32 : 0.76;
      const speck = fbm2(u * 32, v * 32, 2);
      return rib * (0.8 + speck * 0.2);
    },
    {
      repeat: [1, 5],
      normalStrength: 3.0,
      roughnessFn: () => 0.65,
      colorFn: (u, v) => {
        const rib = ((v * 18) % 1) < 0.22;
        return rib ? [22, 26, 33] : [36, 42, 52];
      }
    }
  );
  return cachedConveyorMaps;
}

let cachedPackageMaps = null;
export function getGroceryBoxMaps() {
  if (cachedPackageMaps) return cachedPackageMaps;
  cachedPackageMaps = buildMapsFromHeightfield(
    128,
    (u, v) => {
      const fold = u < 0.04 || u > 0.96 || v < 0.04 || v > 0.96 ? 0.35 : 0.78;
      return fold + fbm2(u * 20, v * 20, 2) * 0.14;
    },
    {
      repeat: [1, 1],
      normalStrength: 1.5,
      roughnessFn: (u, v) => (v > 0.32 && v < 0.58 ? 0.2 : 0.45),
      colorFn: (u, v) => {
        if (v > 0.34 && v < 0.56) return [248, 245, 232]; // White nutrition/brand label band
        if (v >= 0.56 && v < 0.62) return [250, 204, 21]; // Foil gold trim strip
        if (u > 0.15 && u < 0.85 && v > 0.72 && v < 0.82) return [242, 242, 242];
        const paper = fbm2(u * 24, v * 24, 2) * 26;
        return [215 + paper, 215 + paper, 215 + paper];
      }
    }
  );
  return cachedPackageMaps;
}

let cachedFruitMaps = null;
export function getFruitSkinMaps() {
  if (cachedFruitMaps) return cachedFruitMaps;
  cachedFruitMaps = buildMapsFromHeightfield(
    128,
    (u, v) => {
      const pores = fbm2(u * 28, v * 28, 3);
      return 0.55 + pores * 0.35;
    },
    {
      repeat: [2, 2],
      normalStrength: 1.9,
      roughnessFn: (u, v, h) => 0.2 + (1 - h) * 0.24,
      aoFn: (u, v, h) => 0.7 + h * 0.3
    }
  );
  return cachedFruitMaps;
}

// Detailed per-fruit realistic PBR texture kits (albedo + normal + roughness + AO)
const fruitKitCache = new Map();
export function getRealisticFruitTextures(style) {
  if (fruitKitCache.has(style)) return fruitKitCache.get(style);

  let kit;
  if (style === 'orange') {
    kit = buildMapsFromHeightfield(
      256,
      (u, v) => {
        const cells = Math.sin(u * 96) * Math.sin(v * 96) * 0.25 + fbm2(u * 48, v * 48, 3) * 0.65;
        return 0.45 + cells * 0.45;
      },
      {
        repeat: [2, 2],
        normalStrength: 3.8,
        roughnessFn: (u, v, h) => 0.2 + (1 - h) * 0.24,
        aoFn: (u, v, h) => 0.62 + h * 0.38,
        colorFn: (u, v, h) => [248, 122 + h * 28, 8 + h * 20]
      }
    );
  } else if (style === 'apple') {
    kit = buildMapsFromHeightfield(
      256,
      (u, v) => 0.6 + fbm2(u * 10, v * 28, 3) * 0.25,
      {
        repeat: [1, 1],
        normalStrength: 1.45,
        roughnessFn: (u, v, h) => 0.12 + (1 - h) * 0.13,
        aoFn: (u, v, h) => 0.78 + h * 0.22,
        colorFn: (u, v) => {
          const streak = fbm2(u * 22, v * 5, 4);
          const lenticel = fbm2(u * 68, v * 68, 2) > 0.74 ? 42 : 0;
          return [
            205 + streak * 46 + lenticel,
            24 + streak * 58 + lenticel,
            32 + streak * 26
          ];
        }
      }
    );
  } else if (style === 'banana') {
    kit = buildMapsFromHeightfield(
      256,
      (u, v) => 0.6 + fbm2(u * 38, v * 12, 3) * 0.25,
      {
        repeat: [1, 1],
        normalStrength: 1.6,
        roughnessFn: (u, v, h) => 0.34 + (1 - h) * 0.22,
        aoFn: (u, v, h) => 0.75 + h * 0.25,
        colorFn: (u, v) => {
          const freckle = fbm2(u * 48, v * 48, 2);
          if (freckle > 0.74) return [132, 90, 32];
          const rib = fbm2(u * 16, v * 7, 3);
          return [244 + rib * 11, 214 + rib * 18, 42 + rib * 24];
        }
      }
    );
  } else if (style === 'avocado') {
    kit = buildMapsFromHeightfield(
      256,
      (u, v) => fbm2(u * 46, v * 46, 4),
      {
        repeat: [2, 2],
        normalStrength: 4.8,
        roughnessFn: (u, v, h) => 0.52 + (1 - h) * 0.34,
        aoFn: (u, v, h) => 0.48 + h * 0.52,
        colorFn: (u, v, h) => [32 + h * 28, 60 + h * 36, 22 + h * 18]
      }
    );
  } else if (style === 'tomato') {
    kit = buildMapsFromHeightfield(
      256,
      (u, v) => 0.65 + fbm2(u * 16, v * 16, 3) * 0.2,
      {
        repeat: [1, 1],
        normalStrength: 1.2,
        roughnessFn: () => 0.13,
        aoFn: (u, v, h) => 0.8 + h * 0.2,
        colorFn: (u, v, h) => [222 + h * 28, 26 + h * 18, 24 + h * 16]
      }
    );
  } else if (style === 'pomegranate') {
    kit = buildMapsFromHeightfield(
      256,
      (u, v) => 0.55 + fbm2(u * 26, v * 26, 4) * 0.35,
      {
        repeat: [1, 1],
        normalStrength: 2.5,
        roughnessFn: (u, v, h) => 0.36 + (1 - h) * 0.28,
        aoFn: (u, v, h) => 0.72 + h * 0.28,
        colorFn: (u, v, h) => [176 + h * 46, 20 + h * 22, 56 + h * 26]
      }
    );
  } else if (style === 'grapes') {
    kit = buildMapsFromHeightfield(
      256,
      (u, v) => 0.65 + fbm2(u * 22, v * 22, 3) * 0.22,
      {
        repeat: [1, 1],
        normalStrength: 1.3,
        roughnessFn: (u, v) => 0.26 + fbm2(u * 12, v * 12, 2) * 0.36,
        aoFn: (u, v, h) => 0.75 + h * 0.25,
        colorFn: (u, v) => {
          const bloom = fbm2(u * 14, v * 14, 3);
          return [95 + bloom * 48, 42 + bloom * 30, 148 + bloom * 56];
        }
      }
    );
  } else {
    // Realistic fibrous golden-red Mango skin
    kit = buildMapsFromHeightfield(
      256,
      (u, v) => 0.62 + fbm2(u * 20, v * 28, 3) * 0.24,
      {
        repeat: [1, 1],
        normalStrength: 1.5,
        roughnessFn: (u, v, h) => 0.2 + (1 - h) * 0.16,
        aoFn: (u, v, h) => 0.76 + h * 0.24,
        colorFn: (u, v) => {
          const blush = THREE.MathUtils.clamp((1 - v) * 1.15 + (fbm2(u * 12, v * 12, 3) - 0.5) * 0.3, 0, 1);
          const r = 242 - blush * 20;
          const g = 178 - blush * 110;
          const b = 28 + blush * 45;
          return [r, g, b];
        }
      }
    );
  }

  fruitKitCache.set(style, kit);
  return kit;
}

let cachedFabricMaps = null;
export function getFabricMaps() {
  if (cachedFabricMaps) return cachedFabricMaps;
  cachedFabricMaps = buildMapsFromHeightfield(
    128,
    (u, v) => {
      // Tactical ripstop / Kevlar weave
      const weave = (Math.sin(u * 96) * 0.5 + 0.5) * (Math.cos(v * 96) * 0.5 + 0.5);
      const fold = fbm2(u * 8, v * 8, 3);
      return 0.4 + weave * 0.35 + fold * 0.25;
    },
    {
      repeat: [3, 3],
      normalStrength: 2.5,
      roughnessFn: (u, v, h) => 0.68 + (1 - h) * 0.25,
      aoFn: (u, v, h) => 0.65 + h * 0.35
    }
  );
  return cachedFabricMaps;
}

let cachedWeaponMaps = null;
export function getWeaponMetalMaps() {
  if (cachedWeaponMaps) return cachedWeaponMaps;
  cachedWeaponMaps = buildMapsFromHeightfield(
    128,
    (u, v) => {
      const brush = fbm2(u * 52, v * 7, 3);
      const seam = ((u * 2) % 1) < 0.04 ? 0.2 : 0.8;
      return seam * (0.7 + brush * 0.3);
    },
    {
      repeat: [1, 1],
      normalStrength: 2.3,
      roughnessFn: (u, v) => 0.18 + fbm2(u * 32, v * 8, 2) * 0.22,
      aoFn: (u) => (((u * 2) % 1) < 0.05 ? 0.42 : 0.96)
    }
  );
  return cachedWeaponMaps;
}

/**
 * Injects Subsurface Scattering (SSS) + Fresnel Rim Light into any MeshStandardMaterial / MeshPhysicalMaterial.
 */
export function applyFruitSurfaceShader(
  material,
  { rimColor = 0xffffff, rimStrength = 0.42, sssColor = 0xffaa66, sssStrength = 0.5 } = {}
) {
  const uniforms = {
    uRimColor: { value: new THREE.Color(rimColor) },
    uRimStrength: { value: rimStrength },
    uSssColor: { value: new THREE.Color(sssColor) },
    uSssStrength: { value: sssStrength }
  };

  material.userData.shaderUniforms = uniforms;
  material.customProgramCacheKey = () => 'fruitps-sss-fresnel-v2';

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = uniforms.uRimColor;
    shader.uniforms.uRimStrength = uniforms.uRimStrength;
    shader.uniforms.uSssColor = uniforms.uSssColor;
    shader.uniforms.uSssStrength = uniforms.uSssStrength;

    shader.fragmentShader = shader.fragmentShader.replace(
      'void main() {',
      `
      uniform vec3 uRimColor;
      uniform float uRimStrength;
      uniform vec3 uSssColor;
      uniform float uSssStrength;
      void main() {
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <aomap_fragment>',
      `
      #include <aomap_fragment>

      // Subsurface Scattering (NaN-safe wrapped diffuse + backlit translucency)
      vec3 sssLightDir = normalize(vec3(0.45, 0.85, 0.35));
      float backDot = clamp(dot(geometryViewDir, -sssLightDir) + 0.38, 0.001, 1.0);
      float backScatter = pow(backDot, 2.2);
      float wrapDiffuse = clamp((dot(geometryNormal, sssLightDir) + 0.55) / 1.55, 0.0, 1.0);
      vec3 sssContrib = uSssColor * material.diffuseColor.rgb * (backScatter * 0.42 + wrapDiffuse * 0.22) * uSssStrength;
      reflectedLight.directDiffuse += clamp(sssContrib, vec3(0.0), vec3(0.85));

      // Fresnel Rim Light (NaN-safe pow base > 0)
      float ndotv = clamp(dot(geometryNormal, geometryViewDir), 0.0, 0.999);
      float fresnelTerm = pow(max(0.001, 1.0 - ndotv), 2.8);
      reflectedLight.indirectSpecular += clamp(uRimColor * fresnelTerm * uRimStrength, vec3(0.0), vec3(0.85));
      `
    );
  };

  return material;
}

/**
 * Creates an animated procedural GLSL Water Caustics plane (bounded & division-free).
 */
export function createWaterCausticsPlane(width, depth, colorHex = 0x7dd3fc) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) }
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec2 vUv;

      void main() {
        vec2 uv1 = vUv * 11.0 + vec2(uTime * 0.42, -uTime * 0.31);
        vec2 uv2 = vUv * 14.0 + vec2(-uTime * 0.35, uTime * 0.48);

        float w1 = abs(sin(uv1.x + sin(uv1.y * 1.25 + uTime)) + cos(uv1.y + cos(uv1.x * 1.15 - uTime)));
        float w2 = abs(sin(uv2.x * 1.1 - cos(uv2.y + uTime * 0.8)) + cos(uv2.y * 1.2 + sin(uv2.x - uTime * 0.7)));

        float r1 = 1.0 - clamp(w1 * 0.5, 0.0, 1.0);
        float r2 = 1.0 - clamp(w2 * 0.5, 0.0, 1.0);
        float caust = pow(max(0.001, r1 * r2), 2.4);

        float edge = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x)
                   * smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.78, vUv.y);
        float intensity = clamp(caust * edge * 0.42, 0.0, 0.42);
        gl_FragColor = vec4(uColor * intensity, intensity);
      }
    `
  });

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), material);
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

/**
 * Custom Fresnel-weighted transparent planar reflection shader for Three.js Reflector.
 */
export const FresnelFloorReflectorShader = {
  name: 'FresnelFloorReflectorShader',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    uOpacity: { value: 0.26 }
  },
  vertexShader: `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vWorldPos;
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vec4 worldPos = modelMatrix * vec4(position, 1.0);
      vWorldPos = worldPos.xyz;
      gl_Position = projectionMatrix * viewMatrix * worldPos;
    }
  `,
  fragmentShader: `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform float uOpacity;
    varying vec4 vUv;
    varying vec3 vWorldPos;

    void main() {
      if (vUv.w <= 0.001) discard;
      vec4 refl = texture2DProj(tDiffuse, vUv);
      vec3 reflRgb = clamp(refl.rgb, vec3(0.0), vec3(1.5));
      vec3 viewVec = cameraPosition - vWorldPos;
      float viewLen = max(0.001, length(viewVec));
      vec3 viewDir = viewVec / viewLen;
      float fresnel = pow(max(0.001, 1.0 - clamp(abs(viewDir.y), 0.0, 0.999)), 2.2);
      float alpha = clamp(uOpacity * (0.4 + fresnel * 0.9), 0.06, 0.45);
      gl_FragColor = vec4(reflRgb * color, alpha);
    }
  `
};
