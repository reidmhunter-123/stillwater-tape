import * as THREE from 'three';

let cachedGlowTex: THREE.CanvasTexture | null = null;
let cachedShadowTex: THREE.CanvasTexture | null = null;

function getGlowTexture(): THREE.CanvasTexture {
  if (cachedGlowTex) return cachedGlowTex;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.18, 'rgba(255, 242, 215, 0.62)');
  grad.addColorStop(0.45, 'rgba(255, 222, 175, 0.24)');
  grad.addColorStop(0.75, 'rgba(255, 205, 148, 0.06)');
  grad.addColorStop(1.0, 'rgba(255, 200, 140, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  cachedGlowTex = new THREE.CanvasTexture(canvas);
  cachedGlowTex.minFilter = THREE.LinearFilter;
  cachedGlowTex.magFilter = THREE.LinearFilter;
  return cachedGlowTex;
}

function getContactShadowTexture(): THREE.CanvasTexture {
  if (cachedShadowTex) return cachedShadowTex;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0.0, 'rgba(4, 6, 10, 0.68)');
  grad.addColorStop(0.5, 'rgba(4, 6, 10, 0.30)');
  grad.addColorStop(0.8, 'rgba(4, 6, 10, 0.08)');
  grad.addColorStop(1.0, 'rgba(4, 6, 10, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  cachedShadowTex = new THREE.CanvasTexture(canvas);
  cachedShadowTex.minFilter = THREE.LinearFilter;
  cachedShadowTex.magFilter = THREE.LinearFilter;
  return cachedShadowTex;
}

/**
 * Camera-facing soft additive mist glow sprite around lanterns, lamps & glowing windows.
 */
export function createLightHalo(colorHex: number, size: number, opacity = 0.52): THREE.Sprite {
  const mat = new THREE.SpriteMaterial({
    map: getGlowTexture(),
    color: colorHex,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(size, size, 1);
  return sprite;
}

const LIGHT_CONE_VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;
void main() {
  vUv = uv;
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  vViewPos = -mvPos.xyz;
  vNormalView = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mvPos;
}
`;

const LIGHT_CONE_FRAGMENT = /* glsl */ `
precision highp float;
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;
void main() {
  // Smooth vertical falloff from bright bulb top (vUv.y = 1) down to misty air (vUv.y = 0)
  float verticalFade = pow(clamp(vUv.y, 0.0, 1.0), 1.08) * smoothstep(1.0, 0.9, vUv.y);
  // Soft silhouette edge fade so cone never looks like a hard geometric polygon
  vec3 N = normalize(vNormalView);
  vec3 V = normalize(vViewPos);
  float edgeFade = pow(abs(dot(N, V)), 1.55);
  float alpha = verticalFade * edgeFade * uOpacity;
  gl_FragColor = vec4(uColor * alpha, alpha);
}
`;

/**
 * Soft additive volumetric fog light beam (streetlamps, cabin window spill, shelter bulbs).
 */
export function createVolumetricCone(
  colorHex: number,
  radiusTop: number,
  radiusBottom: number,
  height: number,
  opacity = 0.2
): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, 24, 1, true);
  const mat = new THREE.ShaderMaterial({
    vertexShader: LIGHT_CONE_VERTEX,
    fragmentShader: LIGHT_CONE_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
    },
  });
  return new THREE.Mesh(geo, mat);
}

/**
 * Grounded dark ambient-occlusion contact shadow decal underneath furniture, trees, boulders & props.
 */
export function createContactShadow(radiusX: number, radiusZ: number, opacity = 0.52): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(radiusX * 2, radiusZ * 2);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: getContactShadowTexture(),
    transparent: true,
    opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  return new THREE.Mesh(geo, mat);
}

/**
 * Soft additive ground light pool projected on snow, dock wood, or courtyard gravel beneath lamps.
 */
export function createGroundLightPool(colorHex: number, radiusX: number, radiusZ: number, opacity = 0.22): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(radiusX * 2, radiusZ * 2);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: getGlowTexture(),
    color: colorHex,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  return new THREE.Mesh(geo, mat);
}

/**
 * Silhouetted low-poly distant Pacific Northwest mountain ridge encircling the horizon.
 */
export function createDistantMountainRing(
  radius: number,
  maxHeight: number,
  colorHex: number,
  seed = 1
): THREE.Mesh {
  const segments = 64;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = (i / segments) * Math.PI * 2;
    const x = Math.cos(t) * radius;
    const z = Math.sin(t) * radius;
    const h =
      maxHeight *
      (0.32 +
        0.34 * (0.5 + 0.5 * Math.sin(t * 5.0 + seed * 1.7)) +
        0.22 * (0.5 + 0.5 * Math.sin(t * 11.0 + seed * 3.1)) +
        0.12 * (0.5 + 0.5 * Math.cos(t * 19.0 + seed * 0.9)));

    // Bottom vertex slightly below water/ground, top vertex forming jagged pine-ridge silhouette
    positions.push(x, -2.5, z);
    positions.push(x, h, z);
  }

  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b);
    indices.push(b, c, d);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new THREE.MeshLambertMaterial({
    color: colorHex,
    side: THREE.DoubleSide,
    flatShading: true,
  });
  return new THREE.Mesh(geo, mat);
}
