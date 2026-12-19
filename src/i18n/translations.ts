import { create } from 'zustand';

export type SupportedLocale = 'en' | 'es' | 'ja';

export const LOCALE_LABELS: Record<SupportedLocale, string> = {
  en: 'English',
  es: 'Español',
  ja: '日本語',
};

export interface TranslationDictionary {
  skipToEditor: string;
  projects: string;
  collab: string;
  design: string;
  labs: string;
  export: string;
  undo: string;
  redo: string;
  tour: string;
  freeBadge: string;
  mediaTab: string;
  effectsTab: string;
  audioTab: string;
  aiTab: string;
  play: string;
  pause: string;
  split: string;
  inspector: string;
  timeline: string;
  collabLive: string;
  viewerReadOnly: string;
  tourTitleWelcome: string;
  tourDescWelcome: string;
  tourTitleMedia: string;
  tourDescMedia: string;
  tourTitleTimeline: string;
  tourDescTimeline: string;
  tourTitleAiDesign: string;
  tourDescAiDesign: string;
  tourTitleExportCollab: string;
  tourDescExportCollab: string;
  tourNext: string;
  tourBack: string;
  tourFinish: string;
  tourSkip: string;
}

export const TRANSLATIONS: Record<SupportedLocale, TranslationDictionary> = {
  en: {
    skipToEditor: 'Skip to main editor workspace',
    projects: 'Projects',
    collab: 'Collab',
    design: 'Design',
    labs: 'Labs',
    export: 'Export',
    undo: 'Undo',
    redo: 'Redo',
    tour: 'Quick Tour',
    freeBadge: '100% Free • Local-First',
    mediaTab: 'Media',
    effectsTab: 'Effects',
    audioTab: 'Audio',
    aiTab: 'AI',
    play: 'Play',
    pause: 'Pause',
    split: 'Split',
    inspector: 'Inspector',
    timeline: 'Timeline',
    collabLive: 'Live',
    viewerReadOnly: 'Viewer mode (read-only)',
    tourTitleWelcome: 'Welcome to Chorona',
    tourDescWelcome:
      'Chorona is 100% free, open-source, and runs entirely on your device — zero watermarks, zero subscriptions, zero uploads.',
    tourTitleMedia: 'Media Pool & Smart Search',
    tourDescMedia:
      'Drag and drop videos, photos, or audio, record camera/screen, or use Smart Search to find clips by description.',
    tourTitleTimeline: 'Multi-Track Timeline & Gestures',
    tourDescTimeline:
      'Trim, split (S), ripple-edit, snap to beats, pinch-to-zoom on touch screens, and undo/redo infinitely (Ctrl+Z).',
    tourTitleAiDesign: 'On-Device AI & Design Mode',
    tourDescAiDesign:
      'Use Whisper auto-captions, TTS, Auto Cutout, Stabilization, Script-to-Video, and Konva Design Mode for thumbnails.',
    tourTitleExportCollab: 'Export Anywhere & Collaborate P2P',
    tourDescExportCollab:
      'Export 480p–4K MP4, WebM, GIF, WAV, or PNG in the background queue, bundle .zip projects, or collaborate live via Yjs.',
    tourNext: 'Next',
    tourBack: 'Back',
    tourFinish: 'Start Editing',
    tourSkip: 'Skip',
  },
  es: {
    skipToEditor: 'Ir al espacio de edición principal',
    projects: 'Proyectos',
    collab: 'Colab',
    design: 'Diseño',
    labs: 'Labs',
    export: 'Exportar',
    undo: 'Deshacer',
    redo: 'Rehacer',
    tour: 'Guía rápida',
    freeBadge: '100% Gratis • Local',
    mediaTab: 'Medios',
    effectsTab: 'Efectos',
    audioTab: 'Audio',
    aiTab: 'IA',
    play: 'Reproducir',
    pause: 'Pausar',
    split: 'Dividir',
    inspector: 'Inspector',
    timeline: 'Línea de tiempo',
    collabLive: 'En vivo',
    viewerReadOnly: 'Modo visor (solo lectura)',
    tourTitleWelcome: 'Bienvenido a Chorona',
    tourDescWelcome:
      'Chorona es 100% gratuito, de código abierto y se ejecuta en tu dispositivo: sin marcas de agua ni suscripciones.',
    tourTitleMedia: 'Biblioteca y Búsqueda Inteligente',
    tourDescMedia:
      'Arrastra videos, fotos o audio, graba cámara o pantalla, y busca clips por descripción sin conexión.',
    tourTitleTimeline: 'Línea de Tiempo Multipista',
    tourDescTimeline:
      'Recorta, divide (S), ajusta a ritmos musicales, usa pellizco para zoom táctil y deshaz sin límites (Ctrl+Z).',
    tourTitleAiDesign: 'IA Local y Modo Diseño',
    tourDescAiDesign:
      'Genera subtítulos con Whisper, voz TTS, recorte de fondo, estabilización, guion a video y miniaturas en Konva.',
    tourTitleExportCollab: 'Exportación y Colaboración P2P',
    tourDescExportCollab:
      'Exporta MP4 4K, WebM, GIF, WAV o PNG en cola sin bloquear la interfaz, guarda paquetes .zip o colabora con Yjs.',
    tourNext: 'Siguiente',
    tourBack: 'Atrás',
    tourFinish: 'Comenzar',
    tourSkip: 'Omitir',
  },
  ja: {
    skipToEditor: 'メインエディタへスキップ',
    projects: 'プロジェクト',
    collab: '共同編集',
    design: 'デザイン',
    labs: '実験機能',
    export: '書き出し',
    undo: '元に戻す',
    redo: 'やり直し',
    tour: 'ガイド',
    freeBadge: '完全無料・ローカル処理',
    mediaTab: 'メディア',
    effectsTab: 'エフェクト',
    audioTab: '音声',
    aiTab: 'AI',
    play: '再生',
    pause: '一時停止',
    split: '分割',
    inspector: 'インスペクタ',
    timeline: 'タイムライン',
    collabLive: '接続中',
    viewerReadOnly: '閲覧専用モード',
    tourTitleWelcome: 'Choronaへようこそ',
    tourDescWelcome:
      'Choronaは完全無料・オープンソースで、すべての処理を端末内で実行します。透かしや課金は一切ありません。',
    tourTitleMedia: 'メディアプールとスマート検索',
    tourDescMedia:
      '動画・画像・音声をドロップしたり、カメラや画面を録画したり、意味ベースのスマート検索で素材を探せます。',
    tourTitleTimeline: 'マルチトラックとジェスチャー',
    tourDescTimeline:
      'トリム、分割 (S)、ビート同期、ピンチズーム操作、無制限のアンドゥ・リドゥ (Ctrl+Z) に対応しています。',
    tourTitleAiDesign: '端末内AIとデザインモード',
    tourDescAiDesign:
      'Whisper自動字幕、音声合成、背景切り抜き、手ブレ補正、スクリプト動画生成、サムネイル作成をローカル実行。',
    tourTitleExportCollab: '多形式書き出しとP2P共同編集',
    tourDescExportCollab:
      '4K MP4・WebM・GIF・WAV・PNGをキューで書き出し、.zipプロジェクト保存やYjs共同編集も利用できます。',
    tourNext: '次へ',
    tourBack: '戻る',
    tourFinish: '編集を始める',
    tourSkip: 'スキップ',
  },
};

function readInitialLocale(): SupportedLocale {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = window.localStorage.getItem('chorona:locale');
    if (saved === 'en' || saved === 'es' || saved === 'ja') return saved;
  } catch {
    // ignore storage restrictions
  }
  return 'en';
}

interface I18nState {
  locale: SupportedLocale;
  setLocale: (locale: SupportedLocale) => void;
}

export const useI18nStore = create<I18nState>((set) => ({
  locale: readInitialLocale(),
  setLocale: (locale) => {
    set({ locale });
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('chorona:locale', locale);
      } catch {
        // ignore
      }
      document.documentElement.lang = locale;
    }
  },
}));

export function useT(): TranslationDictionary {
  const locale = useI18nStore((s) => s.locale);
  return TRANSLATIONS[locale];
}
