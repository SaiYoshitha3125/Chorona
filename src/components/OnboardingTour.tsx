import { useEffect, useState } from 'react';
import { ArrowRight, ChevronLeft, Film, Lock, Sparkles, Users } from 'lucide-react';
import { useT } from '@/i18n';

interface OnboardingTourProps {
  open: boolean;
  onClose: () => void;
}

export function OnboardingTour({ open, onClose }: OnboardingTourProps) {
  const t = useT();
  const [stepIndex, setStepIndex] = useState(0);

  const slides = [
    {
      lead: 'Turn your clips into',
      accent: 'stories',
      accentColor: 'text-[#D66853]',
      desc: t.tourDescWelcome,
      card: (
        <div className="relative mx-auto flex h-48 w-full max-w-[270px] items-center justify-center">
          <div className="absolute -left-1 top-3 h-28 w-28 -rotate-6 rounded-2xl border border-[#EADFD5] bg-[#FCEAE3] p-2 shadow-sm">
            <div className="flex h-full flex-col justify-between rounded-xl bg-[#FFFDF9] p-2">
              <span className="inline-block w-fit rounded-full bg-[#FCEAE3] px-2 py-0.5 text-[10px] font-semibold text-[#D66853]">
                9:16 Reel
              </span>
              <span className="text-[11px] font-bold text-[#1E1C1A]">00:15 Cut</span>
            </div>
          </div>
          <div className="relative z-10 h-32 w-40 rotate-3 rounded-2xl border border-[#EADFD5] bg-[#FFFDF9] p-3 shadow-[0_10px_28px_rgba(30,28,26,0.08)]">
            <div className="flex h-16 items-center justify-center rounded-xl bg-gradient-to-br from-[#FCEAE3] via-[#F7DCD1] to-[#E7C057]/40">
              <Film className="h-7 w-7 text-[#D66853]" />
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] font-semibold text-[#1E1C1A]">
              <span>Chorona Studio</span>
              <span className="text-[#6A9975]">Free</span>
            </div>
          </div>
        </div>
      ),
    },
    {
      lead: 'Keep every moment',
      accent: 'organized',
      accentColor: 'text-[#6A9975]',
      desc: t.tourDescTimeline,
      card: (
        <div className="mx-auto w-full max-w-[270px] rounded-2xl border border-[#EADFD5] bg-[#FFFDF9] p-3 shadow-[0_10px_28px_rgba(30,28,26,0.08)]">
          <div className="mb-2 flex items-center justify-between">
            <span className="rounded-full bg-[#FCEAE3] px-2.5 py-0.5 text-[10px] font-bold text-[#D66853]">
              Timeline
            </span>
            <span className="rounded-full bg-[#EBF3ED] px-2 py-0.5 text-[10px] font-semibold text-[#6A9975]">
              3 Tracks
            </span>
          </div>
          <div className="flex flex-col gap-1.5 text-left text-[11px]">
            <div className="flex items-center justify-between rounded-xl bg-[#FBF7F2] px-2.5 py-1.5">
              <span className="font-semibold text-[#1E1C1A]">01 · Main Video</span>
              <span className="font-mono text-[10px] text-[#6E655F]">08.0s</span>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-[#FCEAE3]/70 px-2.5 py-1.5">
              <span className="font-semibold text-[#D66853]">02 · Captions &amp; FX</span>
              <span className="font-mono text-[10px] text-[#6E655F]">Auto</span>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-[#EBF3ED] px-2.5 py-1.5">
              <span className="font-semibold text-[#4B7556]">03 · Audio &amp; Beats</span>
              <span className="font-mono text-[10px] text-[#6E655F]">LUFS</span>
            </div>
          </div>
        </div>
      ),
    },
    {
      lead: 'Edit, protect & share',
      accent: 'together',
      accentColor: 'text-[#8F74AD]',
      desc: 'AES-256 encrypted backups, optional local passcode vault, on-device AI tools, and P2P collaboration — zero telemetry.',
      card: (
        <div className="mx-auto w-full max-w-[270px] rounded-2xl border border-[#EADFD5] bg-[#FFFDF9] p-3.5 shadow-[0_10px_28px_rgba(30,28,26,0.08)]">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#F1ECF7] px-2.5 py-0.5 text-[10px] font-bold text-[#8F74AD]">
              <Sparkles className="h-3 w-3" /> On-Device AI
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#EBF3ED] px-2.5 py-0.5 text-[10px] font-bold text-[#6A9975]">
              <Lock className="h-3 w-3" /> AES-256
            </span>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-1.5 text-center text-[10px] font-semibold text-[#1E1C1A]">
            <div className="rounded-xl bg-[#FBF7F2] p-2">
              <div className="text-sm font-bold text-[#D66853]">105</div>
              <div className="text-[#6E655F]">Effects</div>
            </div>
            <div className="rounded-xl bg-[#FBF7F2] p-2">
              <div className="text-sm font-bold text-[#6A9975]">4K</div>
              <div className="text-[#6E655F]">Export</div>
            </div>
            <div className="rounded-xl bg-[#FBF7F2] p-2">
              <Users className="mx-auto h-4 w-4 text-[#8F74AD]" />
              <div className="mt-0.5 text-[#6E655F]">P2P Sync</div>
            </div>
          </div>
        </div>
      ),
    },
  ];

  useEffect(() => {
    if (!open) return;
    setStepIndex(0);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') setStepIndex((i) => Math.min(slides.length - 1, i + 1));
      else if (e.key === 'ArrowLeft') setStepIndex((i) => Math.max(0, i - 1));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, slides.length]);

  if (!open) return null;

  const current = slides[stepIndex];
  const isLast = stepIndex === slides.length - 1;

  const dismiss = () => {
    try {
      window.localStorage.setItem('chorona:tourDismissed', '1');
    } catch {
      // ignore
    }
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-tour-title"
      data-testid="onboarding-tour-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1E1C1A]/45 p-4 backdrop-blur-sm"
    >
      <div className="flex w-full max-w-sm flex-col gap-5 rounded-[32px] border border-[#EADFD5] bg-[#FBF7F2] p-6 text-[#1E1C1A] shadow-[0_24px_60px_rgba(30,28,26,0.22)]">
        <div className="flex items-center justify-between">
          {stepIndex > 0 ? (
            <button
              type="button"
              onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
              aria-label={t.tourBack}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#FFFDF9] text-[#1E1C1A] shadow-sm"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          ) : (
            <span className="text-[11px] font-bold uppercase tracking-widest text-[#D66853]">
              Chorona
            </span>
          )}
          <button
            type="button"
            onClick={dismiss}
            className="rounded-full px-2.5 py-1 text-xs font-semibold text-[#6E655F] hover:bg-[#EFE5DC]"
          >
            {t.tourSkip}
          </button>
        </div>

        {/* Tactile Illustrated Story Card */}
        <div className="py-1">{current.card}</div>

        {/* Editorial Headline */}
        <div>
          <h2 id="onboarding-tour-title" className="text-2xl leading-tight font-extrabold tracking-tight">
            {current.lead}{' '}
            <span className={`font-editorial italic font-semibold ${current.accentColor}`}>
              {current.accent}
            </span>
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-[#6E655F]">{current.desc}</p>
        </div>

        {/* Bottom Pagination Dots + Espresso Arrow CTA */}
        <div className="flex items-center justify-between pt-1">
          <div className="flex items-center gap-1.5" aria-hidden="true">
            {slides.map((_, idx) => (
              <span
                key={idx}
                className={`h-1.5 rounded-full transition-all ${
                  idx === stepIndex ? 'w-5 bg-[#1E1C1A]' : 'w-1.5 bg-[#D9CEC4]'
                }`}
              />
            ))}
          </div>

          {isLast ? (
            <button
              type="button"
              data-testid="tour-next-btn"
              onClick={dismiss}
              className="inline-flex items-center gap-2 rounded-full bg-[#1E1C1A] px-5 py-2.5 text-xs font-bold text-white shadow-md active:scale-95"
            >
              {t.tourFinish}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              data-testid="tour-next-btn"
              aria-label={t.tourNext}
              onClick={() => setStepIndex((i) => i + 1)}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-[#1E1C1A] text-white shadow-md active:scale-95"
            >
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
