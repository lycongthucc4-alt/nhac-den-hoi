import * as THREE from 'three';

function createSeeded(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvasTexture(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface VillageTextures {
  cobble: THREE.CanvasTexture;
  mossyWall: THREE.CanvasTexture;
  woodDeck: THREE.CanvasTexture;
  roofTileWarm: THREE.CanvasTexture;
  roofTileSlate: THREE.CanvasTexture;
  plasterWall: THREE.CanvasTexture;
  grass: THREE.CanvasTexture;
  iceFloor: THREE.CanvasTexture;
  snowGround: THREE.CanvasTexture;
  dispose: () => void;
}

/** Generates cozy procedural canvas textures including frosted crystal ice dance floor. */
export function buildVillageTextures(): VillageTextures {
  const cobble = makeCanvasTexture(
    512,
    512,
    (ctx, w, h) => {
      const rng = createSeeded(101);
      ctx.fillStyle = '#1b2638';
      ctx.fillRect(0, 0, w, h);
      const rows = 10;
      const cols = 8;
      const rh = h / rows;
      const rw = w / cols;
      for (let r = 0; r < rows; r++) {
        const offset = (r % 2) * (rw * 0.5);
        for (let c = -1; c <= cols + 1; c++) {
          const x = c * rw + offset + (rng() - 0.5) * 4;
          const y = r * rh + (rng() - 0.5) * 3;
          const sw = rw - 6 - rng() * 4;
          const sh = rh - 6 - rng() * 4;
          const shade = Math.floor(62 + rng() * 34);
          ctx.fillStyle = `rgb(${shade}, ${shade + 12}, ${shade + 28})`;
          ctx.beginPath();
          ctx.roundRect(x + 3, y + 3, sw, sh, 8);
          ctx.fill();
        }
      }
    },
    4,
    2.5,
  );

  const mossyWall = makeCanvasTexture(
    512,
    256,
    (ctx, w, h) => {
      const rng = createSeeded(202);
      ctx.fillStyle = '#19263a';
      ctx.fillRect(0, 0, w, h);
      const rows = 6;
      const rh = h / rows;
      for (let r = 0; r < rows; r++) {
        let x = (r % 2) * -32;
        while (x < w) {
          const bw = 54 + rng() * 42;
          const bh = rh - 6;
          const shade = Math.floor(58 + rng() * 34);
          ctx.fillStyle = `rgb(${shade}, ${shade + 18}, ${shade + 38})`;
          ctx.beginPath();
          ctx.roundRect(x + 3, r * rh + 3, bw - 6, bh, 5);
          ctx.fill();
          // Soft frost ledge along top brick course
          if (r === 0) {
            ctx.fillStyle = 'rgba(186, 230, 253, 0.45)';
            ctx.beginPath();
            ctx.roundRect(x + 4, r * rh + 2, bw - 8, 8 + rng() * 6, 4);
            ctx.fill();
          }
          x += bw;
        }
      }
    },
    4,
    1,
  );

  const woodDeck = makeCanvasTexture(
    512,
    512,
    (ctx, w, h) => {
      const rng = createSeeded(303);
      ctx.fillStyle = '#2d1c14';
      ctx.fillRect(0, 0, w, h);
      const planks = 12;
      const ph = h / planks;
      for (let i = 0; i < planks; i++) {
        const y = i * ph;
        const r = 82 + Math.floor(rng() * 24);
        const g = 52 + Math.floor(rng() * 16);
        const b = 34 + Math.floor(rng() * 12);
        ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
        ctx.fillRect(0, y + 2, w, ph - 4);
      }
    },
    2.5,
    1.6,
  );

  const makeRoof = (seed: number, baseRgb: [number, number, number]) =>
    makeCanvasTexture(
      256,
      256,
      (ctx, w, h) => {
        const rng = createSeeded(seed);
        ctx.fillStyle = `rgb(${baseRgb[0] - 22}, ${baseRgb[1] - 18}, ${baseRgb[2] - 16})`;
        ctx.fillRect(0, 0, w, h);
        const rows = 10;
        const cols = 8;
        const rh = h / rows;
        const rw = w / cols;
        for (let r = 0; r < rows; r++) {
          const ox = (r % 2) * (rw * 0.5);
          for (let c = -1; c <= cols; c++) {
            const j = Math.floor((rng() - 0.5) * 20);
            ctx.fillStyle = `rgb(${Math.max(0, baseRgb[0] + j)}, ${Math.max(0, baseRgb[1] + j)}, ${Math.max(0, baseRgb[2] + j)})`;
            ctx.beginPath();
            ctx.roundRect(c * rw + ox + 1.5, r * rh + 1.5, rw - 3, rh - 2, 4);
            ctx.fill();
            // Subtle frost dusting on roof eaves
            if (r >= rows - 2 && rng() < 0.7) {
              ctx.fillStyle = 'rgba(210, 236, 255, 0.32)';
              ctx.fillRect(c * rw + ox + 2, r * rh + 2, rw - 4, 6);
            }
          }
        }
      },
      2,
      2,
    );

  const roofTileWarm = makeRoof(404, [118, 62, 46]);
  const roofTileSlate = makeRoof(505, [48, 68, 98]);

  const plasterWall = makeCanvasTexture(
    256,
    256,
    (ctx, w, h) => {
      const rng = createSeeded(606);
      ctx.fillStyle = '#dec9b0';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 1800; i++) {
        ctx.fillStyle = rng() < 0.5 ? 'rgba(110,80,58,0.08)' : 'rgba(255,244,225,0.09)';
        ctx.fillRect(rng() * w, rng() * h, 3, 3);
      }
      ctx.fillStyle = '#4a3020';
      ctx.fillRect(0, 0, w, 12);
      ctx.fillRect(0, h - 14, w, 14);
      ctx.fillRect(0, h * 0.5 - 6, w, 12);
      ctx.fillRect(0, 0, 12, h);
      ctx.fillRect(w - 12, 0, 12, h);
      ctx.fillRect(w * 0.5 - 5, 0, 10, h);
    },
    1,
    1,
  );

  const grass = makeCanvasTexture(
    512,
    512,
    (ctx, w, h) => {
      const rng = createSeeded(707);
      ctx.fillStyle = '#1b3145';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 9000; i++) {
        const x = rng() * w;
        const y = rng() * h;
        const s = 1 + rng() * 2.5;
        ctx.fillStyle = rng() < 0.45 ? '#24415b' : rng() < 0.8 ? '#17293b' : '#325a7a';
        ctx.fillRect(x, y, s, s);
      }
    },
    5,
    5,
  );

  // Glossy Crystal Ice Dance Floor (rich sapphire-cyan so bright performers pop cleanly!)
  const iceFloor = makeCanvasTexture(
    512,
    512,
    (ctx, w, h) => {
      const rng = createSeeded(808);
      const rg = ctx.createRadialGradient(w / 2, h / 2, 20, w / 2, h / 2, w * 0.72);
      rg.addColorStop(0, '#1e4e79');
      rg.addColorStop(0.55, '#133152');
      rg.addColorStop(1, '#0b1c33');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, w, h);

      // Etched crystal ice fractures
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.24)';
      for (let i = 0; i < 36; i++) {
        let x = rng() * w;
        let y = rng() * h;
        ctx.lineWidth = 0.8 + rng() * 1.4;
        ctx.beginPath();
        ctx.moveTo(x, y);
        const segs = 2 + Math.floor(rng() * 4);
        for (let s = 0; s < segs; s++) {
          x += (rng() - 0.5) * 90;
          y += (rng() - 0.5) * 90;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      // Subtle crystalline snowflake motifs
      const drawFlake = (cx: number, cy: number, r: number, alpha: number) => {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.strokeStyle = `rgba(186, 230, 253, ${alpha})`;
        ctx.lineWidth = 1.6;
        for (let k = 0; k < 6; k++) {
          ctx.rotate(Math.PI / 3);
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(0, r);
          ctx.moveTo(0, r * 0.55);
          ctx.lineTo(-r * 0.24, r * 0.78);
          ctx.moveTo(0, r * 0.55);
          ctx.lineTo(r * 0.24, r * 0.78);
          ctx.stroke();
        }
        ctx.restore();
      };
      for (let f = 0; f < 10; f++) {
        drawFlake(48 + rng() * (w - 96), 48 + rng() * (h - 96), 16 + rng() * 20, 0.14 + rng() * 0.12);
      }

      // Tiny frost shimmer specks
      for (let i = 0; i < 1600; i++) {
        const x = rng() * w;
        const y = rng() * h;
        ctx.fillStyle = rng() < 0.7 ? 'rgba(224, 242, 254, 0.12)' : 'rgba(56, 189, 248, 0.14)';
        ctx.fillRect(x, y, 2, 2);
      }
    },
    3,
    2,
  );

  // Deep-twilight snowy ground (never pure blinding white!)
  const snowGround = makeCanvasTexture(
    512,
    512,
    (ctx, w, h) => {
      const rng = createSeeded(909);
      ctx.fillStyle = '#1b2c44';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 6500; i++) {
        const x = rng() * w;
        const y = rng() * h;
        const r = 1 + rng() * 4;
        ctx.fillStyle = rng() < 0.5 ? 'rgba(56, 94, 134, 0.24)' : 'rgba(148, 197, 232, 0.12)';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    6,
    6,
  );

  return {
    cobble,
    mossyWall,
    woodDeck,
    roofTileWarm,
    roofTileSlate,
    plasterWall,
    grass,
    iceFloor,
    snowGround,
    dispose: () => {
      cobble.dispose();
      mossyWall.dispose();
      woodDeck.dispose();
      roofTileWarm.dispose();
      roofTileSlate.dispose();
      plasterWall.dispose();
      grass.dispose();
      iceFloor.dispose();
      snowGround.dispose();
    },
  };
}
