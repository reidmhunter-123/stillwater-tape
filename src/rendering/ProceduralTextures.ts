import * as THREE from 'three';

function createPixelCanvas(size: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return { canvas, ctx };
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  srgb = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export interface TextureBundle {
  dockWood: THREE.CanvasTexture;
  pilingWood: THREE.CanvasTexture;
  cabinLogs: THREE.CanvasTexture;
  cabinWindow: THREE.CanvasTexture;
  roofShingles: THREE.CanvasTexture;
  pineBark: THREE.CanvasTexture;
  pineNeedles: THREE.CanvasTexture;
  earthGround: THREE.CanvasTexture;
  rustMetal: THREE.CanvasTexture;
  polaroid: THREE.CanvasTexture;
  cassetteLabel: THREE.CanvasTexture;
  stoneMasonry: THREE.CanvasTexture;
  snowGround: THREE.CanvasTexture;
  shojiLattice: THREE.CanvasTexture;
  zenPlaster: THREE.CanvasTexture;
  trainSteel: THREE.CanvasTexture;
  velvetFabric: THREE.CanvasTexture;
  stationSign: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(): TextureBundle {
  const created: THREE.CanvasTexture[] = [];
  const track = (t: THREE.CanvasTexture) => {
    created.push(t);
    return t;
  };

  // 1. Weathered dock planks (64x64)
  const dockWood = (() => {
    const { canvas, ctx } = createPixelCanvas(64);
    const rand = seededRandom(101);
    ctx.fillStyle = '#3c342e';
    ctx.fillRect(0, 0, 64, 64);

    // 4 horizontal planks
    for (let p = 0; p < 4; p++) {
      const y0 = p * 16;
      const toneShift = Math.floor((rand() - 0.5) * 14);
      const r = 58 + toneShift;
      const g = 50 + toneShift;
      const b = 44 + toneShift;
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(0, y0 + 1, 64, 14);

      // Wood grain streaks
      for (let i = 0; i < 28; i++) {
        const gy = y0 + 1 + Math.floor(rand() * 14);
        const gx = Math.floor(rand() * 64);
        const gw = 6 + Math.floor(rand() * 24);
        const dark = rand() > 0.45 ? -10 : 8;
        ctx.fillStyle = `rgb(${r + dark},${g + dark},${b + dark})`;
        ctx.fillRect(gx, gy, gw, 1);
      }

      // Damp moss edges
      for (let i = 0; i < 10; i++) {
        if (rand() > 0.55) {
          ctx.fillStyle = 'rgba(42, 58, 42, 0.45)';
          ctx.fillRect(Math.floor(rand() * 64), y0 + 1, 3, 2);
        }
      }

      // Plank dark gap + nail heads
      ctx.fillStyle = '#171412';
      ctx.fillRect(0, y0, 64, 1);
      ctx.fillStyle = '#1f1c19';
      ctx.fillRect(5, y0 + 4, 2, 2);
      ctx.fillRect(5, y0 + 11, 2, 2);
      ctx.fillRect(56, y0 + 4, 2, 2);
      ctx.fillRect(56, y0 + 11, 2, 2);
    }
    return track(finalizeTexture(canvas, 1, 1));
  })();

  // 2. Wet dark wood pilings (64x64)
  const pilingWood = (() => {
    const { canvas, ctx } = createPixelCanvas(64);
    const rand = seededRandom(202);
    ctx.fillStyle = '#2c2520';
    ctx.fillRect(0, 0, 64, 64);
    for (let x = 0; x < 64; x++) {
      const shade = 34 + Math.floor(rand() * 18);
      ctx.fillStyle = `rgb(${shade + 6},${shade},${shade - 4})`;
      ctx.fillRect(x, 0, 1, 64);
    }
    // Waterline algae darkening at bottom
    const grad = ctx.createLinearGradient(0, 32, 0, 64);
    grad.addColorStop(0, 'rgba(18, 28, 22, 0)');
    grad.addColorStop(1, 'rgba(14, 22, 18, 0.85)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 32, 64, 32);
    return track(finalizeTexture(canvas, 1, 1));
  })();

  // 3. Cabin timber logs (64x64)
  const cabinLogs = (() => {
    const { canvas, ctx } = createPixelCanvas(64);
    const rand = seededRandom(303);
    for (let log = 0; log < 6; log++) {
      const y0 = Math.floor((log * 64) / 6);
      const h = Math.ceil(64 / 6);
      for (let dy = 0; dy < h; dy++) {
        const cyl = Math.sin(((dy + 0.5) / h) * Math.PI);
        const base = Math.floor(26 + cyl * 30);
        ctx.fillStyle = `rgb(${base + 14},${base + 4},${base - 4})`;
        ctx.fillRect(0, y0 + dy, 64, 1);
      }
      // Subtle grain
      for (let i = 0; i < 18; i++) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(20,12,8,0.35)' : 'rgba(90,65,45,0.22)';
        ctx.fillRect(Math.floor(rand() * 64), y0 + 2 + Math.floor(rand() * (h - 3)), 10, 1);
      }
      // Chinking mortar line
      ctx.fillStyle = '#181410';
      ctx.fillRect(0, y0, 64, 1);
    }
    return track(finalizeTexture(canvas, 2, 2));
  })();

  // 4. Warm glowing cabin window with curtains & lamp glow (64x64)
  const cabinWindow = (() => {
    const { canvas, ctx } = createPixelCanvas(64);
    // Warm amber interior radial glow
    const grad = ctx.createRadialGradient(34, 38, 4, 32, 32, 36);
    grad.addColorStop(0, '#fff2c2');
    grad.addColorStop(0.35, '#ffbf64');
    grad.addColorStop(0.75, '#c96f24');
    grad.addColorStop(1, '#5c2c0e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);

    // Subtle warm interior shelf / lamp shade silhouette
    ctx.fillStyle = 'rgba(72, 32, 12, 0.55)';
    ctx.fillRect(28, 34, 12, 8);
    ctx.fillRect(33, 42, 2, 10);

    // Drapery / half-drawn curtains at left & right edges
    ctx.fillStyle = 'rgba(42, 20, 12, 0.72)';
    for (let y = 0; y < 64; y++) {
      const curve = Math.floor(Math.sin((y / 64) * Math.PI) * 5);
      ctx.fillRect(0, y, 12 - Math.floor(curve * 0.5), 1);
      ctx.fillRect(52 + Math.floor(curve * 0.5), y, 12, 1);
    }

    // Wooden window muntins + outer frame
    ctx.fillStyle = '#1a120d';
    ctx.fillRect(0, 0, 64, 4);
    ctx.fillRect(0, 60, 64, 4);
    ctx.fillRect(0, 0, 4, 64);
    ctx.fillRect(60, 0, 4, 64);
    ctx.fillRect(30, 0, 4, 64);
    ctx.fillRect(0, 30, 64, 4);
    return track(finalizeTexture(canvas, 1, 1));
  })();

  // 5. Mossy dark cabin roof shingles (64x64)
  const roofShingles = (() => {
    const { canvas, ctx } = createPixelCanvas(64);
    const rand = seededRandom(404);
    ctx.fillStyle = '#202226';
    ctx.fillRect(0, 0, 64, 64);
    for (let row = 0; row < 8; row++) {
      const y = row * 8;
      const offset = (row % 2) * 4;
      for (let col = -1; col < 9; col++) {
        const x = col * 8 + offset;
        const v = 26 + Math.floor(rand() * 14);
        ctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
        ctx.fillRect(x + 1, y + 1, 7, 7);
      }
      ctx.fillStyle = '#111316';
      ctx.fillRect(0, y, 64, 1);
    }
    return track(finalizeTexture(canvas, 3, 2));
  })();

  // 6. Conifer pine bark (32x32)
  const pineBark = (() => {
    const { canvas, ctx } = createPixelCanvas(32);
    const rand = seededRandom(505);
    ctx.fillStyle = '#261e1a';
    ctx.fillRect(0, 0, 32, 32);
    for (let i = 0; i < 90; i++) {
      const shade = 24 + Math.floor(rand() * 24);
      ctx.fillStyle = `rgb(${shade + 8},${shade + 2},${shade - 2})`;
      ctx.fillRect(Math.floor(rand() * 32), Math.floor(rand() * 32), 2, 5 + Math.floor(rand() * 6));
    }
    return track(finalizeTexture(canvas, 1, 2));
  })();

  // 7. Dark Pacific Northwest pine needles (32x32)
  const pineNeedles = (() => {
    const { canvas, ctx } = createPixelCanvas(32);
    const rand = seededRandom(606);
    ctx.fillStyle = '#101d1b';
    ctx.fillRect(0, 0, 32, 32);
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        const n = rand();
        if (n > 0.65) {
          ctx.fillStyle = '#1a302b';
          ctx.fillRect(x, y, 1, 1);
        } else if (n < 0.25) {
          ctx.fillStyle = '#0a1312';
          ctx.fillRect(x, y, 1, 1);
        }
      }
    }
    return track(finalizeTexture(canvas, 2, 2));
  })();

  // 8. Damp earth, pine needles & shore pebbles (64x64)
  const earthGround = (() => {
    const { canvas, ctx } = createPixelCanvas(64);
    const rand = seededRandom(707);
    ctx.fillStyle = '#1d1c19';
    ctx.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 420; i++) {
      const n = rand();
      if (n < 0.35) {
        ctx.fillStyle = '#29231c'; // pine needle brown
      } else if (n < 0.65) {
        ctx.fillStyle = '#19221c'; // damp moss
      } else if (n < 0.88) {
        ctx.fillStyle = '#141413'; // wet soil
      } else {
        ctx.fillStyle = '#33363a'; // faint pebble
      }
      ctx.fillRect(Math.floor(rand() * 64), Math.floor(rand() * 64), 2, 2);
    }
    return track(finalizeTexture(canvas, 10, 10));
  })();

  // 9. Oxidized metal / galvanized tin (32x32)
  const rustMetal = (() => {
    const { canvas, ctx } = createPixelCanvas(32);
    const rand = seededRandom(808);
    ctx.fillStyle = '#4e555b';
    ctx.fillRect(0, 0, 32, 32);
    for (let i = 0; i < 140; i++) {
      const r = rand();
      ctx.fillStyle = r > 0.72 ? '#5d3b28' : r > 0.4 ? '#3d4449' : '#656d73';
      ctx.fillRect(Math.floor(rand() * 32), Math.floor(rand() * 32), 2, 2);
    }
    return track(finalizeTexture(canvas, 1, 1));
  })();

  // 10. Waterlogged Polaroid: eerie sunlit daytime memory of this exact dock (64x64)
  const polaroid = (() => {
    const { canvas, ctx } = createPixelCanvas(64);
    // Aged off-white polaroid border
    ctx.fillStyle = '#d4ccb8';
    ctx.fillRect(0, 0, 64, 64);
    // Water damage stains on border
    ctx.fillStyle = 'rgba(115, 95, 72, 0.35)';
    ctx.fillRect(0, 48, 22, 16);
    ctx.fillRect(46, 0, 18, 12);

    // Inner faded summer photograph (52x44)
    const sky = ctx.createLinearGradient(0, 5, 0, 28);
    sky.addColorStop(0, '#7ba4ba');
    sky.addColorStop(1, '#c8d5c2');
    ctx.fillStyle = sky;
    ctx.fillRect(6, 5, 52, 22);

    // Sunlit pine treeline
    ctx.fillStyle = '#3d5846';
    for (let x = 6; x < 58; x += 4) {
      const h = 4 + ((x * 7) % 8);
      ctx.fillRect(x, 26 - h, 4, h);
    }

    // Bright summer lake
    ctx.fillStyle = '#5e889b';
    ctx.fillRect(6, 27, 52, 20);

    // The dock stretching out into daylight
    ctx.fillStyle = '#8b7359';
    ctx.beginPath();
    ctx.moveTo(26, 47);
    ctx.lineTo(38, 47);
    ctx.lineTo(34, 31);
    ctx.lineTo(30, 31);
    ctx.closePath();
    ctx.fill();

    // Faded water blotch over photo
    ctx.fillStyle = 'rgba(218, 210, 188, 0.25)';
    ctx.fillRect(6, 5, 52, 42);
    return track(finalizeTexture(canvas, 1, 1));
  })();

  // 11. Tangled Cassette Tape label ("SIDE B - LATE OCT")
  const cassetteLabel = (() => {
    const { canvas, ctx } = createPixelCanvas(64);
    ctx.fillStyle = '#1c1d20';
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = '#cfc3a3';
    ctx.fillRect(6, 8, 52, 26);
    ctx.fillStyle = '#a84832';
    ctx.fillRect(6, 8, 52, 5);
    // Faint handwritten marker strokes
    ctx.fillStyle = '#252630';
    ctx.fillRect(11, 18, 22, 2);
    ctx.fillRect(36, 18, 16, 2);
    ctx.fillRect(15, 24, 28, 2);
    // Tape reels window
    ctx.fillStyle = '#111214';
    ctx.fillRect(14, 38, 36, 14);
    ctx.fillStyle = '#dcd4c0';
    ctx.fillRect(20, 41, 8, 8);
    ctx.fillRect(36, 41, 8, 8);
    return track(finalizeTexture(canvas, 1, 1));
  })();

  // 12. Weathered River-Stone Masonry & Hearth Soot (64x64)
  const stoneMasonry = (() => {
    const { canvas, ctx } = createPixelCanvas(64);
    const rand = seededRandom(512);
    ctx.fillStyle = '#24272d';
    ctx.fillRect(0, 0, 64, 64);

    for (let row = 0; row < 4; row++) {
      const y = row * 16;
      const offset = (row % 2) * 10;
      for (let col = -1; col < 4; col++) {
        const x = col * 20 + offset;
        const w = 18;
        const h = 14;
        const base = 66 + Math.floor((rand() - 0.5) * 26);
        const warm = Math.floor((rand() - 0.5) * 8);
        ctx.fillStyle = `rgb(${base + warm},${base + 2},${base + 6 - warm})`;
        ctx.fillRect(x + 1, y + 1, w, h);
        // Top highlight edge + bottom mortar shadow
        ctx.fillStyle = `rgba(210, 215, 224, 0.12)`;
        ctx.fillRect(x + 2, y + 1, w - 2, 2);
        ctx.fillStyle = `rgba(12, 14, 18, 0.35)`;
        ctx.fillRect(x + 1, y + h - 1, w, 2);
        // Fine mineral grain speckles
        for (let s = 0; s < 10; s++) {
          const v = rand() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.16)';
          ctx.fillStyle = v;
          ctx.fillRect(x + 2 + Math.floor(rand() * (w - 3)), y + 2 + Math.floor(rand() * (h - 3)), 2, 1);
        }
      }
    }
    return track(finalizeTexture(canvas, 2, 2));
  })();

  // 13. Wind-Swept Midnight Snow Ground with Frost Sparkle (64x64)
  const snowGround = (() => {
    const { canvas, ctx } = createPixelCanvas(64);
    const rand = seededRandom(614);
    ctx.fillStyle = '#a2b7cf';
    ctx.fillRect(0, 0, 64, 64);

    // Subtle undulating pale-indigo wind drift bands
    for (let y = 0; y < 64; y++) {
      const wave = Math.sin((y / 64) * Math.PI * 4) * 9;
      const r = Math.round(156 + wave);
      const g = Math.round(176 + wave);
      const b = Math.round(199 + wave * 0.9);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(0, y, 64, 1);
    }
    // Soft blue-grey drift pockets & tiny moonlit frost crystal glints
    for (let i = 0; i < 160; i++) {
      const gx = Math.floor(rand() * 64);
      const gy = Math.floor(rand() * 64);
      if (rand() > 0.82) {
        ctx.fillStyle = 'rgba(242, 248, 255, 0.72)';
        ctx.fillRect(gx, gy, 1, 1);
      } else {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(116, 138, 168, 0.28)' : 'rgba(210, 224, 240, 0.22)';
        ctx.fillRect(gx, gy, 3 + Math.floor(rand() * 5), 1);
      }
    }
    return track(finalizeTexture(canvas, 18, 14));
  })();

  // 14. Warm Backlit Shoji Paper Lattice Screen (64x64)
  const shojiLattice = (() => {
    const { canvas, ctx } = createPixelCanvas(64);
    const rand = seededRandom(719);
    // Warm cream mulberry paper base with subtle vertical amber glow gradient
    const grad = ctx.createLinearGradient(0, 0, 0, 64);
    grad.addColorStop(0, '#c6995d');
    grad.addColorStop(0.55, '#e2b979');
    grad.addColorStop(1, '#a97d48');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);

    // Soft organic paper fibers
    for (let i = 0; i < 65; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,244,218,0.14)' : 'rgba(92,58,28,0.12)';
      ctx.fillRect(Math.floor(rand() * 62), Math.floor(rand() * 62), 3, 1);
    }
    // Dark cedar Kumiko wooden lattice grid
    ctx.fillStyle = '#3b2b20';
    for (const x of [0, 16, 32, 48, 62]) {
      ctx.fillRect(x, 0, 2, 64);
    }
    for (const y of [0, 16, 32, 48, 62]) {
      ctx.fillRect(0, y, 64, 2);
    }
    return track(finalizeTexture(canvas, 1, 1));
  })();

  // 15. Weathered Zen Courtyard Plaster Wall with Damp Moss Base (64x64)
  const zenPlaster = (() => {
    const { canvas, ctx } = createPixelCanvas(64);
    const rand = seededRandom(823);
    ctx.fillStyle = '#50565d';
    ctx.fillRect(0, 0, 64, 64);

    for (let i = 0; i < 240; i++) {
      const x = Math.floor(rand() * 64);
      const y = Math.floor(rand() * 64);
      const shade = 74 + Math.floor((rand() - 0.5) * 20);
      ctx.fillStyle = `rgb(${shade},${shade + 4},${shade + 9})`;
      ctx.fillRect(x, y, 2 + Math.floor(rand() * 4), 2);
    }
    // Subtle dark damp moss staining along lower plaster skirt
    const damp = ctx.createLinearGradient(0, 42, 0, 64);
    damp.addColorStop(0, 'rgba(24, 34, 28, 0)');
    damp.addColorStop(1, 'rgba(22, 34, 26, 0.58)');
    ctx.fillStyle = damp;
    ctx.fillRect(0, 42, 64, 22);
    return track(finalizeTexture(canvas, 6, 1));
  })();

  // 16. Vintage Painted Midnight-Pine Steel Coach Siding with Rivet Seam (64x64)
  const trainSteel = (() => {
    const { canvas, ctx } = createPixelCanvas(64);
    const rand = seededRandom(931);
    ctx.fillStyle = '#293a36';
    ctx.fillRect(0, 0, 64, 64);

    // Subtle weathered metallic brush lines
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(190, 215, 205, 0.06)' : 'rgba(8, 14, 14, 0.14)';
      ctx.fillRect(Math.floor(rand() * 64), Math.floor(rand() * 64), 8 + Math.floor(rand() * 14), 1);
    }
    // Warm tarnished brass pinstripe & steel seam
    ctx.fillStyle = '#9f7f44';
    ctx.fillRect(0, 28, 64, 3);
    ctx.fillStyle = '#182220';
    ctx.fillRect(0, 31, 64, 2);
    // Tiny rivets along panel seam
    ctx.fillStyle = 'rgba(215, 226, 220, 0.22)';
    for (let rx = 4; rx < 64; rx += 8) {
      ctx.fillRect(rx, 25, 2, 2);
      ctx.fillRect(rx, 35, 2, 2);
    }
    return track(finalizeTexture(canvas, 4, 1));
  })();

  // 17. Deep Burgundy Tufted Velvet Weave (64x64)
  const velvetFabric = (() => {
    const { canvas, ctx } = createPixelCanvas(64);
    const rand = seededRandom(1041);
    ctx.fillStyle = '#6c2127';
    ctx.fillRect(0, 0, 64, 64);

    for (let y = 0; y < 64; y += 2) {
      for (let x = 0; x < 64; x += 2) {
        const d = Math.floor((rand() - 0.5) * 18);
        ctx.fillStyle = `rgb(${106 + d},${32 + Math.floor(d * 0.4)},${39 + Math.floor(d * 0.4)})`;
        ctx.fillRect(x, y, 2, 2);
      }
    }
    // Subtle diamond tufting dimples
    ctx.fillStyle = 'rgba(26, 6, 10, 0.38)';
    for (let ty = 8; ty < 64; ty += 16) {
      for (let tx = 8; tx < 64; tx += 16) {
        ctx.fillRect(tx, ty, 2, 2);
      }
    }
    return track(finalizeTexture(canvas, 2, 2));
  })();

  // 18. Weathered Painted Timber Station Signboard ("STILLWATER") (256x64)
  const stationSign = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#25211e';
    ctx.fillRect(0, 0, 256, 64);
    // Outer worn brass border
    ctx.strokeStyle = '#bfa065';
    ctx.lineWidth = 3;
    ctx.strokeRect(5, 5, 246, 54);
    // Crisp vintage station lettering
    ctx.fillStyle = '#efe0be';
    ctx.font = 'bold 26px "Courier New", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('STILLWATER', 128, 30);
    ctx.fillStyle = 'rgba(241, 178, 102, 0.72)';
    ctx.font = '10px "Courier New", monospace';
    ctx.fillText('NORTH LINE · ELEV. 1,420 FT', 128, 49);
    const tex = finalizeTexture(canvas, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return track(tex);
  })();

  return {
    dockWood,
    pilingWood,
    cabinLogs,
    cabinWindow,
    roofShingles,
    pineBark,
    pineNeedles,
    earthGround,
    rustMetal,
    polaroid,
    cassetteLabel,
    stoneMasonry,
    snowGround,
    shojiLattice,
    zenPlaster,
    trainSteel,
    velvetFabric,
    stationSign,
    dispose: () => {
      for (const tex of created) {
        tex.dispose();
      }
    },
  };
}
