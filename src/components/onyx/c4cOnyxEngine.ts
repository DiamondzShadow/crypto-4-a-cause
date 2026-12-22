/* eslint-disable @typescript-eslint/ban-ts-comment, @typescript-eslint/no-explicit-any -- the design file's script, kept verbatim */
// @ts-nocheck
// The homepage flower, ported verbatim from the Onyx Office design file C4C-Site.dc.html (owner's design). A sunflower is
// drafted in 3D over ~10 s (construction guides, stem, leaves, seed disc, petals, one mint logo petal that pulses and
// turns white), then sways in the wind with drafting accents; its roots leave the hero and carry on behind the sections
// below, routed around the text (A*) and ending on the three ways' photographs; in "For charities" a garden grows on the
// checklist and the wind carries all but the logo flower away. Themes: Photo (default), Paper, Ink.
// Only change from the design file: the class extends React's Component (the design tool's DCLogic is the same API).
// The markup lives in components/onyx/C4COnyx.tsx, which subclasses this and renders the template.
import { Component } from "react";


/* The preview shows this page scaled, so measured boxes are turned back into page pixels. */
const __ps = (el) => { const s = el && el.closest && el.closest('[data-ps]'); return s ? parseFloat(s.getAttribute('data-ps')) || 1 : 1; };
const __box = (el) => { const r = el.getBoundingClientRect(), s = __ps(el); return { left: r.left / s, top: r.top / s, right: r.right / s, bottom: r.bottom / s, width: r.width / s, height: r.height / s, x: r.left / s, y: r.top / s }; };
const __pt = (e, k) => e[k] / __ps(e.currentTarget || e.target);
export class C4COnyxEngine extends Component<any, any> {
  rgb(h) { return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); }
  mixc(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  rng(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  componentDidMount() { this.alive = true; this.start(); }
  componentWillUnmount() {
    this.alive = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    if (this.rafA) cancelAnimationFrame(this.rafA);
    if (this.ro) this.ro.disconnect();
    if (this.rafR) cancelAnimationFrame(this.rafR);
    if (this.rro) this.rro.disconnect();
    if (this.rio) this.rio.disconnect();
    if (this.rafF) cancelAnimationFrame(this.rafF);
    if (this.rafRA) cancelAnimationFrame(this.rafRA);
    if (this.fro) this.fro.disconnect();
    if (this.fio) this.fio.disconnect();
  }
  componentDidUpdate(prev) { if ((prev.palette !== this.props.palette || prev.theme !== this.props.theme) && this.done) this.frame(1e9); }
  dark() { if (this._darkOverride != null) return this._darkOverride; return (this.props.theme ?? 'Photo') !== 'Paper'; }
  photo() { return (this.props.theme ?? 'Photo') === 'Photo'; }

  refFn() {
    if (!this._ref) this._ref = (el) => { this.cv = el; if (el) this.start(); };
    return this._ref;
  }
  anchorFn() {
    if (!this._aref) this._aref = (el) => { this.anchor = el; if (el) this.start(); };
    return this._aref;
  }

  start() {
    if (!this.cv || !this.anchor || this.started || !this.alive) return;
    this.started = true;
    if (window.ResizeObserver) {
      this.ro = new ResizeObserver(() => { if (this.done) this.frame(1e9); });
      this.ro.observe(this.anchor);
      if (this.cv.parentNode) this.ro.observe(this.cv.parentNode);
    }
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.reduce = reduce;
    this.play();
  }

  // The bloom: builds the flower over ~10 s, then hands over to the ongoing animation.
  play() {
    const reduce = this.reduce, END = 9700, t0 = performance.now();
    this.buildT0 = t0;
    // the mark beside the title fades in (and pulses) the moment the logo petal has loaded; then turns white
    clearTimeout(this._loT); clearTimeout(this._lwT);
    if (!reduce) {
      const tl = this.logoT();
      this._loT = setTimeout(() => { if (this.alive) this.setState({ logoOn: true }); }, tl);
      this._lwT = setTimeout(() => { if (this.alive) this.setState({ logoWhite: true }); }, tl + 2900);
    }
    const tick = (now) => {
      if (!this.alive) return;
      const ms = now - t0;
      if (reduce || ms >= END) {
        this.frame(1e9); this.done = true;
        if (reduce) this.setState({ logoOn: true, logoWhite: true });
        return;
      }
      this.frame(ms);
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  // The small replay mark at the hero's foot: runs the bloom again (the roots below stay as they are).
  replay() {
    if (!this.started || !this.alive) return;
    if (this.raf) cancelAnimationFrame(this.raf);
    if (this.rafA) cancelAnimationFrame(this.rafA);
    if (this.rafR) cancelAnimationFrame(this.rafR);
    this.raf = 0; this.rafA = 0; this.rafR = 0;
    this.done = false;
    this.setState({ logoOn: false, logoWhite: false });
    this.play();
    this.fieldReset();
    if (this._heroX) this._heroX.wall = this.buildT0 + (this._heroX.tMin || 0);
  }
  replayFn() {
    if (!this._replay) this._replay = () => this.replay();
    return this._replay;
  }

  pal() {
    const name = this.props.palette ?? 'White';
    const W = [255, 255, 255];
    if (name === 'White') {
      const dk = this.dark(), hi = dk ? [255, 255, 255] : [28, 26, 23], lo = dk ? [212, 209, 203] : [150, 144, 136];
      const s = (c, a) => 'rgba(' + c.join(',') + ',' + a + ')';
      return {
        petal: { dark: lo, light: hi, la: 0.72, dots: 0, gamma: 0.8, lift: 0.05, spec: 0 },
        disc: { dark: hi, light: hi, seam: true, pc: hi },
        flo: { inner: [lo, hi], mid: [lo, hi], outer: [lo, hi], la: 0.46, hiIn: '', hiOut: '', spike: s(hi, 0.45), tip: '' },
        green: { dark: lo, light: hi, la: 0.66, dots: 0, gamma: 0.9, lift: 0.02 },
        leaf: { dark: lo, light: hi, la: 0.7, dots: 0, gamma: 0.9, lift: 0.03 },
        hair: s(hi, 0.4), hairC: hi, acc: hi,
        logoInk: s(hi, 0.95), logoMint: dk ? 'rgba(118,240,168,0.95)' : 'rgba(40,150,98,0.95)'
      };
    }
    if (name === 'Brand gold') {
      return {
        petal: { dark: [178, 150, 92], light: [228, 210, 162], la: 0.55, dots: 0, gamma: 0.8, lift: 0.04, spec: 0.25 },
        disc: { dark: [96, 128, 112], light: [96, 128, 112], seam: true, pc: [96, 128, 112] },
        flo: { inner: [[92, 136, 114], [140, 176, 158]], mid: [[86, 106, 98], [124, 146, 136]], outer: [[196, 166, 102], [224, 202, 152]], la: 0.7, hiIn: 'rgba(120,160,140,0.45)', hiOut: 'rgba(196,166,102,0.7)', spike: 'rgba(196,166,102,0.6)', tip: 'rgba(206,176,110,0.85)' },
        green: { dark: [88, 126, 106], light: [158, 188, 172], la: 0.55, dots: 0, gamma: 0.9, lift: 0.02 },
        leaf: { dark: [84, 124, 102], light: [156, 188, 170], la: 0.55, dots: 0, gamma: 0.9, lift: 0.03 },
        hair: 'rgba(120,160,140,0.5)', hairC: [120, 160, 140], acc: [194, 156, 68]
      };
    }
    if (name === 'Monochrome') {
      const ink = this.dark() ? [241, 236, 227] : this.rgb('#2F5041'), m = (t) => this.mixc(ink, this.dark() ? [29, 27, 24] : W, t);
      return {
        petal: { dark: m(0.35), light: m(0.72), la: 0.55, dots: 0, gamma: 0.85, lift: 0.05, spec: 0.2 },
        disc: { dark: m(0.4), light: m(0.4), seam: true, pc: m(0.4) },
        flo: { inner: [m(0.3), m(0.55)], mid: [m(0.15), m(0.4)], outer: [m(0.45), m(0.7)], la: 0.7, hiIn: '', hiOut: '', spike: 'rgba(' + m(0.2).map((v) => v | 0).join(',') + ',0.5)', tip: '' },
        green: { dark: m(0.35), light: m(0.72), la: 0.55, dots: 0, gamma: 0.9, lift: 0.04 },
        leaf: { dark: m(0.35), light: m(0.72), la: 0.55, dots: 0, gamma: 0.9, lift: 0.04 },
        hair: 'rgba(' + m(0.3).map((v) => v | 0).join(',') + ',0.45)', hairC: m(0.4), acc: this.dark() ? [241, 236, 227] : [47, 80, 65]
      };
    }
    return {
      petal: { dark: [196, 152, 66], light: [240, 218, 156], la: 0.55, dots: 0, gamma: 0.75, lift: 0.04, spec: 0.25 },
      disc: { dark: [150, 120, 90], light: [150, 120, 90], seam: true, pc: [150, 120, 90] },
      flo: { inner: [[150, 148, 108], [188, 184, 144]], mid: [[132, 108, 82], [176, 152, 122]], outer: [[206, 168, 92], [236, 208, 144]], la: 0.7, hiIn: 'rgba(170,164,124,0.45)', hiOut: 'rgba(214,178,100,0.7)', spike: 'rgba(214,176,96,0.6)', tip: 'rgba(224,188,104,0.85)' },
      green: { dark: [112, 144, 98], light: [178, 202, 160], la: 0.55, dots: 0, gamma: 0.9, lift: 0.02 },
      leaf: { dark: [108, 142, 92], light: [176, 202, 156], la: 0.55, dots: 0, gamma: 0.9, lift: 0.03 },
      hair: 'rgba(150,178,134,0.5)', hairC: [150, 178, 134], acc: [212, 160, 56]
    };
  }

  // The Crypto 4 A Cause mark (outer droplet, inner droplet and the 4), traced from the logo: x across and y down,
  // in units of the mark's height, tip at y = 0; rows = the mark's left/right extent at 25 heights.
  logo() {
    if (this._logo) return this._logo;
    const rows = [[0, 0], [-0.0355, 0.0204], [-0.0602, 0.0359], [-0.0835, 0.0183], [-0.1054, 0.0946], [-0.1294, 0.1172], [-0.1528, 0.125], [-0.1754, 0.1045], [-0.2015, 0.1787], [-0.2227, 0.1681], [-0.2446, 0.1419], [-0.2708, 0.2395], [-0.292, 0.2409], [-0.3125, 0.2918], [-0.3245, 0.2451], [-0.3351, 0.3356], [-0.3386, 0.337], [-0.333, 0.3342], [-0.3231, 0.3243], [-0.3075, 0.3094], [-0.2878, 0.2882], [-0.2567, 0.2585], [-0.215, 0.2154], [-0.1528, 0.1568], [0, 0]];
    const rowAt = (ly) => {
      const f = Math.min(24, Math.max(0, ly * 24)), i = Math.min(23, Math.floor(f)), t = f - i;
      return [rows[i][0] + (rows[i + 1][0] - rows[i][0]) * t, rows[i][1] + (rows[i + 1][1] - rows[i][1]) * t];
    };
    this._logo = { ink: [[0.1514, 0.2945, 0.1306, 0.3218, 0.1095, 0.3598, 0.0906, 0.3882, 0.0364, 0.48, 0.0063, 0.5393, 0.0019, 0.557, 0.0024, 0.5661, 0.0126, 0.5746, 0.1699, 0.5779, 0.1783, 0.5803, 0.1813, 0.5837, 0.1834, 0.5923, 0.1835, 0.7007, 0.1857, 0.7104, 0.19, 0.7129, 0.194, 0.7118, 0.1967, 0.708, 0.2014, 0.6937, 0.2346, 0.6357, 0.2438, 0.5848, 0.2498, 0.5786, 0.266, 0.5716, 0.2764, 0.5637, 0.2929, 0.5406, 0.2951, 0.5313, 0.2844, 0.522, 0.2509, 0.5202, 0.2438, 0.5146, 0.2415, 0.506, 0.2395, 0.4472, 0.2381, 0.4428, 0.2311, 0.4361, 0.1967, 0.436, 0.1879, 0.4393, 0.1857, 0.4431, 0.1827, 0.5113, 0.1767, 0.5182, 0.1534, 0.5211, 0.094, 0.523, 0.087, 0.5169, 0.0857, 0.5121, 0.1048, 0.4788, 0.1239, 0.4506, 0.1447, 0.4127, 0.1636, 0.3846, 0.1785, 0.3544, 0.1803, 0.3367, 0.1697, 0.3115, 0.1678, 0.3017, 0.1612, 0.2948], [-0.01, 0.0004, -0.0237, 0.0202, -0.0459, 0.0622, -0.0696, 0.0987, -0.1158, 0.188, -0.137, 0.2204, -0.1729, 0.2882, -0.1967, 0.325, -0.2437, 0.4151, -0.2719, 0.4603, -0.3045, 0.5245, -0.3197, 0.5596, -0.3262, 0.5924, -0.3344, 0.62, -0.337, 0.6392, -0.3379, 0.6737, -0.3355, 0.698, -0.3261, 0.7304, -0.3196, 0.7633, -0.29, 0.8283, -0.2786, 0.8491, -0.2672, 0.8645, -0.2077, 0.9237, -0.1928, 0.9362, -0.1765, 0.946, -0.1342, 0.9675, -0.1034, 0.9805, -0.0658, 0.9882, -0.0334, 0.9976, 0.0107, 0.9995, 0.0351, 0.9975, 0.0673, 0.9883, 0.0955, 0.9835, 0.1494, 0.9634, 0.2023, 0.9303, 0.2621, 0.8714, 0.2744, 0.8564, 0.3023, 0.8116, 0.321, 0.763, 0.3346, 0.7125, 0.3377, 0.6486, 0.3342, 0.6144, 0.3321, 0.6104, 0.3232, 0.607, 0.3184, 0.6083, 0.2941, 0.6545, 0.268, 0.6952, 0.2369, 0.7543, 0.2017, 0.8061, 0.1568, 0.8519, 0.1385, 0.868, 0.1006, 0.8888, 0.0695, 0.9013, 0.0457, 0.9057, 0.0182, 0.9138, -0.0009, 0.9158, -0.0199, 0.9134, -0.0841, 0.8959, -0.1271, 0.8748, -0.1469, 0.8612, -0.1992, 0.8089, -0.2152, 0.785, -0.2361, 0.7421, -0.2417, 0.7189, -0.2436, 0.6647, -0.2416, 0.6202, -0.2386, 0.6011, -0.2187, 0.5474, -0.1911, 0.5017, -0.1513, 0.4253, -0.1279, 0.3886, -0.0814, 0.2997, -0.0626, 0.2716, -0.0243, 0.1995, -0.0007, 0.1628, 0.0342, 0.0949, 0.0369, 0.0783, 0.0311, 0.0614, 0.0048, 0.011, -0.0051, 0.0004]], mint: [[0.0819, 0.1508, 0.073, 0.1552, -0.1691, 0.5758, -0.1814, 0.6025, -0.1896, 0.636, -0.1912, 0.6704, -0.1826, 0.7188, -0.1712, 0.7459, -0.1482, 0.7838, -0.1243, 0.8086, -0.0921, 0.8313, -0.0651, 0.8433, -0.0269, 0.8527, 0.0026, 0.8544, 0.0369, 0.8512, 0.0701, 0.8421, 0.0968, 0.8294, 0.1209, 0.8124, 0.1489, 0.7845, 0.1743, 0.7482, 0.1828, 0.7273, 0.1789, 0.6862, 0.1796, 0.5872, 0.1731, 0.58, 0.1634, 0.5795, 0.1558, 0.5855, 0.1529, 0.5953, 0.0938, 0.6979, 0.08, 0.7182, 0.0591, 0.7389, 0.0337, 0.7528, 0.0098, 0.7575, -0.0095, 0.7572, -0.0283, 0.7523, -0.046, 0.7441, -0.0617, 0.7326, -0.0782, 0.7148, -0.0879, 0.698, -0.0952, 0.6749, -0.0963, 0.6604, -0.0937, 0.6412, -0.0788, 0.6049, 0.1137, 0.2757, 0.1247, 0.2539, 0.1275, 0.2358, 0.1223, 0.2178, 0.0923, 0.1616]], rowAt };
    return this._logo;
  }

  data() {
    if (this.sf) return this.sf;
    const r = this.rng(17), TAU = Math.PI * 2, petals = [], bracts = [], florets = [], hairs = [];
    const pet = (th, L, W, h0, delay, k) => {
      const short = r() < 0.12 ? 0.92 : 1;
      return { th: th + (r() - 0.5) * k, L: L[0] * short + L[1] * r(), W: W[0] + W[1] * r(), m: 0.45 + 0.25 * r(), droop: 0.03 + 0.14 * r(), curl: (r() - 0.5) * 0.5, tw: (r() - 0.5) * 0.4, asym: 0.03 + 0.1 * r(), lean: (r() - 0.5) * 0.1, h0: h0 + (r() - 0.5) * 0.012, delay };
    };
    for (let k = 0; k < 21; k++) {
      const p = pet(k * TAU / 21, [0.62, 0.18], [0.115, 0.035], -0.018, 0, 0.1);
      if (k === 14) Object.assign(p, { logo: true, th: k * TAU / 21, L: 0.6, droop: 0.05, curl: 0, tw: 0, asym: 0, lean: 0, h0: 0.02 });
      petals.push(p);
    }
    for (let k = 0; k < 13; k++) petals.push(pet(k * TAU / 13 + TAU / 26, [0.5, 0.14], [0.105, 0.03], 0.014, 260, 0.1));
    petals.forEach((p) => { p.delay += (((p.th % TAU) + TAU) % TAU) / TAU * 650; if (p.logo) p.delay = -1080; });
    for (let k = 0; k < 44; k++) bracts.push({ th: k * TAU / 44 + (r() - 0.5) * 0.05, row: k % 2, L: 0.16 + 0.08 * r(), W: 0.055 + 0.015 * r() });
    const N = 1500, GA = Math.PI * (3 - Math.sqrt(5));
    for (let k = 0; k < N; k++) florets.push({ k, q: Math.sqrt((k + 0.5) / N), ang: k * GA, j1: r(), j2: r() });
    for (let k = 0; k < 280; k++) hairs.push({ s: r(), a: r() * TAU, len: 0.022 + 0.025 * r() });
    this.sf = { petals, bracts, florets, hairs, N };
    return this.sf;
  }

  // Builds the flower as primitives (hollow facets and fine strokes) in a 480x600 local frame,
  // each with the time (ms) at which it is drawn in. kind 'static' = everything but the petals; 'petals' = petals at time ms.
  build(kind, ms, P, ext, wind) {
    const TAU = Math.PI * 2;
    const cl = (x) => Math.min(1, Math.max(0, x));
    const io = (x) => { x = cl(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
    const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const rotZ = (v, g) => [v[0] * Math.cos(g) - v[1] * Math.sin(g), v[0] * Math.sin(g) + v[1] * Math.cos(g), v[2]];
    const rgbS = (c) => 'rgb(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ')';
    const rgbaS = (c, a) => 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + cl(a).toFixed(3) + ')';
    const white = [255, 255, 255], NONE = 'rgba(0,0,0,0)';

    const S = 118, CX = 240, CY = 250, F = 7, pitch = 0.25, cp = Math.cos(pitch), sp = Math.sin(pitch);
    const Lv = norm([-0.5, -0.55, 0.67]), Hv = norm([Lv[0], Lv[1] - cp, Lv[2] + sp]);
    const B = { qt: [], qx: [], qd: [], qs: [], qdot: [], qtr: [], qp: [], edges: [] };

    // optional turn of the whole plant about its upright axis (the field's tumbling flowers are drawn from several sides)
    const Yw = this._yaw || 0, cYw = Math.cos(Yw), sYw = Math.sin(Yw);
    const yawP = (p) => (Yw ? [p[0] * cYw - p[1] * sYw, p[0] * sYw + p[1] * cYw, p[2]] : p);
    const grid = (nu, nv, pt, mat, aoF, trF, edgeKind) => {
      const n = nu * nv;
      const X = new Float32Array(n), Y = new Float32Array(n), Z = new Float32Array(n), SX = new Float32Array(n), SY = new Float32Array(n), D = new Float32Array(n);
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
        const p = yawP(pt(i, j)), k = i * nv + j;
        const d = p[1] * cp - p[2] * sp, f = F / (F + d);
        X[k] = p[0]; Y[k] = p[1]; Z[k] = p[2]; D[k] = d;
        SX[k] = CX + p[0] * S * f;
        SY[k] = CY - (p[2] * cp + p[1] * sp) * S * f;
      }
      for (let i = 0; i < nu - 1; i++) for (let j = 0; j < nv - 1; j++) {
        const a = i * nv + j, b = a + nv, c = b + 1, e = a + 1;
        const ux = X[c] - X[a], uy = Y[c] - Y[a], uz = Z[c] - Z[a];
        const vx = X[e] - X[b], vy = Y[e] - Y[b], vz = Z[e] - Z[b];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;
        const diff = Math.abs(nx * Lv[0] + ny * Lv[1] + nz * Lv[2]);
        const ao = aoF ? aoF(i, j) : 1;
        const sh = cl(ao * (0.2 + 0.8 * diff) + (mat.lift || 0));
        let col = this.mixc(mat.dark, mat.light, 0.85 * Math.pow(sh, mat.gamma || 1));
        if (mat.spec) col = this.mixc(col, white, Math.min(0.3, mat.spec * Math.pow(Math.abs(nx * Hv[0] + ny * Hv[1] + nz * Hv[2]), 28)));
        B.qt.push(0);
        B.qx.push(SX[a], SY[a], SX[b], SY[b], SX[c], SY[c], SX[e], SY[e]);
        B.qd.push((D[a] + D[b] + D[c] + D[e]) / 4);
        B.qs.push(mat.seam ? NONE : rgbaS(col, mat.la));
        B.qdot.push(mat.dots && (i + j) % mat.dots === 0 ? rgbaS(this.mixc(col, mat.dark, 0.3), Math.min(1, mat.la + 0.15)) : '');
        B.qtr.push(trF ? trF(i, j) : 0);
        B.qp.push(rgbS(mat.seam ? mat.pc : col));
      }
      if (edgeKind) {
        const ep = [];
        for (let i = 0; i < nu; i++) ep.push(SX[i * nv], SY[i * nv]);
        for (let i = nu - 1; i >= 0; i--) ep.push(SX[i * nv + nv - 1], SY[i * nv + nv - 1]);
        B.edges.push({ p: ep, kind: edgeKind });
        if (mat.outline) {
          const side = (j) => {
            for (let i = 0; i < nu - 1; i++) {
              const a = i * nv + j, b = (i + 1) * nv + j;
              B.qt.push(1);
              B.qx.push(SX[a], SY[a], SX[b], SY[b], 0, 0, 0, 0);
              B.qd.push((D[a] + D[b]) / 2 - 0.006);
              B.qs.push(mat.outline); B.qdot.push(''); B.qp.push(mat.outline);
              B.qtr.push((trF ? trF(i, j) : 0) + 250);
            }
          };
          side(0);
          side(nv - 1);
        }
      }
    };
    const proj = (p0) => { const p = yawP(p0), d = p[1] * cp - p[2] * sp, f = F / (F + d); return [CX + p[0] * S * f, CY - (p[2] * cp + p[1] * sp) * S * f, d]; };
    const pushQuad = (ps, stroke, dot, bias, tr, pc) => {
      let ds = 0;
      B.qt.push(0);
      ps.forEach((p) => { const s = proj(p); B.qx.push(s[0], s[1]); ds += s[2]; });
      B.qd.push(ds / 4 - bias); B.qs.push(stroke); B.qdot.push(dot || ''); B.qtr.push(tr); B.qp.push(pc);
    };
    const pushLine = (a, b, stroke, dot, bias, tr, pc) => {
      const s1 = proj(a), s2 = proj(b);
      B.qt.push(1);
      B.qx.push(s1[0], s1[1], s2[0], s2[1], 0, 0, 0, 0);
      B.qd.push((s1[2] + s2[2]) / 2 - bias); B.qs.push(stroke); B.qdot.push(dot || ''); B.qtr.push(tr); B.qp.push(pc);
    };

    const SF = this.data(), Rd = 0.5, MINT = this.dark() ? 'rgba(118,240,168,0.85)' : 'rgba(34,140,92,0.85)';
    const Hc = [0, 0.05, 0.62], nH = norm([-0.2, -0.9, 0.38]);
    const e1 = norm(cross([0, 0, 1], nH)), e2 = cross(nH, e1);
    const HS = 1.35, HP = (a, b, h) => [0, 1, 2].map((k) => Hc[k] + (e1[k] * a + e2[k] * b + nH[k] * h) * HS);

    if (kind === 'petals') {
      // Two whorls of droplet petals (after the logo's petal): pointed at the disc, round at the outer end; drawn base to tip, then unfurled in a sweep.
      SF.petals.forEach((pp0) => {
        // On idle, wind: a slow gust sweeps across the head and each petal lifts, twists and sways a touch on its own phase.
        let pp = pp0;
        if (wind && wind.a > 0) {
          const W = wind.t, gust = 0.55 + 0.45 * Math.sin(W * 0.41) * Math.sin(W * 0.23 + 1.1);
          const ph = Math.cos(pp0.th - 0.6) * 1.8 + pp0.th * 0.37, f1 = Math.sin(W * 1.9 - ph), f2 = Math.sin(W * 3.1 + pp0.th * 2.3);
          const k = wind.a * (pp0.logo ? 0.6 : 1);
          pp = Object.assign({}, pp0, {
            droop: pp0.droop + k * (0.04 * gust * f1 + 0.01 * f2),
            curl: (pp0.curl || 0) + k * 0.16 * gust * f2,
            tw: (pp0.tw || 0) + k * 0.12 * gust * f1,
            th: pp0.th + k * 0.02 * gust * Math.sin(W * 1.3 - ph)
          });
        }
        if (pp.logo && this._inkLogo) pp = Object.assign({}, SF.petals[13], { th: pp.th, delay: pp.delay, logo: false });
        const t0 = 5600 + pp.delay * 1.2;
        const o = pp.logo ? io((ms - (t0 + 250)) / 1450) : io((ms - (t0 + 400)) / 2400), be = (1 - o) * 1.25, cb = Math.cos(be), sb = Math.sin(be);
        const ct = Math.cos(pp.th), st = Math.sin(pp.th);
        if (pp.logo) {
          // The logo petal: the mark itself, in lines, on a clear backing shaped like its silhouette.
          const LG = this.logo(), L = pp.L;
          const place = (lx, ly) => {
            const along = L * ly, across = L * lx, hb = pp.h0 - pp.droop * ly * ly - 0.05 * lx * lx;
            const a = ct * Rd * 0.94 + ct * cb * along - st * across - ct * sb * hb;
            const b = st * Rd * 0.94 + st * cb * along + ct * across - st * sb * hb;
            return HP(a, b, sb * along + cb * hb);
          };
          // after the neon pulse the mint fades to white, keeping about a tenth of the mint as a tint
          const mintC = this.dark() ? [118, 240, 168] : [34, 140, 92], wK = Math.min(1, Math.max(0, this._logoWhiteK || 0));
          const markC = this.mixc(mintC, this.mixc(P.petal.light, mintC, 0.1), wK);
          const skin = Object.assign({}, P.petal, { la: 0.34, outline: this._inkLogo ? rgbaS(P.petal.light, 0.7) : wK > 0 ? rgbaS(markC, 0.85) : MINT });
          grid(11, 7, (i, j) => { const ly = i / 10, row = LG.rowAt(ly); return place(row[0] + (row[1] - row[0]) * j / 6, ly); }, skin, null, (i) => t0 + i / 10 * 700, 'petal');
          B.edges[B.edges.length - 1].th = pp.th;
          const lineInk = rgbaS(P.petal.light, 0.95), lineMint = this._inkLogo ? lineInk : rgbaS(markC, 0.95);
          [[LG.ink, lineInk], [LG.mint, lineMint]].forEach((set) => set[0].forEach((c) => {
            for (let k = 0; k < c.length; k += 2) {
              const k2 = (k + 2) % c.length;
              const pa = place(c[k], c[k + 1]), pb = place(c[k2], c[k2 + 1]);
              pushLine(pa, pb, set[1], '', 0.012, t0 + 150 + c[k + 1] * 900, rgbS(P.petal.light));
              B.qt[B.qt.length - 1] = 3;
              if (set[0] === LG.mint) { const qa = proj(pa), qb = proj(pb); (B.logoMint || (B.logoMint = [])).push(qa[0], qa[1], qb[0], qb[1]); }
            }
          }));
          return;
        }
        grid(10, 7, (i, j) => {
          const tt = Math.PI * i / 9, u = (1 - Math.cos(tt)) / 2, v = -1 + j / 3;
          const side = v < 0 ? 1 - pp.asym : 1 + pp.asym;
          const w = pp.W * Math.sin(tt) * Math.pow(Math.sin(tt / 2), pp.m) * side;
          const ac0 = v * w + pp.lean * pp.L * u * u, tw = pp.tw * u, across = ac0 * Math.cos(tw);
          const hb = pp.h0 - pp.droop * u * u + pp.curl * 0.06 * Math.sin(Math.PI * u) - 0.045 * v * v * Math.sin(Math.PI * u) + 0.004 * Math.cos(v * Math.PI * 3) * Math.sin(Math.PI * u) + ac0 * Math.sin(tw) * 0.5;
          const along = pp.L * u;
          const a = ct * Rd * 0.94 + ct * cb * along - st * across - ct * sb * hb;
          const b = st * Rd * 0.94 + st * cb * along + ct * across - st * sb * hb;
          return HP(a, b, sb * along + cb * hb);
        }, Object.assign({}, P.petal, { outline: rgbaS(P.petal.light, 0.7) }), (i) => 0.68 + 0.32 * Math.sqrt((1 - Math.cos(Math.PI * i / 9)) / 2), (i) => t0 + i / 9 * 700, 'petal');
        B.edges[B.edges.length - 1].th = pp.th;
      });
      return B;
    }

    // Stem: an angular six-sided stalk in straight segments, kinked at jointed nodes, bending back into the head; drawn in from the ground up.
    const P0 = [Hc[0] - nH[0] * 0.2 * HS, Hc[1] - nH[1] * 0.2 * HS, Hc[2] - nH[2] * 0.2 * HS];
    const P1 = [P0[0] + 0.02, P0[1] + 0.28, P0[2] - 0.25], P2 = [0.08, 0.3, -1.5], P3 = [0.02, 0.18, -3.4];
    const bzs = (s) => { const u = 1 - s; return [0, 1, 2].map((k) => u * u * u * P0[k] + 3 * u * u * s * P1[k] + 3 * u * s * s * P2[k] + s * s * s * P3[k]); };
    const NODES = [0, 0.16, 0.34, 0.52, 0.7, 0.86, 1], KN = NODES.map(bzs);
    // Sharp, alternating kinks at every joint: side to side and forward/back in depth.
    const lerp3 = (a, b, t) => [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t);
    KN[2] = [0.24, 0.3, -0.85];
    KN[4] = [-0.14, 0.26, -1.9];
    KN[6] = [0.04, 0.2, -3.0];
    KN[1] = lerp3(KN[0], KN[2], 0.5);
    KN[3] = lerp3(KN[2], KN[4], 0.5);
    KN[5] = lerp3(KN[4], KN[6], 0.5);
    {
      // Carry the stalk on down to the bottom of the page (local y = 600 + ext), as one more straight segment.
      const yTarget = 600 + (ext || 0), last = KN[KN.length - 1], sy = (z) => proj([last[0], last[1], z])[1];
      if (sy(last[2]) < yTarget) {
        let lo = last[2], hi = last[2] - 30;
        for (let it = 0; it < 40; it++) { const mid = (lo + hi) / 2; if (sy(mid) < yTarget) lo = mid; else hi = mid; }
        NODES.push(1 + (last[2] - hi) / 3.4);
        KN.push([0.03, 0.16, hi]);
      }
    }
    const SMAX = NODES[NODES.length - 1], BASE = KN[KN.length - 1];
    B.base = proj(BASE).slice(0, 2);
    const bz3 = (s) => {
      let k = 0;
      while (k < NODES.length - 2 && s > NODES[k + 1]) k++;
      const f = (s - NODES[k]) / (NODES[k + 1] - NODES[k]);
      return [0, 1, 2].map((q) => KN[k][q] + (KN[k + 1][q] - KN[k][q]) * f);
    };
    const stemR = (s) => {
      let bump = 1;
      NODES.forEach((ns) => {
        if (ns <= 0 || ns >= SMAX) return;
        const d = Math.abs(s - ns);
        if (d <= 0.0121) bump = Math.max(bump, 1.3); else if (d <= 0.0241) bump = Math.max(bump, 1.13);
      });
      return (0.05 + 0.035 * (s / SMAX)) * bump;
    };
    const frameAt = (s) => {
      const a = bz3(Math.max(0, s - 0.01)), b = bz3(Math.min(SMAX, s + 0.01));
      const T = norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), N1 = norm(cross(T, [1, 0, 0])), N2 = cross(T, N1);
      return [bz3(s), T, N1, N2];
    };
    const stemT = (s) => 1400 + (1 - s / SMAX) * 1700;
    // Rows: an even spacing plus crisp steps at each joint, so the collars read as cut bands.
    const ROWS = [];
    for (let s = 0; s <= SMAX + 1e-6; s += 0.045) ROWS.push(Math.min(SMAX, s));
    NODES.forEach((ns) => { if (ns > 0 && ns < SMAX) [-0.024, -0.012, 0, 0.012, 0.024].forEach((o) => ROWS.push(ns + o)); });
    ROWS.push(SMAX);
    ROWS.sort((a, b) => a - b);
    for (let i = ROWS.length - 1; i > 0; i--) if (ROWS[i] - ROWS[i - 1] < 0.004) ROWS.splice(i, 1);
    // Cross-section: a hexagon with bevelled corners (12 sides: six wide faces, six narrow bevels).
    const CS = [];
    for (let k = 0; k < 6; k++) CS.push(k * TAU / 6 - 0.16, k * TAU / 6 + 0.16);
    CS.push(CS[0] + TAU);
    const stemPt = (s, ang) => {
      const fr = frameAt(s), rad = stemR(s), a = ang + (s / SMAX) * 1.4;
      return [0, 1, 2].map((k) => fr[0][k] + (fr[2][k] * Math.cos(a) + fr[3][k] * Math.sin(a)) * rad);
    };
    grid(ROWS.length, CS.length, (i, j) => stemPt(ROWS[i], CS[j]), P.green, null, (i) => stemT(ROWS[i]));
    const RIDGE = rgbaS(P.green.light, 0.55);
    for (let k = 0; k < 12; k += 2) {
      for (let i = 0; i < ROWS.length - 1; i++) pushLine(stemPt(ROWS[i], CS[k]), stemPt(ROWS[i + 1], CS[k]), RIDGE, '', 0.004, stemT(ROWS[i]) + 200, RIDGE);
    }
    {
      const ep = [];
      for (let i = 0; i <= 40; i++) { const q = proj(bz3(SMAX * (1 - i / 40))); ep.push(q[0], q[1]); }
      B.edges.push({ p: ep, kind: 'stem' });
    }
    SF.hairs.forEach((hr0) => {
      if (hr0.s < 0.04) return;
      const hr = { s: hr0.s * SMAX, a: hr0.a, len: hr0.len };
      const fr = frameAt(hr.s), rad = stemR(hr.s) * 0.92, ca = Math.cos(hr.a), sa = Math.sin(hr.a);
      const rd = [0, 1, 2].map((k) => fr[2][k] * ca + fr[3][k] * sa);
      const base = [0, 1, 2].map((k) => fr[0][k] + rd[k] * rad);
      const dir = norm([0, 1, 2].map((k) => rd[k] * 0.85 - fr[1][k] * 0.5));
      pushLine(base, [0, 1, 2].map((k) => base[k] + dir[k] * hr.len), P.hair, '', 0, stemT(hr.s) + 350, P.hairC);
    });

    // Leaves: petiole, then a broad heart-shaped serrated blade drawn in from stalk to tip.
    const G = [];
    B.guides = G;
    const guide = (pts, t0, dur, dash) => {
      const flat = [];
      pts.forEach((p) => { const q = proj(p); flat.push(q[0], q[1]); });
      G.push({ p: flat, t0, dur, dash: !!dash });
    };
    const gPts = (m, f) => { const a = []; for (let i = 0; i <= m; i++) a.push(f(i / m)); return a; };
    guide(gPts(40, (u) => bz3(SMAX * (1 - u))), 700, 1500, true);
    B.rootStart = B.qt.length;
    if (!this._noRoots) {
      // Roots: tapering wireframe tubes whose rings and lengthwise lines keep the stem's ~0.045 grid spacing. They drop
      // steeply through the ground under the hero; where they leave the hero's bottom edge, the sections below carry them on
      // (rootsPlan), routed around the text. rootX hands those exit points over: ring centres, radius, faces and timing.
      const rr = this.rng(53), tubes = [], STEP = 0.045, SPEED = 420;
      const CUT = 600 + (ext || 0) + 150;
      const grow = (p0, aim, len, depth, t, r0, main) => {
        const pts = [p0], ts = [t];
        let q = p0, dir = norm([aim[0] * 0.22, aim[1] * 0.22, -1]);
        const n = Math.max(4, Math.round(len / STEP));
        for (let k = 1; k <= n; k++) {
          const w = 0.05;
          dir = norm([dir[0] * (1 - w) + aim[0] * w + (rr() - 0.5) * 0.07, dir[1] * (1 - w) + aim[1] * w + (rr() - 0.5) * 0.05, dir[2] * (1 - w) + aim[2] * w + (rr() - 0.5) * 0.05]);
          q = [q[0] + dir[0] * STEP, q[1] + dir[1] * STEP, q[2] + dir[2] * STEP];
          pts.push(q);
          ts.push(t + k * STEP * SPEED);
          if (proj(q)[1] > CUT + 30) break;
          if (depth > 0 && k > 6 && rr() < 0.9 * STEP) {
            const g = (rr() < 0.5 ? -1 : 1) * (0.6 + rr() * 0.6), a2 = rotZ(aim, g);
            grow(q, norm([a2[0], a2[1], a2[2] - 0.3]), 0.3 + rr() * 0.4, depth - 1, ts[ts.length - 1], r0 * 0.55, false);
          }
        }
        tubes.push({ pts, ts, r0, main });
      };
      const MAIN = [[-0.93, 0.05, -0.36], [-0.8, -0.25, -0.55], [-0.55, 0.35, -0.76], [-0.2, -0.2, -0.96], [0.25, 0.3, -0.92], [0.75, -0.2, -0.63], [-0.96, -0.12, -0.26]];
      MAIN.forEach((m, k) => {
        const a = k / MAIN.length * TAU + 0.3;
        grow([BASE[0] + Math.cos(a) * 0.035, BASE[1] + Math.sin(a) * 0.035, BASE[2] - 0.01], norm(m), 3, 1, 300 + k * 70, 0.042, true);
      });
      const rootMat = Object.assign({}, P.green, { la: 0.5 });
      B.rootX = [];
      tubes.forEach((tb) => {
        const n = tb.pts.length, nv = Math.min(7, Math.max(3, Math.round(TAU * tb.r0 / STEP)));
        const Ts = [], N1s = [];
        for (let i = 0; i < n; i++) {
          const a = tb.pts[Math.max(0, i - 1)], b = tb.pts[Math.min(n - 1, i + 1)];
          Ts.push(norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]));
        }
        let N1 = norm(cross(Ts[0], Math.abs(Ts[0][2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]));
        for (let i = 0; i < n; i++) {
          const T = Ts[i], d = N1[0] * T[0] + N1[1] * T[1] + N1[2] * T[2];
          N1 = norm([N1[0] - T[0] * d, N1[1] - T[1] * d, N1[2] - T[2] * d]);
          N1s.push(N1);
        }
        // radius tapers over the tube's full (virtual) length, so the hero's share stays thick where it exits
        const radAt = (i) => tb.r0 * (tb.main ? 1 - 0.35 * i / Math.max(1, n - 1) : 1 - 0.85 * Math.pow(i / Math.max(1, n - 1), 0.8));
        const ringPt = (i, j) => {
          const p = tb.pts[i], T = Ts[i], A = N1s[i], Bv = cross(T, A), ang = j / nv * TAU + 0.4, rad = radAt(i);
          return [0, 1, 2].map((k) => p[k] + (A[k] * Math.cos(ang) + Bv[k] * Math.sin(ang)) * rad);
        };
        if (n >= 2) grid(n, nv + 1, ringPt, rootMat, null, (i) => tb.ts[i]);
        if (tb.main) {
          const cx = [], cy = [], rl = [];
          for (let i = 0; i < n; i++) { const q = proj(tb.pts[i]); cx.push(q[0]); cy.push(q[1]); rl.push(radAt(i) * S * F / (F + q[2])); }
          B.rootX.push({ cx, cy, rl, ts: tb.ts.slice(), nv });
        }
      });
    }
    B.rootEnd = B.qt.length;
    const leaf = (s, dir, L, t0) => {
      const fr = frameAt(s), c = fr[0], d = norm(dir), len = 0.36;
      const b = norm(cross(d, [0, 0, 1])), n = cross(b, d);
      grid(6, 6, (i, j) => {
        const u = i / 5, ang = j / 5 * TAU, rad = 0.022 * (1 - 0.3 * u);
        return [0, 1, 2].map((k) => c[k] + d[k] * len * u + (b[k] * Math.cos(ang) + n[k] * Math.sin(ang)) * rad);
      }, P.green, null, (i) => t0 + i / 5 * 300);
      const o = [0, 1, 2].map((k) => c[k] + d[k] * len);
      const a2 = norm([d[0], d[1], d[2] - 0.25]), b2 = norm(cross(a2, [0, 0, 1])), n2 = cross(b2, a2);
      guide([c, o, [0, 1, 2].map((k) => o[k] + a2[k] * L)], t0 - 450, 600, true);
      grid(18, 11, (i, j) => {
        const u = i / 17, v = -1 + j / 5, av = Math.abs(v);
        const w = L * 0.4 * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.6)), 0.75) + L * 0.16 * Math.pow(1 - u, 3);
        const x = u * 18, saw = 1 - 2 * (x - Math.floor(x));
        const across = v * w * (1 + 0.05 * saw * Math.pow(av, 4));
        const along = L * u - L * 0.18 * Math.pow(1 - u, 3) * Math.pow(av, 1.3) + 0.05 * L * av;
        const up = 0.12 * av * w - 0.42 * L * u * u + 0.03 * L * Math.sin(u * 11 + v * 2) * Math.pow(av, 3);
        return [0, 1, 2].map((k) => o[k] + a2[k] * along + b2[k] * across + n2[k] * up);
      }, Object.assign({}, P.leaf, { outline: rgbaS(P.leaf.light, 0.7) }), null, (i, j) => t0 + 300 + i / 17 * 1300 + Math.abs(-1 + j / 5) * 250, 'leaf');
    };
    leaf(0.52, [0.9, -0.35, 0.3], 0.95, 2500);
    leaf(0.7, [-0.88, -0.12, 0.35], 0.85, 2950);

    // Head: green back and bracts, the seed disc, ~1,500 seeds spiralling outward, stamens at the rim.
    const dome = (rho) => 0.035 * (1 - (rho / Rd) * (rho / Rd));
    guide([HP(-0.07, 0, 0.04), HP(0.07, 0, 0.04)], 2800, 300);
    guide([HP(0, -0.07, 0.04), HP(0, 0.07, 0.04)], 2950, 300);
    guide(gPts(72, (u) => HP(Rd * Math.cos(u * TAU), Rd * Math.sin(u * TAU), 0)), 3000, 700);
    guide(gPts(96, (u) => HP((Rd + 0.72) * Math.cos(u * TAU), (Rd + 0.72) * Math.sin(u * TAU), -0.02)), 3300, 900, true);
    for (let k0 = 0; k0 < 13; k0++) {
      const pts = [];
      for (let k = k0; k < SF.N; k += 13) {
        const fl = SF.florets[k], rho = Rd * fl.q;
        pts.push(HP(rho * Math.cos(fl.ang), rho * Math.sin(fl.ang), dome(rho) + 0.004));
      }
      guide(pts, 3400 + k0 * 40, 1000);
    }
    B.ring = [];
    for (let i = 0; i <= 160; i++) { const u = i / 160, q = proj(HP((Rd + 0.86) * Math.cos(u * TAU), (Rd + 0.86) * Math.sin(u * TAU), -0.02)); B.ring.push(q[0], q[1]); }
    B.ticks = [];
    for (let k = 0; k < 120; k++) {
      const u = k / 120, c0 = Math.cos(u * TAU), s0 = Math.sin(u * TAU);
      const q0 = proj(HP((Rd + 0.79) * c0, (Rd + 0.79) * s0, -0.02)), q1 = proj(HP((Rd + 0.825) * c0, (Rd + 0.825) * s0, -0.02));
      B.ticks.push(q0[0], q0[1], q1[0], q1[1]);
    }
    const flat = (m, f) => { const a = []; for (let i = 0; i <= m; i++) { const q = proj(f(i / m)); a.push(q[0], q[1]); } return a; };
    B.spirals = [];
    for (let k0 = 0; k0 < 13; k0++) {
      const f = [];
      for (let k = k0; k < SF.N; k += 13) {
        const fl = SF.florets[k], rho = Rd * fl.q, q = proj(HP(rho * Math.cos(fl.ang), rho * Math.sin(fl.ang), dome(rho) + 0.004));
        f.push(q[0], q[1]);
      }
      B.spirals.push(f);
    }
    B.rim = flat(96, (u) => HP(Rd * Math.cos(u * TAU), Rd * Math.sin(u * TAU), 0));
    B.ring2 = flat(180, (u) => HP((Rd + 0.93) * Math.cos(u * TAU), (Rd + 0.93) * Math.sin(u * TAU), -0.02));
    B.center = proj(HP(0, 0, 0.04)).slice(0, 2);
    SF.petals.forEach((pp) => {
      const ct = Math.cos(pp.th), st = Math.sin(pp.th);
      guide([HP(ct * Rd * 0.94, st * Rd * 0.94, 0), HP(ct * (Rd + pp.L), st * (Rd + pp.L), -0.02)], 5000 + pp.delay * 0.6, 450, true);
    });
    grid(7, 49, (i, j) => {
      const rho = Rd * (1 - i / 6), t = j / 48 * TAU;
      return HP(rho * Math.cos(t), rho * Math.sin(t), -0.03 - 0.17 * (1 - (rho / Rd) * (rho / Rd)));
    }, P.green, null, (i) => 3200 + (6 - i) / 6 * 500);
    SF.bracts.forEach((br) => {
      const ct = Math.cos(br.th), st = Math.sin(br.th), t0 = 3500 + (((br.th % TAU) + TAU) % TAU) / TAU * 600;
      grid(7, 5, (i, j) => {
        const u = i / 6, v = -1 + j / 2;
        const w = br.W * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.45)), 0.8) * (1 - 0.55 * u);
        const rr = Rd * (0.92 + 0.03 * br.row) + br.L * u * 0.9;
        const h = -0.03 - 0.025 * br.row - br.L * u * 0.45 - 0.05 * u * u + 0.01 * (1 - v * v);
        return HP(ct * rr - st * v * w, st * rr + ct * v * w, h);
      }, P.green, null, (i) => t0 + i / 6 * 300);
    });
    B.frontStart = B.qt.length; // everything from here (seed disc, rim, florets) sits in front of the petals
    grid(16, 73, (i, j) => {
      const rho = Rd * i / 15, t = j / 72 * TAU;
      return HP(rho * Math.cos(t), rho * Math.sin(t), dome(rho));
    }, P.disc, null, (i) => 3400 + i / 15 * 2400);
    const RIM = rgbaS(P.petal.light, 0.7);
    for (let i = 0; i < 96; i++) {
      const u0 = i / 96 * TAU, u1 = (i + 1) / 96 * TAU;
      pushLine(HP(Rd * Math.cos(u0), Rd * Math.sin(u0), 0.004), HP(Rd * Math.cos(u1), Rd * Math.sin(u1), 0.004), RIM, '', 0.025, 3000 + i / 96 * 700, RIM);
    }
    const ds = 0.25 + 0.75 * Math.abs(nH[0] * Lv[0] + nH[1] * Lv[1] + nH[2] * Lv[2]);
    SF.florets.forEach((fl) => {
      const rho = Rd * fl.q, ca = Math.cos(fl.ang), sa = Math.sin(fl.ang);
      const a = rho * ca, b = rho * sa, h = dome(rho) + 0.004;
      const outer = fl.q > 0.74, zone = fl.q < 0.32 ? P.flo.inner : outer ? P.flo.outer : P.flo.mid;
      const col = this.mixc(zone[0], zone[1], cl((0.25 + 0.6 * fl.j1) * ds + 0.1));
      const s = 0.0112 * (outer ? 1.15 : 1), tr = 3600 + fl.k / SF.N * 2600;
      pushQuad([
        HP(a + ca * s * 1.05, b + sa * s * 1.05, h), HP(a - sa * s * 0.95, b + ca * s * 0.95, h),
        HP(a - ca * s * 1.05, b - sa * s * 1.05, h), HP(a + sa * s * 0.95, b - ca * s * 0.95, h)
      ], rgbaS(col, P.flo.la), '', 0.02, tr, rgbS(col));
      if (fl.q > 0.8) {
        const jx = (fl.j2 - 0.5) * 0.01;
        pushLine(HP(a, b, h), HP(a + ca * 0.008 - sa * jx, b + sa * 0.008 + ca * jx, h + 0.03), P.flo.spike, '', 0.03, tr + 500, rgbS(zone[1]));
      }
    });
    return B;
  }

  // Paints prims back to front (idx already sorted): hollow facets with fine coloured edges, traced in over DRAW ms.
  paintPrims(g, A, idx, ms, HOLLOW, lwm) {
    const LW = lwm || 1, qt = A.qt, qx = A.qx, qs = A.qs, qdot = A.qdot, qtr = A.qtr, NONE = 'rgba(0,0,0,0)', DRAW = 600;
    for (let m = 0; m < idx.length; m++) {
      const k = idx[m], o = k * 8, a = (ms - qtr[k]) / DRAW;
      if (a < 1) {
        if (qs[k] === NONE) continue;
        g.lineWidth = (qt[k] === 3 ? 0.8 : qt[k] === 1 ? 0.55 : 0.5) * LW;
        g.strokeStyle = qs[k];
        g.beginPath();
        g.moveTo(qx[o], qx[o + 1]);
        if (qt[k] !== 0) {
          g.lineTo(qx[o] + (qx[o + 2] - qx[o]) * a, qx[o + 1] + (qx[o + 3] - qx[o + 1]) * a);
        } else {
          const seg = a * 4;
          for (let s = 0; s < 4 && s < seg; s++) {
            const i0 = o + s * 2, i1 = o + ((s + 1) % 4) * 2, f = Math.min(1, seg - s);
            g.lineTo(qx[i0] + (qx[i1] - qx[i0]) * f, qx[i0 + 1] + (qx[i1 + 1] - qx[i0 + 1]) * f);
          }
        }
        g.stroke();
        continue;
      }
      g.beginPath();
      g.moveTo(qx[o], qx[o + 1]);
      g.lineTo(qx[o + 2], qx[o + 3]);
      if (qt[k] !== 0) {
        g.lineWidth = (qt[k] === 3 ? 0.8 : 0.55) * LW;
        g.strokeStyle = qs[k];
        g.stroke();
        if (qdot[k]) { g.fillStyle = qdot[k]; g.fillRect(qx[o + 2] - 0.7, qx[o + 3] - 0.7, 1.4, 1.4); }
        continue;
      }
      g.lineTo(qx[o + 4], qx[o + 5]);
      g.lineTo(qx[o + 6], qx[o + 7]);
      g.closePath();
      g.fillStyle = HOLLOW;
      g.fill();
      if (qs[k] !== NONE) {
        g.lineWidth = 0.5 * LW;
        g.strokeStyle = qs[k];
        g.stroke();
      }
      if (qdot[k]) { g.fillStyle = qdot[k]; g.fillRect(qx[o] - 0.6, qx[o + 1] - 0.6, 1.2, 1.2); }
    }
  }

  layerCanvas(k, W, H) {
    if (!this[k]) this[k] = document.createElement('canvas');
    const v = this[k];
    if (v.width !== W || v.height !== H) { v.width = W; v.height = H; }
    const x = v.getContext('2d');
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, W, H);
    return x;
  }

  frame(ms) {
    const cv = this.cv, an = this.anchor;
    if (!cv || !an || !cv.parentNode) return;
    const lr = __box(cv.parentNode), ar = __box(an);
    if (lr.width < 2 || ar.width < 2) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const CW = Math.round(lr.width * dpr), CH = Math.round(lr.height * dpr);
    if (cv.width !== CW || cv.height !== CH) { cv.width = CW; cv.height = CH; }
    const ax = ar.left - lr.left, ay = ar.top - lr.top, ks = ar.width / 480;
    const GROUND = 96, extQ = Math.round(Math.max(0, (lr.height - GROUND - (ay + 600 * ks)) / ks) / 10) * 10;
    this._extQ = extQ;
    const origin = Math.round(ax + 240 * ks) + 'px ' + Math.round(ay + (600 + extQ) * ks) + 'px';
    this._ground = GROUND;
    const photoH = Math.round(lr.bottom - __box(cv.parentNode.parentNode.parentNode.parentNode).top) + 'px';
    if (!this.state || this.state.swayOrigin !== origin || this.state.photoH !== photoH) this.setState({ swayOrigin: origin, photoH });

    // Geometry: everything but the petals is fixed, so it is built once per colour scheme.
    const P = this.pal(), key = (this.props.palette ?? 'White') + '|' + this.dark() + '|' + extQ;
    if (!this._st || this._stKey !== key) { this._st = this.build('static', 0, P, extQ); this._stKey = key; }
    {
      const tl = ms < 1e8 ? (ms - this.logoT()) / 1000 : (performance.now() - (this.buildT0 || 0) - this.logoT()) / 1000, u = Math.min(1, Math.max(0, (tl - 2.9) / 1.3));
      this._logoWhiteK = this.reduce && ms >= 1e8 ? 1 : u * u * (3 - 2 * u);
    }
    const st = this._st, pe = this.build('petals', ms, P);
    // Where the roots leave the hero's bottom edge (x across the hero layer, direction, radius, time): the sections below
    // carry each one on from exactly there.
    const xKey = this._stKey + '|' + Math.round(lr.width) + '|' + Math.round(lr.height) + '|' + Math.round(ax) + '|' + Math.round(ay) + '|' + ks.toFixed(4);
    if (st.rootX && (!this._heroX || this._heroX.key !== xKey)) {
      const yB = (lr.height - ay) / ks, list = [];
      st.rootX.forEach((tb) => {
        for (let i = 0; i < tb.cy.length - 1; i++) {
          if (tb.cy[i] < yB && tb.cy[i + 1] >= yB) {
            const f = (yB - tb.cy[i]) / (tb.cy[i + 1] - tb.cy[i]), dx = tb.cx[i + 1] - tb.cx[i], dy = tb.cy[i + 1] - tb.cy[i], dl = Math.hypot(dx, dy) || 1;
            list.push({ xl: ax + (tb.cx[i] + dx * f) * ks, dx: dx / dl, dy: dy / dl, r: (tb.rl[i] + (tb.rl[i + 1] - tb.rl[i]) * f) * ks, nv: tb.nv, sp: dl * ks, t: tb.ts[i] + (tb.ts[i + 1] - tb.ts[i]) * f });
            break;
          }
        }
      });
      const tMin = list.length ? Math.min.apply(null, list.map((e) => e.t)) : 0;
      list.forEach((e) => { e.dt = e.t - tMin; });
      this._heroX = { key: xKey, list, layer: cv.parentNode, tMin, wall: (this.buildT0 || performance.now()) + tMin };
      this.rootsSync();
    }
    const qt = st.qt.concat(pe.qt), qx = st.qx.concat(pe.qx), qd = st.qd.concat(pe.qd), qs = st.qs.concat(pe.qs);
    const qdot = st.qdot.concat(pe.qdot), qtr = st.qtr.concat(pe.qtr), qp = st.qp.concat(pe.qp);
    const DK = this.dark(), n = qt.length, HOLLOW = this.photo() ? 'rgba(29,27,24,0.1)' : DK ? 'rgba(29,27,24,0.88)' : 'rgba(243,238,232,0.88)', NONE = 'rgba(0,0,0,0)', DRAW = 600;

    // The flower itself, painted back to front into its own layer: hollow facets with fine coloured edges.
    const PADT = 140, OW = Math.max(1, Math.round(480 * ks * dpr)), OH = Math.max(1, Math.round((PADT + 600 + extQ + 260) * ks * dpr));
    if (!this.off) this.off = document.createElement('canvas');
    const off = this.off;
    if (off.width !== OW || off.height !== OH) { off.width = OW; off.height = OH; }
    const g = off.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, OW, OH);
    g.setTransform(ks * dpr, 0, 0, ks * dpr, 0, PADT * ks * dpr);
    g.lineJoin = 'round';
    g.lineCap = 'round';
    const ALL = { qt, qx, qd, qs, qdot, qtr };
    if (ms >= 1e8 && st.frontStart != null) {
      // Finished: the flower is kept in three layers (behind the petals, the petals, in front of them) so the idle
      // wind can redraw the petals alone.
      const lk = this._stKey + '|' + OW + '|' + OH + '|' + HOLLOW;
      const geo = (x) => { x.setTransform(ks * dpr, 0, 0, ks * dpr, 0, PADT * ks * dpr); x.lineJoin = 'round'; x.lineCap = 'round'; return x; };
      if (this._lyKey !== lk || !this.lyBack) {
        const bi = [], fi = [], fs = st.frontStart;
        for (let k = 0; k < st.qt.length; k++) (k < fs ? bi : fi).push(k);
        bi.sort((p, q) => st.qd[q] - st.qd[p]);
        fi.sort((p, q) => st.qd[q] - st.qd[p]);
        this.paintPrims(geo(this.layerCanvas('lyBack', OW, OH)), st, bi, ms, HOLLOW);
        this.paintPrims(geo(this.layerCanvas('lyFront', OW, OH)), st, fi, ms, HOLLOW);
        this._lyKey = lk;
      }
      const pi = pe.qt.map((v, k) => k).sort((p, q) => pe.qd[q] - pe.qd[p]);
      this.paintPrims(geo(this.layerCanvas('lyPet', OW, OH)), pe, pi, ms, HOLLOW);
      this._ly = { OW, OH, ks, dpr, PADT, HOLLOW, ext: extQ };
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(this.lyBack, 0, 0);
      g.drawImage(this.lyPet, 0, 0);
      g.drawImage(this.lyFront, 0, 0);
      g.setTransform(ks * dpr, 0, 0, ks * dpr, 0, PADT * ks * dpr);
    } else {
      const idx = [];
      for (let k = 0; k < n; k++) if (ms >= qtr[k]) idx.push(k);
      idx.sort((p, q) => qd[q] - qd[p]);
      this.paintPrims(g, ALL, idx, ms, HOLLOW);
    }

    // Construction guides drawn on top while the flower is built, then faded away once it is complete.
    const gFade = 1 - Math.min(1, Math.max(0, (ms - 8700) / 900));
    if (gFade > 0 && st.guides) {
      g.lineWidth = 0.5;
      g.strokeStyle = DK ? 'rgba(241, 236, 227, 0.28)' : 'rgba(47, 80, 65, 0.3)';
      st.guides.forEach((gd) => {
        const a = (ms - gd.t0) / gd.dur;
        if (a <= 0) return;
        const p = gd.p, segs = p.length / 2 - 1, upto = Math.min(1, a) * segs;
        g.globalAlpha = gFade;
        g.setLineDash(gd.dash ? [4, 3] : []);
        g.beginPath();
        g.moveTo(p[0], p[1]);
        for (let s = 0; s < segs && s < upto; s++) {
          const f = Math.min(1, upto - s);
          g.lineTo(p[s * 2] + (p[s * 2 + 2] - p[s * 2]) * f, p[s * 2 + 1] + (p[s * 2 + 3] - p[s * 2 + 1]) * f);
        }
        g.stroke();
      });
      g.setLineDash([]);
    }
    g.globalAlpha = 1;

    // Onto the hero background: heavy cast shadow (soft far + tight near), then the flower.
    const c = cv.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, CW, CH);
    const X0 = ax * dpr, Y0 = ay * dpr, Y0o = Y0 - PADT * ks * dpr, far = CW + OW + 200;

    // Ground: a fine perspective grid across the foot of the hero, drafted first; the stem is planted in it.
    const drawGround = (c) => {
      const gyc = ay + (600 + extQ) * ks, gl = lr.height, vx = ax + (st.base ? st.base[0] : 240) * ks, gp = 1 - Math.pow(1 - Math.min(1, Math.max(0, ms / 1600)), 3);
      const lc = DK ? '241,236,227' : '28,26,23';
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.lineWidth = 0.6;
      for (let k = -14; k <= 14; k++) {
        const x0 = vx + k * 24, x1 = vx + k * 58, fade = 1 - Math.abs(k) / 15;
        c.strokeStyle = 'rgba(' + lc + ',' + (0.16 * fade * fade).toFixed(3) + ')';
        c.beginPath();
        c.moveTo(x0, gyc);
        c.lineTo(x0 + (x1 - x0) * gp, gyc + (gl - gyc) * gp);
        c.stroke();
      }
      for (let m = 0; m <= 7; m++) {
        const f = Math.pow(m / 7, 1.7), y = gyc + (gl - gyc) * f, half = (24 + 42 * f) * 11 * gp;
        if (half < 1) continue;
        const gr = c.createLinearGradient(vx - half, 0, vx + half, 0), al = m === 0 ? 0.34 : 0.13 * (1 - 0.4 * f);
        gr.addColorStop(0, 'rgba(' + lc + ',0)');
        gr.addColorStop(0.5, 'rgba(' + lc + ',' + al.toFixed(3) + ')');
        gr.addColorStop(1, 'rgba(' + lc + ',0)');
        c.strokeStyle = gr;
        c.beginPath();
        c.moveTo(vx - half, y);
        c.lineTo(vx + half, y);
        c.stroke();
      }
      c.setTransform(1, 0, 0, 1, 0, 0);
    };
    const drawFlower = (c) => {
    c.shadowColor = DK ? 'rgba(0, 0, 0, 0.5)' : 'rgba(28, 26, 23, 0.22)'; c.shadowBlur = 26 * dpr; c.shadowOffsetX = far + 46 * dpr; c.shadowOffsetY = 40 * dpr;
    c.drawImage(off, X0 - far, Y0o);
    c.shadowColor = DK ? 'rgba(0, 0, 0, 0.55)' : 'rgba(28, 26, 23, 0.28)'; c.shadowBlur = 5 * dpr; c.shadowOffsetX = far + 16 * dpr; c.shadowOffsetY = 13 * dpr;
    c.drawImage(off, X0 - far, Y0o);
    c.shadowColor = 'rgba(0, 0, 0, 0)'; c.shadowBlur = 0; c.shadowOffsetX = 0; c.shadowOffsetY = 0;
    c.drawImage(off, X0, Y0o);
    };
    drawGround(c);
    drawFlower(c);
    if (ms < 1e8) this.logoGlow(c, pe.logoMint, (ms - this.logoT()) / 1000, ks * dpr, X0, Y0, dpr);

    if (ms >= 1e8) {
      const layer = (k) => {
        if (!this[k]) this[k] = document.createElement('canvas');
        const v = this[k];
        if (v.width !== CW || v.height !== CH) { v.width = CW; v.height = CH; }
        const x = v.getContext('2d');
        x.setTransform(1, 0, 0, 1, 0, 0);
        x.clearRect(0, 0, CW, CH);
        return x;
      };
      layer('base').drawImage(cv, 0, 0);
      drawGround(layer('gnd'));
      drawFlower(layer('flw'));
      {
        // the cast shadow on its own, for the idle frames, which lay the live petals over it
        const x = layer('shd');
        x.shadowColor = DK ? 'rgba(0, 0, 0, 0.5)' : 'rgba(28, 26, 23, 0.22)'; x.shadowBlur = 26 * dpr; x.shadowOffsetX = far + 46 * dpr; x.shadowOffsetY = 40 * dpr;
        x.drawImage(off, X0 - far, Y0o);
        x.shadowColor = DK ? 'rgba(0, 0, 0, 0.55)' : 'rgba(28, 26, 23, 0.28)'; x.shadowBlur = 5 * dpr; x.shadowOffsetX = far + 16 * dpr; x.shadowOffsetY = 13 * dpr;
        x.drawImage(off, X0 - far, Y0o);
        x.shadowColor = 'rgba(0, 0, 0, 0)'; x.shadowBlur = 0; x.shadowOffsetX = 0; x.shadowOffsetY = 0;
        if (this._ly) { this._ly.X0 = X0; this._ly.Y0o = Y0o; }
      }
      this.rootsSync();
      this.lay = { X0, Y0, sc: ks * dpr, baseY: Y0 + (st.base ? st.base[1] : 600) * ks * dpr, topY: Y0 - 30 * ks * dpr };
      this._edges = null;
      if (!this.reduce && !this.rafA) {
        this.accT0 = performance.now();
        const tickA = (now) => {
          if (!this.alive) return;
          try { this.accents(now); } catch (err) { if (!this._accErr) { this._accErr = true; console.error(err); } }
          this.rafA = requestAnimationFrame(tickA);
        };
        this.rafA = requestAnimationFrame(tickA);
      }
    }

  }

  // Ongoing animation on the finished flower: slow drafting rings, and a calm 16-second cycle of construction-style events
  // (a seed spiral lights up, a petal is measured and traced, a pulse climbs the stem into a leaf, the disc rim is drawn round).
  accents(now) {
    const cv = this.cv, base = this.base, lay = this.lay;
    if (!cv || !base || !lay || cv.width !== base.width) return;
    const P = this.pal(), key = (this.props.palette ?? 'White') + '|' + this.dark() + '|' + this._extQ, TAU = Math.PI * 2;
    if (!this._acc || this._accKey !== key) {
      const st = this._st, pe = this.build('petals', 1e9, P);
      const prep = (p, extra) => {
        const cum = [0];
        for (let k = 1; k < p.length / 2; k++) cum.push(cum[k - 1] + Math.hypot(p[k * 2] - p[k * 2 - 2], p[k * 2 + 1] - p[k * 2 - 1]));
        return Object.assign({ p, cum, L: cum[cum.length - 1] }, extra || {});
      };
      this._acc = {
        petals: pe.edges.map((e) => prep(e.p, { th: e.th })),
        leaves: st.edges.filter((e) => e.kind === 'leaf').map((e) => prep(e.p)),
        stem: prep(st.edges.find((e) => e.kind === 'stem').p),
        spirals: st.spirals.map((p) => prep(p)),
        rim: prep(st.rim), ring: prep(st.ring), ring2: prep(st.ring2), ticks: st.ticks, center: st.center, base: st.base,
        logoMint: pe.logoMint || null
      };
      // Data filaments: from petal tips (every other outer petal) and leaf tips, straight out, one angled turn, ending in a ring.
      const A0 = this._acc, C0 = A0.center, fil = [];
      const tipOf = (e) => { const n = e.p.length / 2, ti = Math.max(0, Math.floor(n / 2) - 1); return [e.p[ti * 2], e.p[ti * 2 + 1], ti]; };
      const hash = (i) => ((Math.sin(i * 127.1 + 311.7) * 43758.5453) % 1 + 1) % 1;
      const mk = (from, dir, i) => {
        const l1 = 14 + hash(i) * 30, l2 = 18 + hash(i + 7) * 40, turn = (i % 2 ? 1 : -1) * (0.45 + hash(i + 3) * 0.35);
        const p1 = [from[0] + dir[0] * l1, from[1] + dir[1] * l1];
        const d2 = [dir[0] * Math.cos(turn) - dir[1] * Math.sin(turn), dir[0] * Math.sin(turn) + dir[1] * Math.cos(turn)];
        const p2 = [p1[0] + d2[0] * l2, p1[1] + d2[1] * l2];
        fil.push(Object.assign(prep([from[0], from[1], p1[0], p1[1], p2[0], p2[1]]), { end: p2, dir: d2, i }));
      };
      A0.petals.forEach((e, i) => {
        if (i % 2 && !(i === 14)) return;
        const tp = tipOf(e), dx = tp[0] - C0[0], dy = tp[1] - C0[1], dl = Math.hypot(dx, dy) || 1;
        mk([tp[0], tp[1]], [dx / dl, dy / dl], i);
      });
      A0.leaves.forEach((e, i) => {
        const tp = tipOf(e), b = e.p, dx = tp[0] - b[0], dy = tp[1] - b[1], dl = Math.hypot(dx, dy) || 1;
        mk([tp[0], tp[1]], [dx / dl, dy / dl], 40 + i);
      });
      A0.fil = fil;
      A0.tips = A0.petals.map((e) => tipOf(e));
      this._accKey = key;
    }
    const AC = this._acc;
    const c = cv.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, cv.width, cv.height);
    const tt = Math.max(0, (now - this.accT0) / 1000);
    const sway = (3.2 * Math.sin(tt * TAU / 7.3) + 1.8 * Math.sin(tt * TAU / 11.1 + 1.3)) * Math.min(1, tt / 3);
    // Live petals: redrawn ~24 times a second in the wind, between the cached layers behind and in front of them.
    const LY = this._ly;
    if (LY && LY.X0 != null && this.lyBack && this.lyFront && this.shd && this.shd.width === cv.width && !this.reduce) {
      if (!this._petT || now - this._petT > 40 || !this.flwDyn || this.flwDyn.width !== cv.width) {
        this._petT = now;
        { const tl = (now - (this.buildT0 || 0) - this.logoT()) / 1000, u = Math.min(1, Math.max(0, (tl - 2.9) / 1.3)); this._logoWhiteK = u * u * (3 - 2 * u); }
        const pe = this.build('petals', 1e9, P, LY.ext, { t: tt, a: Math.min(1, tt / 4) });
        this._logoMint = pe.logoMint || null;
        const x = this.layerCanvas('lyPet', LY.OW, LY.OH);
        x.setTransform(LY.ks * LY.dpr, 0, 0, LY.ks * LY.dpr, 0, LY.PADT * LY.ks * LY.dpr);
        x.lineJoin = 'round'; x.lineCap = 'round';
        this.paintPrims(x, pe, pe.qt.map((v, k) => k).sort((p, q) => pe.qd[q] - pe.qd[p]), 1e9, LY.HOLLOW);
        const f = this.layerCanvas('flwDyn', cv.width, cv.height);
        f.drawImage(this.shd, 0, 0);
        f.drawImage(this.lyBack, LY.X0, LY.Y0o);
        f.drawImage(this.lyPet, LY.X0, LY.Y0o);
        f.drawImage(this.lyFront, LY.X0, LY.Y0o);
      }
    }
    if (this.gnd && this.flw && this.gnd.width === cv.width) {
      c.drawImage(this.gnd, 0, 0);
      const fl = (this.flwDyn && this.flwDyn.width === cv.width && this._petT) ? this.flwDyn : this.flw, Hh = Math.max(1, lay.baseY - lay.topY), strips = 72, by = Math.round(lay.baseY);
      for (let k = 0; k < strips; k++) {
        const y0 = Math.round(k * by / strips), y1 = Math.round((k + 1) * by / strips), hh = Math.min(1.25, Math.max(0, (by - (y0 + y1) / 2) / Hh));
        if (y1 > y0) c.drawImage(fl, 0, y0, fl.width, y1 - y0, sway * lay.sc * Math.pow(hh, 1.6), y0, fl.width, y1 - y0);
      }
      if (fl.height > by) c.drawImage(fl, 0, by, fl.width, fl.height - by, 0, by, fl.width, fl.height - by);
    } else c.drawImage(base, 0, 0);
    // Accents ride with the head; anything lower is corrected by how much less the stem has bent there.
    c.setTransform(lay.sc, 0, 0, lay.sc, lay.X0 + sway * lay.sc, lay.Y0);
    const bLY = (lay.baseY - lay.Y0) / lay.sc, HL = Math.max(1, (lay.baseY - lay.topY) / lay.sc);
    const bendAt = (yl) => sway * (Math.pow(Math.min(1.25, Math.max(0, (bLY - yl) / HL)), 1.6) - 1);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const t = Math.max(0, (now - this.accT0) / 1000), fadeIn = Math.min(1, t / 1.5), A = P.acc;
    const cl = (x) => Math.min(1, Math.max(0, x));
    const env = (x, a, b, f) => Math.min(cl((x - a) / f), cl((b - x) / f));
    const col = (a) => 'rgba(' + A[0] + ',' + A[1] + ',' + A[2] + ',' + cl(a).toFixed(3) + ')';
    const ink = (a) => (this.dark() ? 'rgba(241,236,227,' : 'rgba(47,80,65,') + cl(a).toFixed(3) + ')';
    const seg = (e, a, b) => {
      const p = e.p, cum = e.cum, last = cum.length - 1;
      a = Math.max(0, a); b = Math.min(e.L, b);
      if (b <= a) return;
      let i = 0;
      while (i < last - 1 && cum[i + 1] < a) i++;
      const at = (s, k) => { const f = (s - cum[k]) / ((cum[k + 1] - cum[k]) || 1); return [p[k * 2] + (p[k * 2 + 2] - p[k * 2]) * f, p[k * 2 + 1] + (p[k * 2 + 3] - p[k * 2 + 1]) * f]; };
      c.beginPath();
      let q = at(a, i);
      c.moveTo(q[0], q[1]);
      while (i < last - 1 && cum[i + 1] < b) { i++; c.lineTo(p[i * 2], p[i * 2 + 1]); }
      q = at(b, i);
      c.lineTo(q[0], q[1]);
      c.stroke();
    };
    const mint = col; // accents are drawn in the flower's own line colour (mint is kept for the logo petal only)
    const ptAt = (e, s) => {
      const p = e.p, cum = e.cum, last = cum.length - 1;
      s = Math.min(e.L, Math.max(0, s));
      let i = 0;
      while (i < last - 1 && cum[i + 1] < s) i++;
      const dx = p[i * 2 + 2] - p[i * 2], dy = p[i * 2 + 3] - p[i * 2 + 1], dl = Math.hypot(dx, dy) || 1, f = (s - cum[i]) / ((cum[i + 1] - cum[i]) || 1);
      return [p[i * 2] + dx * f, p[i * 2 + 1] + dy * f, dx / dl, dy / dl];
    };
    // A data packet: a short train of minute segments that steps (not glides) along a path, with a cursor tick at its head.
    const packet = (e, s, alpha, n, colr) => {
      const STEP = 1.6;
      s = Math.floor(s / STEP) * STEP;
      if (s <= 0 || s - n * 3.2 > e.L) return;
      const corr = bendAt(ptAt(e, Math.min(e.L, s))[1]);
      c.save();
      c.translate(corr, 0);
      const tick = Math.floor(t * 12);
      for (let m = 0; m < n; m++) {
        const a1 = s - m * 3.2, a0 = a1 - 1.7;
        if (a1 <= 0 || a0 >= e.L) continue;
        const flick = (tick + m * 3) % 9 === 0 ? 0.6 : 1;
        c.strokeStyle = (colr || mint)(alpha * (1 - m / (n + 1)) * flick);
        c.lineWidth = m === 0 ? 0.85 : 0.55;
        seg(e, a0, a1);
      }
      if (s < e.L) {
        const h = ptAt(e, s);
        c.strokeStyle = col(alpha * 0.6);
        c.lineWidth = 0.5;
        c.beginPath();
        c.moveTo(h[0] - h[3] * 2.2, h[1] + h[2] * 2.2);
        c.lineTo(h[0] + h[3] * 2.2, h[1] - h[2] * 2.2);
        c.stroke();
      }
      c.restore();
    };
    const train = (e, s, alpha, count, gap) => { for (let q = 0; q < count; q++) packet(e, s - q * gap, alpha * (1 - q * 0.18), 4); };
    const comet = (e, s, tl, alpha) => train(e, s, alpha * 0.55, 3, 16);

    // Ambient: two hairline rings with irregular dashes drifting very slowly in opposite directions, over a fixed tick scale.
    c.lineWidth = 0.5;
    c.setLineDash([1.5, 5, 7, 5, 1.5, 14]);
    c.lineDashOffset = -t * 2.2;
    c.strokeStyle = ink(0.1 * fadeIn);
    seg(AC.ring, 0, AC.ring.L);
    c.setLineDash([12, 4, 2, 4]);
    c.lineDashOffset = t * 1.5;
    c.strokeStyle = ink(0.07 * fadeIn);
    seg(AC.ring2, 0, AC.ring2.L);
    c.setLineDash([]);
    const tk = AC.ticks;
    for (let k = 0; k < tk.length / 4; k++) {
      const major = k % 10 === 0, x0 = tk[k * 4], y0 = tk[k * 4 + 1], x1 = tk[k * 4 + 2], y1 = tk[k * 4 + 3], ext = major ? 0.8 : 0;
      c.strokeStyle = major ? mint(0.22 * fadeIn) : ink(0.05 * fadeIn);
      c.lineWidth = major ? 0.6 : 0.45;
      c.beginPath();
      c.moveTo(x0 - (x1 - x0) * ext, y0 - (y1 - y0) * ext);
      c.lineTo(x1, y1);
      c.stroke();
    }

    const PATHS = AC.petals.concat(AC.leaves, AC.spirals);
    for (let k = 0; k < 6; k++) {
      const T = 7.5 + ((k * 7919) % 11) * 0.6, cyc = t / T + ((k * 0.137) % 1), ci = Math.floor(cyc), f = cyc - ci;
      if (f > 0.75) continue;
      const e = PATHS[(ci * 31 + k * 17) % PATHS.length];
      packet(e, (f / 0.75) * (e.L + 14), 0.38 * fadeIn * Math.min(1, f * 8), 3, k % 3 === 0 ? col : mint);
    }

    // Data filaments: grown out after the bloom, fading along their length, ending in a ring and a few dissolving points.
    AC.fil.forEach((f, n) => {
      const grow = cl((t - 0.4 - n * 0.09) / 1.6), upto = grow * f.L;
      if (upto <= 0) return;
      c.save();
      c.translate(bendAt(f.p[1]), 0);
      c.lineWidth = 0.5;
      for (let m = 0; m < 6; m++) {
        const a0 = f.L * m / 6, a1 = Math.min(upto, f.L * (m + 1) / 6);
        if (a1 <= a0) break;
        c.strokeStyle = col((0.32 - m * 0.04) * fadeIn);
        seg(f, a0, a1);
      }
      if (grow < 1) { c.restore(); return; }
      const e = f.end;
      c.strokeStyle = mint(0.42 * fadeIn);
      c.lineWidth = 0.6;
      c.beginPath();
      c.arc(e[0], e[1], 2.6, 0, TAU);
      c.stroke();
      c.fillStyle = col(0.5 * fadeIn);
      c.fillRect(e[0] - 0.6, e[1] - 0.6, 1.2, 1.2);
      for (let q = 1; q <= 3; q++) {
        c.fillStyle = col((0.28 - q * 0.08) * fadeIn);
        c.fillRect(e[0] + f.dir[0] * (4 + q * 4.5) - 0.5, e[1] + f.dir[1] * (4 + q * 4.5) - 0.5, 1, 1);
      }
      // now and then a packet runs out along the filament and dissolves at its ring
      const T = 7 + (n % 5) * 1.3, ff = ((t / T + n * 0.29) % 1 + 1) % 1;
      c.restore();
      if (ff < 0.3) packet(f, (ff / 0.3) * (f.L + 6), 0.4 * fadeIn, 2);
    });

    // Dissolving edges: tiny points, streaks and rings breaking away from the petal tips and drifting outward as they fade.
    {
      const Cc = AC.center, nP0 = AC.petals.length;
      for (let k = 0; k < 56; k++) {
        const T = 3.5 + ((k * 0.618) % 1) * 2.6, cyc = t / T + ((k * 0.377) % 1), ci = Math.floor(cyc), fa = cyc - ci;
        const e = AC.petals[(ci * 13 + k * 7) % nP0], tp = AC.tips[(ci * 13 + k * 7) % nP0];
        const n2 = e.p.length / 2, pi = Math.min(n2 - 1, Math.max(0, tp[2] + ((ci + k) % 7) - 3));
        const sx = e.p[pi * 2], sy = e.p[pi * 2 + 1];
        let dx = sx - Cc[0], dy = sy - Cc[1];
        const dl = Math.hypot(dx, dy) || 1, jit = (((k * 0.731 + ci * 0.137) % 1) - 0.5) * 0.9;
        dx /= dl; dy /= dl;
        const ux = dx * Math.cos(jit) - dy * Math.sin(jit), uy = dx * Math.sin(jit) + dy * Math.cos(jit) - 0.12;
        const dist = (10 + ((k * 0.913) % 1) * 18) * fa * T, px = sx + ux * dist, py = sy + uy * dist;
        const al = 0.45 * Math.pow(1 - fa, 1.5) * Math.min(1, fa * 6) * fadeIn, tone = k % 4 === 0 ? mint : col;
        if (k % 3 === 0) { c.fillStyle = tone(al); c.fillRect(px - 0.6, py - 0.6, 1.2, 1.2); }
        else if (k % 3 === 1) { c.strokeStyle = tone(al); c.lineWidth = 0.5; c.beginPath(); c.moveTo(px, py); c.lineTo(px - ux * 3.2, py - uy * 3.2); c.stroke(); }
        else { c.strokeStyle = tone(al * 0.8); c.lineWidth = 0.45; c.beginPath(); c.arc(px, py, 1.3 + fa * 0.8, 0, TAU); c.stroke(); }
      }
    }

    const CYC = 16, cy = Math.floor(t / CYC), x = t - cy * CYC, nP = AC.petals.length;

    // A: one seed spiral lights up from the centre out to the rim.
    const sp = AC.spirals[(cy * 5) % AC.spirals.length];
    if (x > 0.4 && x < 5.6) {
      const tl = sp.L * 0.4;
      comet(sp, ((x - 0.4) / 3.4) * (sp.L + tl), tl, 0.6 * env(x, 0.4, 5.6, 0.6) * fadeIn, 0.9);
    }

    // B: a petal is measured (dashed leader from the centre to its tip, end ticks, a bracket on the ring) and its outline drawn in.
    const pm = AC.petals[(cy * 7 + 3) % nP];
    if (x > 3 && x < 10.2) {
      const a = env(x, 3, 10.2, 0.8) * fadeIn, ti = pm.p.length / 4 - 1, C = AC.center, T = [pm.p[ti * 2], pm.p[ti * 2 + 1]];
      const lp = cl((x - 3) / 1.1), dx = T[0] - C[0], dy = T[1] - C[1], dl = Math.hypot(dx, dy) || 1, nx = -dy / dl * 5, ny = dx / dl * 5;
      c.setLineDash([3, 3]);
      c.strokeStyle = ink(0.24 * a);
      c.lineWidth = 0.45;
      c.beginPath();
      c.moveTo(C[0], C[1]);
      c.lineTo(C[0] + dx * lp, C[1] + dy * lp);
      c.stroke();
      c.setLineDash([]);
      if (x > 4) {
        const ta = cl((x - 4) / 0.4);
        c.strokeStyle = ink(0.3 * a * ta);
        c.lineWidth = 0.6;
        c.beginPath();
        c.moveTo(T[0] - nx, T[1] - ny); c.lineTo(T[0] + nx, T[1] + ny);
        c.moveTo(C[0] - nx, C[1] - ny); c.lineTo(C[0] + nx, C[1] + ny);
        c.stroke();
        const R = AC.ring, s0 = ((pm.th % TAU) + TAU) % TAU / TAU * R.L, bw = R.L * 0.022 * cl((x - 4) / 0.6);
        c.strokeStyle = mint(0.5 * a);
        c.lineWidth = 0.9;
        seg(R, s0 - bw, s0 + bw);
      }
      if (x > 4.2) {
        c.strokeStyle = mint(0.45 * a);
        c.lineWidth = 0.8;
        seg(pm, 0, cl((x - 4.2) / 3.5) * pm.L);
      }
    }

    // C: a pulse climbs the stem and branches into a leaf at its joint, tracing the leaf's edge.
    if (x > 7.5 && x < 10.8) {
      const S2 = AC.stem, tl = S2.L * 0.18;
      comet(S2, ((x - 7.5) / 3) * (S2.L + tl), tl, 0.65 * env(x, 7.5, 10.8, 0.4) * fadeIn, 1.3);
    }
    const li = cy % 2, lf = AC.leaves[li], l0 = li === 0 ? 8.7 : 8.25;
    if (lf && x > l0 && x < l0 + 3.4) {
      const tl = lf.L * 0.3;
      comet(lf, ((x - l0) / 3) * (lf.L + tl), tl, 0.6 * env(x, l0, l0 + 3.4, 0.4) * fadeIn, 1.1);
    }

    // D: the seed-disc rim is drawn round, while a petal on the far side is traced.
    if (x > 11.4 && x < 15.8) {
      c.strokeStyle = col(0.28 * env(x, 11.4, 15.8, 0.8) * fadeIn);
      c.lineWidth = 0.65;
      seg(AC.rim, 0, cl((x - 11.4) / 2.6) * AC.rim.L);
    }
    const po = AC.petals[(cy * 7 + 3 + Math.floor(nP / 2)) % nP];
    if (x > 12 && x < 15.6) {
      const tl = po.L * 0.35;
      comet(po, ((x - 12) / 3.2) * (po.L + tl), tl, 0.5 * env(x, 12, 15.6, 0.4) * fadeIn, 1);
    }

    // the logo petal's neon pulse, timed from the moment the petal finished loading
    this.logoGlow(c, this._logoMint || AC.logoMint, (now - (this.buildT0 || 0) - this.logoT()) / 1000, lay.sc, lay.X0 + sway * lay.sc, lay.Y0, this._ly ? this._ly.dpr : 1);
  }

  // When the logo petal has finished loading in (ms into the bloom): its pulse, the mark beside the title and the fade
  // to white all count from here.
  logoT() {
    const pp = this.data().petals.find((q) => q.logo);
    return 5600 + (pp ? pp.delay : 0) * 1.2 + 1750;
  }

  // The logo petal's mint pulses a neon glow twice (tp: seconds since the petal loaded), then fades to white.
  logoGlow(c, LM, tp0, sc, ox, oy, dprm) {
    if (!LM || !LM.length) return;
    const TAU = Math.PI * 2, tp = tp0 - 0.15, gl = tp < 0 || tp >= 2.8 ? 0 : 0.5 - 0.5 * Math.cos(tp / 1.4 * TAU);
    if (gl <= 0.004) return;
    const cl = (x) => Math.min(1, Math.max(0, x)), DKm = this.dark(), M = DKm ? '118,240,168' : '35,140,92';
    c.save();
    c.setTransform(sc, 0, 0, sc, ox, oy);
    if (DKm) c.globalCompositeOperation = 'lighter';
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.beginPath();
    for (let k = 0; k < LM.length; k += 4) { c.moveTo(LM[k], LM[k + 1]); c.lineTo(LM[k + 2], LM[k + 3]); }
    c.shadowColor = 'rgba(' + M + ',' + cl(gl).toFixed(3) + ')';
    c.shadowBlur = (5 + 16 * gl) * dprm;
    c.lineWidth = 1.4;
    c.strokeStyle = 'rgba(' + M + ',' + (0.75 * gl).toFixed(3) + ')';
    c.stroke();
    c.shadowBlur = (2 + 5 * gl) * dprm;
    c.lineWidth = 0.7;
    c.strokeStyle = DKm ? 'rgba(214,255,230,' + (0.9 * gl).toFixed(3) + ')' : 'rgba(' + M + ',' + (0.9 * gl).toFixed(3) + ')';
    c.stroke();
    c.restore();
  }

  // ── Roots through the sections below the hero ───────────────────────────────────────────────────────────────────
  // The hero's roots carry on as the background of the sections underneath: the same wireframe tubes on the same ~6px
  // spacing, routed around every block of text ([data-avoid]), kept out of [data-root-stop], three of them ending on the
  // top of each of the three ways' photos ([data-root-target]). They are simply there: drawn whole, still.
  rootsFn() {
    if (!this._rref) this._rref = (el) => {
      if (this.rro) { this.rro.disconnect(); this.rro = null; }
      if (this.rio) { this.rio.disconnect(); this.rio = null; }
      this.rv = el;
      if (!el || !el.parentNode) return;
      const wrap = el.parentNode;
      if (window.ResizeObserver) { this.rro = new ResizeObserver(() => this.rootsSync()); this.rro.observe(wrap); }
      if (window.IntersectionObserver) {
        this.rio = new IntersectionObserver((es) => {
          if (!this.rSeen && es.some((e) => e.isIntersecting)) { this.rSeen = performance.now(); this.rootsSync(); }
        }, { threshold: 0.04 });
        this.rio.observe(wrap);
      } else this.rSeen = performance.now();
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (this.alive) this.rootsSync(); });
      this.rootsSync();
    };
    return this._rref;
  }

  rootsSync() {
    const rv = this.rv, X = this._heroX;
    if (!rv || !rv.parentNode || !X || !X.layer || !this.alive) return;
    const wrap = rv.parentNode, wr = __box(wrap), lr = __box(X.layer);
    if (wr.width < 2 || wr.height < 2) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rel = (r) => [r.left - wr.left, r.top - wr.top, r.right - wr.left, r.bottom - wr.top];
    const avoid = Array.from(wrap.querySelectorAll('[data-avoid]')).map((e) => rel(__box(e)));
    const stop = Array.from(wrap.querySelectorAll('[data-root-stop]')).map((e) => rel(__box(e)));
    const targets = Array.from(wrap.querySelectorAll('[data-root-target]')).map((e) => { const r = rel(__box(e)); return [r[0] + (r[2] - r[0]) * 0.5, r[1] - 1]; });
    const tight = Array.from(wrap.querySelectorAll('[data-root-target]')).map((e) => rel(__box(e)));
    const exits = X.list.map((e) => Object.assign({}, e, { x: lr.left + e.xl - wr.left, y: lr.bottom - wr.top }));
    const nums = [wr.width, wr.height, dpr].concat(...avoid, ...stop, ...tight, ...targets, exits.map((e) => e.x));
    const key = nums.map((v) => Math.round(v)).join(',') + '|' + (this.props.theme ?? 'Photo');
    if (key !== this._rKey) {
      this._rKey = key;
      this._rPlan = this.rootsPlan(wr.width, wr.height, avoid, stop, targets, exits, tight);
      rv.width = Math.round(wr.width * dpr);
      rv.height = Math.round(wr.height * dpr);
      this._rDpr = dpr;
      this._rDrawn = -1;
      const g = rv.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, rv.width, rv.height);
    }
    this.rootsTick();
  }

  rootsStart() {
    if (this.reduce) return -1e12;
    if (!this.rSeen || !this._heroX) return null;
    return Math.max(this.rSeen, this._heroX.wall);
  }

  rootsTick() {
    if (this.rafR) return;
    // still: the whole drawing at once, no growth
    const step = () => {
      this.rafR = 0;
      if (!this.alive || !this._rPlan) return;
      this.rootsDraw(this._rPlan.T + 1);
    };
    this.rafR = requestAnimationFrame(step);
  }

  rootsDraw(el) {
    const rv = this.rv, plan = this._rPlan;
    if (!rv || !plan) return;
    const from = this._rDrawn, to = Math.min(el, plan.T + 1);
    if (to <= from) return;
    this._rDrawn = to;
    const g = rv.getContext('2d'), dpr = this._rDpr || 1;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    const inkTheme = (this.props.theme ?? 'Photo') === 'Ink', C = inkTheme ? '241,236,227' : '28,26,23';
    const rgba = (a) => 'rgba(' + C + ',' + Math.max(0, Math.min(1, a)).toFixed(3) + ')';
    plan.tubes.forEach((tb) => {
      const n = tb.n, nv = tb.nv, xy = tb.xy;
      for (let i = 0; i < n; i++) {
        const t = tb.t[i];
        if (t <= from) continue;
        if (t > to) break;
        const f = tb.fade[i], o = i * nv * 2;
        // ring
        g.lineWidth = 0.5;
        g.strokeStyle = rgba(0.13 * f);
        g.beginPath();
        g.moveTo(xy[o], xy[o + 1]);
        for (let j = 1; j < nv; j++) g.lineTo(xy[o + j * 2], xy[o + j * 2 + 1]);
        g.closePath();
        g.stroke();
        // lengthwise lines from the previous ring
        if (i > 0) {
          const q = (i - 1) * nv * 2;
          g.lineWidth = 0.55;
          for (let j = 0; j < nv; j++) {
            g.strokeStyle = rgba((tb.front[j] ? 0.26 : 0.13) * f);
            g.beginPath();
            g.moveTo(xy[q + j * 2], xy[q + j * 2 + 1]);
            g.lineTo(xy[o + j * 2], xy[o + j * 2 + 1]);
            g.stroke();
          }
        }
        if (i === n - 1 && tb.node) {
          g.lineWidth = 0.6;
          g.strokeStyle = rgba(0.45);
          g.beginPath();
          g.arc(tb.node[0], tb.node[1], 3.2, 0, Math.PI * 2);
          g.stroke();
          g.fillStyle = rgba(0.55);
          g.fillRect(tb.node[0] - 0.7, tb.node[1] - 0.7, 1.4, 1.4);
        }
      }
    });
  }

  rootsPlan(W, H, avoid, stop, targets, exits, tight) {
    const TAU = Math.PI * 2, CELL = 10, gw = Math.max(1, Math.ceil(W / CELL)), gh = Math.max(1, Math.ceil(H / CELL)), N = gw * gh, INF = 1e9;
    const rr = this.rng(97), PAD = 22, STEP = 6, SP = 2.4;
    const blocked = new Uint8Array(N);
    const mark = (r, pad) => {
      const x0 = Math.max(0, Math.floor((r[0] - pad) / CELL)), x1 = Math.min(gw - 1, Math.floor((r[2] + pad) / CELL));
      const y0 = Math.max(0, Math.floor((r[1] - pad) / CELL)), y1 = Math.min(gh - 1, Math.floor((r[3] + pad) / CELL));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) blocked[y * gw + x] = 1;
    };
    avoid.forEach((r) => mark(r, PAD));
    stop.forEach((r) => mark(r, 0));
    (tight || []).forEach((r) => mark([r[0], r[1] + 8, r[2], r[3]], 4));
    // distance (in cells) to the nearest blocked cell or side edge: two-pass chamfer
    const D = new Float32Array(N);
    for (let i = 0; i < N; i++) D[i] = blocked[i] ? 0 : INF;
    const R2 = Math.SQRT2;
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const i = y * gw + x;
      let d = D[i];
      if (x > 0) d = Math.min(d, D[i - 1] + 1);
      if (y > 0) { d = Math.min(d, D[i - gw] + 1); if (x > 0) d = Math.min(d, D[i - gw - 1] + R2); if (x < gw - 1) d = Math.min(d, D[i - gw + 1] + R2); }
      D[i] = d;
    }
    for (let y = gh - 1; y >= 0; y--) for (let x = gw - 1; x >= 0; x--) {
      const i = y * gw + x;
      let d = D[i];
      if (x < gw - 1) d = Math.min(d, D[i + 1] + 1);
      if (y < gh - 1) { d = Math.min(d, D[i + gw] + 1); if (x < gw - 1) d = Math.min(d, D[i + gw + 1] + R2); if (x > 0) d = Math.min(d, D[i + gw - 1] + R2); }
      D[i] = Math.min(d, x + 1, gw - x, gh - y);
    }
    const cellAt = (x, y) => Math.min(gh - 1, Math.max(0, Math.floor(y / CELL))) * gw + Math.min(gw - 1, Math.max(0, Math.floor(x / CELL)));
    const crowd = new Float32Array(N);
    // a smooth value-noise field, so routes meander instead of running dead straight
    const NS = 12, nw = Math.ceil(gw / NS) + 2, nh = Math.ceil(gh / NS) + 2, nz = new Float32Array(nw * nh);
    for (let i = 0; i < nz.length; i++) nz[i] = rr();
    const noise = new Float32Array(N);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const fx = x / NS, fy = y / NS, ix = Math.floor(fx), iy = Math.floor(fy), u = fx - ix, v = fy - iy, su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
      const a = nz[iy * nw + ix], b = nz[iy * nw + ix + 1], c = nz[(iy + 1) * nw + ix], d = nz[(iy + 1) * nw + ix + 1];
      noise[y * gw + x] = (a + (b - a) * su) + ((c + (d - c) * su) - (a + (b - a) * su)) * sv;
    }
    const cost = (i) => 1 + 9 * Math.pow(Math.max(0, 1 - D[i] * CELL / 80), 2) + crowd[i] + 3.2 * noise[i];

    // A* over the grid, 8-connected; growing upward costs extra, so roots keep heading down.
    const astar = (sx, sy, tx, ty) => {
      const si = cellAt(sx, sy), ti = cellAt(tx, ty), txc = ti % gw, tyc = (ti / gw) | 0;
      const g = new Float32Array(N).fill(INF), came = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
      const hp = [], hf = [];
      const push = (i, f) => {
        hp.push(i); hf.push(f);
        let k = hp.length - 1;
        while (k > 0) { const pk = (k - 1) >> 1; if (hf[pk] <= hf[k]) break; [hp[pk], hp[k]] = [hp[k], hp[pk]]; [hf[pk], hf[k]] = [hf[k], hf[pk]]; k = pk; }
      };
      const pop = () => {
        const top = hp[0], li = hp.pop(), lf = hf.pop();
        if (hp.length) {
          hp[0] = li; hf[0] = lf;
          let k = 0;
          for (;;) {
            const a = k * 2 + 1, b = a + 1;
            let m = k;
            if (a < hp.length && hf[a] < hf[m]) m = a;
            if (b < hp.length && hf[b] < hf[m]) m = b;
            if (m === k) break;
            [hp[m], hp[k]] = [hp[k], hp[m]]; [hf[m], hf[k]] = [hf[k], hf[m]]; k = m;
          }
        }
        return top;
      };
      const hdist = (i) => Math.hypot((i % gw) - txc, ((i / gw) | 0) - tyc);
      g[si] = 0;
      push(si, hdist(si));
      const MV = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, R2], [-1, 1, R2], [1, -1, R2], [-1, -1, R2]];
      let found = false, guard = 0;
      while (hp.length && guard++ < N * 4) {
        const i = pop();
        if (closed[i]) continue;
        closed[i] = 1;
        if (i === ti) { found = true; break; }
        const x = i % gw, y = (i / gw) | 0;
        for (let m = 0; m < 8; m++) {
          const nx = x + MV[m][0], ny = y + MV[m][1];
          if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
          const j = ny * gw + nx;
          if (closed[j] || (blocked[j] && j !== ti)) continue;
          const c = g[i] + MV[m][2] * ((cost(i) + cost(j)) / 2 + (MV[m][1] < 0 ? 1.2 : 0));
          if (c < g[j]) { g[j] = c; came[j] = i; push(j, c + hdist(j)); }
        }
      }
      if (!found) return null;
      const cells = [];
      for (let i = ti; i !== -1; i = came[i]) cells.push(i);
      cells.reverse();
      cells.forEach((i) => { const x = i % gw, y = (i / gw) | 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < gw && yy < gh) crowd[yy * gw + xx] += 1.6; } });
      return cells.map((i) => [(i % gw + 0.5) * CELL, (((i / gw) | 0) + 0.5) * CELL]);
    };
    const chaikin = (pts, it) => {
      for (let k = 0; k < it; k++) {
        const o = [pts[0]];
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i], b = pts[i + 1];
          o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
        }
        o.push(pts[pts.length - 1]);
        pts = o;
      }
      return pts;
    };
    const resample = (pts, step) => {
      const out = [pts[0]];
      let carry = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        let s = step - carry;
        while (s <= L) { out.push([a[0] + (b[0] - a[0]) * s / L, a[1] + (b[1] - a[1]) * s / L]); s += step; }
        carry = L - (s - step);
      }
      const last = pts[pts.length - 1], pl = out[out.length - 1];
      if (Math.hypot(last[0] - pl[0], last[1] - pl[1]) > step * 0.4) out.push(last);
      return out;
    };
    // a free root: wanders along its aim, steers away from text, stops at text, an edge or its length
    const walk = (x, y, dx, dy, len, ax, ay) => {
      const pts = [[x, y]];
      let s = 0;
      while (s < len) {
        const c = cellAt(x, y), cx = c % gw, cy = (c / gw) | 0;
        const gx = (D[cy * gw + Math.min(gw - 1, cx + 1)] - D[cy * gw + Math.max(0, cx - 1)]), gy = (D[Math.min(gh - 1, cy + 1) * gw + cx] - D[Math.max(0, cy - 1) * gw + cx]);
        const gl = Math.hypot(gx, gy) || 1, d = D[c] * CELL, rep = d < 70 ? (1 - d / 70) * 0.35 : 0;
        dx += ax * 0.07 + gx / gl * rep + (rr() - 0.5) * 0.11;
        dy += ay * 0.07 + gy / gl * rep + (rr() - 0.5) * 0.11;
        const l = Math.hypot(dx, dy) || 1;
        dx /= l; dy /= l;
        x += dx * STEP; y += dy * STEP; s += STEP;
        if (x < 6 || x > W - 6 || y < 2 || y > H - 6 || blocked[cellAt(x, y)]) break;
        pts.push([x, y]);
      }
      return pts;
    };
    const tubes = [];
    let T = 0;
    // a 2D path drawn as a tube seen side-on: rings as narrow ellipses across it, faces as lengthwise lines
    const tube = (pts, r0, r1, nv, t0, node) => {
      const n = pts.length;
      if (n < 3) return null;
      const cum = [0];
      for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const L = cum[n - 1] || 1, xy = new Float32Array(n * nv * 2), t = new Float32Array(n), fade = new Float32Array(n), front = [];
      for (let j = 0; j < nv; j++) front.push(Math.sin(j / nv * TAU + 0.4) > 0);
      const rad = [];
      for (let i = 0; i < n; i++) {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
        let tx = b[0] - a[0], ty = b[1] - a[1];
        const tl = Math.hypot(tx, ty) || 1;
        tx /= tl; ty /= tl;
        const u = cum[i] / L, r = r0 + (r1 - r0) * Math.pow(u, 0.85);
        rad.push(r);
        for (let j = 0; j < nv; j++) {
          const th = j / nv * TAU + 0.4, k = (i * nv + j) * 2;
          xy[k] = pts[i][0] - ty * r * Math.cos(th) + tx * r * 0.32 * Math.sin(th);
          xy[k + 1] = pts[i][1] + tx * r * Math.cos(th) + ty * r * 0.32 * Math.sin(th);
        }
        t[i] = t0 + cum[i] * SP;
        fade[i] = 1 - 0.5 * Math.pow(u, 1.3);
      }
      T = Math.max(T, t[n - 1] + 50);
      const tb = { n, nv, xy, t, fade, front, node: node || null, pts, cum, rad };
      tubes.push(tb);
      return tb;
    };
    const branchOut = (tb, depth) => {
      if (!tb || depth <= 0) return;
      const L = tb.cum[tb.n - 1];
      let s = 50 + rr() * 60, side = rr() < 0.5 ? -1 : 1;
      while (s < L - 50) {
        const i = Math.min(tb.n - 2, Math.round(s / STEP)), p = tb.pts[i], q = tb.pts[i + 1];
        let tx = q[0] - p[0], ty = q[1] - p[1];
        const tl = Math.hypot(tx, ty) || 1;
        tx /= tl; ty /= tl;
        const g = side * (0.6 + rr() * 0.45), dx = tx * Math.cos(g) - ty * Math.sin(g), dy = tx * Math.sin(g) + ty * Math.cos(g);
        const len = depth === 2 ? 60 + rr() * 170 : 22 + rr() * 50;
        const w = walk(p[0], p[1], dx, dy, len, dx * 0.6, Math.max(0.35, dy) + 0.4);
        const sub = tube(w, Math.max(0.9, tb.rad[i] * 0.58), 0.5, Math.max(3, tb.nv - 2), tb.t[i]);
        if (depth === 2) branchOut(sub, 1);
        side = -side;
        s += (depth === 2 ? 85 : 40) + rr() * (depth === 2 ? 90 : 50);
      }
    };
    // one root comes down the open lane and splits toward each of the three ways (nearest first, each split taken from
    // the previous route), the other exits wander off as free roots
    const organic = (path, ph, ph2) => {
      const Lp = path.length;
      return path.map((p, i) => {
        if (i === 0 || i === Lp - 1) return p;
        const a = path[i - 1], b = path[i + 1], tl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / tl, ny = (b[0] - a[0]) / tl;
        const env = Math.min(1, i / 14, (Lp - 1 - i) / 14), w = env * (6 * Math.sin(i * STEP / 110 + ph) + 2.4 * Math.sin(i * STEP / 37 + ph2));
        return [p[0] + nx * w, p[1] + ny * w];
      });
    };
    const route = (lead, goal) => {
      const st = lead[lead.length - 1], cells = astar(st[0], st[1], goal[0], goal[1] - 6);
      if (!cells || cells.length < 3) return null;
      const dec = cells.filter((c, i) => i % 4 === 0);
      return organic(resample(chaikin(lead.concat(dec.slice(1), [[goal[0], goal[1]]]), 3), STEP), rr() * TAU, rr() * TAU);
    };
    const ex = exits.slice(), tg = targets.slice().sort((a, b) => b[0] - a[0]);
    let trunkK = -1, best = -1;
    ex.forEach((e, k) => { if (e.dy > best) { best = e.dy; trunkK = k; } });
    let prev = null;
    tg.forEach((goal) => {
      let lead, r0, nv, t0;
      if (!prev) {
        const e = ex[trunkK];
        if (!e) return;
        lead = [[e.x, Math.max(0, e.y)], [e.x + e.dx * 24, e.y + e.dy * 24], [e.x + e.dx * 46, e.y + e.dy * 46]];
        r0 = Math.max(1.2, e.r || 3.5); nv = e.nv || 6; t0 = e.dt || 0;
      } else {
        let bi = 0, bd = 1e9;
        for (let i = 20; i < prev.n - 30; i++) { const d = Math.hypot(prev.pts[i][0] - goal[0], prev.pts[i][1] - goal[1]); if (d < bd) { bd = d; bi = i; } }
        bi = Math.max(20, bi - 14);
        const p = prev.pts[bi], q = prev.pts[bi + 2];
        const tx = q[0] - p[0], ty = q[1] - p[1], tl = Math.hypot(tx, ty) || 1;
        lead = [p, [p[0] + tx / tl * 18, p[1] + ty / tl * 18]];
        r0 = Math.max(1, prev.rad[bi] * 0.82); nv = Math.max(4, prev.nv - 1); t0 = prev.t[bi];
      }
      const path = route(lead, goal);
      if (!path) return;
      const tb = tube(path, r0, 0.7, nv, t0, [goal[0], goal[1]]);
      branchOut(tb, 2);
      prev = tb || prev;
    });
    ex.forEach((e, k) => {
      if (k === trunkK && prev) return;
      const lead = [[e.x, Math.max(0, e.y)], [e.x + e.dx * 24, e.y + e.dy * 24]];
      // free roots bend down into the open lane beside the text instead of running along the top edge
      const lane = ex[trunkK] ? ex[trunkK].x + 60 : e.x, aimx = Math.max(-0.6, Math.min(0.6, (lane - e.x) / 120)) + (rr() - 0.5) * 0.2;
      const len = 140 + rr() * 220;
      const path = resample(lead.concat(walk(lead[1][0], lead[1][1], e.dx * 0.4, Math.max(0.6, e.dy), len, aimx, 1.6)), STEP);
      const tb = tube(path, Math.max(1.2, e.r || 3.5), 0.5, e.nv || 6, e.dt || 0);
      branchOut(tb, 1);
    });
    return { tubes, T };
  }

  rootsAccFn() {
    if (!this._raref) this._raref = (el) => { this.ra = el; };
    return this._raref;
  }

  // ── The garden in "Only your wallet can claim it." ─────────────────────────────────────────────────────────────────
  // Small flowers built like the hero's grow on the checklist's lines, behind the text. When the section comes into view
  // the wind rises from the right and carries all but one away, tumbling in 3D up across the section. The one that stays
  // carries the mint logo petal. It plays again each time the section is scrolled back into view.
  fieldFn() {
    if (!this._fref) this._fref = (el) => {
      if (this.fro) { this.fro.disconnect(); this.fro = null; }
      if (this.fio) { this.fio.disconnect(); this.fio = null; }
      this.fv = el;
      if (!el) return;
      if (window.ResizeObserver) { this.fro = new ResizeObserver(() => { this._fLay = null; this.fieldKick(); }); this.fro.observe(el); }
      if (window.IntersectionObserver) {
        this.fio = new IntersectionObserver((es) => {
          const e = es[es.length - 1];
          this.fVis = e.isIntersecting;
          if (e.isIntersecting && e.intersectionRatio >= 0.3 && this.fieldT0 == null) this.fieldT0 = performance.now() + 500;
          if (!e.isIntersecting && this.fieldT0 != null && performance.now() - this.fieldT0 > 9000) this.fieldT0 = null;
          this.fieldKick();
        }, { threshold: [0, 0.3, 0.6] });
        this.fio.observe(el);
      } else { this.fVis = true; this.fieldT0 = performance.now() + 500; }
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { this._fLay = null; this.fieldKick(); });
      this.fieldKick();
    };
    return this._fref;
  }

  fieldReset() {
    this.fieldT0 = null;
    if (this.fio && this.fv) { this.fio.unobserve(this.fv); this.fio.observe(this.fv); }
    this.fieldKick();
  }

  fieldKick() {
    if (this.rafF || !this.alive || !this.fv) return;
    const step = (now) => {
      this.rafF = 0;
      if (!this.alive || !this.fv) return;
      const t = this.fieldT0 == null ? -1 : (now - this.fieldT0) / 1000;
      this.fieldDraw(t, now);
      // keep moving while it is on screen (the survivor keeps swaying); stop when it scrolls away
      if (this.fVis !== false && !this.reduce) this.rafF = requestAnimationFrame(step);
    };
    this.rafF = requestAnimationFrame(step);
  }

  // The garden's flowers, drawn in the section's own ink by the same 3D renderer: the one that stays (with the mint
  // logo petal) and the others from 32 sides around the stem, so a flower carried off by the wind turns in true 3D.
  // They are rendered a few at a time in the background; the wind waits until they are ready.
  fieldSprites(dpr) {
    const light = !(this.dark() && !this.photo()), key = light + '|' + (this.props.palette ?? 'White') + '|' + dpr;
    if (this._fs && this._fsKey === key) return this._fs;
    const TAU = Math.PI * 2, N = 32, out = { views: new Array(N), logo: null, ready: false, N };
    this._fs = out;
    this._fsKey = key;
    const HOL = light ? 'rgba(243,238,232,0.9)' : 'rgba(29,27,24,0.9)', Y0L = -150, Y1L = 612, PADX = 40;
    const make = (yaw, logoPetal, scDpr, tall) => {
      let P, st, pe;
      this._darkOverride = !light; this._yaw = yaw; this._noRoots = true; this._inkLogo = !logoPetal;
      try { P = this.pal(); st = this.build('static', 0, P, 0); pe = this.build('petals', 1e9, P); }
      finally { this._darkOverride = null; this._yaw = 0; this._noRoots = false; this._inkLogo = false; }
      const SC = tall / 730 * scDpr, W = Math.ceil((480 + PADX * 2) * SC), H = Math.ceil((Y1L - Y0L) * SC);
      const cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      const g = cv.getContext('2d');
      g.setTransform(SC, 0, 0, SC, PADX * SC, -Y0L * SC);
      g.lineJoin = 'round'; g.lineCap = 'round';
      const A = { qt: st.qt.concat(pe.qt), qx: st.qx.concat(pe.qx), qd: st.qd.concat(pe.qd), qs: st.qs.concat(pe.qs), qdot: st.qdot.concat(pe.qdot), qtr: st.qtr.concat(pe.qtr) };
      const idx = A.qt.map((v, k) => k).sort((p, q) => A.qd[q] - A.qd[p]);
      this.paintPrims(g, A, idx, 1e9, HOL, (logoPetal ? 0.5 : 0.42) * 730 / tall / 0.5);
      return { cv, W, H, SC, bx: (st.base[0] + PADX) * SC, by: (st.base[1] - Y0L) * SC, hy: (st.center[1] - Y0L) * SC };
    };
    const jobs = [() => { out.logo = make(0, true, dpr, 260); }, () => { out.views[0] = make(0, false, dpr, 160); }];
    for (let k = 1; k < N; k++) jobs.push(() => { out.views[k] = make(k / N * TAU, false, dpr, 160); });
    // (32 sides, so a flower spinning in the wind turns smoothly)
    const run = () => {
      if (!this.alive || this._fs !== out) return;
      const j = jobs.shift();
      try { j(); } catch (err) { console.error(err); }
      if (jobs.length) setTimeout(run, 24);
      else { out.ready = true; out.readyAt = performance.now(); this.fieldKick(); }
    };
    setTimeout(run, 0);
    return out;
  }

  fieldDraw(t, now) {
    const fv = this.fv;
    if (!fv) return;
    const r = __box(fv);
    if (r.width < 2 || r.height < 2) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), CW = Math.round(r.width * dpr), CH = Math.round(r.height * dpr);
    if (fv.width !== CW || fv.height !== CH) { fv.width = CW; fv.height = CH; this._fLay = null; }
    const SP = this.fieldSprites(dpr), g = fv.getContext('2d'), TAU = Math.PI * 2;
    const light = !(this.dark() && !this.photo()), INK = light ? '28,26,23' : '241,236,227';
    if (!this._fLay) {
      // the garden grows on the checklist: the mint flower on its top line, just under "Only your wallet can claim it.",
      // the others on the lines between the checks, in the open space to the right of each line of text
      const sec = fv.parentNode, ul = sec && sec.querySelector('[data-garden]'), para = sec && sec.querySelector('[data-garden-p]');
      if (!ul) return;
      const rel = (e) => { const b = __box(e); return { l: b.left - r.left, t: b.top - r.top, r: b.right - r.left, b: b.bottom - r.top }; };
      const uR = rel(ul), pR = para ? rel(para) : null;
      const rows = Array.from(ul.children).map((li) => ({ box: rel(li), txt: li.firstElementChild ? rel(li.firstElementChild) : rel(li) }));
      const rr = this.rng(307), items = [], right = uR.r;
      // each flower stands its own way: turned to its own side (32 drawn), some mirrored, its own height and lean;
      // carried off spinning: a corkscrew drift up and across, two to three turns about its stem, tumbling (tipping
      // toward and away), swinging nearer and farther, rolling over as it goes
      const flight = () => ({
        ph: rr() * TAU, sw: 0.6 + rr() * 0.8, dur: 4.6 + rr() * 1.6, travel: 440 + rr() * 380, lift: 130 + rr() * 170,
        spin: (rr() < 0.5 ? -1 : 1) * (1.6 + rr() * 1.3), roll: 0.45 + rr() * 0.7, recede: 0.5 + rr() * 0.25,
        tumble: 0.7 + rr() * 0.8, depth: 0.12 + rr() * 0.14, swirl: 26 + rr() * 30,
        yawRest: rr() * TAU, flip: rr() < 0.4 ? -1 : 1, tilt: (rr() - 0.5) * 0.14
      });
      const hS = Math.max(170, Math.min(250, pR ? uR.t - pR.t + 70 : 230));
      items.push(Object.assign(flight(), { x: right - 0.27 * hS, ground: uR.t, h: hS, survivor: true, flip: 1, tilt: 0 }));
      rows.forEach((row, k) => {
        const gy = row.box.b, n = 2;
        for (let m = 0; m < n; m++) {
          const h = 82 + rr() * 78;
          let x0 = 0;
          rows.forEach((o) => { if (o.box.b > gy - h * 0.9 && o.box.t < gy) x0 = Math.max(x0, o.txt.r + 0.3 * h + 10); });
          if (pR && gy - h < pR.b + 10) x0 = Math.max(x0, pR.r + 0.3 * h + 10);
          const x1 = right + 0.12 * h;
          if (x1 - x0 < 24) continue;
          const x = x0 + (x1 - x0) * Math.min(1, Math.max(0, (m + 0.5 + (rr() - 0.5) * 0.5) / n));
          // keep clear of the mint flower's head
          const sv = items[0], hx = sv.x, hy = sv.ground - 0.6 * sv.h, hr = 0.27 * sv.h;
          if (Math.hypot(x - hx, gy - 0.6 * h - hy) < hr + 0.27 * h) continue;
          items.push(Object.assign(flight(), { x, ground: gy, h }));
        }
      });
      // the wind comes from the right: the flowers nearest it go first
      items.forEach((it) => { it.blow = 1.4 + (1 - it.x / Math.max(1, right)) * 0.9 + (it.ph / TAU) * 0.5 + (it.ground / r.height) * 0.3; });
      this._fLay = { items };
    }
    // the wind holds off until every side of the flowers has been drawn
    if (t > 0.9 && !SP.ready && this.fieldT0 != null) { this.fieldT0 = now - 900; t = 0.9; }
    const L = this._fLay, ss = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
    const tt = now / 1000;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, CW, CH);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!SP.logo || !SP.views[0]) return;
    // the wind: rises, holds while the flowers are carried off, then eases to a breeze
    const gust = t < 0 ? 0 : ss(0.3, 1.8, t) * (1 - 0.75 * ss(7, 9.5, t));
    const draw = (sp, alpha, x, y, rot, scl, pivotUp, flip, squash) => {
      // sp drawn with its stem's foot at the ground point, turned about a point pivotUp css px up the plant
      const k = scl / sp.SC; // css px per sprite px (scl: css px per local unit; sp.SC: sprite px per local unit)
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.translate(x, y);
      g.rotate(rot);
      g.scale(k * (flip || 1), k * (squash || 1));
      g.translate(-sp.bx, -sp.by + pivotUp / k);
      g.globalAlpha = alpha;
      g.drawImage(sp.cv, 0, 0);
    };
    L.items.forEach((it) => {
      const unit = it.h / 730; // css px per local unit
      const sway = (0.012 * Math.sin(tt * 0.9 * it.sw + it.ph) + 0.006 * Math.sin(tt * 2.1 + it.ph * 2)) * (1 - gust * 0.4);
      const tb = t - it.blow, op = it.survivor ? 1 : 0.8 * Math.min(1, (now - (SP.readyAt || now)) / 700);
      const restI = Math.round((it.yawRest / TAU) * SP.N) % SP.N;
      if (it.survivor || t < 0 || tb < 0 || !SP.ready) {
        // standing: leaning into the wind (it comes from the right), harder just before it pulls loose
        const pre = it.survivor ? gust * 0.05 : gust * 0.06 + (t < 0 ? 0 : 0.12 * ss(-0.9, 0, tb));
        const lean = it.tilt + sway - pre - gust * 0.012 * Math.sin(tt * 3.3 + it.ph);
        if (it.survivor) { draw(SP.logo, 1, it.x, it.ground, lean, unit, 0, 1); return; }
        if (!SP.ready) return;
        draw(SP.views[restI], op, it.x, it.ground, lean, unit, 0, it.flip);
        return;
      }
      const u = tb / it.dur;
      if (u >= 1) return;
      // carried off: pulled loose, then a corkscrew up and across behind the text, spinning about its stem (the drawn
      // sides cross-fade as it turns), tumbling, swinging nearer and farther, rolling over and fading into the distance
      const lean0 = it.tilt - (0.06 * gust + 0.12);
      const hc = it.h * 0.52, px0 = it.x + Math.sin(lean0) * hc, py0 = it.ground - Math.cos(lean0) * hc;
      const go = u * u * (3 - 2 * u) * 0.35 + Math.pow(u, 1.35) * 0.65;
      const dx = -it.travel * go + it.swirl * Math.sin(u * TAU * 1.1 + it.ph) * Math.min(1, u * 3);
      const dy = -it.lift * Math.sin(Math.min(1, u * 1.1) * Math.PI * 0.55) - 30 * u + it.swirl * 0.45 * Math.cos(u * TAU * 1.1 + it.ph) * Math.min(1, u * 3);
      const rot = lean0 - it.roll * Math.pow(u, 1.05) * (it.spin > 0 ? 1 : -0.7) + 0.16 * Math.sin(u * 5 + it.ph) * Math.min(1, u * 2);
      const near = 1 + it.depth * Math.sin(u * Math.PI * 1.4 + it.ph) * Math.min(1, u * 2.5);
      const scl = unit * (1 - (1 - it.recede) * Math.pow(u, 1.15)) * near;
      const yaw = restI / SP.N * TAU + it.spin * TAU * (u * u * 0.4 + u * 0.6);
      const squash = 1 - 0.32 * Math.min(1, u * 2.5) * (0.5 - 0.5 * Math.cos(u * TAU * it.tumble + it.ph * 0.3));
      const alpha = op * (1 - ss(0.7, 1, u)) * (0.85 + 0.15 * near);
      const f = (((yaw / TAU) * SP.N) % SP.N + SP.N) % SP.N, i0 = Math.floor(f) % SP.N, i1 = (i0 + 1) % SP.N, w1 = f - Math.floor(f);
      const v0 = SP.views[i0], v1 = SP.views[i1];
      if (v0) draw(v0, alpha * (1 - w1), px0 + dx, py0 + dy, rot, scl, hc * (scl / unit), it.flip, squash);
      if (v1) draw(v1, alpha * w1, px0 + dx, py0 + dy, rot, scl, hc * (scl / unit), it.flip, squash);
    });
    g.globalAlpha = 1;
    g.setTransform(1, 0, 0, 1, 0, 0);
  }

  // The mark beside the title, drawn from the same traced outline as the logo petal (units of 1/100 of its height).
  logoPaths() {
    if (this._lp) return this._lp;
    const L = this.logo(), d = (p) => { let o = ''; for (let i = 0; i < p.length; i += 2) o += (i ? 'L' : 'M') + (p[i] * 100).toFixed(1) + ' ' + (p[i + 1] * 100).toFixed(1); return o + 'Z'; };
    this._lp = { ink: L.ink.map(d).join(''), mint: L.mint.map(d).join('') };
    return this._lp;
  }

  renderVals() {
    const dk = this.dark(), ph = this.photo(), on = !!(this.state && this.state.logoOn), lp = this.logoPaths();
    return {
      logoInkD: lp.ink, logoMintD: lp.mint,
      logoMintCol: (() => {
        const mint = dk ? [118, 240, 168] : [35, 121, 79], fg = ph ? [255, 255, 255] : dk ? [241, 236, 227] : [28, 26, 23];
        const c = (this.state && this.state.logoWhite) ? this.mixc(fg, mint, 0.1) : mint;
        return 'rgb(' + c.map((v) => Math.round(v)).join(',') + ')';
      })(),
      logoW: on ? '23px' : '0px', logoGap: on ? '14px' : '0px', logoO: on ? '1' : '0', logoGlow: on ? 'c4c-glow on' : 'c4c-glow',
      ctaLine: ph ? 'rgba(255, 255, 255, 0.7)' : dk ? 'rgba(241, 236, 227, 0.55)' : 'rgba(28, 26, 23, 0.45)', isPhoto: ph, panelBg: ph ? 'rgba(29, 27, 24, 0.9)' : dk ? '#1D1B18' : '#F3EEE8',
      canvasRef: this.refFn(), anchorRef: this.anchorFn(), replay: this.replayFn(), fieldRef: this.fieldFn(), rootsAccRef: this.rootsAccFn(), swayOrigin: (this.state && this.state.swayOrigin) || '50% 100%',
      bg: ph ? '#F3EEE8' : dk ? '#1D1B18' : '#F3EEE8', fg: ph ? '#FFFFFF' : dk ? '#F1ECE3' : '#1C1A17', muted: ph ? 'rgba(255, 255, 255, 0.86)' : dk ? '#B5AC9F' : '#6B645B',
      sBg: dk && !ph ? '#1D1B18' : '#F3EEE8', sFg: dk && !ph ? '#F1ECE3' : '#1C1A17', sMuted: dk && !ph ? '#B5AC9F' : '#6B645B', sRule: dk && !ph ? '#3A3631' : '#D1C9BD', sLine: dk && !ph ? 'rgba(241, 236, 227, 0.5)' : 'rgba(28, 26, 23, 0.4)', rootsRef: this.rootsFn(),
      photoH: (this.state && this.state.photoH) || '930px', rule: ph ? 'rgba(255, 255, 255, 0.45)' : dk ? '#3A3631' : '#D1C9BD',
      logoSrc: dk ? 'site/5d5e9b5cd9528b7e0df1ad0acc16862e.png' : 'site/5411dae8f807159915a8b3152f97da4d.png'
    };
  }
}
