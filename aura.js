// The living light. One small offscreen WebGL canvas flows like ink in water (domain-warped noise, evolving
// through a third dimension, so it never loops). Each frame it is drawn into every visible canvas.aura on the page.
// It lives outside #app: screens re-render with innerHTML, and the light never restarts.
//
//   <canvas class="aura" data-aura="rim|fill|level|track|blob" data-key="..." data-level="0..1" data-lit>
//   data-key remembers a vessel's level between renders, so liquid moves from where it was.
//   Without data-lit a vessel holds still, quiet liquid and costs nothing once it settles.
//
// Reactions: Aura.stir() typing, Aura.bloom(el) reveal, Aura.swell() got it, Aura.sink() missed, Aura.flood(el) session done.

(() => {
  const SIZE = 144;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const phone = matchMedia('(pointer: coarse), (max-width: 700px)');
  const wins = document.getElementsByClassName('aura'); // live list: new screens are picked up by themselves
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const mix = (a, b, k) => a + (b - a) * k;
  const smooth = k => { k = clamp(k); return k * k * (3 - 2 * k); };

  // ---------- the shader ----------
  const VERT = 'attribute vec2 p;varying vec2 v;void main(){v=p*.5+.5;gl_Position=vec4(p,0.,1.);}';
  const FRAG = `precision highp float;varying vec2 v;
uniform float T,stir,lift,dark;
vec3 m3(vec3 x){return x-floor(x*(1./289.))*289.;}vec4 m4(vec4 x){return x-floor(x*(1./289.))*289.;}
vec4 pm(vec4 x){return m4(((x*34.)+1.)*x);}
float sn(vec3 w){const vec2 C=vec2(1./6.,1./3.);vec3 i=floor(w+dot(w,C.yyy)),x0=w-i+dot(i,C.xxx);
 vec3 g=step(x0.yzx,x0.xyz),l=1.-g,i1=min(g.xyz,l.zxy),i2=max(g.xyz,l.zxy);
 vec3 x1=x0-i1+C.xxx,x2=x0-i2+C.yyy,x3=x0-.5;i=m3(i);
 vec4 p=pm(pm(pm(i.z+vec4(0.,i1.z,i2.z,1.))+i.y+vec4(0.,i1.y,i2.y,1.))+i.x+vec4(0.,i1.x,i2.x,1.));
 vec3 ns=.142857142857*vec3(2.,.5,1.)-vec3(0.,1.,0.);ns=vec3(2./7.,.5/7.-1.,1./7.);
 vec4 j=p-49.*floor(p*ns.z*ns.z),x_=floor(j*ns.z),y_=floor(j-7.*x_),x=x_*ns.x+ns.yyyy,y=y_*ns.x+ns.yyyy,h=1.-abs(x)-abs(y);
 vec4 b0=vec4(x.xy,y.xy),b1=vec4(x.zw,y.zw),s0=floor(b0)*2.+1.,s1=floor(b1)*2.+1.,sh=-step(h,vec4(0.));
 vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy,a1=b1.xzyw+s1.xzyw*sh.zzww;
 vec3 p0=vec3(a0.xy,h.x),p1=vec3(a0.zw,h.y),p2=vec3(a1.xy,h.z),p3=vec3(a1.zw,h.w);
 vec4 n=1.79284291400159-.85373472095314*vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3));p0*=n.x;p1*=n.y;p2*=n.z;p3*=n.w;
 vec4 m=max(.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.);m*=m;
 return 42.*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));}
float f2(vec3 p){return sn(p)*.80+sn(p*1.8+vec3(7.1,3.3,1.7))*.20;}
vec3 pal(float d){
 vec3 c=mix(vec3(.996,.984,.918),vec3(.729,.902,.831),smoothstep(.06,.26,d));
 c=mix(c,vec3(.404,.875,.851),smoothstep(.22,.41,d));c=mix(c,vec3(.047,.722,.796),smoothstep(.36,.54,d));
 c=mix(c,vec3(.008,.494,.714),smoothstep(.50,.68,d));c=mix(c,vec3(.004,.243,.584),smoothstep(.64,.84,d));
 return mix(c,vec3(.008,.090,.341),smoothstep(.84,1.06,d));}
void main(){
 vec2 u=v*.86;float w=.66+stir*.45;
 // warp the space twice: the first current carries the second, the second carries the color
 vec2 q=vec2(f2(vec3(u*.95,T)),f2(vec3(u*.95+5.2,T*1.07+9.)));
 vec2 r=vec2(sn(vec3(u*1.1+q*w+1.7,T*.83+3.)),sn(vec3(u*1.1+q*w+8.3,T*.91+21.)));
 float f=f2(vec3(u*.8+r*w*.62,T*.6+40.));
 float d=.50+(.5-v.y)*.82+(v.x-.5)*.26+f*.34+r.x*.12;
 d=mix(d,.37+(d-.5)*.34+r.y*.06,clamp(lift*.72,0.,.86))+dark*(.40+.10*r.x);
 gl_FragColor=vec4(pal(clamp(d,.02,1.08)),1.);}`;

  const src = document.createElement('canvas'); src.width = src.height = SIZE;
  // Windows draw from this plain copy, so the GPU is read once per frame however many windows are open.
  const mid = document.createElement('canvas'); mid.width = mid.height = SIZE; const mg = mid.getContext('2d');
  let gl = null, U = null, ok = false;
  function init() {
    ok = false;
    try {
      gl = gl || src.getContext('webgl', { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: true, powerPreference: 'low-power' });
      if (!gl || gl.isContextLost()) return;
      const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw gl.getShaderInfoLog(o); return o; };
      const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw 0;
      gl.useProgram(pr); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const a = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
      U = {}; ['T', 'stir', 'lift', 'dark'].forEach(n => U[n] = gl.getUniformLocation(pr, n));
      gl.viewport(0, 0, SIZE, SIZE); ok = true;
    } catch { ok = false; }
  }

  // ---------- mood: what the light is feeling ----------
  // Each value chases its target, so a new reaction always blends into the one before it.
  let T = 30 + Math.random() * 400, clock = 0; // a different sea every visit
  const mood = { stir: 0, lift: 0, dark: 0, glow: 0 }, aim = { stir: 0, lift: 0, dark: 0, glow: 0 };
  const FALL = { stir: 1.6, lift: 1.5, dark: 1.05, glow: 2.6 }, RISE = { stir: 9, lift: 11, dark: 9, glow: 16 };
  function feel(dt) {
    for (const k in mood) {
      aim[k] *= Math.exp(-dt * FALL[k]);
      mood[k] += (aim[k] - mood[k]) * (1 - Math.exp(-dt * RISE[k]));
      if (aim[k] < .002 && mood[k] < .002) aim[k] = mood[k] = 0;
    }
    T += dt * (.034 + mood.stir * .16 + mood.lift * .20 + mood.dark * .10);
  }
  const lively = () => mood.stir + mood.lift + mood.dark + mood.glow > .01 || fx;

  // ---------- windows ----------
  const memory = new Map();  // data-key -> { level, v, tilt, tv }
  const state = new WeakMap(); // canvas -> { seen, w, h, settled, m }
  const seenBy = window.IntersectionObserver ? new IntersectionObserver(es => { es.forEach(e => { const s = state.get(e.target); if (s) s.seen = e.isIntersecting; }); wake(); }, { rootMargin: '40px' }) : null;
  function adopt(c) {
    let s = state.get(c); if (s) return s;
    const key = c.dataset.key, level = +c.dataset.level || 0;
    let m = key && memory.get(key);
    if (!m) { m = { level: reduce.matches ? level : 0, v: 0, tilt: 0, tv: 0 }; if (key) memory.set(key, m); }
    if (key === 'track' && level < m.level - .25) m.level = level; // a new session starts with its own track
    if (reduce.matches) m.level = level;
    s = { seen: true, w: 0, h: 0, settled: false, m, level, lit: c.hasAttribute('data-lit') || c.dataset.aura === 'rim', mode: c.dataset.aura, ctx: c.getContext('2d') };
    state.set(c, s); if (seenBy) seenBy.observe(c);
    return s;
  }
  function measure(c, s) {
    const w = c.clientWidth, h = c.clientHeight, r = Math.min(2, window.devicePixelRatio || 1);
    if (w !== s.w || h !== s.h || r !== s.r) { s.w = w; s.h = h; s.r = r; c.width = Math.round(w * r); c.height = Math.round(h * r); s.settled = false; }
    return w && h;
  }
  // Liquid: the level is a spring, and its motion tips the surface, which rocks until it calms.
  function pour(s, dt) {
    const m = s.m, n = Math.max(1, Math.ceil(dt / .012)), h = dt / n;
    for (let i = 0; i < n; i++) {
      m.v += ((s.level - m.level) * 62 - m.v * 11.5) * h; m.level += m.v * h;
      m.tv += (-m.tilt * 92 - m.tv * 3.6 + m.v * 46) * h; m.tilt += m.tv * h;
    }
    m.tilt = clamp(m.tilt, -1, 1);
    const still = Math.abs(s.level - m.level) < .0006 && Math.abs(m.v) < .001 && Math.abs(m.tilt) < .004 && Math.abs(m.tv) < .02;
    if (still) { m.level = s.level; m.v = m.tilt = m.tv = 0; }
    return still;
  }
  function quiet(g, w, h) { const l = g.createLinearGradient(0, 0, 0, h); l.addColorStop(0, '#B4CBCB'); l.addColorStop(1, '#86A9B3'); return l; }
  function paint(c, s, dt) {
    const g = s.ctx, w = s.w, h = s.h, m = s.m, mode = s.mode;
    g.setTransform(s.r, 0, 0, s.r, 0, 0); g.clearRect(0, 0, w, h); g.imageSmoothingQuality = 'high';
    const ink = (x, y, W, H) => { if (s.lit) g.drawImage(mid, x, y, W, H); else { g.fillStyle = quiet(g, w, h); g.fillRect(x, y, W, H); } };
    if (mode === 'rim' || mode === 'fill') {
      ink(0, 0, w, h);
      if (mood.glow > .01) { g.globalAlpha = mood.glow * .75; g.fillStyle = '#E9FFF6'; g.fillRect(0, 0, w, h); g.globalAlpha = 1; }
      return true;
    }
    if (mode === 'blob') { blob(g, w, h, s.level); return true; }
    const still = reduce.matches ? (m.level = s.level, true) : pour(s, dt);
    const L = clamp(m.level); if (L <= .001) return still;
    const idle = s.lit && !reduce.matches ? 1 : 0;
    g.beginPath();
    if (mode === 'track') {
      // the liquid's front edge bulges and leans as it arrives
      const x = L * w, b = Math.min(h * .55, x), lean = m.tilt * h * 1.5 + idle * Math.sin(clock * 1.3) * h * .05;
      g.moveTo(0, 0); g.lineTo(x - b + lean, 0);
      g.bezierCurveTo(x + lean * .3 + b * .25, 0, x - lean * .3 + b * .25, h, x - b - lean, h); g.lineTo(0, h);
    } else {
      const amp = Math.min(w * .035, 3.2) * idle, y = h * (1 - L), tip = m.tilt * w * .42, e = Math.min(1, Math.min(L, 1 - L) * 8);
      g.moveTo(0, h);
      for (let i = 0; i <= 16; i++) { const k = i / 16; g.lineTo(k * w, y + e * (tip * (k - .5) * 2 + m.tilt * w * .10 * Math.sin(k * 9 + clock * 9) + amp * Math.sin(k * 5.2 + clock * 1.25) + amp * .5 * Math.sin(k * 8.7 - clock * .9))); }
      g.lineTo(w, h);
    }
    g.closePath(); g.save(); g.clip();
    if (mode === 'track') ink(-h, -h * 1.6, Math.max(w * 1.05, h * 4), h * 4.2);
    else { const H = Math.max(w * 1.25, h * .62 + L * h * .38); ink(-w * .1, h - H, w * 1.2, H); }
    g.restore();
    return still && !s.lit;
  }
  // Three drops that merge and part. The outline is where their combined pull crosses a threshold.
  function blob(g, w, h, part) {
    const t = clock * .33, S = Math.min(w, h), grow = .86 + .22 * part + mood.lift * .10 - mood.dark * .08;
    const D = [[.37 + .05 * Math.sin(t * 1.1), .57 + .04 * Math.cos(t * .9), .196], [.655 + .05 * Math.sin(t * .8 + 2), .60 + .05 * Math.sin(t * 1.2 + 1), .166], [.58 + .07 * Math.cos(t * .7 + 1), .33 + .05 * Math.sin(t * .95 + 4), .138]]
      .map(a => [a[0] * w, a[1] * h, a[2] * S * grow]);
    const cx = (D[0][0] + D[1][0] + D[2][0]) / 3, cy = (D[0][1] + D[1][1] + D[2][1]) / 3, N = 72, P = [];
    const field = (x, y) => { let f = 0; for (const d of D) f += (d[2] * d[2]) / ((x - d[0]) ** 2 + (y - d[1]) ** 2 + 1); return f; };
    for (let i = 0; i < N; i++) {
      const a = i / N * 2 * Math.PI, ca = Math.cos(a), sa = Math.sin(a); let lo = 0, hi = S * .5;
      for (let k = 0; k < 9; k++) { const r = (lo + hi) / 2; field(cx + ca * r, cy + sa * r) > 1 ? lo = r : hi = r; }
      P.push([cx + ca * lo, cy + sa * lo]);
    }
    g.beginPath();
    for (let i = 0; i <= N; i++) { const a = P[i % N], b = P[(i + 1) % N], x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2; i ? g.quadraticCurveTo(a[0], a[1], x, y) : g.moveTo(x, y); }
    g.closePath();
    g.save(); g.shadowColor = `rgba(103,223,217,${.28 + mood.lift * .4})`; g.shadowBlur = S * .16 * (window.devicePixelRatio > 1 ? 2 : 1); g.fillStyle = '#0CB8CB'; g.fill(); g.restore();
    g.save(); g.clip(); g.drawImage(mid, w * .06, h * .06, w * .88, h * .88); g.restore();
  }

  // ---------- the overlay: bloom and flood ----------
  // One low-resolution canvas over the page (soft edges come free from the upscale). It never takes a click.
  const sky = document.createElement('canvas'); sky.id = 'auraSky'; sky.setAttribute('aria-hidden', 'true'); sky.hidden = true;
  let fx = null;
  const centre = el => { const r = el && el.getBoundingClientRect && el.getBoundingClientRect(); return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2, r: Math.max(r.width, r.height) / 2, h: r.height } : { x: innerWidth / 2, y: innerHeight / 2, r: 60, h: 60 }; };
  function over(kind, from, dur, to) {
    fx = { kind, from, to, t: 0, dur }; sky.className = kind; sky.style.opacity = ''; sky.hidden = false;
    const q = kind === 'flood' ? 5 : 3; sky.width = Math.ceil(innerWidth / q); sky.height = Math.ceil(innerHeight / q); fx.q = q; wake();
  }
  function drop(g, x, y, r, wob) { g.beginPath(); for (let i = 0; i <= 60; i++) { const a = i / 60 * 2 * Math.PI, R = r * (1 + wob * (Math.sin(a * 3 + clock * 2.1) * .5 + Math.sin(a * 5 - clock * 1.6) * .3 + Math.sin(a * 2 + T * 9) * .4)); g.lineTo(x + Math.cos(a) * R, y + Math.sin(a) * R); } g.closePath(); }
  function paintSky(dt) {
    const f = fx; f.t += dt; const k = f.t / f.dur, g = sky.getContext('2d'), w = innerWidth, h = innerHeight;
    if (k >= 1) { fx = null; sky.hidden = true; return; }
    g.setTransform(1 / f.q, 0, 0, 1 / f.q, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.clearRect(0, 0, w, h);
    if (f.kind === 'bloom') {
      // light wells up where the button was and spreads into the material
      const r = f.from.r * (.5 + 1.15 * (1 - Math.pow(1 - k, 3))), a = Math.sin(Math.PI * Math.pow(k, .55)) * .85;
      g.globalAlpha = a; g.drawImage(mid, 0, SIZE * .1, SIZE, SIZE * .5, f.from.x - r, f.from.y - r * .62, r * 2, r * 1.24); g.globalAlpha = 1;
      g.globalCompositeOperation = 'destination-in'; g.save(); g.translate(f.from.x, f.from.y); g.scale(1, .62);
      const l = g.createRadialGradient(0, 0, 0, 0, 0, r); l.addColorStop(0, 'rgba(0,0,0,.95)'); l.addColorStop(.45, 'rgba(0,0,0,.6)'); l.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = l; g.fillRect(-w * 2, -h * 4, w * 4, h * 8); g.restore();
    } else {
      // session done: it fills the screen once, then settles into the dial
      const to = f.to ? centre(f.to()) : f.from, R = Math.hypot(w, h) * 1.15, up = smooth(k / .36), down = smooth((k - .50) / .46);
      const x = mix(mix(f.from.x, w / 2, up), to.x, down), y = mix(mix(f.from.y, h / 2, up), to.y, down), r = k < .5 ? mix(f.from.r * .6, R, up * up) : mix(Math.hypot(w, h) * .75, to.r * .9, down);
      g.save(); drop(g, x, y, r, .16 * (1 - down)); g.clip();
      const bw = mix(w, to.r * 2, down), bh = mix(h, to.r * 2, down), big = Math.max(bw, bh, r * 2.3); g.drawImage(mid, x - big / 2, y - big / 2, big, big); g.restore();
      sky.style.opacity = k > .88 ? String(1 - (k - .88) / .12) : '1';
    }
  }

  // ---------- the loop ----------
  let raf = 0, last = 0, stillDone = false, fresh = false; // fresh: a new screen paints in its first frame
  function render() { gl.uniform1f(U.T, T); gl.uniform1f(U.stir, mood.stir); gl.uniform1f(U.lift, mood.lift); gl.uniform1f(U.dark, mood.dark); gl.drawArrays(gl.TRIANGLES, 0, 3); mg.drawImage(src, 0, 0); }
  function frame(now) {
    raf = 0;
    if (document.hidden || !ok) return;
    // phones: 30fps always. Elsewhere 60 while something is happening, 30 when it's only drifting.
    const gapMs = phone.matches || !(lively() || frame.busy) ? 1000 / 30 : 0;
    if (now - last < gapMs - 3 && !fresh) { raf = requestAnimationFrame(frame); return; }
    const dt = Math.min(.05, (now - last) / 1000 || .016); last = now; fresh = false; clock += dt;
    let any = false, busy = false; const todo = [];
    for (const c of wins) { const s = adopt(c); if (!s.seen || (s.settled && !s.lit)) continue; if (!measure(c, s)) continue; todo.push([c, s]); if (s.lit) any = true; }
    feel(dt);
    if (any || fx || !stillDone) { render(); stillDone = true; }
    for (const [c, s] of todo) { const calm = paint(c, s, dt); if (!s.on) { s.on = true; c.classList.add('on'); } if (!s.lit) s.settled = calm; if (s.m.v || s.m.tilt) busy = true; if (!calm) any = true; }
    if (fx) paintSky(dt);
    frame.busy = busy;
    if (reduce.matches) return;        // one still frame; wake() paints again when the screen changes
    if (any || fx || lively()) raf = requestAnimationFrame(frame);
  }
  function wake() { if (!raf && ok && !document.hidden) { raf = requestAnimationFrame(frame); } }

  // ---------- no WebGL: drifting, blurred CSS blobs in the same shapes ----------
  function plain() {
    document.documentElement.classList.add('no-gl');
    for (const c of [...wins]) if (!c.dataset.css) {
      c.dataset.css = 1;
      const lit = c.hasAttribute('data-lit') || c.dataset.aura === 'rim', s = document.createElement('span');
      s.className = `sea ${c.dataset.aura}${lit ? ' lit' : ''}`; s.setAttribute('aria-hidden', 'true'); s.style.setProperty('--lv', +c.dataset.level || 0);
      s.innerHTML = '<i></i><i></i><i></i>'; c.style.display = 'none'; c.after(s);
    }
  }

  const changed = () => { if (ok) { fresh = true; wake(); } else plain(); };
  new MutationObserver(changed).observe(document.getElementById('app'), { childList: true, subtree: true });
  document.addEventListener('visibilitychange', () => { last = performance.now(); wake(); });
  addEventListener('resize', () => { for (const c of wins) { const s = state.get(c); if (s) s.settled = false; } wake(); });
  addEventListener('pageshow', wake);
  reduce.addEventListener?.('change', () => { for (const c of wins) { const s = state.get(c); if (s) s.settled = false; } wake(); });
  // iPhones drop WebGL contexts in the background. Fall back at once, and come back when the context does.
  src.addEventListener('webglcontextlost', e => { e.preventDefault(); ok = false; plain(); });
  src.addEventListener('webglcontextrestored', () => {
    init(); if (!ok) return;
    document.documentElement.classList.remove('no-gl'); document.querySelectorAll('.sea').forEach(s => s.remove());
    for (const c of wins) { c.style.display = ''; delete c.dataset.css; const s = state.get(c); if (s) s.settled = false; }
    wake();
  });
  // Typing anywhere stirs it slightly.
  document.addEventListener('input', e => { if (e.target.matches('textarea,input[type=text],input[type=number]')) Aura.stir(); });

  const on = f => (...a) => { if (!reduce.matches && ok) { f(...a); wake(); } };
  window.Aura = {
    stir: on(() => { aim.stir = Math.min(.55, aim.stir + .16); }),
    bloom: on(el => { aim.glow = 1; aim.lift = Math.max(aim.lift, .55); over('bloom', centre(el), .62); }),
    swell: on(() => { aim.dark *= .3; aim.lift = 1.35; aim.stir = .5; }),
    sink: on(() => { aim.lift *= .2; aim.dark = 1.25; aim.stir = .25; }),
    flood: on((el, to) => { document.documentElement.classList.add('flooding'); setTimeout(() => document.documentElement.classList.remove('flooding'), 1500); aim.lift = 1; aim.stir = .8; over('flood', centre(el), 1.5, to); }),
    get frames() { return clock; }, get ok() { return ok; }, _src: mid, _gl: () => gl,
  };
  init(); document.body.appendChild(sky); changed();
})();
