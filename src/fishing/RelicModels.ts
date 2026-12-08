import * as THREE from 'three';
import type { FishDefinition, RelicId } from '../core/types';
import { applyPS1VertexSnap } from '../rendering/PS1Material';
import type { TextureBundle } from '../rendering/ProceduralTextures';

/**
 * Builds stylized low-poly PS1 3D meshes for caught lake fish and Memory Relics.
 */
export function buildFishMesh(fish: FishDefinition): THREE.Group {
  const group = new THREE.Group();

  const bodyMat = applyPS1VertexSnap(
    new THREE.MeshLambertMaterial({ color: fish.bodyColor, flatShading: true })
  );
  const bellyMat = applyPS1VertexSnap(
    new THREE.MeshLambertMaterial({ color: fish.bellyColor, flatShading: true })
  );
  const finMat = applyPS1VertexSnap(
    new THREE.MeshLambertMaterial({ color: fish.finColor, side: THREE.DoubleSide })
  );

  // Tapered diamond low-poly fish body
  const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 1), bodyMat);
  body.scale.set(0.45, 0.72, 1.95 * fish.lengthScale);
  group.add(body);

  const belly = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), bellyMat);
  belly.scale.set(0.38, 0.45, 1.5 * fish.lengthScale);
  belly.position.y = -0.032;
  group.add(belly);

  // Tail fin (animated gently while inspecting)
  const tailGeo = new THREE.ConeGeometry(0.08, 0.14, 3);
  tailGeo.rotateX(Math.PI / 2);
  const tail = new THREE.Mesh(tailGeo, finMat);
  tail.name = 'tail';
  tail.scale.set(0.25, 1.25, 1.0);
  tail.position.z = -0.23 * fish.lengthScale;
  group.add(tail);

  // Dorsal fin
  const dorsal = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.11, 3), finMat);
  dorsal.scale.set(0.25, 1.0, 1.6);
  dorsal.position.set(0, 0.085, -0.02);
  dorsal.rotation.x = -0.45;
  group.add(dorsal);

  // Pale wet fish eyes
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xd6d9c8 });
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x0b0e12 });
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.024, 0.024), eyeMat);
    eye.position.set(side * 0.042, 0.022, 0.12 * fish.lengthScale);
    group.add(eye);
    const pupil = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.011, 0.011), pupilMat);
    pupil.position.set(side * 0.044, 0.022, 0.125 * fish.lengthScale);
    group.add(pupil);
  }

  return group;
}

export function buildRelicMesh(id: RelicId, textures: TextureBundle): THREE.Group {
  const group = new THREE.Group();

  switch (id) {
    case 'polaroid': {
      const frontMat = applyPS1VertexSnap(
        new THREE.MeshLambertMaterial({ map: textures.polaroid })
      );
      const backMat = applyPS1VertexSnap(
        new THREE.MeshLambertMaterial({ color: 0x3b3832 })
      );
      const edgeMat = applyPS1VertexSnap(
        new THREE.MeshLambertMaterial({ color: 0xbeb6a2 })
      );
      const card = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 0.008), [
        edgeMat,
        edgeMat,
        edgeMat,
        edgeMat,
        frontMat,
        backMat,
      ]);
      group.add(card);
      break;
    }

    case 'cassette': {
      const labelMat = applyPS1VertexSnap(
        new THREE.MeshLambertMaterial({ map: textures.cassetteLabel })
      );
      const shellMat = applyPS1VertexSnap(
        new THREE.MeshLambertMaterial({ color: 0x1e2024 })
      );
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.165, 0.032), [
        shellMat,
        shellMat,
        shellMat,
        shellMat,
        labelMat,
        labelMat,
      ]);
      group.add(body);

      // Loose tangled dark magnetic tape loop hanging off the bottom
      const tapeMat = new THREE.MeshLambertMaterial({ color: 0x261d19, side: THREE.DoubleSide });
      const loop = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.005, 4, 10, Math.PI * 1.4), tapeMat);
      loop.position.set(0.04, -0.105, 0.01);
      loop.rotation.z = 2.6;
      group.add(loop);
      break;
    }

    case 'motelKey': {
      // Classic green diamond vintage motel fob (#4)
      const fobMat = applyPS1VertexSnap(
        new THREE.MeshLambertMaterial({ color: 0x245643, flatShading: true })
      );
      const fob = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.018), fobMat);
      fob.scale.set(0.95, 1.0, 1.0);
      fob.rotation.z = Math.PI / 4;
      fob.position.set(-0.04, -0.02, 0);
      group.add(fob);

      // Gold stamped number accent on fob
      const goldMat = applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0xc9a356 }));
      const badge = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.022), goldMat);
      badge.position.set(-0.04, -0.02, 0);
      group.add(badge);

      // Brass split ring
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.005, 5, 10), goldMat);
      ring.position.set(0.05, 0.06, 0);
      group.add(ring);

      // Rusted brass key
      const keyMat = applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0x9b7c42 }));
      const bow = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.009, 5, 8), keyMat);
      bow.position.set(0.09, 0.03, 0.008);
      group.add(bow);

      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.13, 0.009), keyMat);
      blade.position.set(0.115, -0.05, 0.008);
      blade.rotation.z = 0.25;
      group.add(blade);

      const teeth = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.042, 0.009), keyMat);
      teeth.position.set(0.135, -0.085, 0.008);
      teeth.rotation.z = 0.25;
      group.add(teeth);
      break;
    }

    case 'wristwatch': {
      const strapMat = applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0x3b2a20 }));
      const steelMat = applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0x868c91 }));
      const dialMat = new THREE.MeshBasicMaterial({ color: 0xd9d2be });
      const handMat = new THREE.MeshBasicMaterial({ color: 0x16181c });

      const strapTop = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.11, 0.012), strapMat);
      strapTop.position.set(0, 0.095, -0.012);
      strapTop.rotation.x = 0.32;
      group.add(strapTop);

      const strapBot = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.11, 0.012), strapMat);
      strapBot.position.set(0, -0.095, -0.012);
      strapBot.rotation.x = -0.32;
      group.add(strapBot);

      const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.024, 12), steelMat);
      bezel.rotation.x = Math.PI / 2;
      group.add(bezel);

      const dial = new THREE.Mesh(new THREE.CircleGeometry(0.048, 12), dialMat);
      dial.position.z = 0.013;
      group.add(dial);

      // Hands frozen at 2:14
      const hourHand = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.026, 0.002), handMat);
      hourHand.position.set(0.011, 0.006, 0.015);
      hourHand.rotation.z = -1.1;
      group.add(hourHand);

      const minHand = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.038, 0.002), handMat);
      minHand.position.set(0.018, 0.002, 0.016);
      minHand.rotation.z = -1.45;
      group.add(minHand);
      break;
    }

    case 'dinerMug': {
      const ceramicMat = applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0xd5ccb8 }));
      const stripeMat = applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0x2d5846 }));
      const coffeeMat = new THREE.MeshBasicMaterial({ color: 0x1b120c });

      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.075, 0.17, 10), ceramicMat);
      group.add(cup);

      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.086, 0.084, 0.022, 10), stripeMat);
      stripe.position.y = 0.032;
      group.add(stripe);

      const inside = new THREE.Mesh(new THREE.CircleGeometry(0.072, 10), coffeeMat);
      inside.rotation.x = -Math.PI / 2;
      inside.position.y = 0.086;
      group.add(inside);

      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.014, 6, 10, Math.PI * 1.25), ceramicMat);
      handle.position.set(0.082, 0.0, 0);
      handle.rotation.z = -Math.PI * 0.62;
      group.add(handle);
      break;
    }

    case 'matchbook': {
      const coverMat = applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0x7b2e26 }));
      const creamMat = applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0xcfc4a8 }));
      const tipMat = applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0xb63e32 }));

      const back = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.2, 0.012), coverMat);
      group.add(back);

      const flap = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.14, 0.01), coverMat);
      flap.position.set(0, 0.04, 0.032);
      flap.rotation.x = -0.35;
      group.add(flap);

      const emblem = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.055, 0.012), creamMat);
      emblem.position.set(0, 0.04, 0.034);
      emblem.rotation.x = -0.35;
      group.add(emblem);

      // Tiny matches tucked inside
      for (let i = -2; i <= 2; i++) {
        const stem = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.12, 0.008), creamMat);
        stem.position.set(i * 0.024, 0.01, 0.014);
        group.add(stem);
        const tip = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.02, 0.012), tipMat);
        tip.position.set(i * 0.024, 0.075, 0.014);
        group.add(tip);
      }
      break;
    }
  }

  return group;
}
