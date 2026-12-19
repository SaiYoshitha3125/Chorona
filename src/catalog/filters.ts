import { EffectInstance, createId } from '@/model';

export interface FilterCatalogItem {
  id: string;
  name: string;
  category:
    | 'Cinema'
    | 'Editorial'
    | 'Travel'
    | 'Film Stock'
    | 'Moody'
    | 'Portrait'
    | 'Retro'
    | 'Vivid'
    | 'Monochrome';
  swatch: [string, string];
  params: {
    exposure: number;
    brightness: number;
    contrast: number;
    saturation: number;
    highlights: number;
    shadows: number;
    temperature: number;
    tint: number;
    vignette: number;
    sharpen: number;
    grain: number;
    hslHue: number;
    hslSat: number;
    hslLum: number;
  };
}

function makeFilter(
  id: string,
  name: string,
  category: FilterCatalogItem['category'],
  swatch: [string, string],
  overrides: Partial<FilterCatalogItem['params']>,
): FilterCatalogItem {
  return {
    id,
    name,
    category,
    swatch,
    params: {
      exposure: 0,
      brightness: 0,
      contrast: 1,
      saturation: 1,
      highlights: 0,
      shadows: 0,
      temperature: 0,
      tint: 0,
      vignette: 0,
      sharpen: 0,
      grain: 0,
      hslHue: 0,
      hslSat: 0,
      hslLum: 0,
      ...overrides,
    },
  };
}

/**
 * 44 calibrated cinematic filters rendered natively inside the WebGL2 color pipeline.
 */
export const FILTERS_CATALOG: FilterCatalogItem[] = [
  // Cinema (8)
  makeFilter('flt-teal-orange', 'Teal & Orange', 'Cinema', ['#0e7490', '#f97316'], { contrast: 1.18, saturation: 1.12, temperature: 0.14, tint: -0.06, shadows: -0.1, highlights: 0.08, vignette: 0.25 }),
  makeFilter('flt-blockbuster', 'Anamorphic Epic', 'Cinema', ['#1e3a8a', '#fbbf24'], { exposure: 0.05, contrast: 1.24, saturation: 1.08, temperature: -0.08, vignette: 0.35, sharpen: 0.2 }),
  makeFilter('flt-dune-gold', 'Desert Ochre', 'Cinema', ['#78350f', '#f59e0b'], { contrast: 1.15, saturation: 0.92, temperature: 0.32, tint: 0.05, shadows: -0.08, grain: 0.18 }),
  makeFilter('flt-nordic-slate', 'Nordic Cold', 'Cinema', ['#0f172a', '#64748b'], { contrast: 1.14, saturation: 0.72, temperature: -0.28, tint: -0.04, shadows: -0.12, vignette: 0.3 }),
  makeFilter('flt-tokyo-night', 'Neon Rain', 'Cinema', ['#312e81', '#22d3ee'], { exposure: -0.05, contrast: 1.28, saturation: 1.25, temperature: -0.18, tint: 0.16, vignette: 0.32 }),
  makeFilter('flt-emerald-thriller', 'Emerald Matrix', 'Cinema', ['#064e3b', '#34d399'], { contrast: 1.22, saturation: 0.85, temperature: -0.1, tint: -0.22, shadows: -0.15 }),
  makeFilter('flt-velvet-drama', 'Velvet Drama', 'Cinema', ['#3b0764', '#fb7185'], { contrast: 1.2, saturation: 0.95, tint: 0.12, shadows: -0.18, highlights: 0.1, vignette: 0.4 }),
  makeFilter('flt-golden-hour', 'Golden Cinema', 'Cinema', ['#9a3412', '#fde047'], { exposure: 0.12, contrast: 1.1, saturation: 1.18, temperature: 0.35, highlights: 0.14, vignette: 0.18 }),

  // Film Stock (7)
  makeFilter('flt-portra-warm', 'Warm 400 Film', 'Film Stock', ['#92400e', '#fcd34d'], { exposure: 0.08, contrast: 1.06, saturation: 1.05, temperature: 0.16, shadows: 0.12, grain: 0.22 }),
  makeFilter('flt-ektar-punch', 'Vivid 100 Slide', 'Film Stock', ['#be123c', '#38bdf8'], { contrast: 1.22, saturation: 1.32, temperature: 0.08, sharpen: 0.15, grain: 0.14 }),
  makeFilter('flt-cinestill-tungsten', 'Tungsten 800T', 'Film Stock', ['#1e40af', '#f43f5e'], { contrast: 1.18, saturation: 1.1, temperature: -0.24, tint: 0.1, grain: 0.28, vignette: 0.22 }),
  makeFilter('flt-fuji-greens', 'Emerald 200', 'Film Stock', ['#14532d', '#86efac'], { contrast: 1.08, saturation: 1.06, temperature: -0.06, tint: -0.12, shadows: 0.1, grain: 0.2 }),
  makeFilter('flt-kodachrome', 'Archive Chrome', 'Film Stock', ['#991b1b', '#f59e0b'], { contrast: 1.26, saturation: 1.15, temperature: 0.2, shadows: -0.1, grain: 0.25, vignette: 0.28 }),
  makeFilter('flt-lomo-cross', 'Cross Process', 'Film Stock', ['#065f46', '#f472b6'], { contrast: 1.3, saturation: 1.25, hslHue: 0.04, tint: -0.14, vignette: 0.45, grain: 0.3 }),
  makeFilter('flt-superia-fade', 'Matte 35mm', 'Film Stock', ['#475569', '#cbd5e1'], { contrast: 0.9, saturation: 0.88, brightness: 0.04, shadows: 0.2, grain: 0.24 }),

  // Moody (6)
  makeFilter('flt-dark-academia', 'Dark Academia', 'Moody', ['#292524', '#a16207'], { exposure: -0.15, contrast: 1.16, saturation: 0.78, temperature: 0.14, shadows: -0.14, vignette: 0.42 }),
  makeFilter('flt-rainy-seattle', 'Overcast Mist', 'Moody', ['#1e293b', '#94a3b8'], { exposure: -0.08, contrast: 1.04, saturation: 0.65, temperature: -0.2, shadows: 0.06, vignette: 0.25 }),
  makeFilter('flt-obsidian-crush', 'Obsidian Crush', 'Moody', ['#090d16', '#334155'], { exposure: -0.18, contrast: 1.35, saturation: 0.8, shadows: -0.25, highlights: 0.12, vignette: 0.48 }),
  makeFilter('flt-pine-shadow', 'Forest Pine', 'Moody', ['#052e16', '#15803d'], { exposure: -0.1, contrast: 1.15, saturation: 0.82, tint: -0.15, temperature: -0.05, vignette: 0.3 }),
  makeFilter('flt-plum-dusk', 'Plum Dusk', 'Moody', ['#3b0764', '#9333ea'], { exposure: -0.06, contrast: 1.12, saturation: 0.92, tint: 0.2, temperature: -0.12, vignette: 0.3 }),
  makeFilter('flt-amber-noir', 'Amber Shadow', 'Moody', ['#1c1917', '#d97706'], { exposure: -0.12, contrast: 1.24, saturation: 0.85, temperature: 0.26, vignette: 0.38 }),

  // Portrait (6)
  makeFilter('flt-peach-glow', 'Peach Glow', 'Portrait', ['#fda4af', '#fef08a'], { exposure: 0.1, contrast: 1.02, saturation: 1.06, temperature: 0.12, tint: 0.08, shadows: 0.14 }),
  makeFilter('flt-clean-studio', 'Clean Studio', 'Portrait', ['#e2e8f0', '#ffffff'], { exposure: 0.08, contrast: 1.08, saturation: 1.02, highlights: -0.08, shadows: 0.12, sharpen: 0.18 }),
  makeFilter('flt-soft-cream', 'Soft Cream', 'Portrait', ['#fef3c7', '#f5d0fe'], { brightness: 0.05, contrast: 0.94, saturation: 0.95, temperature: 0.1, shadows: 0.18 }),
  makeFilter('flt-bronzed', 'Sun Kissed', 'Portrait', ['#b45309', '#fdba74'], { exposure: 0.06, contrast: 1.1, saturation: 1.12, temperature: 0.24, highlights: 0.08 }),
  makeFilter('flt-porcelain', 'Cool Porcelain', 'Portrait', ['#dbeafe', '#f8fafc'], { exposure: 0.12, contrast: 1.04, saturation: 0.88, temperature: -0.14, tint: 0.05 }),
  makeFilter('flt-editorial-crisp', 'Editorial Crisp', 'Portrait', ['#334155', '#f1f5f9'], { contrast: 1.16, saturation: 0.94, sharpen: 0.32, shadows: 0.05 }),

  // Retro (6)
  makeFilter('flt-retro-70s', '1970s Polaroid', 'Retro', ['#9a3412', '#fde68a'], { contrast: 0.96, saturation: 0.9, temperature: 0.28, tint: 0.06, shadows: 0.18, grain: 0.26, vignette: 0.32 }),
  makeFilter('flt-retro-80s', '80s Synthwave', 'Retro', ['#701a75', '#22d3ee'], { contrast: 1.24, saturation: 1.3, tint: 0.22, temperature: -0.1, vignette: 0.28 }),
  makeFilter('flt-retro-90s', '90s Disposable', 'Retro', ['#166534', '#facc15'], { contrast: 1.12, saturation: 1.08, tint: -0.1, temperature: 0.1, grain: 0.34, vignette: 0.22 }),
  makeFilter('flt-faded-denim', 'Faded Denim', 'Retro', ['#1d4ed8', '#93c5fd'], { brightness: 0.05, contrast: 0.88, saturation: 0.78, temperature: -0.22, shadows: 0.22, grain: 0.2 }),
  makeFilter('flt-sepia-warm', 'Vintage Sepia', 'Retro', ['#451a03', '#fcd34d'], { contrast: 1.08, saturation: 0.35, temperature: 0.45, tint: 0.08, grain: 0.28, vignette: 0.4 }),
  makeFilter('flt-faded-peach', 'Summer Cassette', 'Retro', ['#fb7185', '#fde047'], { brightness: 0.06, contrast: 0.92, saturation: 1.05, temperature: 0.22, tint: 0.1, grain: 0.22 }),

  // Vivid (6)
  makeFilter('flt-vivid-pop', 'Vibrant Pop', 'Vivid', ['#f59e0b', '#06b6d4'], { contrast: 1.14, saturation: 1.38, sharpen: 0.2 }),
  makeFilter('flt-tropical', 'Tropical Aqua', 'Vivid', ['#0d9488', '#38bdf8'], { exposure: 0.08, contrast: 1.12, saturation: 1.32, temperature: -0.08, tint: -0.08 }),
  makeFilter('flt-food-rich', 'Culinary Rich', 'Vivid', ['#dc2626', '#f59e0b'], { exposure: 0.06, contrast: 1.18, saturation: 1.3, temperature: 0.18, sharpen: 0.25 }),
  makeFilter('flt-hdr-clarity', 'HDR Clarity', 'Vivid', ['#0284c7', '#fbbf24'], { contrast: 1.22, saturation: 1.22, highlights: -0.18, shadows: 0.22, sharpen: 0.38 }),
  makeFilter('flt-sunset-blaze', 'Sunset Blaze', 'Vivid', ['#be123c', '#fb923c'], { contrast: 1.18, saturation: 1.36, temperature: 0.3, tint: 0.1 }),
  makeFilter('flt-electric-blue', 'Electric Cobalt', 'Vivid', ['#1d4ed8', '#22d3ee'], { contrast: 1.2, saturation: 1.32, temperature: -0.26, hslHue: -0.02 }),

  // Monochrome (5)
  makeFilter('flt-bw-classic', 'Classic B&W', 'Monochrome', ['#18181b', '#e4e4e7'], { contrast: 1.15, saturation: 0.0 }),
  makeFilter('flt-bw-noir', 'High-Contrast Noir', 'Monochrome', ['#000000', '#ffffff'], { contrast: 1.48, saturation: 0.0, shadows: -0.22, highlights: 0.16, vignette: 0.4 }),
  makeFilter('flt-bw-silver', 'Silver Gelatin', 'Monochrome', ['#27272a', '#d4d4d8'], { exposure: 0.05, contrast: 1.24, saturation: 0.0, grain: 0.25, sharpen: 0.2 }),
  makeFilter('flt-bw-matte', 'Matte Charcoal', 'Monochrome', ['#3f3f46', '#a1a1aa'], { brightness: 0.05, contrast: 0.92, saturation: 0.0, shadows: 0.2, grain: 0.2 }),
  makeFilter('flt-bw-selenium', 'Selenium Tone', 'Monochrome', ['#1e1b4b', '#cbd5e1'], { contrast: 1.22, saturation: 0.12, temperature: -0.18, tint: 0.12, grain: 0.18 }),

  // Editorial & Paper-Cream (10)
  makeFilter('flt-warm-paper', 'Warm Paper', 'Editorial', ['#FBF7F2', '#D66853'], { exposure: 0.08, contrast: 0.96, saturation: 0.94, temperature: 0.16, shadows: 0.16 }),
  makeFilter('flt-blush-peach', 'Blush Peach', 'Editorial', ['#FCEAE3', '#D66853'], { exposure: 0.1, contrast: 1.02, saturation: 1.04, temperature: 0.14, tint: 0.1, shadows: 0.12 }),
  makeFilter('flt-terracotta-sun', 'Terracotta Sun', 'Editorial', ['#D66853', '#E7C057'], { contrast: 1.12, saturation: 1.14, temperature: 0.28, tint: 0.04, vignette: 0.15 }),
  makeFilter('flt-sage-meadow', 'Sage Meadow', 'Editorial', ['#EBF3ED', '#6A9975'], { exposure: 0.06, contrast: 1.04, saturation: 0.96, temperature: -0.04, tint: -0.14, shadows: 0.1 }),
  makeFilter('flt-lavender-mist', 'Lavender Mist', 'Editorial', ['#F1ECF7', '#8F74AD'], { exposure: 0.08, contrast: 0.98, saturation: 0.92, temperature: -0.1, tint: 0.18, shadows: 0.14 }),
  makeFilter('flt-espresso-rich', 'Espresso Rich', 'Editorial', ['#1E1C1A', '#A89E96'], { exposure: -0.06, contrast: 1.24, saturation: 0.88, temperature: 0.12, shadows: -0.12, vignette: 0.28 }),
  makeFilter('flt-butter-cream', 'Butter Cream', 'Editorial', ['#FEF3C7', '#E7C057'], { exposure: 0.12, contrast: 0.94, saturation: 1.06, temperature: 0.22, shadows: 0.18 }),
  makeFilter('flt-rose-quartz', 'Rose Quartz', 'Editorial', ['#FCE7F3', '#F43F7E'], { exposure: 0.06, contrast: 1.05, saturation: 1.08, tint: 0.18, highlights: 0.08 }),
  makeFilter('flt-linen-matte', 'Linen Matte', 'Editorial', ['#F4ECE4', '#8D8279'], { brightness: 0.05, contrast: 0.88, saturation: 0.84, temperature: 0.1, shadows: 0.22, grain: 0.14 }),
  makeFilter('flt-copper-glow', 'Copper Glow', 'Editorial', ['#9A3412', '#FF7A3D'], { contrast: 1.16, saturation: 1.16, temperature: 0.26, highlights: 0.1, sharpen: 0.16 }),

  // Travel & Story Looks (10)
  makeFilter('flt-tokyo-sakura', 'Tokyo Sakura', 'Travel', ['#FCE7F3', '#EC4899'], { exposure: 0.1, contrast: 1.06, saturation: 1.14, tint: 0.16, shadows: 0.12 }),
  makeFilter('flt-santorini-crisp', 'Santorini Crisp', 'Travel', ['#EFF6FF', '#0284C7'], { exposure: 0.1, contrast: 1.16, saturation: 1.2, temperature: -0.14, sharpen: 0.26 }),
  makeFilter('flt-kyoto-autumn', 'Kyoto Autumn', 'Travel', ['#7C2D12', '#F97316'], { contrast: 1.14, saturation: 1.22, temperature: 0.3, vignette: 0.22 }),
  makeFilter('flt-bali-tropical', 'Bali Tropical', 'Travel', ['#065F46', '#34D399'], { exposure: 0.06, contrast: 1.14, saturation: 1.26, tint: -0.1, shadows: 0.1 }),
  makeFilter('flt-paris-cafe', 'Paris Café', 'Travel', ['#78350F', '#FDE68A'], { contrast: 1.06, saturation: 0.94, temperature: 0.18, grain: 0.18, vignette: 0.2 }),
  makeFilter('flt-iceland-ice', 'Icelandic Glacier', 'Travel', ['#0F172A', '#BAE6FD'], { exposure: 0.04, contrast: 1.18, saturation: 0.82, temperature: -0.32, sharpen: 0.2 }),
  makeFilter('flt-marrakech-spice', 'Marrakech Spice', 'Travel', ['#991B1B', '#F59E0B'], { contrast: 1.18, saturation: 1.24, temperature: 0.34, shadows: -0.08 }),
  makeFilter('flt-amalfi-coast', 'Amalfi Lemon', 'Travel', ['#0369A1', '#FACC15'], { exposure: 0.08, contrast: 1.12, saturation: 1.22, temperature: 0.12, highlights: 0.1 }),
  makeFilter('flt-desert-mirage', 'Desert Mirage', 'Travel', ['#92400E', '#FDBA74'], { exposure: 0.06, contrast: 1.1, saturation: 0.92, temperature: 0.32, grain: 0.16 }),
  makeFilter('flt-mint-breeze', 'Coastal Mint', 'Travel', ['#0D9488', '#A7F3D0'], { exposure: 0.08, contrast: 1.06, saturation: 1.1, temperature: -0.12, tint: -0.1 }),
];

export const FILTER_CATEGORIES = Array.from(
  new Set(FILTERS_CATALOG.map((f) => f.category)),
);

export function createFilterEffectInstance(
  filter: FilterCatalogItem,
  intensity = 1,
): EffectInstance {
  return {
    id: createId('flt'),
    type: 'filter',
    enabled: true,
    params: {
      filterId: filter.id,
      name: filter.name,
      intensity,
      ...filter.params,
    },
  };
}
