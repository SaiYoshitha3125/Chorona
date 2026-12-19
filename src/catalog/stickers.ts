import { StickerPayload } from '@/model';

export interface StickerCatalogItem {
  id: string;
  name: string;
  category: 'Emoji' | 'Badges' | 'Arrows & Shapes' | 'Travel & Story' | 'Lottie';
  payload: StickerPayload;
}

/**
 * Original minimal CC0 Lottie JSON (animated pulsing star-burst emblem)
 * bundled locally so Lottie rendering works offline without external fetches.
 */
export const SAMPLE_LOTTIE_PULSE = JSON.stringify({
  v: '5.7.4',
  fr: 30,
  ip: 0,
  op: 60,
  w: 256,
  h: 256,
  nm: 'Chorona Pulse Ring',
  ddd: 0,
  assets: [],
  layers: [
    {
      ddd: 0,
      ind: 1,
      ty: 4,
      nm: 'Ring',
      sr: 1,
      ks: {
        o: { a: 0, k: 100 },
        r: { a: 1, k: [{ t: 0, s: [0] }, { t: 60, s: [360] }] },
        p: { a: 0, k: [128, 128, 0] },
        a: { a: 0, k: [0, 0, 0] },
        s: {
          a: 1,
          k: [
            { t: 0, s: [75, 75, 100] },
            { t: 30, s: [110, 110, 100] },
            { t: 60, s: [75, 75, 100] },
          ],
        },
      },
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [150, 150] } },
            {
              ty: 'st',
              c: { a: 0, k: [0.96, 0.62, 0.04, 1] },
              o: { a: 0, k: 100 },
              w: { a: 0, k: 16 },
              lc: 2,
              lj: 2,
            },
            {
              ty: 'tr',
              p: { a: 0, k: [0, 0] },
              a: { a: 0, k: [0, 0] },
              s: { a: 0, k: [100, 100] },
              r: { a: 0, k: 0 },
              o: { a: 0, k: 100 },
            },
          ],
        },
      ],
      ip: 0,
      op: 60,
      st: 0,
    },
  ],
});

export const SAMPLE_LOTTIE_HEARTBEAT = JSON.stringify({
  v: '5.7.4',
  fr: 30,
  ip: 0,
  op: 60,
  w: 256,
  h: 256,
  nm: 'Chorona Pulse Burst',
  ddd: 0,
  assets: [],
  layers: [
    {
      ddd: 0,
      ind: 1,
      ty: 4,
      nm: 'Burst',
      sr: 1,
      ks: {
        o: { a: 0, k: 100 },
        r: { a: 0, k: 0 },
        p: { a: 0, k: [128, 128, 0] },
        a: { a: 0, k: [0, 0, 0] },
        s: {
          a: 1,
          k: [
            { t: 0, s: [82, 82, 100] },
            { t: 15, s: [118, 118, 100] },
            { t: 30, s: [92, 92, 100] },
            { t: 45, s: [112, 112, 100] },
            { t: 60, s: [82, 82, 100] },
          ],
        },
      },
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'sr', sy: 1, pt: { a: 0, k: 6 }, p: { a: 0, k: [0, 0] }, r: { a: 0, k: 0 }, ir: { a: 0, k: 38 }, or: { a: 0, k: 78 }, is: { a: 0, k: 0 }, os: { a: 0, k: 0 } },
            { ty: 'fl', c: { a: 0, k: [0.84, 0.41, 0.33, 1] }, o: { a: 0, k: 100 } },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
        },
      ],
      ip: 0,
      op: 60,
      st: 0,
    },
  ],
});

const EMOJI_LIST: [string, string][] = [
  ['🔥', 'Fire'],
  ['✨', 'Sparkles'],
  ['🎬', 'Clapper'],
  ['🎥', 'Cinema Cam'],
  ['⚡', 'Lightning'],
  ['💥', 'Boom'],
  ['❤️', 'Heart'],
  ['🚀', 'Rocket'],
  ['🎵', 'Music Note'],
  ['🎧', 'Headphones'],
  ['🌟', 'Glow Star'],
  ['🏆', 'Trophy'],
  ['🎉', 'Party'],
  ['💡', 'Idea'],
  ['👀', 'Eyes'],
  ['🙌', 'Celebrate'],
  ['📍', 'Location'],
  ['⏱️', 'Stopwatch'],
  ['🌈', 'Rainbow'],
  ['☀️', 'Sun'],
  ['🌙', 'Moon'],
  ['🌊', 'Wave'],
  ['💎', 'Gem'],
  ['🎯', 'Target'],
  ['✈️', 'Airplane'],
  ['📸', 'Camera'],
  ['🌸', 'Sakura'],
  ['☕', 'Coffee'],
  ['🗺️', 'Map'],
  ['🏝️', 'Island'],
  ['🦋', 'Butterfly'],
  ['🍓', 'Strawberry'],
  ['🧡', 'Warm Heart'],
  ['⭐', 'Gold Star'],
  ['📌', 'Pushpin'],
  ['🎟️', 'Ticket'],
];

const SVG_BADGES: [string, string, string][] = [
  [
    'svg-live',
    'LIVE Pill',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 84"><rect x="4" y="4" width="212" height="76" rx="38" fill="#e11d48" stroke="#fecdd3" stroke-width="5"/><circle cx="48" cy="42" r="14" fill="#ffffff"/><text x="128" y="54" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="38" fill="#ffffff">LIVE</text></svg>`,
  ],
  [
    'svg-new',
    'NEW Tag',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 84"><rect x="4" y="4" width="212" height="76" rx="18" fill="#f59e0b" stroke="#fef3c7" stroke-width="5"/><text x="110" y="55" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="900" font-size="40" fill="#0f172a">NEW!</text></svg>`,
  ],
  [
    'svg-rec',
    'REC Viewfinder',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 84"><rect x="6" y="6" width="228" height="72" rx="12" fill="rgba(15,23,42,0.82)" stroke="#38bdf8" stroke-width="4"/><circle cx="46" cy="42" r="13" fill="#ef4444"/><text x="135" y="54" text-anchor="middle" font-family="monospace" font-weight="700" font-size="36" fill="#f8fafc">REC ●</text></svg>`,
  ],
  [
    'svg-arrow-right',
    'Pointer Arrow',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 120"><path d="M18 60 H188 M142 20 L204 60 L142 100" fill="none" stroke="#f59e0b" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  ],
  [
    'svg-starburst',
    'Star Burst',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><polygon points="100,10 123,68 186,68 135,106 154,168 100,131 46,168 65,106 14,68 77,68" fill="#fbbf24" stroke="#fff7ed" stroke-width="8" stroke-linejoin="round"/></svg>`,
  ],
  [
    'svg-callout',
    'Speech Bubble',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 160"><path d="M24 18 H236 A16 16 0 0 1 252 34 V104 A16 16 0 0 1 236 120 H92 L46 150 V120 H24 A16 16 0 0 1 8 104 V34 A16 16 0 0 1 24 18 Z" fill="#0f172a" stroke="#22d3ee" stroke-width="7"/></svg>`,
  ],
  [
    'svg-story-stamp',
    'Postage Stamp',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 140"><rect x="10" y="10" width="200" height="120" rx="16" fill="#FBF7F2" stroke="#D66853" stroke-width="6" stroke-dasharray="10 6"/><circle cx="72" cy="70" r="32" fill="#FCEAE3" stroke="#D66853" stroke-width="4"/><text x="150" y="64" text-anchor="middle" font-family="Georgia,serif" font-style="italic" font-weight="700" font-size="22" fill="#1E1C1A">Story</text><text x="150" y="92" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="14" fill="#6A9975">AIRMAIL</text></svg>`,
  ],
  [
    'svg-story-tape',
    'Washi Tape',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 80"><polygon points="10,12 232,12 224,68 18,68" fill="#E7C057" opacity="0.88"/><line x1="28" y1="26" x2="212" y2="26" stroke="#FFFDF9" stroke-width="4" stroke-dasharray="12 8"/></svg>`,
  ],
  [
    'svg-story-pin',
    'Location Tag',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 84"><rect x="6" y="8" width="228" height="68" rx="34" fill="#FFFDF9" stroke="#EADFD5" stroke-width="4"/><circle cx="44" cy="42" r="14" fill="#D66853"/><text x="136" y="50" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="24" fill="#1E1C1A">HERE NOW</text></svg>`,
  ],
  [
    'svg-story-day',
    'Day 01 Pill',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 84"><rect x="6" y="6" width="188" height="72" rx="36" fill="#FCEAE3" stroke="#D66853" stroke-width="4"/><text x="100" y="51" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="30" fill="#B54E3B">DAY 01</text></svg>`,
  ],
  [
    'svg-story-memory',
    'Recap Ribbon',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 84"><rect x="8" y="10" width="224" height="64" rx="18" fill="#EBF3ED" stroke="#6A9975" stroke-width="4"/><text x="120" y="51" text-anchor="middle" font-family="Georgia,serif" font-style="italic" font-weight="700" font-size="28" fill="#355E40">Memory Recap</text></svg>`,
  ],
  [
    'svg-subscribe',
    'Follow Pill',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 84"><rect x="6" y="6" width="228" height="72" rx="36" fill="#1E1C1A"/><text x="120" y="51" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="28" fill="#FFFDF9">FOLLOW +</text></svg>`,
  ],
  [
    'svg-verified',
    'Verified Check',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"><circle cx="80" cy="80" r="68" fill="#6A9975"/><path d="M48 82 L70 104 L114 58" fill="none" stroke="#FFFDF9" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  ],
  [
    'svg-spark-crown',
    'Crown Accent',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 140"><polygon points="24,112 40,36 86,74 110,22 134,74 180,36 196,112" fill="#E7C057" stroke="#1E1C1A" stroke-width="6" stroke-linejoin="round"/></svg>`,
  ],
];

export const STICKERS_CATALOG: StickerCatalogItem[] = [
  ...EMOJI_LIST.map(([glyph, name], idx) => ({
    id: `stk-emoji-${idx}`,
    name,
    category: 'Emoji' as const,
    payload: {
      kind: 'emoji' as const,
      value: glyph,
      width: 180,
      height: 180,
    },
  })),
  ...SVG_BADGES.map(([id, name, svg]) => ({
    id,
    name,
    category: id.startsWith('svg-story')
      ? ('Travel & Story' as const)
      : id.includes('arrow') || id.includes('star') || id.includes('crown')
        ? ('Arrows & Shapes' as const)
        : ('Badges' as const),
    payload: {
      kind: 'svg' as const,
      value: svg,
      width: 240,
      height: 120,
    },
  })),
  {
    id: 'stk-shape-ring',
    name: 'Orbit Ring',
    category: 'Arrows & Shapes',
    payload: {
      kind: 'shape',
      value: 'ring',
      fillColor: '#f59e0b',
      accentColor: '#fb7185',
      strokeColor: '#22d3ee',
      strokeWidth: 12,
      width: 280,
      height: 280,
    },
  },
  {
    id: 'stk-shape-card',
    name: 'Gradient Glass Card',
    category: 'Arrows & Shapes',
    payload: {
      kind: 'shape',
      value: 'rounded-card',
      fillColor: '#06b6d4',
      accentColor: '#6366f1',
      strokeColor: '#e0f2fe',
      strokeWidth: 4,
      cornerRadius: 28,
      width: 420,
      height: 240,
    },
  },
  {
    id: 'stk-shape-cream-frame',
    name: 'Paper Story Card',
    category: 'Travel & Story',
    payload: {
      kind: 'shape',
      value: 'rounded-card',
      fillColor: '#FBF7F2',
      accentColor: '#FCEAE3',
      strokeColor: '#D66853',
      strokeWidth: 4,
      cornerRadius: 28,
      width: 400,
      height: 240,
    },
  },
  {
    id: 'stk-lottie-pulse',
    name: 'Lottie Pulse Ring',
    category: 'Lottie',
    payload: {
      kind: 'lottie',
      value: SAMPLE_LOTTIE_PULSE,
      width: 256,
      height: 256,
    },
  },
  {
    id: 'stk-lottie-burst',
    name: 'Lottie Coral Burst',
    category: 'Lottie',
    payload: {
      kind: 'lottie',
      value: SAMPLE_LOTTIE_HEARTBEAT,
      width: 256,
      height: 256,
    },
  },
];
