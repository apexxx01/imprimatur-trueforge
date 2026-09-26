// The hero: Michelangelo's hands (The Creation of Adam, c. 1512, public domain) sampled into ASCII.
// Performance: each hand is rendered ONCE into its own offscreen bitmap. A frame is two drawImage calls,
// and frames are only drawn when the gap between the hands actually changes (entrance tween, scroll).
// The fingertip gap is placed at the exact horizontal centre so the tile sits between the fingers.
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';

const RAMP = ' .:-=+*#%@';
const SPLIT = 0.478; // x (0..1) of the gap between the fingertips in the source crop
export const TIP_Y = 0.48; // y (0..1) of the fingertips

export interface HandsHandle { gap: { value: number } }

export const Hands = forwardRef<HandsHandle, { className?: string }>(function Hands({ className }, ref) {
  const cv = useRef<HTMLCanvasElement>(null);
  const gap = useRef({ value: 1 }).current;
  useImperativeHandle(ref, () => ({ gap }), [gap]);

  useEffect(() => {
    const canvas = cv.current!;
    const ctx = canvas.getContext('2d')!;
    let halves: [HTMLCanvasElement, HTMLCanvasElement] | null = null;
    let W = 0, H = 0, dpr = 1, drawn = -1, raf = 0, visible = true, dead = false;
    const img = new Image();
    img.src = '/hands.jpg';

    const build = () => {
      dpr = Math.min(devicePixelRatio, 2);
      W = canvas.clientWidth; H = canvas.clientHeight;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      const cw = W < 700 ? 4.5 : 7, ch = cw * 1.5;
      const cols = Math.floor(W / cw), rows = Math.floor(H / ch);
      const s = document.createElement('canvas');
      s.width = cols; s.height = rows;
      const sc = s.getContext('2d', { willReadFrequently: true })!;
      sc.drawImage(img, 0, 0, img.width * 0.968, img.height, 0, 0, cols * 0.968, rows);
      const d = sc.getImageData(0, 0, cols, rows).data;
      const make = () => { const c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height; const x = c.getContext('2d')!; x.scale(dpr, dpr); x.font = `600 ${cw * 1.3}px "Geist Mono", ui-monospace, monospace`; x.textBaseline = 'top'; x.fillStyle = '#fff'; return [c, x] as const; };
      const [lc, lx] = make(), [rc, rx] = make();
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        const i = (y * cols + x) * 4;
        const r = d[i], g = d[i + 1], b = d[i + 2];
        const warm = r - b; // skin is warm, plaster is grey
        if (warm < 26) continue;
        const v = Math.min(1, ((0.3 * r + 0.59 * g + 0.11 * b) / 255) * 1.15) * Math.min(1, (warm - 26) / 26);
        const t = x / cols < SPLIT ? lx : rx;
        t.globalAlpha = 0.42 + v * 0.58;
        t.fillText(RAMP[Math.max(1, Math.min(RAMP.length - 1, Math.round(v * (RAMP.length - 1))))], x * cw, y * ch);
      }
      halves = [lc, rc];
      drawn = -1;
    };

    const frame = () => {
      raf = requestAnimationFrame(frame);
      if (!halves || !visible || drawn === gap.value) return;
      drawn = gap.value;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const centre = (W / 2 - SPLIT * W) * dpr; // put the fingertip gap on the exact centre
      const off = gap.value * W * 0.16 * dpr;
      ctx.drawImage(halves[0], centre - off, 0);
      ctx.drawImage(halves[1], centre + off, 0);
    };

    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; drawn = -1; });
    io.observe(canvas);
    let t: ReturnType<typeof setTimeout>;
    const ro = new ResizeObserver(() => { clearTimeout(t); t = setTimeout(() => img.complete && build(), 120); });
    ro.observe(canvas);
    img.onload = () => { if (dead) return; (document.fonts?.ready ?? Promise.resolve()).then(() => { build(); raf = requestAnimationFrame(frame); }); };
    return () => { dead = true; cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); };
  }, [gap]);

  return <canvas ref={cv} className={className} role="img" aria-label="Two hands reaching toward each other, rendered in ASCII (after Michelangelo, The Creation of Adam)" />;
});
