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
const byLabel = (o) => (k, n, s) => o[s]; // a published per-size table, keyed by the size label

export const SYSTEMS = {
  corail: {
    id: 'corail', maker: 'DePuy Synthes', label: 'DePuy Synthes · CORAIL stem + PINNACLE cup',
    blurb: 'The most widely implanted cementless stem worldwide, very common in Indian centres.',
    stem: {
      name: 'CORAIL', desc: 'Cementless, titanium alloy, fully hydroxyapatite coated, quadrangular cross-section with horizontal and vertical grooves.',
      taper: '12/14', sizes: ['8', '9', '10', '11', '12', '13', '14', '15', '16', '18', '20'],
      // published (CORAIL size tables): length B, from the medial neck cut to the tip (the shoulder-to-tip length A is 22 mm more)
      length: byLabel({ 8: 93, 9: 108, 10: 118, 11: 123, 12: 128, 13: 133, 14: 138, 15: 143, 16: 148, 18: 158, 20: 168 }),
      // published: KS 135° offset C, measured with a 28 mm +5 head (heads.ref)
      offset: byLabel({ 8: 38.3, 9: 38.8, 10: 39.5, 11: 40.3, 12: 41.0, 13: 41.7, 14: 42.3, 15: 43.0, 16: 43.8, 18: 44.8, 20: 45.8 }),
      coat: 1.0, grooves: true, look: 'ha',
      // Each option moves the head centre by its published offset and neck-height change from KS (dOff, dH, mm).
      necks: [
        { id: 'KS', name: 'KS 135° standard', short: 'KS 135°', nsa: 135 }, // sizes 8–20, neck height 36 mm
        // KHO: sizes 9–20; offset 45.7–52.9 mm; neck height 35 mm (36 mm in sizes 18 and 20)
        { id: 'KHO', name: 'KHO 135° high offset', short: 'KHO 135°', nsa: 135, minK: 2, dOff: byLabel({ 9: 6.9, 10: 6.9, 11: 6.9, 12: 6.9, 13: 6.8, 14: 6.9, 15: 6.9, 16: 6.9, 18: 7.0, 20: 7.1 }), dH: (k, n, s) => (Number(s) >= 18 ? 0 : -1) },
        // KLA coxa vara high offset, collared: sizes 9–20; offset 45.6–52.8 mm; neck height 30 mm (31 mm in 18 and 20)
        { id: 'KLA', name: 'KLA 125° coxa vara', short: 'KLA 125°', nsa: 125, collar: true, minK: 2, dOff: byLabel({ 9: 6.8, 10: 6.8, 11: 6.8, 12: 6.8, 13: 6.8, 14: 6.8, 15: 6.8, 16: 6.8, 18: 7.0, 20: 7.0 }), dH: (k, n, s) => (Number(s) >= 18 ? -5 : -6) },
        // STD 125°: sizes 8–14; offset 38.4–42.4 mm (as KS); neck height 31 mm
        { id: 'S125', name: 'STD 125° standard', short: 'STD 125°', nsa: 125, maxK: 7, dOff: 0.1, dH: -5 },
        // SN short neck 135°: sizes 8–14; offset 33.0–34.2 mm (5.3 mm less than KS); neck height 31 mm
        { id: 'SN', name: 'SN 135° short neck', short: 'SN 135°', nsa: 135, maxK: 7, dOff: -5.3, dH: -5 },
      ],
    },
    // shells: published 38–66 mm (primary). Sector shell: three screw holes.
    cup: { name: 'PINNACLE', desc: 'Hemispherical titanium shell with POROCOAT porous coating; Sector shell with screw holes.', min: 38, max: 66, look: 'beads', liner: 'Marathon cross-linked polyethylene liner', holes: () => 3 },
    heads: {
      name: 'ARTICUL/EZE', taper: '12/14', diams: [28, 32, 36], ref: 5, // the stem tables are measured with a +5 head
      // published (ARTICUL/EZE trial heads; 36 mm metal heads −2 to +12). +12 and +13 are skirted.
      offsets: { 28: [1.5, 5, 8.5, 12], 32: [1, 5, 9, 13], 36: [-2, 1.5, 5, 8.5, 12] },
      // published: BIOLOX delta ceramic heads are made in fewer lengths (no −2, no skirted 28/32 mm)
      matOffsets: { delta: { 28: [1.5, 5, 8.5], 32: [1, 5, 9], 36: [1.5, 5, 8.5, 12] } },
      // published (Marathon liner chart): 32 mm liners in 52–66 mm shells; 36 mm +4 liners from 54 mm (neutral from 56 mm)
      minCup: { 32: 52, 36: 54 },
      mats: ['cocr', 'delta'],
    },
    inst: { broach: 'CORAIL broach on handle', stemfinal: 'CORAIL stem (final)', introducer: 'PINNACLE cup impactor', liner: 'PINNACLE Marathon liner', trialhead: 'ARTICUL/EZE trial head', headfinal: 'ARTICUL/EZE head (final)', planer: 'CORAIL calcar planer' },
    notes: ['Published: sizes 8–20 with length and offset for every size; KS 135°, KHO 135° high offset, KLA 125° coxa vara, STD 125° and SN 135° short neck with their offsets and neck heights; table values are measured with a 28 mm +5 head; ARTICUL/EZE head lengths for metal and BIOLOX delta heads; PINNACLE primary shells 38–66 mm; Marathon liner sizes for 32 and 36 mm heads.', 'Approx.: stem width and thickness for each size (a shared canal-fit model); the Marathon liner chart is from an older PINNACLE edition. Shells under 48 mm take 22–28 mm liners, which the trainer does not offer.'],
    sources: [
      ['CORAIL product rationale and surgical technique (size tables, head list)', 'https://bengalorthosurgical.com/wp-content/uploads/2019/02/DSEMJRC061606652-CORAIL-Platform-Brochure.pdf'],
      ['CORAIL surgical technique (size tables incl. STD 125° and SN)', 'https://www.kalteq.com/wp-content/uploads/2024/07/CORAIL-GENERAL.pdf'],
      ['PINNACLE surgical technique (shell range)', 'https://ortomedic.no/wp-content/uploads/Brosjyrer/Pinnacle-Surgical-Technique-brosjyre.pdf'],
      ['PINNACLE design rationale (Marathon liner chart, 36 mm head lengths)', 'https://www.nehasurgical.com/wp-content/uploads/2023/11/Depuy_Synthes.pdf'],
    ],
  },
  accolade: {
    id: 'accolade', maker: 'Stryker', label: 'Stryker · ACCOLADE II stem + TRIDENT II cup',
    blurb: 'Tapered-wedge stem; TRIDENT II launched in India in April 2026.',
    stem: {
      name: 'ACCOLADE II', desc: 'Cementless tapered wedge, titanium alloy, PureFix HA over titanium plasma spray proximally, V40 taper.',
      taper: 'V40', sizes: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'],
      // published: stem length C, shoulder to tip, 93–126 mm (+3 mm a size). Length below the neck cut taken as C − 20 mm (approx.).
      length: (k, n, s) => 93 + 3 * Number(s) - 20,
      // published: 132° offset D for each size (0 mm head)
      offset: byLabel({ 0: 28, 1: 29, 2: 33, 3: 35, 4: 38, 5: 40, 6: 41, 7: 46, 8: 47, 9: 49, 10: 51, 11: 53 }),
      coat: 0.45, grooves: false, look: 'ha',
      necks: [
        { id: '132', name: '132° standard offset', short: '132°', nsa: 132 },
        // published: 127° offsets 32–58 mm, 3–6 mm more than 132° for the same size, same neck length. Height change approx.
        { id: '127', name: '127° high offset', short: '127° HO', nsa: 127, dOff: byLabel({ 0: 4, 1: 5, 2: 4, 3: 3, 4: 4, 5: 4, 6: 4, 7: 4, 8: 4, 9: 4, 10: 6, 11: 5 }), dH: -2 },
      ],
    },
    // published: shells 42–66 mm in 2 mm steps; hemispherical with holes: 3 holes (42–50 mm), 5 holes (52–66 mm)
    cup: { name: 'TRIDENT II Tritanium', desc: 'Additively manufactured Tritanium porous titanium shell; X3 cross-linked polyethylene insert.', min: 42, max: 66, look: 'porous', liner: 'X3 polyethylene insert', holes: (od) => (od <= 50 ? 3 : 5) },
    heads: {
      name: 'V40', taper: 'V40', diams: [28, 32, 36],
      // published: LFIT CoCr V40 heads (also the trial set)
      offsets: { 28: [-4, 0, 4, 6, 8, 12], 32: [-4, 0, 4, 8, 12], 36: [-5, 0, 5, 10] },
      // published: BIOLOX delta V40 heads come in other lengths, so Stryker asks you to choose the head material before the trial
      matOffsets: { delta: { 28: [-4, -2.7, 0, 4], 32: [-4, 0, 4], 36: [-5, -2.5, 0, 2.5, 5, 7.5] } },
      // published (X3 insert chart): 32 mm inserts from a 44 mm shell, 36 mm from 48 mm (0° only below 52 mm)
      minCup: { 32: 44, 36: 48 }, mats: ['cocr', 'delta'],
    },
    inst: { broach: 'ACCOLADE II broach on handle', stemfinal: 'ACCOLADE II stem (final)', introducer: 'TRIDENT II shell impactor', liner: 'X3 insert', trialhead: 'V40 trial head', headfinal: 'V40 head (final)' },
    notes: ['Published: sizes 0–11 with offset, neck length and shoulder-to-tip length for every size; 132° and 127° necks; V40 head lengths for LFIT CoCr and BIOLOX delta heads; TRIDENT II Tritanium shells 42–66 mm with the X3 insert chart and hole counts.', 'Approx.: stem length below the neck cut (shoulder length − 20 mm), the height change of the 127° neck, stem width and thickness for each size (a shared canal-fit model).'],
    sources: [
      ['ACCOLADE II surgical protocol (implant table, V40 heads)', 'https://az621074-1-cugdarb7eqgsg5g5.a01.azurefd.net/syk-mobile-content-cdn/global-content-system/SYKGCSDOC-2-45343/OrTQyxQIqD2-WhrxKy8f3JDuPuEV4Q/ACCII_SP_1.pdf'],
      ['TRIDENT II Tritanium surgical protocol (shell sizes, X3 insert chart; Italian)', 'https://www.stryker.com/content/dam/stryker/joint-replacement/products/trident-ii/resources/Trident%20II%20Tritanium%20Surgical%20Protocol%20-%20IT.pdf'],
      ['TRIDENT II (Stryker India)', 'https://www.stryker.com/in/en/joint-replacement/products/trident-ii.html'],
      ['TRIDENT II launch in India, April 2026', 'https://www.biospectrumindia.com/news/91/27732/stryker-announces-launch-of-trident-ii-acetabular-system-in-india-for-hip-replacement-.html'],
    ],
  },
  polar: {
    id: 'polar', maker: 'Smith+Nephew', label: 'Smith+Nephew · POLARSTEM + R3 cup',
    blurb: 'Fully HA-coated stem with three offset versions; OXINIUM heads.',
    stem: {
      name: 'POLARSTEM', desc: 'Cementless titanium alloy stem, fully coated with porous titanium plasma spray and HA, double-tapered, proximal and distal grooves.',
      taper: '12/14', sizes: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'],
      // published: stem length II, from the neck-cut point to the tip (length I, from the shoulder, is about 18 mm more)
      length: byLabel({ 0: 107, 1: 114, 2: 118, 3: 122, 4: 125, 5: 129, 6: 133, 7: 137, 8: 141, 9: 145, 10: 149, 11: 154 }),
      // published: standard 135° offset with an S/+0 head
      offset: byLabel({ 0: 37, 1: 39, 2: 40, 3: 41, 4: 42, 5: 42, 6: 43, 7: 43, 8: 44, 9: 45, 10: 45, 11: 46 }),
      coat: 1.0, grooves: true, look: 'ha',
      necks: [
        { id: 'STD', name: '135° standard', short: 'Std 135°', nsa: 135 }, // sizes 0–11, neck height 28 mm
        // published: lateral (high offset) 126°, sizes 1–11, offset 43–49 mm, neck height 26 mm
        { id: 'LAT', name: '126° lateral', short: 'Lat 126°', nsa: 126, minK: 2, dOff: byLabel({ 1: 4, 2: 3, 3: 3, 4: 3, 5: 3, 6: 3, 7: 3, 8: 3, 9: 3, 10: 3, 11: 3 }), dH: -2 },
        // published: valgus (reduced offset) 145°, sizes 0–7, offset 36–40 mm, neck height 30 mm
        { id: 'VAL', name: '145° valgus', short: 'Valgus 145°', nsa: 145, maxK: 8, dOff: byLabel({ 0: -1, 1: -3, 2: -3, 3: -3, 4: -4, 5: -3, 6: -3, 7: -3 }), dH: 2 },
      ],
    },
    cup: { name: 'R3', desc: 'Hemispherical titanium shell, porous coated; 3-hole version.', min: 46, max: 70, look: 'porous', liner: 'R3 XLPE liner', holes: () => 3 },
    heads: {
      name: '12/14', taper: '12/14', diams: [28, 32, 36],
      // published (POLARSTEM tables): head lengths XS −3, S 0, M +4, L +8, XL +12. Which lengths each diameter and material is made in: approx.
      offsets: { 28: [-3, 0, 4, 8, 12], 32: [-3, 0, 4, 8, 12], 36: [-3, 0, 4, 8, 12] },
      minCup: { 32: 48, 36: 52 }, // approx. (secondary copy of the R3 liner chart)
      mats: ['oxinium', 'cocr', 'delta'],
    },
    inst: { broach: 'POLARSTEM broach on handle', stemfinal: 'POLARSTEM stem (final)', introducer: 'R3 cup impactor', liner: 'R3 XLPE liner', trialhead: 'Trial head (12/14)', headfinal: 'OXINIUM / CoCr head (final)' },
    notes: ['Published: sizes 0–11 with stem length and offset for every size; standard 135°, lateral 126° (sizes 1–11) and valgus 145° (sizes 0–7) with their offsets and neck heights; head lengths XS −3 to XL +12; full Ti/HA coating; R3 shells 46–70 mm.', 'Approx.: which head lengths each diameter and material comes in, the smallest R3 shell for 32 and 36 mm heads, stem width and thickness for each size (a shared canal-fit model).'],
    sources: [
      ['POLARSTEM design rationale (dimension tables)', 'https://ortovit.eu/wp-content/uploads/2021/09/polarstem_design_rationale_cementless_03858_v2_us.pdf'],
      ['POLARSTEM instructions for use (neck versions, coating)', 'https://smith-nephew.stylelabs.cloud/api/public/content/dda3044cb508477195f9fb946f902eef?v=277c7283&download=true'],
      ['POLARSTEM (Smith+Nephew)', 'https://www.smith-nephew.com/uk/products/orthopaedic-reconstruction/polarstem/'],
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
        { id: 'LAT', name: '135° high offset (lateral)', short: 'HO 135°', nsa: 135, dOff: 6 }, // offset gain approx.
        { id: 'CV', name: '125° coxa vara', short: '125° CV', nsa: 125 },
      ],
      // Manufacturer test data: the 125° size 1 stem should not be used with heads above 32 mm with a +7 mm neck.
      rule: (sz, neck, headD, hl) => sz.label === '1' && neck.id === 'CV' && headD > 32 && hl >= 0.0069 ? 'Meril: the 125° size 1 LATITUD stem is not recommended with a head above 32 mm and a +7 mm neck length. Choose a shorter head or a 32 mm head.' : null,
    },
    cup: { name: 'LATITUD', desc: 'Modular titanium alloy (Ti6Al4V ELI) shell, commercially pure titanium coated, two or three screw holes.', min: 40, max: 70, look: 'plasma', liner: 'LATITUD HXLPE liner', holes: () => 3 },
    // published (Meril brochure, hip compatibility table): 28 mm heads in 40–58 mm shells, 32 mm from 46 mm, 36 mm from 50 mm
    // (22 mm heads in 40–44 mm and 40 mm heads from 56 mm are not offered in the trainer)
    heads: { name: 'LATITUD', taper: '12/14', diams: [28, 32, 36], offsets: { 28: [-3.5, 0, 3.5, 7], 32: [-3.5, 0, 3.5, 7], 36: [-3.5, 0, 3.5, 7] }, minCup: { 32: 46, 36: 50 }, maxCup: { 28: 58 }, mats: ['cocr', 'delta'] },
    inst: { broach: 'LATITUD broach on handle', stemfinal: 'LATITUD uncemented stem (final)', introducer: 'LATITUD cup impactor', liner: 'LATITUD liner', trialhead: 'LATITUD trial head', headfinal: 'LATITUD head (final)' },
    notes: ['Published: uncemented stem sizes 0–10 in all three necks (135° standard, 135° high offset/lateral, 125° coxa vara), Ti-6Al-4V with HA below the resection line, vertical and horizontal grooves, 12/14 taper; titanium-coated shells 40–70 mm with HXLPE liners and the shell–liner–head table; CoCr and BIOLOX delta heads (US FDA 510(k) K172857); a +7 mm head option.', 'Approx.: stem lengths and offsets, the high-offset gain, head lengths other than +7, stem width and thickness (not in the brochure or the FDA summary).'],
    sources: [
      ['Meril: LATITUD hip replacement system (brochure MH/BRC/HS/001 Rev-00: sizes, compatibility table)', 'https://www.merillife.com/our-products/orthopedics/latitud-hip-replacement-system'],
      ['LATITUD in hip fracture: shell and head ranges (Cureus 2025, PMC)', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC12166103/'],
      ['US FDA 510(k) K172857 summary (components and materials)', 'https://www.accessdata.fda.gov/cdrh_docs/pdf17/K172857.pdf'],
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
export const neckOk = (v, k) => { const o = neckOf(v); return !((o.minK && k < o.minK) || (o.maxK && k > o.maxK)); };
// a neck option's published change from the standard neck for one stem size (a number, or a per-size table)
export const neckDelta = (v, sz) => typeof v === 'function' ? (v(sz.k, stemSizes(), sz.label) || 0) : (v || 0);
export const sizeLabel = (k) => active.stem.sizes[Math.max(0, Math.min(active.stem.sizes.length - 1, (k | 0) - 1))];
export const stemSizes = () => active.stem.sizes.length;
export const stemLabel = (k) => `${active.stem.name} size ${sizeLabel(k)}`;
export const headDiams = () => active.heads.diams;
// Head lengths. Some systems make their ceramic heads in fewer or other lengths (matOffsets): the list follows the
// head material chosen for the case (setHeadMat), as the trial heads should.
let curMat = 0;
export const setHeadMat = (i) => { curMat = i | 0; };
export const headOffsets = (d, m = curMat) => {
  const H = active.heads, id = H.mats[Math.max(0, Math.min(H.mats.length - 1, m | 0))], mo = H.matOffsets && H.matOffsets[id];
  return ((mo && mo[d]) || H.offsets[d] || H.offsets[36] || [0]).map(v => v / 1000);
};
export const nearestIdx = (arr, v) => { let b = 0; for (let i = 1; i < arr.length; i++) if (Math.abs(arr[i] - v) < Math.abs(arr[b] - v)) b = i; return b; };
export const snapHead = (d, hl, m) => { const o = headOffsets(d, m); return o[nearestIdx(o, hl)]; };
export const defaultHeadLen = (d, m) => snapHead(d, 0, m);
export const headRef = () => (active.heads.ref || 0) / 1000; // the head length the stem offset tables are measured with
export const cupHoles = (od) => (active.cup.holes ? active.cup.holes(od) : 3);
export const headLabel = (hl) => { const v = Math.round(hl * 10000) / 10; return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v); };
export const minCupFor = (d) => { const m = active.heads.minCup || {}; let r = 0; for (const [k, v] of Object.entries(m)) if (d >= Number(k)) r = Math.max(r, v); return r; };
// the largest shell a head size has a liner for (e.g. LATITUD 28 mm liners stop at the 58 mm shell)
export const maxCupFor = (d) => ((active.heads.maxCup || {})[d] || 999);
export const headFits = (d, od) => od >= minCupFor(d) && od <= maxCupFor(d);
export const headFitMsg = (d) => { const lo = minCupFor(d), hi = maxCupFor(d); return `A ${d} mm ${active.heads.name} head needs a ${active.cup.name} shell of ${hi < 999 ? `${lo || cupRange()[0]}–${hi} mm` : `${lo} mm or more`}`; };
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
