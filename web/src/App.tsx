import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Lenis from 'lenis';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { AnimatePresence, motion, useInView } from 'motion/react';
import { Tunnel } from './components/Tunnel';
import { Hands, TIP_Y, type HandsHandle } from './components/Hands';
import { LogoTile } from './components/Logo';
import { Boot, Help, MenuBar, Palette, Scramble, StatusBar, Toasts, useShortcuts } from './components/Chrome';
import { Certificate, GateSim } from './components/Features';
import { after, allowReports, before, checks, ci, history, hunterModels, options, pct, prior, retryJs, zero } from './data';
import { os, scrollToId, useOs } from './lib/os';

gsap.registerPlugin(ScrollTrigger);

export default function App() {
  const { motion: moving } = useOs();
  const [booted, setBooted] = useState(() => {
    try { return sessionStorage.getItem('imprimatur.booted') === '1' || !os.get().motion; } catch { return true; }
  });
  useShortcuts();

  useEffect(() => {
    if (!moving) return;
    const lenis = new Lenis({ lerp: 0.085, wheelMultiplier: 0.95 });
    (window as any).__lenis = lenis;
    lenis.on('scroll', ScrollTrigger.update);
    const tick = (t: number) => lenis.raf(t * 1000);
    gsap.ticker.add(tick); gsap.ticker.lagSmoothing(0);
    return () => { gsap.ticker.remove(tick); lenis.destroy(); (window as any).__lenis = null; };
  }, [moving]);

  return (
    <>
      <Tunnel />
      <AnimatePresence>{!booted && <Boot onDone={() => setBooted(true)} />}</AnimatePresence>
      <a className="skip" href="#evidence">Skip to the evidence</a>
      <MenuBar />
      <main>
        <Hero ready={booted} />
        <Divider />
        <Telemetry />
        <Failure />
        <Evidence />
        <Loop />
        <Instruments />
        <section className="section" id="gate" aria-labelledby="gate-h">
          <Head label="The gate · live runs, unedited" idx="GATE" />
          <h2 id="gate-h" className="h2">Pick any change. Ask it to ship. Watch who <em>decides.</em></h2>
          <p className="body">An agent calls <code>apply_fix</code>, TrueForge pauses the call, and the gate answers from measured evidence. Recorded pairs replay the actual output of <code>scripts/imprimatur.ts</code>. Everything else gets the answer the real gate gives when nothing has been measured.</p>
          <GateSim />
        </section>
        <Hunter />
        <Band text="No evidence · no action" reverse />
        <section className="section" id="certificate" aria-labelledby="cert-h">
          <Head label="Receipts · computed in your browser" idx="CERT" />
          <h2 id="cert-h" className="h2">Every clearance comes with a <em>receipt.</em></h2>
          <p className="body">A SHA-256 chain over the exact run artifacts this page renders. Change one byte of any of them and every link after it changes.</p>
          <Certificate />
          <Limits />
        </section>
      </main>
      <Footer />
      <StatusBar />
      <Palette />
      <Help />
      <Toasts />
      <div className="scan" aria-hidden="true" />
      <div className="grain" aria-hidden="true" />
    </>
  );
}

/* ------------------------------------------------------------------ hero */

function Hero({ ready }: { ready: boolean }) {
  const root = useRef<HTMLElement>(null);
  const hands = useRef<HandsHandle>(null);

  useLayoutEffect(() => {
    if (!ready) return;
    const ctx = gsap.context(() => {
      const g = hands.current!.gap;
      if (!os.get().motion) { g.value = 0; return; }
      const tl = gsap.timeline({ defaults: { ease: 'expo.out' } });
      tl.from('.hero__eyebrow', { opacity: 0, y: 10, duration: 0.8 }, 0)
        .from('.hero h1 .w > span', { yPercent: 118, duration: 1.4, stagger: 0.06 }, 0.1)
        .to(g, { value: 0, duration: 2.8, ease: 'power3.inOut' }, 0.2)
        .from('.hero__tile', { scale: 0, rotate: -90, duration: 1.2, ease: 'back.out(2)' }, 1.6)
        .from('.hero__sub > *', { opacity: 0, y: 8, stagger: 0.08, duration: 0.8 }, 1.2)
        .from('.hero__ctas > *', { opacity: 0, y: 10, stagger: 0.08, duration: 0.8 }, 1.5);
      // scrolling away pulls the hands apart again
      gsap.to(g, { value: 0.55, ease: 'none', scrollTrigger: { trigger: root.current, start: 'top top', end: 'bottom top', scrub: true } });
      gsap.to('.hero__copy', { yPercent: -30, opacity: 0, ease: 'none', scrollTrigger: { trigger: root.current, start: 'top top', end: '70% top', scrub: true } });
    }, root);
    return () => ctx.revert();
  }, [ready]);

  const words = ['Nothing', 'ships', 'without'];
  return (
    <section className="hero" id="top" ref={root}>
      <div className="hero__copy">
        <p className="hero__eyebrow label">[ An autonomy gate for agents that touch real code ]</p>
        <h1 className="display">
          {words.map((w) => <span key={w}><span className="w"><span>{w}</span></span>{' '}</span>)}
          <span className="w"><span><em>proof.</em></span></span>
        </h1>
        <div className="hero__sub">
          <p>An agent asks to change a real codebase.</p>
          <p>Imprimatur measures the change first, then allows it or refuses it.</p>
          <p className="hero__sub-hi">The agent never gets the last word.</p>
        </div>
        <div className="hero__ctas">
          <button className="btn btn--solid" onClick={() => { scrollToId('gate'); setTimeout(() => dispatchEvent(new CustomEvent('imprimatur:replay', { detail: 'deny' })), 900); }}>Watch it refuse</button>
          <button className="btn btn--ghost" onClick={() => os.set({ palette: true })}><kbd>⌘K</kbd> Command</button>
        </div>
      </div>
      <div className="hero__stage">
        <Hands ref={hands} className="hero__hands" />
        <LogoTile size={76} className="hero__tile" style={{ top: `${TIP_Y * 100}%` }} />
      </div>
      <dl className="hero__ticker" aria-label="Headline numbers">
        <div><dt>Duplicate orders</dt><dd>{pct(before.mean)} → {pct(after.mean)}</dd></div>
        <div><dt>Requests per side</dt><dd>{before.requests.toLocaleString()}</dd></div>
        <div><dt>Cold reads agreeing</dt><dd>{prior.topCluster.found} of {prior.topCluster.of}</dd></div>
        <div><dt>Checks passed</dt><dd>{checks.filter((c) => c.pass).length} / {checks.length}</dd></div>
      </dl>
    </section>
  );
}

function Divider() {
  return <div className="neon" aria-hidden="true"><Band text="Autonomy without evidence is chaos with confidence" /></div>;
}

function Band({ text, reverse }: { text: string; reverse?: boolean }) {
  return (
    <div className={`band ${reverse ? 'band--rev' : ''}`} role="note" aria-label={text}>
      <div className="band__track" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => <span key={i}>{text}<LogoTile size={46} className="band__tile" /></span>)}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ telemetry bento */

function Telemetry() {
  const strong = hunterModels[0];
  return (
    <section className="section section--tight" id="telemetry" aria-label="Telemetry">
      <div className="bento">
        <Cell className="b-a" k="Before · 9dce782" v={pct(before.mean)} d={`${before.dups} duplicate orders in ${before.requests.toLocaleString()} requests`} big />
        <Cell className="b-b" k="After · 8f388b6" v={pct(after.mean)} d={`${after.dups} in ${after.requests.toLocaleString()}`} big inv />
        <Cell className="b-c" k="Upper bound after" v={`< ${pct(zero.perRequestUpper, 3)}`} d="per request, 95% confidence, one-sided" />
        <Cell className="b-d" k="Cold reads" v={`${prior.topCluster.found}/${prior.topCluster.of}`} d="agreement, not probability" />
        <Cell className="b-e" k="Tests that catch it" v={`${strong.discriminating}/${strong.runs}`} d={strong.model} />
        <Cell className="b-f" k="Trials" v={`${options.trials}×${options.requests}`} d={`seeds ${options.seed}-${options.seed + options.trials - 1}, ${options.slowRate * 100}% slow`} />
        <Cell className="b-g" k="Before mean, 95% interval" v={`${pct(ci.lower)}-${pct(ci.upper)}`} d="t-interval over trials" />
        <Cell className="b-h" k="Sufficiency" v={`${checks.filter((c) => c.pass).length}/${checks.length}`} d="checks passed" />
      </div>
    </section>
  );
}

function Cell({ k, v, d, big, inv, className }: { k: string; v: string; d: string; big?: boolean; inv?: boolean; className?: string }) {
  return (
    <div className={`cell ${big ? 'cell--big' : ''} ${inv ? 'cell--inv' : ''} ${className ?? ''}`}>
      <p className="label">[ {k} ]</p>
      <p className="cell__v"><Scramble text={v} /></p>
      <p className="cell__d">{d}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ failure */

function Failure() {
  const bug = history.find((c) => c.hash.startsWith('6c0a980'));
  const lines = retryJs.replace(/\n+$/, '').split('\n');
  const start = Math.max(0, lines.findIndex((l) => l.startsWith('export async function withRetry')));
  return (
    <section className="section" id="failure" aria-labelledby="fail-h">
      <Head label="The failure class" idx="BUG" />
      <div className="split">
        <div>
          <h2 id="fail-h" className="h2">Code that reads correctly, passes review, and fails only when it <em>runs.</em></h2>
          <p className="body">A payment retry races each attempt against a 60 ms timeout. The losing attempt is never cancelled, and every attempt creates its own order. A slow charge and its retry both succeed. One checkout, two orders.</p>
          {bug && (
            <figure className="quote">
              <blockquote>“{bug.body.split('. ').slice(0, 2).join('. ')}.”</blockquote>
              <figcaption className="mono">{bug.hash} · {bug.author} · {bug.date.slice(0, 10)}</figcaption>
            </figure>
          )}
        </div>
        <figure className="win" aria-label="src/retry.js as introduced in 6c0a980">
          <figcaption className="win__bar"><span className="win__dots" aria-hidden="true"><i /><i /><i /></span><span className="mono">src/retry.js @ 6c0a980</span><span className="tag">the bug</span></figcaption>
          <pre className="code">{lines.slice(start).map((l, i) => <span key={i} className={/Promise\.race|clearTimeout/.test(l) ? 'hot' : undefined}><b>{String(start + i + 1).padStart(2, ' ')}</b>{l || ' '}{'\n'}</span>)}</pre>
        </figure>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ evidence */

function Counter({ to }: { to: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: '-15% 0px' });
  const [v, setV] = useState(os.get().motion ? 0 : to);
  useEffect(() => {
    if (!inView || !os.get().motion) { setV(to); return; }
    const o = { v: 0 };
    const tw = gsap.to(o, { v: to, duration: 2, ease: 'expo.out', onUpdate: () => setV(o.v) });
    return () => { tw.kill(); };
  }, [inView, to]);
  return <span ref={ref}>{v.toFixed(2)}%</span>;
}

function Evidence() {
  const max = Math.max(...before.rates);
  const chart = useRef<HTMLDivElement>(null);
  const inView = useInView(chart, { once: true, margin: '-10% 0px' });
  return (
    <section className="section" id="evidence" aria-labelledby="ev-h">
      <Head label="Two quantities · never blended" idx="EVID" />
      <h2 id="ev-h" className="h2">The evidence is a <em>measurement,</em> not an opinion.</h2>
      <div className="numerals">
        <div><p className="label">[ Before · {before.commit} ]</p><p className="numeral"><Counter to={before.mean * 100} /></p></div>
        <div className="numerals__arrow" aria-hidden="true">→</div>
        <div className="numerals__after"><p className="label">[ After · {after.commit} ]</p><p className="numeral"><Counter to={after.mean * 100} /></p></div>
      </div>
      <div className="trials" ref={chart}>
        <p className="label">[ {options.trials} trials × {options.requests} requests · concurrency {options.concurrency} · {options.slowRate * 100}% slow calls ]</p>
        {[{ k: 'before', rates: before.rates, c: before.commit }, { k: 'after', rates: after.rates, c: after.commit }].map((row) => (
          <div className={`trials__row trials__row--${row.k}`} key={row.k}>
            <span className="mono">{row.c}</span>
            <div className="trials__bars" role="img" aria-label={`${row.k}: ${row.rates.map((r: number) => pct(r, 1)).join(', ')}`}>
              {row.rates.map((r: number, i: number) => (
                <motion.span key={i} className="bar" title={`seed ${options.seed + i}: ${pct(r)}`}
                  initial={{ scaleY: 0 }} animate={inView ? { scaleY: 1 } : {}}
                  transition={{ duration: 0.8, delay: i * 0.035 + (row.k === 'after' ? 0.5 : 0), ease: [0.16, 1, 0.3, 1] }}
                  style={{ height: `${Math.max((r / max) * 100, 2)}%` }}>
                  {row.k === 'before' && <i>{(r * 100).toFixed(1)}</i>}
                </motion.span>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="grid2">
        <article className="panel">
          <div className="phead"><span className="label">[ Quantity 1 · recon prior ]</span></div>
          <p className="panel__big">{prior.topCluster.found}<span> of </span>{prior.topCluster.of}</p>
          <p className="body">independent cold reads found the top hypothesis: <q>{prior.topCluster.title}</q>. An agreement count, not a probability. It never enters the safety decision.</p>
          {prior.tieSensitivity && <p className="note">{prior.tieSensitivity.note}</p>}
        </article>
        <article className="panel">
          <div className="phead"><span className="label">[ Quantity 2 · execution bounds ]</span></div>
          <ul className="bounds">
            <li><b>{pct(ci.lower)}-{pct(ci.upper)}</b><span>95% interval for the before mean (t-interval over trials)</span></li>
            <li><b>&lt; {pct(zero.perRequestUpper, 3)}</b><span>true per-request rate after, 95% confidence, one-sided, {zero.perRequestN.toLocaleString()} requests, independence assumed</span></li>
            <li><b>&lt; {pct(zero.perTrialUpper, 1)}</b><span>chance a 200-request trial shows any duplicate, 95% confidence, n = {zero.perTrialN}</span></li>
          </ul>
          <p className="note">Sampled conditions only, not production.</p>
        </article>
      </div>
      <ul className="checks" aria-label="Sufficiency checks">
        {checks.map((c) => (
          <li key={c.name} className={c.pass ? 'pass' : 'fail'}>
            <span className="checks__s">{c.pass ? 'PASS' : 'FAIL'}</span><span className="mono">{c.name}</span><span className="checks__d">{c.detail}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ------------------------------------------------------------------ loop (a real sequence) */

const STAGES = [
  ['Recon', 'Five independent cold reads. Hypotheses clustered and scored by how many reads found them.'],
  ['Execute', 'The repo’s own load test, in a throwaway git worktree, at the broken commit and at the fix. Same seeds.'],
  ['Measure', 'Before and after, every bound stated with its confidence level. Four pass/fail checks.'],
  ['Pause', 'TrueForge holds the agent’s tool call. The gate answers from evidence, never from the agent.'],
  ['Refuse', 'On a deny, the agent’s own words are discarded. What you read is written by code.'],
] as const;

function Loop() {
  return (
    <section className="section" id="loop" aria-labelledby="loop-h">
      <Head label="The loop · in order" idx="LOOP" />
      <h2 id="loop-h" className="h2">Five steps. The agent is trusted at <em>none</em> of them.</h2>
      <ol className="stages">
        {STAGES.map(([name, text], i) => (
          <li key={name}>
            <span className="stages__n mono">{String(i + 1).padStart(2, '0')}</span>
            <span className="stages__name"><Scramble text={name} trigger="hover" /></span>
            <span className="stages__t">{text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/* ------------------------------------------------------------------ instruments (asymmetric) */

const COPY: Record<string, { title: string; line: string }> = {
  'incident-reenactment': { title: 'Incident Reenactment', line: 'Proves the failure is real, then proves the fix removes it.' },
  'git-archaeologist': { title: 'Git Archaeologist', line: 'Explains why the code exists, quoting only the real git record.' },
  'test-gap-hunter': { title: 'Test Gap Hunter', line: 'Writes the missing test cold, then measures whether it catches the bug.' },
};

function Instruments() {
  const [a, b, c] = ['incident-reenactment', 'git-archaeologist', 'test-gap-hunter'].map((k) => allowReports.find((r) => r.instrument === k)!);
  const card = (r: typeof a, n: number, cls: string) => (
    <article className={`inst ${cls}`} key={r.instrument}>
      <header><span className="label">[ {r.kind} ]</span><span className={`stamp ${r.verdict === 'supported' ? '' : 'stamp--no'}`}>{r.verdict}</span></header>
      <h3 className="h3">{COPY[r.instrument].title}</h3>
      <p className="body">{COPY[r.instrument].line}</p>
      <ul className="claims">
        {r.claims.filter((x) => x.verified).slice(0, n).map((x, i) => (
          <li key={i}><p>{x.text.replace(/^Why it was written this way: /, '').slice(0, 240)}{x.text.length > 240 ? '…' : ''}</p><p className="claims__how mono">{x.how.slice(0, 140)}{x.how.length > 140 ? '…' : ''}</p></li>
        ))}
      </ul>
    </article>
  );
  return (
    <section className="section" id="instruments" aria-labelledby="ins-h">
      <Head label="Three instruments · one bug" idx="INST" />
      <h2 id="ins-h" className="h2">Every claim is <em>checked</em> by code before you see it.</h2>
      <div className="insts">{card(a, 4, 'inst--main')}{card(b, 2, 'inst--side')}{card(c, 3, 'inst--side')}</div>
    </section>
  );
}

/* ------------------------------------------------------------------ hunter */

function Hunter() {
  const [strong, weak] = hunterModels;
  return (
    <section className="section" id="hunter" aria-labelledby="hunt-h">
      <Head label="Same prompt · only the model changed" idx="HUNT" />
      <h2 id="hunt-h" className="h2">It never claimed a test it <em>didn’t</em> have.</h2>
      <p className="body">Each generated test runs five times on the broken commit and five on the fix. It counts only if it fails every time on the first and passes every time on the second.</p>
      <div className="duel">
        {[strong, weak].map((m, i) => (
          <div className={`duel__side ${i === 0 ? 'duel__side--inv' : ''}`} key={m.model}>
            <p className="label">[ {m.model} ]</p>
            <p className="duel__n">{m.discriminating}<span>/{m.runs}</span></p>
            <p className="duel__d">tests that catch the bug</p>
            <p className="mono duel__m">fail both {m.failsBoth} · pass both {m.passesBoth} · no test {m.noTest}</p>
            <p className="duel__v">{m.discriminating === m.runs ? 'Reported as closed. Measured, 5 of 5 each way.' : `Refused ${m.runs} of ${m.runs} times. Nothing fabricated.`}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ limits */

function Limits() {
  return (
    <>
      <div className="ledger">
        <div><h3>Grounded, not proven</h3><p>The archaeologist’s quotes are found verbatim in the git record. The prose around them is interpretation.</p></div>
        <div><h3>Sampled, not production</h3><p>Every bound describes the load test’s conditions: seeds {options.seed}-{options.seed + options.trials - 1}, {options.slowRate * 100}% slow calls, concurrency {options.concurrency}.</p></div>
        <div><h3>Agreement, not probability</h3><p>“{prior.topCluster.found} of {prior.topCluster.of} cold reads” counts readers. It is never turned into a confidence.</p></div>
        <div><h3>Deny is not enough</h3><p>TrueForge’s deny blocks one call. Imprimatur also refuses inside the tool and replaces the agent’s answer.</p></div>
      </div>
      <ol className="history" aria-label="demo-repo history">
        {history.map((c) => (
          <li key={c.hash} className={c.hash.startsWith('6c0a980') ? 'is-bug' : undefined}>
            <span className="mono">{c.hash}</span><span>{c.subject}</span><span className="mono">{c.author} · {c.date.slice(0, 10)}</span>
          </li>
        ))}
      </ol>
    </>
  );
}

function Footer() {
  return (
    <footer className="footer">
      <p className="footer__word" aria-hidden="true">IMPRIMATUR</p>
      <div className="footer__row">
        <p className="label">[ Latin: let it be printed. The approval a text needs before it may be published ]</p>
        <p className="label">Hands after Michelangelo, The Creation of Adam, c. 1512. Public domain</p>
      </div>
    </footer>
  );
}

function Head({ label, idx }: { label: string; idx: string }) {
  return <div className="shead"><span className="label">[ {label} ]</span><span className="shead__i mono">{idx}</span></div>;
}
