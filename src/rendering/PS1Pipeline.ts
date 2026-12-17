import * as THREE from 'three';
import type { ResolutionPreset } from '../core/types';
import { setPS1SnapScale } from './PS1Material';

const PRESET_HEIGHT: Record<ResolutionPreset, number> = {
  ultra: 200,
  classic: 288,
  dream: 420,
  hd: 1080,
};

const PRESET_SNAP: Record<ResolutionPreset, [number, number]> = {
  ultra: [176, 118],
  classic: [248, 166],
  dream: [380, 250],
  hd: [0, 0], // Smooth jitter-free geometry in HD Dream mode
};

const POST_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/**
 * Pass 1 of separable filmic halation bloom: bright-extract + 9-tap horizontal Gaussian blur.
 */
const BLOOM_EXTRACT_H_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D tDiffuse;
uniform vec2 uTexelSize;
varying vec2 vUv;

vec3 extractBright(vec2 uv) {
  vec3 c = texture2D(tDiffuse, clamp(uv, 0.001, 0.999)).rgb;
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  float mask = smoothstep(0.22, 0.88, lum);
  // Subtle extra lift for warm amber/fire/lantern tones so lights breathe into fog
  float warmth = max(0.0, c.r - c.b * 0.65);
  return c * (mask + warmth * 0.25);
}

void main() {
  vec2 stepX = vec2(uTexelSize.x * 1.85, 0.0);
  vec3 acc = extractBright(vUv) * 0.227027;
  acc += extractBright(vUv + stepX * 1.0) * 0.1945946;
  acc += extractBright(vUv - stepX * 1.0) * 0.1945946;
  acc += extractBright(vUv + stepX * 2.0) * 0.1216216;
  acc += extractBright(vUv - stepX * 2.0) * 0.1216216;
  acc += extractBright(vUv + stepX * 3.0) * 0.054054;
  acc += extractBright(vUv - stepX * 3.0) * 0.054054;
  acc += extractBright(vUv + stepX * 4.0) * 0.016216;
  acc += extractBright(vUv - stepX * 4.0) * 0.016216;
  gl_FragColor = vec4(acc, 1.0);
}
`;

/**
 * Pass 2 of separable filmic halation bloom: 9-tap vertical Gaussian blur.
 */
const BLOOM_V_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D tBloom;
uniform vec2 uTexelSize;
varying vec2 vUv;

void main() {
  vec2 stepY = vec2(0.0, uTexelSize.y * 1.85);
  vec3 acc = texture2D(tBloom, vUv).rgb * 0.227027;
  acc += texture2D(tBloom, clamp(vUv + stepY * 1.0, 0.001, 0.999)).rgb * 0.1945946;
  acc += texture2D(tBloom, clamp(vUv - stepY * 1.0, 0.001, 0.999)).rgb * 0.1945946;
  acc += texture2D(tBloom, clamp(vUv + stepY * 2.0, 0.001, 0.999)).rgb * 0.1216216;
  acc += texture2D(tBloom, clamp(vUv - stepY * 2.0, 0.001, 0.999)).rgb * 0.1216216;
  acc += texture2D(tBloom, clamp(vUv + stepY * 3.0, 0.001, 0.999)).rgb * 0.054054;
  acc += texture2D(tBloom, clamp(vUv - stepY * 3.0, 0.001, 0.999)).rgb * 0.054054;
  acc += texture2D(tBloom, clamp(vUv + stepY * 4.0, 0.001, 0.999)).rgb * 0.016216;
  acc += texture2D(tBloom, clamp(vUv - stepY * 4.0, 0.001, 0.999)).rgb * 0.016216;
  gl_FragColor = vec4(acc, 1.0);
}
`;

/**
 * Final composite pass:
 * - Subtle chromatic aberration (scaled gently in HD Dream, stronger on relic glitch)
 * - Lush two-pass warm filmic halation / bloom bleed
 * - Filmic ACES-inspired tone-mapping + linear-to-sRGB encoding
 * - Dreamcore twilight color grading (deep cool shadows, warm amber highlights)
 * - Preset-tuned Bayer dithering, color quantization, scanlines, organic film grain & vignette
 */
const POST_FRAGMENT = /* glsl */ `
precision highp float;

uniform sampler2D tDiffuse;
uniform sampler2D tBloom;
uniform vec2 uResolution;
uniform float uTime;
uniform float uGlitch;
uniform float uDitherStrength;
uniform float uGrainStrength;
uniform float uColorLevels;
uniform float uScanlineStrength;
uniform float uCaScale;

varying vec2 vUv;

float bayer4x4(vec2 p) {
  vec2 c = mod(floor(p), 4.0);
  int x = int(c.x);
  int y = int(c.y);
  int idx = y * 4 + x;
  if (idx == 0) return 0.0 / 16.0;
  if (idx == 1) return 8.0 / 16.0;
  if (idx == 2) return 2.0 / 16.0;
  if (idx == 3) return 10.0 / 16.0;
  if (idx == 4) return 12.0 / 16.0;
  if (idx == 5) return 4.0 / 16.0;
  if (idx == 6) return 14.0 / 16.0;
  if (idx == 7) return 6.0 / 16.0;
  if (idx == 8) return 3.0 / 16.0;
  if (idx == 9) return 11.0 / 16.0;
  if (idx == 10) return 1.0 / 16.0;
  if (idx == 11) return 9.0 / 16.0;
  if (idx == 12) return 15.0 / 16.0;
  if (idx == 13) return 7.0 / 16.0;
  if (idx == 14) return 13.0 / 16.0;
  return 5.0 / 16.0;
}

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec2 uv = vUv;

  // Subtle VHS tracking wobble during Memory Relic discovery
  if (uGlitch > 0.005) {
    float wave = sin(uv.y * 55.0 + uTime * 22.0) * 0.0038 * uGlitch;
    float band = smoothstep(0.82, 1.0, sin(uv.y * 12.0 - uTime * 7.5));
    uv.x += wave + band * 0.012 * uGlitch;
  }

  vec2 centered = uv - 0.5;
  float edgeDist = dot(centered, centered);

  // Subtle VHS/lens chromatic aberration (cleaner in HD Dream, kicks up on relic pulse)
  float caAmount = (0.0009 + edgeDist * 0.0038) * uCaScale + uGlitch * 0.0095;
  vec2 caDir = centered * caAmount * 2.1;
  float r = texture2D(tDiffuse, clamp(uv + caDir, 0.001, 0.999)).r;
  float g = texture2D(tDiffuse, clamp(uv, 0.001, 0.999)).g;
  float b = texture2D(tDiffuse, clamp(uv - caDir, 0.001, 0.999)).b;
  vec3 color = vec3(r, g, b);

  // Lush two-pass separable warm halation / bloom glow around lanterns, windows, fire & sun
  vec3 bloom = texture2D(tBloom, uv).rgb;
  color += bloom * vec3(1.18, 0.95, 0.78) * 0.78;

  // Filmic tone-mapping + linear-to-sRGB conversion
  color = (color * (2.25 * color + 0.08)) / (color * (2.15 * color + 0.62) + 0.06);
  color = pow(max(color, vec3(0.0)), vec3(1.0 / 2.2));

  // Faded memory dreamcore grading (subtle cool indigo shadow lift, warm nostalgic highlights)
  color = mix(color, color * vec3(0.95, 0.98, 1.05) + vec3(0.006, 0.009, 0.015), 0.36);

  // Ordered 4x4 Bayer dithering + preset-aware color depth quantization
  vec2 pixelCoord = uv * uResolution;
  float dither = (bayer4x4(pixelCoord) - 0.5) * uDitherStrength;
  if (uColorLevels < 120.0) {
    color = floor((color + dither) * uColorLevels + 0.5) / uColorLevels;
  } else {
    // Micro-dither eliminates 8-bit display banding in dark skies & halos in HD Dream
    color += (bayer4x4(pixelCoord) - 0.5) * (1.8 / 255.0);
  }

  // Subtle VHS horizontal scanlines & animated organic 35mm/tape grain
  if (uScanlineStrength > 0.01) {
    float scan = sin(pixelCoord.y * 3.14159) * 0.5 + 0.5;
    color *= mix(1.0, 0.95 + 0.05 * scan, uScanlineStrength);
  }

  float grain = (hash(floor(pixelCoord) + fract(uTime * 17.3) * 100.0) - 0.5) * uGrainStrength;
  color += grain * (1.0 + uGlitch * 2.2);

  // Soft nostalgic vignette
  float vig = smoothstep(0.92, 0.22, length(centered * vec2(1.12, 1.0)));
  color *= mix(0.62, 1.0, vig);

  gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`;

/**
 * Multi-pass offscreen render pipeline supporting retro PS1/VHS presets AND crisp HD Dream mode,
 * complete with separable two-pass warm filmic halation bloom.
 */
export class PS1Pipeline {
  private readonly renderer: THREE.WebGLRenderer;
  private renderTarget: THREE.WebGLRenderTarget;
  private bloomTargetA: THREE.WebGLRenderTarget;
  private bloomTargetB: THREE.WebGLRenderTarget;

  private readonly postCamera: THREE.OrthographicCamera;
  private readonly quadGeo: THREE.PlaneGeometry;

  private readonly bloomHScene: THREE.Scene;
  private readonly bloomHMaterial: THREE.ShaderMaterial;
  private readonly bloomVScene: THREE.Scene;
  private readonly bloomVMaterial: THREE.ShaderMaterial;
  private readonly postScene: THREE.Scene;
  private readonly postMaterial: THREE.ShaderMaterial;

  private preset: ResolutionPreset = 'classic';
  private glitchEnergy = 0;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    this.renderTarget = this.createSceneTarget(480, 270, false);
    this.bloomTargetA = this.createBloomTarget(160, 90);
    this.bloomTargetB = this.createBloomTarget(160, 90);

    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadGeo = new THREE.PlaneGeometry(2, 2);

    this.bloomHMaterial = new THREE.ShaderMaterial({
      vertexShader: POST_VERTEX,
      fragmentShader: BLOOM_EXTRACT_H_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: this.renderTarget.texture },
        uTexelSize: { value: new THREE.Vector2(1 / 160, 1 / 90) },
      },
    });
    this.bloomHScene = new THREE.Scene();
    this.bloomHScene.add(new THREE.Mesh(this.quadGeo, this.bloomHMaterial));

    this.bloomVMaterial = new THREE.ShaderMaterial({
      vertexShader: POST_VERTEX,
      fragmentShader: BLOOM_V_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tBloom: { value: this.bloomTargetA.texture },
        uTexelSize: { value: new THREE.Vector2(1 / 160, 1 / 90) },
      },
    });
    this.bloomVScene = new THREE.Scene();
    this.bloomVScene.add(new THREE.Mesh(this.quadGeo, this.bloomVMaterial));

    this.postMaterial = new THREE.ShaderMaterial({
      vertexShader: POST_VERTEX,
      fragmentShader: POST_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: this.renderTarget.texture },
        tBloom: { value: this.bloomTargetB.texture },
        uResolution: { value: new THREE.Vector2(480, 270) },
        uTime: { value: 0 },
        uGlitch: { value: 0 },
        uDitherStrength: { value: 0.026 },
        uGrainStrength: { value: 0.032 },
        uColorLevels: { value: 36.0 },
        uScanlineStrength: { value: 0.34 },
        uCaScale: { value: 1.0 },
      },
    });
    this.postScene = new THREE.Scene();
    this.postScene.add(new THREE.Mesh(this.quadGeo, this.postMaterial));

    this.resize(window.innerWidth, window.innerHeight);
  }

  public setResolutionPreset(preset: ResolutionPreset): void {
    this.preset = preset;
    const [sx, sy] = PRESET_SNAP[preset];
    setPS1SnapScale(sx, sy);

    if (preset === 'hd') {
      this.postMaterial.uniforms.uColorLevels.value = 255.0;
      this.postMaterial.uniforms.uDitherStrength.value = 0.008;
      this.postMaterial.uniforms.uGrainStrength.value = 0.018;
      this.postMaterial.uniforms.uScanlineStrength.value = 0.0;
      this.postMaterial.uniforms.uCaScale.value = 0.35;
    } else if (preset === 'dream') {
      this.postMaterial.uniforms.uColorLevels.value = 54.0;
      this.postMaterial.uniforms.uDitherStrength.value = 0.018;
      this.postMaterial.uniforms.uGrainStrength.value = 0.026;
      this.postMaterial.uniforms.uScanlineStrength.value = 0.22;
      this.postMaterial.uniforms.uCaScale.value = 0.8;
    } else {
      this.postMaterial.uniforms.uColorLevels.value = preset === 'ultra' ? 28.0 : 36.0;
      this.postMaterial.uniforms.uDitherStrength.value = preset === 'ultra' ? 0.032 : 0.026;
      this.postMaterial.uniforms.uGrainStrength.value = 0.034;
      this.postMaterial.uniforms.uScanlineStrength.value = 0.34;
      this.postMaterial.uniforms.uCaScale.value = 1.0;
    }

    this.resize(window.innerWidth, window.innerHeight);
  }

  public pulseMemoryGlitch(strength = 1.0): void {
    this.glitchEnergy = Math.max(this.glitchEnergy, strength);
  }

  public resize(viewportWidth: number, viewportHeight: number): void {
    const safeW = Math.max(1, viewportWidth);
    const safeH = Math.max(1, viewportHeight);
    const isHd = this.preset === 'hd';
    const dpr = isHd ? Math.min(window.devicePixelRatio || 1, 1.5) : 1;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(safeW, safeH, false);

    const aspect = safeW / safeH;
    const targetH = isHd
      ? Math.min(PRESET_HEIGHT.hd, Math.max(540, Math.round(safeH * dpr)))
      : PRESET_HEIGHT[this.preset];
    const targetW = Math.max(160, Math.round(targetH * aspect));

    // Quarter-res bloom buffer gives lush wide halation halos at tiny GPU cost
    const bloomH = Math.max(72, Math.min(240, Math.round(targetH * 0.35)));
    const bloomW = Math.max(96, Math.round(bloomH * aspect));

    this.renderTarget.dispose();
    this.bloomTargetA.dispose();
    this.bloomTargetB.dispose();

    this.renderTarget = this.createSceneTarget(targetW, targetH, isHd);
    this.bloomTargetA = this.createBloomTarget(bloomW, bloomH);
    this.bloomTargetB = this.createBloomTarget(bloomW, bloomH);

    this.bloomHMaterial.uniforms.tDiffuse.value = this.renderTarget.texture;
    this.bloomHMaterial.uniforms.uTexelSize.value.set(1 / bloomW, 1 / bloomH);

    this.bloomVMaterial.uniforms.tBloom.value = this.bloomTargetA.texture;
    this.bloomVMaterial.uniforms.uTexelSize.value.set(1 / bloomW, 1 / bloomH);

    this.postMaterial.uniforms.tDiffuse.value = this.renderTarget.texture;
    this.postMaterial.uniforms.tBloom.value = this.bloomTargetB.texture;
    this.postMaterial.uniforms.uResolution.value.set(targetW, targetH);
  }

  public render(scene: THREE.Scene, camera: THREE.Camera, dt: number, elapsed: number): void {
    this.glitchEnergy = Math.max(0, this.glitchEnergy - dt * 0.55);
    this.postMaterial.uniforms.uTime.value = elapsed;
    this.postMaterial.uniforms.uGlitch.value = this.glitchEnergy;

    // Pass 1: render 3D scene into offscreen buffer (PS1 low-res OR HD Dream high-res)
    this.renderer.setRenderTarget(this.renderTarget);
    this.renderer.clear();
    this.renderer.render(scene, camera);

    // Pass 2: bright extract + horizontal Gaussian halation blur
    this.renderer.setRenderTarget(this.bloomTargetA);
    this.renderer.render(this.bloomHScene, this.postCamera);

    // Pass 3: vertical Gaussian halation blur
    this.renderer.setRenderTarget(this.bloomTargetB);
    this.renderer.render(this.bloomVScene, this.postCamera);

    // Pass 4: final composite with warm halation, filmic grading, dithering & VHS grain
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCamera);
  }

  public dispose(): void {
    this.renderTarget.dispose();
    this.bloomTargetA.dispose();
    this.bloomTargetB.dispose();
    this.quadGeo.dispose();
    this.bloomHMaterial.dispose();
    this.bloomVMaterial.dispose();
    this.postMaterial.dispose();
  }

  private createSceneTarget(width: number, height: number, smooth: boolean): THREE.WebGLRenderTarget {
    const filter = smooth ? THREE.LinearFilter : THREE.NearestFilter;
    const isWebGL2 = this.renderer.capabilities.isWebGL2;
    return new THREE.WebGLRenderTarget(width, height, {
      minFilter: filter,
      magFilter: filter,
      format: THREE.RGBAFormat,
      type: isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
    });
  }

  private createBloomTarget(width: number, height: number): THREE.WebGLRenderTarget {
    const isWebGL2 = this.renderer.capabilities.isWebGL2;
    return new THREE.WebGLRenderTarget(width, height, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: false,
      stencilBuffer: false,
    });
  }
}
