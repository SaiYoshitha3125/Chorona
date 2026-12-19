import {
  AspectRatioPreset,
  CanvasBackground,
  Clip,
  EffectInstance,
  MediaAsset,
  PROJECT_SCHEMA_VERSION,
  Project,
  createClip,
  createDefaultCanvas,
  createDefaultTextPayload,
  createId,
  createTrack,
} from '@/model';
import { computeFitScale } from '@/media';
import { FILTERS_CATALOG, createFilterEffectInstance } from './filters';
import { EFFECTS_CATALOG, createEffectInstanceFromCatalog } from './effects';

export interface TemplatePlaceholderSlot {
  id: string;
  label: string;
  kind: 'text' | 'media';
  defaultValue: string;
}

export interface ProjectTemplate {
  id: string;
  name: string;
  category:
    | 'Reels & Shorts'
    | 'YouTube'
    | 'Promo & Product'
    | 'Kinetic Text'
    | 'Vlog & Travel'
    | 'Podcast & Quote';
  aspectRatio: Exclude<AspectRatioPreset, 'custom'>;
  duration: number;
  description: string;
  accentGradient: [string, string];
  background: CanvasBackground;
  filterId?: string;
  effectId?: string;
  transitionInType: string;
  textAnimationPreset: string;
  placeholders: TemplatePlaceholderSlot[];
}

export interface TemplateRemakeOverrides {
  textValues?: Record<string, string>;
  mediaAssets?: Record<string, MediaAsset>;
}

interface TemplateBlueprint {
  id: string;
  name: string;
  category: ProjectTemplate['category'];
  aspectRatio: Exclude<AspectRatioPreset, 'custom'>;
  duration: number;
  description: string;
  colors: [string, string];
  headline: string;
  subline: string;
  filterId?: string;
  effectId?: string;
  transitionInType: string;
  textAnimationPreset: string;
}

const TEMPLATE_BLUEPRINTS: TemplateBlueprint[] = [
  // Reels & Shorts (6)
  { id: 'tpl-reel-kinetic', name: 'Kinetic Vertical Opener', category: 'Reels & Shorts', aspectRatio: '9:16', duration: 6, description: 'Punchy 9:16 opener with zoom transition and bold typography.', colors: ['#0f172a', '#f59e0b'], headline: 'MAKE IT MOVE', subline: 'Shot & edited locally', filterId: 'flt-teal-orange', transitionInType: 'zoom-in', textAnimationPreset: 'pop-bounce' },
  { id: 'tpl-reel-neon', name: 'Cyber Night Reel', category: 'Reels & Shorts', aspectRatio: '9:16', duration: 6, description: 'Neon Tokyo grading with glitch cut and electric caption.', colors: ['#1e1b4b', '#22d3ee'], headline: 'AFTER HOURS', subline: 'MIDNIGHT EDITION', filterId: 'flt-tokyo-night', effectId: 'fx-rgb-subtle', transitionInType: 'glitch-cut', textAnimationPreset: 'slide-left' },
  { id: 'tpl-reel-dayinlife', name: 'Day In The Life', category: 'Reels & Shorts', aspectRatio: '9:16', duration: 8, description: 'Warm 400 film stock look with soft iris reveal.', colors: ['#78350f', '#fde68a'], headline: '07:30 AM', subline: 'Morning routine vlog', filterId: 'flt-portra-warm', transitionInType: 'iris-circle', textAnimationPreset: 'fade-up' },
  { id: 'tpl-reel-countdown', name: '3-2-1 Drop Hook', category: 'Reels & Shorts', aspectRatio: '9:16', duration: 5, description: 'Fast beat-hook vertical layout with flash-to-white cut.', colors: ['#881337', '#fb7185'], headline: 'WAIT FOR IT', subline: 'Drop in 3… 2… 1…', filterId: 'flt-vivid-pop', transitionInType: 'dip-white', textAnimationPreset: 'kinetic-zoom' },
  { id: 'tpl-reel-minimal', name: 'Minimal Editorial', category: 'Reels & Shorts', aspectRatio: '9:16', duration: 7, description: 'Clean monochrome matte frame with typewriter title.', colors: ['#18181b', '#a1a1aa'], headline: 'LESS NOISE.', subline: 'MORE STORY.', filterId: 'flt-bw-matte', transitionInType: 'wipe-up', textAnimationPreset: 'typewriter' },
  { id: 'tpl-reel-golden', name: 'Golden Hour Story', category: 'Reels & Shorts', aspectRatio: '9:16', duration: 7, description: 'Sun-drenched light leak and warm cinema filter.', colors: ['#9a3412', '#fbbf24'], headline: 'GOLDEN HOUR', subline: 'Chasing sunlight', filterId: 'flt-golden-hour', effectId: 'fx-leak-sunset', transitionInType: 'burn-flash', textAnimationPreset: 'fade-up' },

  // YouTube (4)
  { id: 'tpl-yt-intro', name: 'Creator Channel Intro', category: 'YouTube', aspectRatio: '16:9', duration: 6, description: 'Widescreen 16:9 channel intro with animated badge and tagline.', colors: ['#0b1120', '#38bdf8'], headline: 'YOUR CHANNEL', subline: 'New videos every week', filterId: 'flt-blockbuster', transitionInType: 'slide-left', textAnimationPreset: 'pop-bounce' },
  { id: 'tpl-yt-lowerthird', name: 'Documentary Lower-Third', category: 'YouTube', aspectRatio: '16:9', duration: 8, description: 'Clean documentary framing with lower-third speaker card.', colors: ['#0f172a', '#10b981'], headline: 'ALEX RIVERA', subline: 'Cinematographer & Director', filterId: 'flt-nordic-slate', transitionInType: 'wipe-left', textAnimationPreset: 'slide-left' },
  { id: 'tpl-yt-chapter', name: 'Chapter Title Card', category: 'YouTube', aspectRatio: '16:9', duration: 5, description: 'Cinematic chapter divider with 3D cube transition.', colors: ['#1e1b4b', '#a855f7'], headline: 'CHAPTER 01', subline: 'The Architecture', filterId: 'flt-velvet-drama', transitionInType: 'cube-left', textAnimationPreset: 'fade-up' },
  { id: 'tpl-yt-techreview', name: 'Tech Review Spec Sheet', category: 'YouTube', aspectRatio: '16:9', duration: 7, description: 'Crisp studio grade with sharp editorial typography.', colors: ['#090d16', '#06b6d4'], headline: 'HANDS-ON REVIEW', subline: 'Benchmarks & Verdict', filterId: 'flt-editorial-crisp', transitionInType: 'wipe-diagonal', textAnimationPreset: 'typewriter' },

  // Promo & Product (4)
  { id: 'tpl-promo-launch', name: 'Product Launch Teaser', category: 'Promo & Product', aspectRatio: '1:1', duration: 6, description: 'Square launch card with bold highlight typography and spin.', colors: ['#111827', '#f59e0b'], headline: 'INTRODUCING', subline: 'Built for creators', filterId: 'flt-hdr-clarity', transitionInType: 'spin-cw', textAnimationPreset: 'kinetic-zoom' },
  { id: 'tpl-promo-fashion', name: 'Lookbook 4:5 Card', category: 'Promo & Product', aspectRatio: '4:5', duration: 7, description: 'Portrait 4:5 lookbook layout with soft cream grade.', colors: ['#292524', '#fcd34d'], headline: 'AUTUMN COLLECTION', subline: 'Limited Release', filterId: 'flt-soft-cream', transitionInType: 'dissolve', textAnimationPreset: 'fade-up' },
  { id: 'tpl-promo-flash', name: 'Flash Sale Kinetic', category: 'Promo & Product', aspectRatio: '1:1', duration: 5, description: 'High-contrast vibrant promo with diagonal wipe.', colors: ['#9f1239', '#fbbf24'], headline: 'OPEN SOURCE', subline: '100% Free Forever', filterId: 'flt-sunset-blaze', transitionInType: 'rgb-flash', textAnimationPreset: 'pop-bounce' },
  { id: 'tpl-promo-culinary', name: 'Culinary Showcase', category: 'Promo & Product', aspectRatio: '4:5', duration: 6, description: 'Rich appetizing food grading with diamond iris.', colors: ['#450a0a', '#fb923c'], headline: 'FRESHLY CRAFTED', subline: 'Chef’s Special', filterId: 'flt-food-rich', transitionInType: 'iris-diamond', textAnimationPreset: 'fade-up' },

  // Kinetic Text (4)
  { id: 'tpl-text-manifesto', name: 'Bold Manifesto', category: 'Kinetic Text', aspectRatio: '16:9', duration: 6, description: 'High-impact kinetic headline over dark gradient backdrop.', colors: ['#090d16', '#f97316'], headline: 'CREATE WITHOUT LIMITS', subline: 'Local-first. Zero watermarks.', transitionInType: 'zoom-out', textAnimationPreset: 'kinetic-zoom' },
  { id: 'tpl-text-retro', name: 'VHS Tape Title', category: 'Kinetic Text', aspectRatio: '16:9', duration: 6, description: 'Retro 1994 VHS scanlines and tape flicker title card.', colors: ['#1e1b4b', '#ec4899'], headline: 'PLAY ▸ 1994', subline: 'SP • 00:01:24', filterId: 'flt-retro-80s', effectId: 'fx-vhs-classic', transitionInType: 'glitch-cut', textAnimationPreset: 'typewriter' },
  { id: 'tpl-text-cinema', name: 'Ultrawide Trailer Card', category: 'Kinetic Text', aspectRatio: '21:9', duration: 6, description: '21:9 anamorphic cinema title card with slow dissolve.', colors: ['#020617', '#64748b'], headline: 'THE HORIZON', subline: 'COMING SOON', filterId: 'flt-obsidian-crush', transitionInType: 'dip-black', textAnimationPreset: 'fade-up' },
  { id: 'tpl-text-popart', name: 'Comic Pop Opener', category: 'Kinetic Text', aspectRatio: '1:1', duration: 5, description: 'Halftone comic print texture with bounce animation.', colors: ['#3b0764', '#22d3ee'], headline: 'POW! NEW DROP', subline: 'Tap to watch', effectId: 'fx-halftone-pop', transitionInType: 'blinds-v', textAnimationPreset: 'pop-bounce' },

  // Vlog & Travel (3)
  { id: 'tpl-travel-postcard', name: 'Travel Postcard', category: 'Vlog & Travel', aspectRatio: '16:9', duration: 7, description: 'Tropical aqua grade with clock sweep transition.', colors: ['#0c4a6e', '#2dd4bf'], headline: 'KYOTO • JAPAN', subline: 'Autumn Travel Film', filterId: 'flt-tropical', transitionInType: 'wipe-clock', textAnimationPreset: 'fade-up' },
  { id: 'tpl-travel-film', name: '35mm Road Trip', category: 'Vlog & Travel', aspectRatio: '16:9', duration: 8, description: 'Archive Kodachrome colors with warm edge light leak.', colors: ['#451a03', '#f59e0b'], headline: 'HIGHWAY 101', subline: '35mm Road Diary', filterId: 'flt-kodachrome', effectId: 'fx-leak-warm', transitionInType: 'burn-flash', textAnimationPreset: 'slide-left' },
  { id: 'tpl-travel-noir', name: 'City Noir Walk', category: 'Vlog & Travel', aspectRatio: '9:16', duration: 6, description: 'Silver gelatin monochrome with ripple transition.', colors: ['#09090b', '#71717a'], headline: 'MIDNIGHT STREETS', subline: 'Monochrome Study', filterId: 'flt-bw-silver', transitionInType: 'ripple-wave', textAnimationPreset: 'fade-up' },

  // Podcast & Quote (3)
  { id: 'tpl-pod-audiogram', name: 'Podcast Highlight Clip', category: 'Podcast & Quote', aspectRatio: '1:1', duration: 8, description: 'Square podcast clip layout with headline & guest credit.', colors: ['#0f172a', '#6366f1'], headline: 'EPISODE 42', subline: 'Building Open-Source Creative Tools', filterId: 'flt-clean-studio', transitionInType: 'fade', textAnimationPreset: 'fade-up' },
  { id: 'tpl-quote-editorial', name: 'Minimal Quote Card', category: 'Podcast & Quote', aspectRatio: '4:5', duration: 6, description: 'Dark academia quote card with subtle film grain.', colors: ['#1c1917', '#d97706'], headline: '“SIMPLICITY IS CLARITY.”', subline: '— Design Notebook', filterId: 'flt-dark-academia', transitionInType: 'dissolve', textAnimationPreset: 'typewriter' },
  { id: 'tpl-pod-vertical', name: 'Vertical Interview Clip', category: 'Podcast & Quote', aspectRatio: '9:16', duration: 8, description: '9:16 interview snippet with crisp studio look and headline.', colors: ['#111827', '#14b8a6'], headline: 'KEY TAKEAWAY', subline: 'Listen to the full episode', filterId: 'flt-editorial-crisp', transitionInType: 'slide-up', textAnimationPreset: 'pop-bounce' },
];

export const TEMPLATES_CATALOG: ProjectTemplate[] = TEMPLATE_BLUEPRINTS.map((bp) => ({
  id: bp.id,
  name: bp.name,
  category: bp.category,
  aspectRatio: bp.aspectRatio,
  duration: bp.duration,
  description: bp.description,
  accentGradient: bp.colors,
  background: {
    type: 'gradient',
    angleDeg: 135,
    stops: [
      { offset: 0, color: bp.colors[0] },
      { offset: 1, color: bp.colors[1] },
    ],
  },
  filterId: bp.filterId,
  effectId: bp.effectId,
  transitionInType: bp.transitionInType,
  textAnimationPreset: bp.textAnimationPreset,
  placeholders: [
    { id: 'media_main', label: 'Main Clip (Video or Photo)', kind: 'media', defaultValue: '' },
    { id: 'text_headline', label: 'Main Headline', kind: 'text', defaultValue: bp.headline },
    { id: 'text_subline', label: 'Subtitle / Tagline', kind: 'text', defaultValue: bp.subline },
  ],
}));

export const TEMPLATE_CATEGORIES = Array.from(
  new Set(TEMPLATES_CATALOG.map((t) => t.category)),
);

/**
 * Instantiates a ProjectTemplate into a complete editable Chorona Project,
 * replacing placeholder media and text slots ("Remake" workflow).
 */
export function instantiateTemplate(
  template: ProjectTemplate,
  overrides: TemplateRemakeOverrides = {},
): Project {
  const now = new Date().toISOString();
  const canvas = createDefaultCanvas(template.aspectRatio, {
    background: template.background,
  });

  const mediaAssets: Record<string, MediaAsset> = {};
  const videoTrack = createTrack('video', 0, { name: 'Template Media' });
  const textTrack = createTrack('text', 1, { name: 'Template Titles' });
  const audioTrack = createTrack('audio', 2, { name: 'Audio' });

  const mediaEffects: EffectInstance[] = [];
  if (template.filterId) {
    const flt = FILTERS_CATALOG.find((f) => f.id === template.filterId);
    if (flt) mediaEffects.push(createFilterEffectInstance(flt, 1));
  }
  if (template.effectId) {
    const fx = EFFECTS_CATALOG.find((e) => e.id === template.effectId);
    if (fx) mediaEffects.push(createEffectInstanceFromCatalog(fx));
  }

  const mainMedia = overrides.mediaAssets?.media_main;
  let baseClip: Clip;

  if (mainMedia) {
    mediaAssets[mainMedia.id] = mainMedia;
    const fitScale =
      mainMedia.width && mainMedia.height
        ? computeFitScale(mainMedia.width, mainMedia.height, canvas.width, canvas.height)
        : 1;
    const dur = Math.min(template.duration, Math.max(0.5, mainMedia.duration || template.duration));
    baseClip = createClip({
      trackId: videoTrack.id,
      type: mainMedia.kind === 'audio' ? 'image' : mainMedia.kind,
      name: mainMedia.name,
      source: { kind: 'media', assetId: mainMedia.id },
      timelineStart: 0,
      inPoint: 0,
      outPoint: dur,
      duration: template.duration,
      transform: { scaleX: fitScale, scaleY: fitScale },
      effects: mediaEffects,
      transitionIn: {
        id: createId('trn'),
        type: template.transitionInType,
        duration: 0.6,
        easing: 'ease-out',
        params: {},
      },
    });
  } else {
    // Procedural accent visual card placeholder until user remakes with own footage
    baseClip = createClip({
      trackId: videoTrack.id,
      type: 'sticker',
      name: 'Media Placeholder',
      source: {
        kind: 'sticker',
        sticker: {
          kind: 'shape',
          value: 'rounded-card',
          fillColor: template.accentGradient[0],
          accentColor: template.accentGradient[1],
          strokeColor: 'rgba(255,255,255,0.35)',
          strokeWidth: 4,
          cornerRadius: 36,
          width: Math.round(canvas.width * 0.72),
          height: Math.round(canvas.height * 0.62),
        },
      },
      timelineStart: 0,
      duration: template.duration,
      transform: { x: 0, y: 0, opacity: 0.9 },
      effects: mediaEffects,
      transitionIn: {
        id: createId('trn'),
        type: template.transitionInType,
        duration: 0.65,
        easing: 'ease-out',
        params: {},
      },
    });
  }
  videoTrack.clips.push(baseClip);

  const headlineSlot = template.placeholders.find((p) => p.id === 'text_headline');
  const sublineSlot = template.placeholders.find((p) => p.id === 'text_subline');
  const headlineText =
    overrides.textValues?.text_headline?.trim() || headlineSlot?.defaultValue || template.name;
  const sublineText =
    overrides.textValues?.text_subline?.trim() || sublineSlot?.defaultValue || '';

  const baseFont = canvas.width < 1100 ? 74 : 88;
  textTrack.clips.push(
    createClip({
      trackId: textTrack.id,
      type: 'text',
      name: 'Headline',
      source: {
        kind: 'text',
        text: createDefaultTextPayload({
          text: headlineText,
          fontSize: baseFont,
          fontWeight: 800,
          color: '#ffffff',
          strokeColor: '#0f172a',
          strokeWidth: 4,
          shadowColor: 'rgba(0,0,0,0.65)',
          shadowBlur: 18,
          shadowOffsetY: 6,
          letterSpacing: 3,
        }),
      },
      timelineStart: 0.2,
      duration: Math.max(1, template.duration - 0.4),
      transform: { x: 0, y: -0.05 },
      effects: [
        {
          id: createId('fx'),
          type: 'text-anim',
          enabled: true,
          params: {
            inPreset: template.textAnimationPreset,
            outPreset: 'fade-down',
            loopPreset: 'none',
            inDuration: 0.7,
            outDuration: 0.5,
          },
        },
      ],
    }),
  );

  if (sublineText) {
    textTrack.clips.push(
      createClip({
        trackId: textTrack.id,
        type: 'text',
        name: 'Subtitle',
        source: {
          kind: 'text',
          text: createDefaultTextPayload({
            text: sublineText,
            fontSize: Math.round(baseFont * 0.42),
            fontWeight: 600,
            color: '#f8fafc',
            backgroundColor: 'rgba(15, 23, 42, 0.78)',
            backgroundPadding: 16,
            backgroundRadius: 14,
          }),
        },
        timelineStart: 0.55,
        duration: Math.max(1, template.duration - 0.8),
        transform: { x: 0, y: 0.16 },
        transitionIn: {
          id: createId('trn'),
          type: 'fade',
          duration: 0.45,
          easing: 'ease-out',
          params: {},
        },
      }),
    );
  }

  return {
    id: createId('prj'),
    schemaVersion: PROJECT_SCHEMA_VERSION,
    name: `${template.name} Remake`,
    createdAt: now,
    updatedAt: now,
    canvas,
    mediaAssets,
    tracks: [videoTrack, textTrack, audioTrack],
    compoundClips: {},
    markers: [],
  };
}
