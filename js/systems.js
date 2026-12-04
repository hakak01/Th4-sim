// Implant systems. Real, commercially available hip systems used in India, with the published design features
// that change the simulation: stem sizes, neck-shaft angle and offset options, head diameters and neck lengths,
// shell size range. Product names are trademarks of their owners; this trainer is not made, approved or endorsed
// by any of these companies. Shapes are simplified models built from published size tables, not CAD files.
//
// Every value is marked in the notes as "published" (found in a manufacturer or regulatory document listed in
// `sources`) or "approx." (a teaching estimate where no public table was found). Check the current IFU and
// surgical technique of the system you use before relying on any number.
//
// Model conventions (see implants.js): sizes are indexed k = 1..n; each system's width progression is mapped onto
// the same canal-fit model, so every system fits the same femur. Lengths and offsets come from the tables below.

const D2R = Math.PI / 180;
const lin = (a, b) => (k, n) => a + (b - a) * (k - 1) / Math.max(1, n - 1);
const genericL = (k, n) => 110 + 5 * (1 + (k - 1) * 11 / Math.max(1, n - 1));
const genericOff = (k, n) => 34 + 0.5 * (1 + (k - 1) * 11 / Math.max(1, n - 1));

export const SYSTEMS = {
  corail: {
    id: 'corail', maker: 'DePuy Synthes', label: 'DePuy Synthes · CORAIL stem + PINNACLE cup',
    blurb: 'The most widely implanted cementless stem worldwide, very common in Indian centres.',
    stem: {
      name: 'CORAIL', desc: 'Cementless, titanium alloy, fully hydroxyapatite coated, quadrangular cross-section with horizontal and vertical grooves.',
      taper: '12/14', sizes: ['8', '9', '10', '11', '12', '13', '14', '15', '16', '18', '20'],
      // published: 135° collarless standard offsets 38.8 mm (size 9) to 42.3 mm (size 14) and lengths 130–160 mm (sizes 9–14);
      // other sizes extrapolated along the same line.
      length: (k, n, s) => 130 + 6 * (Number(s) - 9),
      offset: (k, n, s) => 38.8 + 0.7 * (Number(s) - 9),
      coat: 1.0, grooves: true, look: 'ha',
      necks: [
        { id: 'KS', name: 'KS 135° standard', short: 'KS 135°', nsa: 135 },
        // published: KHO offsets 45.7–49.2 mm (sizes 9–14), i.e. +6.9 mm; neck height 35 vs 36 mm. Sizes 9–20.
        { id: 'KHO', name: 'KHO 135° high offset', short: 'KHO 135°', nsa: 135, dOff: 6.9, dH: -1, minK: 2 },
        // published: 125° coxa vara (KLA, collared). Offset from turning the neck about its base (approx.). Sizes 9–20.
        { id: 'KLA', name: 'KLA 125° coxa vara', short: 'KLA 125°', nsa: 125, collar: true, minK: 2 },
      ],
    },
    cup: { name: 'PINNACLE', desc: 'Hemispherical titanium shell with POROCOAT porous coating; Sector shell with screw holes.', min: 38, max: 66, look: 'beads', liner: 'Marathon cross-linked polyethylene liner' },
    heads: {
      name: 'ARTICUL/EZE', taper: '12/14', diams: [28, 32, 36],
      // published: 28 mm +1.5/+5/+8.5; 36 mm −2/+1.5/+5/+8.5. 32 mm +1/+5/+9 approx.
      offsets: { 28: [1.5, 5, 8.5], 32: [1, 5, 9], 36: [-2, 1.5, 5, 8.5] },
      minCup: { 32: 48, 36: 54 }, // approx. from the Marathon liner tables (36 mm +4 liners from 54 mm shells)
      mats: ['cocr', 'delta'],
    },
    inst: { broach: 'CORAIL broach on handle', stemfinal: 'CORAIL stem (final)', introducer: 'PINNACLE cup impactor', liner: 'PINNACLE Marathon liner', trialhead: 'ARTICUL/EZE trial head', headfinal: 'ARTICUL/EZE head (final)', planer: 'CORAIL calcar planer' },
    notes: ['Published: sizes 8–20; KS 135°, KHO 135° high offset (+6.9 mm), KLA 125°; offsets and lengths for sizes 9–14; PINNACLE primary shells 38–66 mm; ARTICUL/EZE head lengths.', 'Approx.: offsets and lengths of sizes 8 and 15–20, 32 mm head lengths, the smallest shell for each head size.'],
    sources: [
      ['CORAIL surgical technique (size tables)', 'https://www.kalteq.com/wp-content/uploads/2024/07/CORAIL-GENERAL.pdf'],
      ['CORAIL product rationale and surgical technique', 'http://bengalorthosurgical.com/wp-content/uploads/2019/02/DSEMJRC061606652-CORAIL-Platform-Brochure.pdf'],
      ['CORAIL Hip System design rationale (J&J MedTech)', 'https://www.jnjmedtech.com/system/files/pdf/143211-200611%20CORAIL%20Hip%20System%20Design%20Rationale%20%281%29.pdf'],
      ['PINNACLE surgical technique', 'https://ortomedic.no/wp-content/uploads/Brosjyrer/Pinnacle-Surgical-Technique-brosjyre.pdf'],
      ['PINNACLE design rationale (heads and liners)', 'https://www.nehasurgical.com/wp-content/uploads/2023/11/Depuy_Synthes.pdf'],
    ],
  },
  accolade: {
    id: 'accolade', maker: 'Stryker', label: 'Stryker · ACCOLADE II stem + TRIDENT II cup',
    blurb: 'Tapered-wedge stem; TRIDENT II launched in India in April 2026.',
    stem: {
      name: 'ACCOLADE II', desc: 'Cementless tapered wedge, titanium alloy, PureFix HA coating proximally, V40 taper.',
      taper: 'V40', sizes: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'],
      length: genericL, offset: genericOff, coat: 0.45, grooves: false, look: 'ha',
      necks: [
        { id: '132', name: '132° standard', short: '132°', nsa: 132 },
        { id: '127', name: '127° high offset', short: '127° HO', nsa: 127 },
      ],
    },
    cup: { name: 'TRIDENT II Tritanium', desc: 'Additively manufactured Tritanium porous titanium shell; X3 cross-linked polyethylene insert.', min: 42, max: 66, look: 'porous', liner: 'X3 polyethylene insert' },
    heads: {
      name: 'V40 LFIT', taper: 'V40', diams: [28, 32, 36],
      // published: 36 mm −5/0/+5/+10. 28 mm −3/0/+4/+8 and 32 mm −4/0/+4/+8 approx.
      offsets: { 28: [-3, 0, 4, 8], 32: [-4, 0, 4, 8], 36: [-5, 0, 5, 10] },
      minCup: { 36: 50 }, mats: ['cocr', 'delta'],
    },
    inst: { broach: 'ACCOLADE II broach on handle', stemfinal: 'ACCOLADE II stem (final)', introducer: 'TRIDENT II shell impactor', liner: 'X3 insert', trialhead: 'V40 trial head', headfinal: 'V40 head (final)' },
    notes: ['Published: sizes 0–11; 132° standard and 127° high offset necks; V40 taper; 36 mm V40 heads −5/0/+5/+10; Tritanium shell with X3 insert.', 'Approx.: stem lengths and offsets, the offset gain of the 127° neck, 28 and 32 mm head lengths, shell size range.'],
    sources: [
      ['ACCOLADE II surgical protocol (Stryker)', 'https://az621074-1-cugdarb7eqgsg5g5.a01.azurefd.net/syk-mobile-content-cdn/global-content-system/SYKGCSDOC-2-45343/OrTQyxQIqD2-WhrxKy8f3JDuPuEV4Q/ACCII_SP_1.pdf'],
      ['OrthOracle: ACCOLADE II sizes and neck angles', 'https://www.orthoracle.com/library/stryker-mako-express-workflow-total-hip-replacement-using-accolade-ii-and-tritanium-implants/'],
      ['LFIT V40 head recall list (head lengths by diameter)', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC5572503/'],
      ['TRIDENT II (Stryker India)', 'https://www.stryker.com/in/en/joint-replacement/products/trident-ii.html'],
      ['TRIDENT II launch in India, April 2026', 'https://www.biospectrumindia.com/news/91/27732/stryker-announces-launch-of-trident-ii-acetabular-system-in-india-for-hip-replacement-.html'],
    ],
  },
  polar: {
    id: 'polar', maker: 'Smith+Nephew', label: 'Smith+Nephew · POLARSTEM + R3 cup',
    blurb: 'Cementless stem with a lateral 126° option; OXINIUM heads.',
    stem: {
      name: 'POLARSTEM', desc: 'Cementless, titanium alloy with titanium plasma spray and HA, double-tapered.',
      taper: '12/14', sizes: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'],
      length: lin(126, 172), offset: genericOff, coat: 0.6, grooves: false, look: 'ha', // published: standard stems 126–172 mm
      necks: [
        { id: 'STD', name: '135° standard', short: 'Std 135°', nsa: 135 },
        { id: 'LAT', name: '126° lateral', short: 'Lat 126°', nsa: 126, dOff: 3.5, minK: 2 }, // published: +3.5 mm offset; 11 sizes
      ],
    },
    cup: { name: 'R3', desc: 'Hemispherical titanium shell, porous coated; 3-hole version.', min: 46, max: 68, look: 'porous', liner: 'R3 XLPE liner' },
    heads: {
      name: '12/14', taper: '12/14', diams: [28, 32, 36],
      offsets: { 28: [0, 4, 8], 32: [-4, 0, 4, 8], 36: [-4, 0, 4, 8] }, // approx.
      minCup: { 36: 50 }, mats: ['oxinium', 'cocr', 'delta'],
    },
    inst: { broach: 'POLARSTEM broach on handle', stemfinal: 'POLARSTEM stem (final)', introducer: 'R3 cup impactor', liner: 'R3 XLPE liner', trialhead: 'Trial head (12/14)', headfinal: 'OXINIUM / CoCr head (final)' },
    notes: ['Published: 135° standard and 126° lateral necks (+3.5 mm offset), standard stems 126–172 mm, R3 shells 46–70 mm in 2 mm steps.', 'Approx.: size labels 0–11, offsets, head lengths.'],
    sources: [
      ['POLARSTEM (Smith+Nephew)', 'https://www.smith-nephew.com/uk/products/orthopaedic-reconstruction/polarstem/'],
      ['POLARSTEM surgical technique', 'http://www.rpa.spot.pt/getdoc/34a1f2dd-e093-4f02-a77c-6634f0f8b6b5/POLAR-STEM---Tecnica-Cirurgica.aspx'],
      ['Stem comparison (POLARSTEM lateral offset)', 'https://content.exac.com/wp-content/uploads/sites/3/2018/09/711-77-90_Alteon_HA_Stem_Competitive_Comparison_Web.pdf'],
      ['R3 shells: sizes 46–70 mm (study protocol)', 'https://cdn.clinicaltrials.gov/large-docs/34/NCT03056534/Prot_000.pdf'],
    ],
  },
  latitud: {
    id: 'latitud', maker: 'Meril (made in India)', label: 'Meril · LATITUD stem + LATITUD cup (made in India)',
    blurb: 'Designed and made by Meril in Vapi, Gujarat. The cementless stem follows the CORAIL design philosophy.',
    stem: {
      name: 'LATITUD', desc: 'Cementless titanium alloy stem, HA coated, design adopted from the CORAIL philosophy (manufacturer).',
      taper: '12/14', sizes: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'],
      length: genericL, offset: genericOff, coat: 1.0, grooves: true, look: 'ha',
      necks: [
        { id: 'STD', name: '135° standard', short: 'Std 135°', nsa: 135 },
        { id: 'LAT', name: '135° lateralised', short: 'Lat 135°', nsa: 135, dOff: 6 }, // offset gain approx.
        { id: 'CV', name: '125° standard', short: '125°', nsa: 125 },
      ],
      // Manufacturer test data: the 125° size 1 stem should not be used with heads above 32 mm with a +7 mm neck.
      rule: (sz, neck, headD, hl) => sz.label === '1' && neck.id === 'CV' && headD > 32 && hl >= 0.0069 ? 'Meril: the 125° size 1 LATITUD stem is not recommended with a head above 32 mm and a +7 mm neck length. Choose a shorter head or a 32 mm head.' : null,
    },
    cup: { name: 'LATITUD', desc: 'Modular titanium alloy (Ti6Al4V ELI) shell for cementless fixation.', min: 40, max: 68, look: 'plasma', liner: 'LATITUD polyethylene liner' },
    heads: { name: 'LATITUD', taper: '12/14', diams: [28, 32, 36], offsets: { 28: [-3.5, 0, 3.5, 7], 32: [-3.5, 0, 3.5, 7], 36: [-3.5, 0, 3.5, 7] }, minCup: { 36: 50 }, mats: ['cocr'] },
    inst: { broach: 'LATITUD broach on handle', stemfinal: 'LATITUD uncemented stem (final)', introducer: 'LATITUD cup impactor', liner: 'LATITUD liner', trialhead: 'LATITUD trial head', headfinal: 'LATITUD head (final)' },
    notes: ['Published: uncemented stem sizes 0–10 with 135° standard, 135° lateralised and 125° necks; shells 40–70 mm; heads 22–40 mm; a +7 mm head option; US FDA 510(k) K172857.', 'Approx.: stem lengths and offsets, the lateralised offset gain, the head lengths other than +7.'],
    sources: [
      ['Meril: LATITUD hip replacement system', 'https://www.merillife.com/our-products/orthopedics/latitud-hip-replacement-system'],
      ['LATITUD in hip fracture: shell and head ranges (Cureus 2025, PMC)', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC12166103/'],
      ['US FDA 510(k) K172857', 'https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfPMN/pmn.cfm?ID=K172857'],
    ],
  },
  generic: {
    id: 'generic', maker: 'Generic', label: 'Generic teaching implants (no brand)',
    blurb: 'The original unbranded tapered-wedge stem and press-fit cup.',
    stem: {
      name: 'Generic stem', desc: 'Tapered-wedge cementless stem.', taper: '12/14', sizes: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'],
      length: genericL, offset: genericOff, coat: 0, grooves: false, look: 'ti',
      necks: [{ id: 'STD', name: 'Standard', short: 'Standard', nsa: 132 }, { id: 'HO', name: 'High offset', short: 'High', nsa: 132, dOff: 6, dH: 6 / Math.tan(48 * D2R) }],
    },
    cup: { name: 'Press-fit cup', desc: 'Hemispherical porous shell.', min: 40, max: 68, look: 'plain', liner: 'Liner' },
    heads: { name: 'Head', taper: '12/14', diams: [28, 32, 36], offsets: { 28: [-3.5, 0, 3.5, 7], 32: [-3.5, 0, 3.5, 7], 36: [-3.5, 0, 3.5, 7] }, minCup: { 36: 50 }, mats: ['cocr'] },
    inst: {}, notes: [], sources: [],
  },
};
export const SYSTEM_LIST = ['corail', 'accolade', 'polar', 'latitud', 'generic'];

export const HEAD_MATS = {
  cocr: { name: 'Cobalt-chrome', short: 'CoCr', color: 0xd8dde2, metalness: 0.95, roughness: 0.15 },
  delta: { name: 'BIOLOX delta ceramic', short: 'Ceramic', color: 0xeccfcf, metalness: 0.0, roughness: 0.1 },
  oxinium: { name: 'OXINIUM (oxidised zirconium)', short: 'OXINIUM', color: 0x2b2d31, metalness: 0.55, roughness: 0.14 },
};

// Power tools and other branded kit common in Indian theatres (named in the step cards).
export const POWER = { saw: 'Sagittal saw (Stryker System 8)', reamerDriver: 'Reamer driver (Stryker System 8)' };
export const POWER_SOURCE = ['Stryker System 8 large-bone power tools (Stryker India)', 'https://www.stryker.com/in/en/portfolios/medical-surgical-equipment/power-tools-and-cutting-accessories/large-bone.html'];

// ---------- which system this case uses ----------
const PREF = 'thaTrainer.system';
const CASE = 'thaTrainer.case.v3';
const DEFAULT = 'corail';
export function preferredSystemId() { try { const v = localStorage.getItem(PREF); if (v && SYSTEMS[v]) return v; } catch (e) { } return DEFAULT; }
export function setPreferredSystem(id) { if (!SYSTEMS[id]) return; try { localStorage.setItem(PREF, id); } catch (e) { } }
// a continued case keeps the system it was started with; a new case uses the preference (or ?sys=)
function pick() {
  let q; try { q = new URLSearchParams(location.search); } catch (e) { q = new URLSearchParams(); }
  if (q.get('sys') && SYSTEMS[q.get('sys')]) return q.get('sys');
  if (!q.has('new')) { try { const s = JSON.parse(localStorage.getItem(CASE) || 'null'); if (s && SYSTEMS[s.sys]) return s.sys; } catch (e) { } }
  return preferredSystemId();
}
let active = SYSTEMS[pick()];
export const SYS = () => active;
export function useSystem(id) { if (SYSTEMS[id]) active = SYSTEMS[id]; return active; } // for tests

// ---------- helpers used across the trainer ----------
export const necks = () => active.stem.necks;
export const neckIdx = (v) => typeof v === 'number' ? Math.max(0, Math.min(active.stem.necks.length - 1, v | 0)) : (v ? 1 : 0);
export const neckOf = (v) => active.stem.necks[neckIdx(v)];
export const neckName = (v) => neckOf(v).name;
export const neckOk = (v, k) => !(neckOf(v).minK && k < neckOf(v).minK);
export const sizeLabel = (k) => active.stem.sizes[Math.max(0, Math.min(active.stem.sizes.length - 1, (k | 0) - 1))];
export const stemSizes = () => active.stem.sizes.length;
export const stemLabel = (k) => `${active.stem.name} size ${sizeLabel(k)}`;
export const headDiams = () => active.heads.diams;
export const headOffsets = (d) => (active.heads.offsets[d] || active.heads.offsets[36] || [0]).map(v => v / 1000);
export const nearestIdx = (arr, v) => { let b = 0; for (let i = 1; i < arr.length; i++) if (Math.abs(arr[i] - v) < Math.abs(arr[b] - v)) b = i; return b; };
export const snapHead = (d, hl) => { const o = headOffsets(d); return o[nearestIdx(o, hl)]; };
export const defaultHeadLen = (d) => snapHead(d, 0);
export const headLabel = (hl) => { const v = Math.round(hl * 10000) / 10; return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v); };
export const minCupFor = (d) => { const m = active.heads.minCup || {}; let r = 0; for (const [k, v] of Object.entries(m)) if (d >= Number(k)) r = Math.max(r, v); return r; };
export const headMats = () => active.heads.mats.map(id => ({ id, ...HEAD_MATS[id] }));
export const headMat = (i) => HEAD_MATS[active.heads.mats[Math.max(0, Math.min(active.heads.mats.length - 1, i | 0))]] || HEAD_MATS.cocr;
export const cupRange = () => [active.cup.min, active.cup.max];
export const branded = () => active.id !== 'generic';
export const instName = (id, fallback) => active.inst[id] || fallback;
export const sawName = (fallback) => branded() ? POWER.saw : fallback;
// one line for the operation note: the implant stickers
export function implantRecord(S) {
  const s = active, k = S.broach.size, hd = S.trial.headD;
  if (s.id === 'generic') return `stem size ${sizeLabel(k)} (${neckOf(S.trial.high).name.toLowerCase()} neck); cup ${S.cup.size} mm with liner for a ${hd} mm head; head ${hd} mm, neck ${headLabel(S.trial.headLen)} mm.`;
  const stem = `${s.stem.name} ${neckOf(S.trial.high).name}, size ${sizeLabel(k)}`;
  const cup = `${s.cup.name} shell ${S.cup.size} mm${s.cup.liner ? ` with ${s.cup.liner} for a ${hd} mm head` : ''}`;
  const head = `${headMat(S.trial.headMat).name} ${s.heads.name !== 'Head' ? s.heads.name + ' ' : ''}head ${hd} mm, neck ${headLabel(S.trial.headLen)} mm`;
  return `${s.maker}: ${stem}; ${cup}; ${head}.`;
}
