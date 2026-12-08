import * as THREE from 'three';

/**
 * Shared uniform controlling subtle PS1 clip-space vertex snapping across all scene materials.
 * Tuned gently so geometry breathes like retro 32-bit hardware without feeling nauseating.
 */
export const ps1SnapUniform = {
  value: new THREE.Vector2(240, 160),
};

export function setPS1SnapScale(x: number, y: number): void {
  ps1SnapUniform.value.set(x, y);
}

/**
 * Injects subtle PS1 vertex quantization into any standard Three.js material
 * while preserving full Three.js lighting and exponential distance fog.
 */
export function applyPS1VertexSnap<T extends THREE.Material>(material: T): T {
  const prevCompile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prevCompile?.(shader, renderer);
    shader.uniforms.uPs1Snap = ps1SnapUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec2 uPs1Snap;`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
if (uPs1Snap.x > 0.0 && gl_Position.w > 0.05) {
  vec4 snapped = gl_Position;
  snapped.xyz = gl_Position.xyz / gl_Position.w;
  snapped.xy = floor(uPs1Snap * snapped.xy + 0.5) / uPs1Snap;
  snapped.xyz *= gl_Position.w;
  gl_Position = snapped;
}`
      );
  };
  material.customProgramCacheKey = () => 'ps1-vertex-snap-v1';
  return material;
}
