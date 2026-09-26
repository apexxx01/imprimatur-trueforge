// Full-screen ASCII wormhole. It is still until you scroll: scrolling pulls you down the tunnel.
// Performance: no continuous render loop. One frame is drawn per scroll step (rAF-coalesced), glyphs are
// pre-rendered sprites blitted with drawImage, and the canvas is 1/3 resolution scaled up pixelated.
import { useEffect, useRef } from 'react';
import { useOs } from '../lib/os';

const GLYPHS = ['8', '#', '0'];
const SPRITE = 48;

function sprites() {
  return GLYPHS.map((g) => {
    const c = document.createElement('canvas');
    c.width = c.height = SPRITE;
    const x = c.getContext('2d')!;
    x.fillStyle = '#fff';
    x.font = `800 ${SPRITE * 0.9}px "Geist Mono", ui-monospace, monospace`;
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(g, SPRITE / 2, SPRITE / 2 + 2);
    return c;
  });
}

export function Tunnel() {
  const ref = useRef<HTMLCanvasElement>(null);
  const { tunnel } = useOs();

  useEffect(() => {
    if (!tunnel) return;
    const cv = ref.current!;
    const ctx = cv.getContext('2d', { alpha: false })!;
    const SCALE = 3;
    const RINGS = 22;
    const spr = sprites();
    let w = 0, h = 0, z = 0, lastY = scrollY, queued = false;

    const draw = () => {
      queued = false;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
      const z0 = z % 1;
      const spinBase = z * 0.9;
      const vx = w * 0.6, vy = h * 0.44; // fixed vanishing point, off-centre like the reference
      const R = Math.max(w, h) * 0.8;
      for (let i = RINGS - 1; i >= 0; i--) {
        const d = (i + 1 - z0) / RINGS;
        const radius = R * d * d * d * 1.35;
        if (radius < 3) continue;
        const bend = Math.pow(1 - d, 1.4);
        const cx = vx * bend + (w / 2) * (1 - bend), cy = vy * bend + (h / 2) * (1 - bend);
        const size = Math.max(3, radius * 0.1);
        const n = Math.max(6, Math.min(90, Math.floor((6.2832 * radius) / (size * 1.5))));
        const img = spr[(i + Math.floor(z)) % spr.length];
        ctx.globalAlpha = Math.min(1, d * 2.2);
        const spin = spinBase + i * 0.19;
        const s = size / SPRITE;
        for (let k = 0; k < n; k++) {
          const a = spin + (k / n) * 6.2832;
          const cos = Math.cos(a), sin = Math.sin(a);
          const x = cx + cos * radius, y = cy + sin * radius;
          if (x < -size || x > w + size || y < -size || y > h + size) continue;
          // rotate to face the centre, scale the sprite: a single setTransform, no save/restore
          ctx.setTransform(-sin * s, cos * s, -cos * s, -sin * s, x, y);
          ctx.drawImage(img, -SPRITE / 2, -SPRITE / 2);
        }
      }
      ctx.globalAlpha = 1;
    };
    const request = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };
    const resize = () => { w = Math.ceil(innerWidth / SCALE); h = Math.ceil(innerHeight / SCALE); cv.width = w; cv.height = h; request(); };
    const onScroll = () => { const y = scrollY; z += (y - lastY) * 0.0016; lastY = y; request(); };

    resize();
    addEventListener('resize', resize);
    addEventListener('scroll', onScroll, { passive: true });
    document.fonts?.ready.then(() => { spr.splice(0, spr.length, ...sprites()); request(); });
    return () => { removeEventListener('resize', resize); removeEventListener('scroll', onScroll); };
  }, [tunnel]);

  return <canvas ref={ref} className="tunnel" aria-hidden="true" style={{ display: tunnel ? 'block' : 'none' }} />;
}
