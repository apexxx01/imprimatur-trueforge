// OS chrome: boot sequence, menu bar, status bar, command palette, shortcuts help, toasts, text scramble.
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { copy, onToast, os, scrollToId, toast, useOs } from '../lib/os';
import { LogoTile, Wordmark } from './Logo';
import { after, before, prior } from '../data';

export const SECTIONS = [
  ['top', 'Boot'],
  ['telemetry', 'Telemetry'],
  ['failure', 'Failure'],
  ['evidence', 'Evidence'],
  ['loop', 'Loop'],
  ['instruments', 'Instruments'],
  ['gate', 'Gate'],
  ['hunter', 'Hunter'],
  ['certificate', 'Certificate'],
] as const;

/* ------------------------------------------------------------------ text scramble */

const SCRAMBLE = '#%@8$&*+=?/\\|01';
export function Scramble({ text, className, trigger = 'view' }: { text: string; className?: string; trigger?: 'view' | 'hover' | 'mount' }) {
  const [out, setOut] = useState(text);
  const ref = useRef<HTMLSpanElement>(null);
  const run = () => {
    if (!os.get().motion) return;
    let f = 0;
    const total = 18;
    const id = setInterval(() => {
      f++;
      setOut([...text].map((ch, i) => (ch === ' ' || i < (f / total) * text.length ? ch : SCRAMBLE[(i * 7 + f * 3) % SCRAMBLE.length])).join(''));
      if (f >= total) { clearInterval(id); setOut(text); }
    }, 32);
  };
  useEffect(() => {
    if (trigger === 'mount') { run(); return; }
    if (trigger !== 'view' || !ref.current) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { run(); io.disconnect(); } }, { threshold: 0.6 });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [text]);
  return <span ref={ref} className={className} aria-label={text} onMouseEnter={trigger === 'hover' ? run : undefined}><span aria-hidden="true">{out}</span></span>;
}

/* ------------------------------------------------------------------ boot */

const BOOT_LINES = [
  'IMPRIMATUR OS  build for TrueForge 0.2.1',
  'mount  demo-repo            4 commits   read-only',
  'load   recon                5 cold reads   top cluster 4 of 5',
  `load   execution-env        ${before.commit} vs ${after.commit}   same seeds`,
  `load   evidence             ${(before.mean * 100).toFixed(2)}% -> ${(after.mean * 100).toFixed(2)}%`,
  'load   approval             tool.approval_required  wired',
  'load   refusal              agent text discarded on deny',
  'arm    gate                 nothing ships without proof',
];

export function Boot({ onDone }: { onDone: () => void }) {
  const [n, setN] = useState(0);
  const done = useRef(false);
  const finish = () => { if (done.current) return; done.current = true; try { sessionStorage.setItem('imprimatur.booted', '1'); } catch { /* ignore */ } onDone(); };
  useEffect(() => {
    const id = setInterval(() => setN((k) => (k < BOOT_LINES.length ? k + 1 : k)), 150);
    const end = setTimeout(finish, 150 * BOOT_LINES.length + 900);
    const skip = () => finish();
    addEventListener('keydown', skip); addEventListener('pointerdown', skip);
    return () => { clearInterval(id); clearTimeout(end); removeEventListener('keydown', skip); removeEventListener('pointerdown', skip); };
  }, []);
  return (
    <motion.div className="boot" role="status" aria-live="polite" exit={{ clipPath: 'inset(0 0 100% 0)', transition: { duration: 0.7, ease: [0.76, 0, 0.24, 1] } }}>
      <div className="boot__in">
        <LogoTile size={96} assemble />
        <div className="boot__log">
          {BOOT_LINES.slice(0, n).map((l, i) => <p key={i}><span>[ OK ]</span> {l}</p>)}
          <p className="boot__cursor">{n >= BOOT_LINES.length ? 'ready' : ''}<i /></p>
        </div>
        <p className="boot__skip">press any key</p>
      </div>
    </motion.div>
  );
}

/* ------------------------------------------------------------------ menu bar */

export function MenuBar() {
  return (
    <header className="menubar">
      <a className="menubar__cell menubar__brand" href="#top" onClick={(e) => { e.preventDefault(); scrollToId('top'); }} aria-label="Imprimatur, back to top"><Wordmark /></a>
      <nav className="menubar__nav" aria-label="Sections">
        {(['evidence', 'instruments', 'gate', 'certificate'] as const).map((id) => (
          <a key={id} className="menubar__cell" href={`#${id}`} onClick={(e) => { e.preventDefault(); scrollToId(id); }}>{id}</a>
        ))}
      </nav>
      <button className="menubar__cell menubar__cmd" onClick={() => os.set({ palette: true })} aria-label="Open command palette">
        <kbd>⌘K</kbd><span>Command</span>
      </button>
      <a className="menubar__cell menubar__cta" href="#gate" onClick={(e) => { e.preventDefault(); scrollToId('gate'); }}>Run the gate ↗</a>
    </header>
  );
}

/* ------------------------------------------------------------------ status bar */

export function StatusBar() {
  const [now, setNow] = useState(() => new Date());
  const [tf, setTf] = useState<'checking' | 'online' | 'offline'>('checking');
  const [prog, setProg] = useState(0);
  const [sec, setSec] = useState('Boot');
  const { invert, motion: mo, tunnel } = useOs();

  useEffect(() => { const id = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(id); }, []);
  useEffect(() => {
    // A real reachability check against the local TrueForge server (opaque no-cors ping).
    const ping = () => fetch('http://localhost:8790/api/v1/capabilities', { mode: 'no-cors', cache: 'no-store' }).then(() => setTf('online')).catch(() => setTf('offline'));
    ping(); const id = setInterval(ping, 15000); return () => clearInterval(id);
  }, []);
  useEffect(() => {
    let queued = false;
    const on = () => { if (queued) return; queued = true; requestAnimationFrame(update); };
    const update = () => {
      queued = false;
      const max = document.documentElement.scrollHeight - innerHeight;
      setProg(max > 0 ? scrollY / max : 0);
      let cur: string = SECTIONS[0][1];
      for (const [id, name] of SECTIONS) { const el = document.getElementById(id); if (el && el.getBoundingClientRect().top < innerHeight * 0.4) cur = name; }
      setSec(cur);
    };
    update(); addEventListener('scroll', on, { passive: true }); return () => removeEventListener('scroll', on);
  }, []);

  return (
    <footer className="statusbar" aria-label="Status bar">
      <span className="statusbar__prog" style={{ transform: `scaleX(${prog})` }} aria-hidden="true" />
      <span className={`statusbar__cell tf tf--${tf}`} title="Live check against http://localhost:8790">TrueForge {tf === 'online' ? 'online :8790' : tf === 'offline' ? 'offline, showing recorded runs' : 'checking'}</span>
      <span className="statusbar__cell">{sec}</span>
      <span className="statusbar__cell hide-sm">{String(Math.round(prog * 100)).padStart(3, '0')}%</span>
      <span className="statusbar__cell hide-sm">prior {prior.topCluster.found}/{prior.topCluster.of}</span>
      <span className="statusbar__grow" />
      <button className="statusbar__cell statusbar__btn" onClick={() => os.set({ tunnel: !tunnel })} aria-pressed={tunnel}>Tunnel {tunnel ? 'on' : 'off'}</button>
      <button className="statusbar__cell statusbar__btn" onClick={() => os.set({ motion: !mo })} aria-pressed={mo}>Motion {mo ? 'on' : 'off'}</button>
      <button className="statusbar__cell statusbar__btn" onClick={() => os.set({ invert: !invert })} aria-pressed={invert}>Invert</button>
      <button className="statusbar__cell statusbar__btn hide-sm" onClick={() => os.set({ help: true })}>? Keys</button>
      <time className="statusbar__cell mono">{now.toISOString().slice(11, 19)} UTC</time>
    </footer>
  );
}

/* ------------------------------------------------------------------ command palette */

interface Cmd { id: string; label: string; hint?: string; run: () => void }

export function useCommands(): Cmd[] {
  return useMemo(() => {
    const go = (id: string) => () => scrollToId(id);
    const replay = (mode: 'allow' | 'deny') => () => { scrollToId('gate'); window.dispatchEvent(new CustomEvent('imprimatur:replay', { detail: mode })); };
    return [
      ...SECTIONS.map(([id, name], i) => ({ id: `go-${id}`, label: `Go to ${name}`, hint: String(i + 1), run: go(id) })),
      { id: 'replay-deny', label: 'Replay the gate: ship a regression (DENY)', hint: 'D', run: replay('deny') },
      { id: 'replay-allow', label: 'Replay the gate: ship the fix (ALLOW)', hint: 'A', run: replay('allow') },
      { id: 'cert', label: 'Download the Imprimatur certificate (JSON)', run: () => window.dispatchEvent(new Event('imprimatur:download')) },
      { id: 'cli', label: 'Copy command: run everything live', run: () => copy('./start-trueforge.sh && node scripts/imprimatur.ts ../demo-repo 9dce782 8f388b6', 'Command copied') },
      { id: 'cli-deny', label: 'Copy command: run the regression live', run: () => copy('node scripts/imprimatur.ts ../demo-repo 8f388b6 9dce782 --instruments incident-reenactment', 'Command copied') },
      { id: 'invert', label: 'Toggle invert', hint: 'I', run: () => os.set({ invert: !os.get().invert }) },
      { id: 'motion', label: 'Toggle motion', hint: 'M', run: () => os.set({ motion: !os.get().motion }) },
      { id: 'tunnel', label: 'Toggle tunnel', hint: 'T', run: () => os.set({ tunnel: !os.get().tunnel }) },
      { id: 'keys', label: 'Keyboard shortcuts', hint: '?', run: () => os.set({ help: true }) },
    ];
  }, []);
}

export function Palette() {
  const { palette } = useOs();
  const cmds = useCommands();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = cmds.filter((c) => c.label.toLowerCase().includes(q.toLowerCase()));
  useEffect(() => { if (palette) { setQ(''); setSel(0); setTimeout(() => input.current?.focus(), 20); } }, [palette]);
  const exec = (c?: Cmd) => { if (!c) return; os.set({ palette: false }); setTimeout(c.run, 60); };
  return (
    <AnimatePresence>
      {palette && (
        <motion.div className="overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => e.target === e.currentTarget && os.set({ palette: false })}>
          <motion.div className="palette" role="dialog" aria-modal="true" aria-label="Command palette" initial={{ y: -16, scale: 0.98 }} animate={{ y: 0, scale: 1 }} exit={{ y: -10, opacity: 0 }} transition={{ type: 'spring', stiffness: 520, damping: 38 }}>
            <div className="palette__head"><span>&gt;</span>
              <input ref={input} value={q} placeholder="Type a command" aria-label="Search commands"
                onChange={(e) => { setQ(e.target.value); setSel(0); }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(list.length - 1, s + 1)); }
                  if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
                  if (e.key === 'Enter') exec(list[sel]);
                  if (e.key === 'Escape') os.set({ palette: false });
                }} />
              <kbd>esc</kbd>
            </div>
            <ul className="palette__list" role="listbox">
              {list.map((c, i) => (
                <li key={c.id} role="option" aria-selected={i === sel} className={i === sel ? 'is-sel' : ''} onMouseEnter={() => setSel(i)} onClick={() => exec(c)}>
                  <span>{c.label}</span>{c.hint && <kbd>{c.hint}</kbd>}
                </li>
              ))}
              {list.length === 0 && <li className="palette__empty">No command matches "{q}". Try "gate" or "certificate".</li>}
            </ul>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Help() {
  const { help } = useOs();
  const rows: [string, string][] = [['⌘K  /', 'Command palette'], ['1 - 9', 'Jump to a section'], ['A / D', 'Replay the gate: allow / deny'], ['I', 'Invert the display'], ['M', 'Motion on or off'], ['T', 'Tunnel on or off'], ['?', 'This sheet'], ['Esc', 'Close']];
  return (
    <AnimatePresence>
      {help && (
        <motion.div className="overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={() => os.set({ help: false })}>
          <motion.div className="sheet" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" initial={{ y: 12 }} animate={{ y: 0 }}>
            <p className="label">[ Keys ]</p>
            <dl>{rows.map(([k, v]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{v}</dd></div>)}</dl>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function useShortcuts() {
  const cmds = useCommands();
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest('input, textarea, [contenteditable]');
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); os.set({ palette: !os.get().palette }); return; }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') { os.set({ palette: false, help: false }); return; }
      if (os.get().palette) return;
      const k = e.key.toLowerCase();
      if (k === '/') { e.preventDefault(); os.set({ palette: true }); }
      else if (k === '?') os.set({ help: !os.get().help });
      else if (k === 'i') cmds.find((c) => c.id === 'invert')!.run();
      else if (k === 'm') cmds.find((c) => c.id === 'motion')!.run();
      else if (k === 't') cmds.find((c) => c.id === 'tunnel')!.run();
      else if (k === 'a') cmds.find((c) => c.id === 'replay-allow')!.run();
      else if (k === 'd') cmds.find((c) => c.id === 'replay-deny')!.run();
      else if (/^[1-9]$/.test(k)) { const s = SECTIONS[Number(k) - 1]; if (s) scrollToId(s[0]); }
    };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, [cmds]);
}

export function Toasts() {
  const [items, setItems] = useState<{ id: number; m: string }[]>([]);
  useEffect(() => onToast((m) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, m }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 2400);
  }), []);
  return (
    <div className="toasts" role="status" aria-live="polite">
      <AnimatePresence>{items.map((t) => <motion.p key={t.id} initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ opacity: 0 }}>{t.m}</motion.p>)}</AnimatePresence>
    </div>
  );
}

export { toast };
