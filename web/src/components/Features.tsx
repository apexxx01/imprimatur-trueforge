// Two features that complement the three instruments:
//  - GateSim: choose any two commits. A recorded pair replays the real captured run. Any other pair gets the
//    same answer the real gate gives when nothing has been measured: refused, no evidence on file.
//  - Certificate: a SHA-256 hash chain over the real run artifacts, computed in the viewer's browser, downloadable.
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useInView } from 'motion/react';
import { allowRun, denyRun, history, raw, type LogLine } from '../data';
import { copy, toast } from '../lib/os';
import { LogoTile } from './Logo';

const RECORDED: Record<string, typeof allowRun> = { '9dce782>8f388b6': allowRun, '8f388b6>9dce782': denyRun };

export function GateSim() {
  const commits = history.map((c) => c.hash);
  const [base, setBase] = useState('8f388b6');
  const [fix, setFix] = useState('9dce782');
  const [key, setKey] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const inView = useInView(box, { once: true, margin: '-20% 0px' });
  const run = RECORDED[`${base}>${fix}`];
  const cmd = `node scripts/imprimatur.ts ../demo-repo ${base} ${fix}`;

  useEffect(() => {
    const on = (e: Event) => {
      const m = (e as CustomEvent).detail as 'allow' | 'deny';
      if (m === 'allow') { setBase('9dce782'); setFix('8f388b6'); } else { setBase('8f388b6'); setFix('9dce782'); }
      setKey((k) => k + 1);
    };
    addEventListener('imprimatur:replay', on);
    return () => removeEventListener('imprimatur:replay', on);
  }, []);

  const lines: LogLine[] = run
    ? run.lines
    : [
        { t: '+00s', text: `IMPRIMATUR  ../demo-repo  ${base} -> ${fix}`, tone: 'plain' },
        { t: '+00s', text: 'apply_fix called; checking clearance for this exact commit pair', tone: 'meta' },
        { t: '+00s', text: `REFUSED by Imprimatur: no evidence on file for ${base} -> ${fix}; run the evidence gate first. No action was taken.`, tone: 'deny' },
      ];
  const verdict = run ? run.verdict : ['REFUSED. No action was taken: nothing has been measured for this pair.', 'Run it for real with the command below, then the gate can decide.'];
  const tone = run === allowRun ? 'allow' : 'deny';

  return (
    <div className="gatesim">
      <div className="gatesim__ctl">
        <fieldset>
          <legend className="label">[ Ship ]</legend>
          <div className="picker">
            {commits.map((c) => (
              <button key={c} aria-pressed={fix === c} onClick={() => { setFix(c); setKey((k) => k + 1); }}>
                <span className="mono">{c}</span><span>{history.find((h) => h.hash === c)!.subject}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="label">[ Over ]</legend>
          <div className="picker picker--row">
            {commits.map((c) => (
              <button key={c} aria-pressed={base === c} onClick={() => { setBase(c); setKey((k) => k + 1); }}><span className="mono">{c}</span></button>
            ))}
          </div>
        </fieldset>
        <p className="gatesim__src">{run ? 'Recorded live run, replayed unedited.' : 'No live run recorded for this pair. This is exactly what the real gate answers.'}</p>
        <button className="cmdline" onClick={() => copy(cmd, 'Command copied')} aria-label={`Copy command: ${cmd}`}><span>$</span> {cmd} <em>copy</em></button>
      </div>

      <div className="win" ref={box} role="log" aria-live="polite" aria-label="Gate output">
        <div className="win__bar"><span className="win__dots" aria-hidden="true"><i /><i /><i /></span><span className="mono">gate :: {base} → {fix}</span><button onClick={() => setKey((k) => k + 1)}>Replay</button></div>
        <div className="win__body">
          {inView && (
            <AnimatePresence mode="wait">
              <motion.div key={`${base}-${fix}-${key}`} initial="hide" animate="show" exit={{ opacity: 0, transition: { duration: 0.12 } }} variants={{ show: { transition: { staggerChildren: 0.14 } } }}>
                {lines.map((l, i) => (
                  <motion.p key={i} className={`tl tl--${l.tone}`} variants={{ hide: { opacity: 0, x: -8 }, show: { opacity: 1, x: 0 } }}>
                    <span className="tl__t">{l.t}</span><span className="tl__x">{l.text.length > 220 ? l.text.slice(0, 220) + '…' : l.text}</span>
                  </motion.p>
                ))}
                <motion.div className={`verdict verdict--${tone}`} variants={{ hide: { opacity: 0, scale: 0.98 }, show: { opacity: 1, scale: 1, transition: { duration: 0.35 } } }}>
                  <span className="verdict__stamp" aria-hidden="true">{tone === 'allow' ? 'CLEARED' : 'REFUSED'}</span>
                  {verdict.map((v, i) => <p key={i}>{v.length > 260 ? v.slice(0, 260) + '…' : v}</p>)}
                </motion.div>
              </motion.div>
            </AnimatePresence>
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ certificate */

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

interface Link { name: string; hash: string; prev: string }

export function Certificate() {
  const [chain, setChain] = useState<Link[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    (async () => {
      // Each link hashes (previous hash + artifact), so changing any artifact changes every link after it.
      const items: [string, unknown][] = [['execution', raw.execution], ['evidence', raw.evidence], ['report.allow', raw.reportAllow], ['report.deny', raw.reportDeny]];
      let prev = '0'.repeat(64);
      const out: Link[] = [];
      for (const [name, v] of items) { const hash = await sha256(prev + JSON.stringify(v)); out.push({ name, hash, prev }); prev = hash; }
      setChain(out);
    })().catch((e) => setErr(`Hashing unavailable in this browser (${String(e).slice(0, 60)}). Serve over https or localhost.`));
  }, []);

  useEffect(() => {
    const dl = () => {
      if (!chain) { toast('Certificate is still being hashed'); return; }
      const cert = {
        imprimatur: 'let it be printed',
        subject: { repo: 'demo-repo', base: '9dce782', fix: '8f388b6' },
        verdict: 'CLEARED: all 4 sufficiency checks passed on measured evidence',
        chain,
        head: chain[chain.length - 1].hash,
        note: 'Hashes computed in the viewer\'s browser over the exact artifacts this page renders.',
      };
      const url = URL.createObjectURL(new Blob([JSON.stringify(cert, null, 2)], { type: 'application/json' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: 'imprimatur-certificate-9dce782-8f388b6.json' });
      a.click(); URL.revokeObjectURL(url);
      toast('Certificate downloaded');
    };
    addEventListener('imprimatur:download', dl);
    return () => removeEventListener('imprimatur:download', dl);
  }, [chain]);

  const head = chain?.[chain.length - 1].hash;
  return (
    <div className="cert">
      <div className="cert__seal">
        <LogoTile size={88} />
        <p className="cert__word">Imprimatur</p>
        <p className="label">[ let it be printed ]</p>
        <p className="cert__subject mono">demo-repo · 9dce782 → 8f388b6</p>
        <p className="cert__verdict">Cleared on measured evidence</p>
        <p className="cert__head mono" title={head}>{head ? `${head.slice(0, 16)}…${head.slice(-8)}` : err ? 'unavailable' : 'hashing'}</p>
        <div className="cert__btns">
          <button className="btn btn--solid" onClick={() => dispatchEvent(new Event('imprimatur:download'))} disabled={!chain}>Download certificate</button>
          {head && <button className="btn btn--ghost" onClick={() => copy(head, 'Chain head copied')}>Copy hash</button>}
        </div>
      </div>
      <ol className="chain" aria-label="SHA-256 hash chain">
        {err && <li className="chain__err">{err}</li>}
        {(chain ?? []).map((l) => (
          <li key={l.name}>
            <span className="label">{l.name}</span>
            <code className="chain__h">{l.hash}</code>
            <span className="chain__p mono">prev {l.prev.slice(0, 12)}…</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
