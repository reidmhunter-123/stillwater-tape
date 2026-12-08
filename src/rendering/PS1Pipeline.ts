import * as THREE from 'three';
import type { ResolutionPreset } from '../core/types';
import { setPS1SnapScale } from './PS1Material';

const PRESET_HEIGHT: Record<ResolutionPreset, number> = {
  ultra: 200,
  classic: 288,
  dream: 400,
};

const PRESET_SNAP: Record<ResolutionPreset, [number, number]> = {
  ultra: [176, 118],
  classic: [248, 166],
  dream: [360, 240],
};

const POST_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/**
 * Retro PS1 + Faded VHS Memory post-processing pass:
 * - Warm halation/bloom bleed around cabin window, dock lantern & bobber
 * - Subtle chromatic aberration (pulses gently during Memory Relic glitches)
 * - 4x4 ordered Bayer dithering & subtle color quantization
 * - Animated faint VHS film grain, soft scanline texture, dreamcore shadow lift & vignette
 */
const POST_FRAGMENT = /* glsl */ `
precision highp float;

uniform sampler2D tDiffuse;
uniform vec2 uResolution;
uniform float uTime;
uniform float uGlitch;
uniform float uDitherStrength;
uniform float uGrainStrength;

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

  vec2 texel = 1.0 / max(uResolution, vec2(1.0));
  vec2 centered = uv - 0.5;
  float edgeDist = dot(centered, centered);

  // Subtle VHS chromatic aberration (stronger toward screen edges & on relic pulse)
  float caAmount = (0.0011 + edgeDist * 0.0042 + uGlitch * 0.0095);
  vec2 caDir = centered * caAmount * 2.2;
  float r = texture2D(tDiffuse, clamp(uv + caDir, 0.001, 0.999)).r;
  float g = texture2D(tDiffuse, clamp(uv, 0.001, 0.999)).g;
  float b = texture2D(tDiffuse, clamp(uv - caDir, 0.001, 0.999)).b;
  vec3 color = vec3(r, g, b);

  // Warm soft halation/bloom sampled in linear space around cabin window, dock lantern & bobber
  vec3 bloom = vec3(0.0);
  float radius = 2.6;
  vec2 offsets[8];
  offsets[0] = vec2(1.0, 0.0);
  offsets[1] = vec2(-1.0, 0.0);
  offsets[2] = vec2(0.0, 1.0);
  offsets[3] = vec2(0.0, -1.0);
  offsets[4] = vec2(0.7, 0.7);
  offsets[5] = vec2(-0.7, 0.7);
  offsets[6] = vec2(0.7, -0.7);
  offsets[7] = vec2(-0.7, -0.7);

  for (int i = 0; i < 8; i++) {
    vec3 s = texture2D(tDiffuse, clamp(uv + offsets[i] * texel * radius, 0.001, 0.999)).rgb;
    float lum = dot(s, vec3(0.299, 0.587, 0.114));
    bloom += s * smoothstep(0.22, 0.85, lum);
  }
  bloom /= 8.0;
  color += bloom * vec3(1.18, 0.96, 0.76) * 0.55;

  // Soft filmic tone-map + linear-to-sRGB conversion (offscreen WebGLRenderTarget stores linear light)
  color = color / (color + vec3(0.78));
  color = pow(max(color, vec3(0.0)), vec3(1.0 / 2.2));

  // Faded memory dreamcore grading (subtle cool indigo shadow lift, warm nostalgic highlights)
  color = mix(color, color * vec3(0.95, 0.98, 1.05) + vec3(0.008, 0.011, 0.018), 0.38);

  // Ordered 4x4 Bayer dithering + subtle PS1 color depth quantization (36 levels)
  vec2 pixelCoord = uv * uResolution;
  float dither = (bayer4x4(pixelCoord) - 0.5) * uDitherStrength;
  float levels = 36.0;
  color = floor((color + dither) * levels + 0.5) / levels;

  // Subtle VHS horizontal scanlines & animated organic tape grain
  float scan = sin(pixelCoord.y * 3.14159) * 0.5 + 0.5;
  color *= mix(1.0, 0.95 + 0.05 * scan, 0.36);

  float grain = (hash(floor(pixelCoord) + fract(uTime * 17.3) * 100.0) - 0.5) * uGrainStrength;
  color += grain * (1.0 + uGlitch * 2.2);

  // Soft nostalgic vignette
  float vig = smoothstep(0.88, 0.2, length(centered * vec2(1.15, 1.0)));
  color *= mix(0.58, 1.0, vig);

  gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`;

/**
 * Low-resolution offscreen render target + PS1/VHS faded-memory post-processing pipeline.
 */
export class PS1Pipeline {
  private readonly renderer: THREE.WebGLRenderer;
  private renderTarget: THREE.WebGLRenderTarget;
  private readonly postScene: THREE.Scene;
  private readonly postCamera: THREE.OrthographicCamera;
  private readonly postMaterial: THREE.ShaderMaterial;
  private preset: ResolutionPreset = 'classic';
  private glitchEnergy = 0;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    this.renderTarget = this.createTarget(480, 270);

    this.postScene = new THREE.Scene();
    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.postMaterial = new THREE.ShaderMaterial({
      vertexShader: POST_VERTEX,
      fragmentShader: POST_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: this.renderTarget.texture },
        uResolution: { value: new THREE.Vector2(480, 270) },
        uTime: { value: 0 },
        uGlitch: { value: 0 },
        uDitherStrength: { value: 0.026 },
        uGrainStrength: { value: 0.036 },
      },
    });

    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMaterial);
    this.postScene.add(quad);
    this.resize(window.innerWidth, window.innerHeight);
  }

  public setResolutionPreset(preset: ResolutionPreset): void {
    this.preset = preset;
    const [sx, sy] = PRESET_SNAP[preset];
    setPS1SnapScale(sx, sy);
    this.resize(window.innerWidth, window.innerHeight);
  }

  public pulseMemoryGlitch(strength = 1.0): void {
    this.glitchEnergy = Math.max(this.glitchEnergy, strength);
  }

  public resize(viewportWidth: number, viewportHeight: number): void {
    const safeW = Math.max(1, viewportWidth);
    const safeH = Math.max(1, viewportHeight);
    this.renderer.setSize(safeW, safeH, false);

    const aspect = safeW / safeH;
    const targetH = PRESET_HEIGHT[this.preset];
    const targetW = Math.max(160, Math.round(targetH * aspect));

    this.renderTarget.dispose();
    this.renderTarget = this.createTarget(targetW, targetH);
    this.postMaterial.uniforms.tDiffuse.value = this.renderTarget.texture;
    this.postMaterial.uniforms.uResolution.value.set(targetW, targetH);
  }

  public render(scene: THREE.Scene, camera: THREE.Camera, dt: number, elapsed: number): void {
    this.glitchEnergy = Math.max(0, this.glitchEnergy - dt * 0.55);
    this.postMaterial.uniforms.uTime.value = elapsed;
    this.postMaterial.uniforms.uGlitch.value = this.glitchEnergy;

    // Pass 1: render 3D scene into low-res retro buffer
    this.renderer.setRenderTarget(this.renderTarget);
    this.renderer.clear();
    this.renderer.render(scene, camera);

    // Pass 2: upscale with PS1 dithering, warm bloom & VHS faded-memory shader
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCamera);
  }

  public dispose(): void {
    this.renderTarget.dispose();
    this.postMaterial.dispose();
  }

  private createTarget(width: number, height: number): THREE.WebGLRenderTarget {
    return new THREE.WebGLRenderTarget(width, height, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
    });
  }
}
