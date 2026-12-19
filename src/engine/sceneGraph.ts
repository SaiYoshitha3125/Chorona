import {
  BlendMode,
  CanvasSettings,
  Clip,
  ClipSource,
  EffectInstance,
  MaskConfig,
  Project,
  Track,
  Transform2D,
  applyEasing,
  evaluateKeyframes,
  mapClipTimeToSourceTime,
} from '@/model';

export interface ActiveTransitionState {
  type: string;
  /** 0 = fully hidden/entering, 1 = fully visible. */
  progress: number;
  direction: 'in' | 'out';
}

export interface EvaluatedLayer {
  /** Stable deterministic key combining compound path + clip id. */
  layerKey: string;
  clipId: string;
  trackId: string;
  clipType: Clip['type'];
  source: ClipSource;
  /** Local time inside this clip [0, duration]. */
  localTime: number;
  /** Mapped source media timestamp in seconds (used for video decode / nested timeline / Lottie). */
  sourceTime: number;
  /** Normalized progress through this clip [0, 1]. */
  normalizedTime: number;
  /** Fully evaluated transform (base transform + keyframes + text animations + parent compound transform). */
  transform: Transform2D;
  blendMode: BlendMode;
  mask: MaskConfig | null;
  effects: EffectInstance[];
  /** Effective opacity after keyframes, animations, parent opacity, and fade transitions. */
  effectiveOpacity: number;
  /** Active transition progress in [0, 1] if currently inside transitionIn/Out. */
  transitionInProgress: number | null;
  transitionOutProgress: number | null;
  /** Active GPU transition descriptor when inside transitionIn or transitionOut. */
  activeTransition: ActiveTransitionState | null;
  /** Optional text reveal progress [0, 1] for typewriter text animations. */
  textRevealRatio: number;
}

export interface EvaluatedScene {
  time: number;
  frameIndex: number;
  canvas: CanvasSettings;
  layers: EvaluatedLayer[];
  /** Active effects originating from 'adjustment' or 'effect' tracks at this timestamp. */
  globalEffects: EffectInstance[];
}

const MAX_COMPOUND_DEPTH = 8;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function evaluateClipTransform(clip: Clip, localTime: number): Transform2D {
  const base = clip.transform;
  return {
    ...base,
    x: evaluateKeyframes(clip.keyframes['transform.x'], localTime, base.x),
    y: evaluateKeyframes(clip.keyframes['transform.y'], localTime, base.y),
    scaleX: evaluateKeyframes(clip.keyframes['transform.scaleX'], localTime, base.scaleX),
    scaleY: evaluateKeyframes(clip.keyframes['transform.scaleY'], localTime, base.scaleY),
    rotation: evaluateKeyframes(clip.keyframes['transform.rotation'], localTime, base.rotation),
    opacity: clamp01(
      evaluateKeyframes(clip.keyframes['transform.opacity'], localTime, base.opacity),
    ),
  };
}

function evaluateClipMask(clip: Clip, localTime: number): MaskConfig | null {
  if (!clip.mask) return null;
  const m = clip.mask;
  return {
    ...m,
    x: evaluateKeyframes(clip.keyframes['mask.x'], localTime, m.x),
    y: evaluateKeyframes(clip.keyframes['mask.y'], localTime, m.y),
    width: Math.max(0.01, evaluateKeyframes(clip.keyframes['mask.width'], localTime, m.width)),
    height: Math.max(0.01, evaluateKeyframes(clip.keyframes['mask.height'], localTime, m.height)),
    rotation: evaluateKeyframes(clip.keyframes['mask.rotation'], localTime, m.rotation),
    feather: clamp01(evaluateKeyframes(clip.keyframes['mask.feather'], localTime, m.feather)),
  };
}

function evaluateClipEffects(clip: Clip, localTime: number): EffectInstance[] {
  return clip.effects
    .filter((e) => e.enabled)
    .map((effect) => {
      const nextParams = { ...effect.params };
      for (const [paramName, rawVal] of Object.entries(effect.params)) {
        if (typeof rawVal === 'number') {
          const kfKey = `effect.${effect.id}.${paramName}`;
          if (clip.keyframes[kfKey]) {
            nextParams[paramName] = evaluateKeyframes(clip.keyframes[kfKey], localTime, rawVal);
          }
        }
      }
      return { ...effect, params: nextParams };
    });
}

function applyTextAnimationModifiers(
  effects: readonly EffectInstance[],
  transform: Transform2D,
  localTime: number,
  duration: number,
): { transform: Transform2D; textRevealRatio: number } {
  const anim = effects.find((e) => e.type === 'text-anim');
  if (!anim) {
    return { transform, textRevealRatio: 1 };
  }

  let { x, y, scaleX, scaleY, rotation, opacity } = transform;
  let textRevealRatio = 1;

  const inPreset = typeof anim.params.inPreset === 'string' ? anim.params.inPreset : 'none';
  const outPreset = typeof anim.params.outPreset === 'string' ? anim.params.outPreset : 'none';
  const loopPreset = typeof anim.params.loopPreset === 'string' ? anim.params.loopPreset : 'none';
  const inDur = typeof anim.params.inDuration === 'number' ? Math.max(0.05, anim.params.inDuration) : 0.6;
  const outDur = typeof anim.params.outDuration === 'number' ? Math.max(0.05, anim.params.outDuration) : 0.5;

  // In animation
  if (inPreset !== 'none' && localTime < inDur) {
    const p = applyEasing(clamp01(localTime / inDur), 'ease-out');
    if (inPreset === 'fade-up') {
      y += (1 - p) * 0.09;
      opacity *= p;
    } else if (inPreset === 'pop-bounce') {
      const overshoot = p < 0.7 ? (p / 0.7) * 1.15 : 1.15 - ((p - 0.7) / 0.3) * 0.15;
      scaleX *= Math.max(0.05, overshoot);
      scaleY *= Math.max(0.05, overshoot);
      opacity *= clamp01(p * 2);
    } else if (inPreset === 'slide-left') {
      x += (1 - p) * 0.25;
      opacity *= p;
    } else if (inPreset === 'kinetic-zoom') {
      const s = 1.6 - 0.6 * p;
      scaleX *= s;
      scaleY *= s;
      opacity *= p;
    } else if (inPreset === 'typewriter') {
      textRevealRatio = p;
    }
  }

  // Out animation
  const remaining = duration - localTime;
  if (outPreset !== 'none' && remaining < outDur) {
    const p = applyEasing(clamp01(remaining / outDur), 'ease-in');
    if (outPreset === 'fade-down') {
      y += (1 - p) * 0.08;
      opacity *= p;
    } else if (outPreset === 'zoom-out') {
      const s = 0.5 + 0.5 * p;
      scaleX *= s;
      scaleY *= s;
      opacity *= p;
    } else if (outPreset === 'slide-right') {
      x += (1 - p) * 0.25;
      opacity *= p;
    }
  }

  // Loop animation
  if (loopPreset === 'float') {
    y += Math.sin(localTime * 3.2) * 0.018;
  } else if (loopPreset === 'pulse') {
    const pulse = 1 + Math.sin(localTime * 5.0) * 0.06;
    scaleX *= pulse;
    scaleY *= pulse;
  } else if (loopPreset === 'wiggle') {
    rotation += Math.sin(localTime * 7.5) * 4.5;
  }

  return {
    transform: { ...transform, x, y, scaleX, scaleY, rotation, opacity: clamp01(opacity) },
    textRevealRatio,
  };
}

function composeTransforms(parent: Transform2D | null, child: Transform2D): Transform2D {
  if (!parent) return child;
  const rad = (parent.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const sx = child.x * parent.scaleX;
  const sy = child.y * parent.scaleY;

  return {
    ...child,
    x: parent.x + sx * cos - sy * sin,
    y: parent.y + sx * sin + sy * cos,
    scaleX: parent.scaleX * child.scaleX,
    scaleY: parent.scaleY * child.scaleY,
    rotation: parent.rotation + child.rotation,
    opacity: clamp01(parent.opacity * child.opacity),
    flipH: parent.flipH !== child.flipH,
    flipV: parent.flipV !== child.flipV,
  };
}

function evaluateTracksRecursive(
  project: Project,
  tracks: readonly Track[],
  time: number,
  parentTransform: Transform2D | null,
  parentBlendMode: BlendMode | null,
  keyPrefix: string,
  visitedCompounds: Set<string>,
  depth: number,
  outLayers: EvaluatedLayer[],
  outGlobalEffects: EffectInstance[],
): void {
  if (depth > MAX_COMPOUND_DEPTH) return;

  const sortedTracks = [...tracks].sort((a, b) => a.order - b.order);

  for (const track of sortedTracks) {
    if (track.hidden || track.type === 'audio') continue;

    for (const clip of track.clips) {
      if (clip.type === 'audio') continue;
      if (time < clip.timelineStart || time >= clip.timelineStart + clip.duration) {
        continue;
      }

      const localTime = time - clip.timelineStart;
      const evaluatedEffects = evaluateClipEffects(clip, localTime);

      // Adjustment and Effect tracks apply their effects globally to layers beneath
      if (
        track.type === 'adjustment' ||
        track.type === 'effect' ||
        clip.type === 'adjustment' ||
        clip.type === 'effect'
      ) {
        outGlobalEffects.push(...evaluatedEffects);
        continue;
      }

      const normalizedTime = clip.duration > 0 ? clamp01(localTime / clip.duration) : 0;
      const sourceTime = mapClipTimeToSourceTime(clip, localTime);
      const keyframedTransform = evaluateClipTransform(clip, localTime);
      const animated = applyTextAnimationModifiers(
        evaluatedEffects,
        keyframedTransform,
        localTime,
        clip.duration,
      );
      const combinedTransform = composeTransforms(parentTransform, animated.transform);
      const evaluatedMask = evaluateClipMask(clip, localTime);

      // Evaluate transitionIn / transitionOut progress
      let transitionInProgress: number | null = null;
      let transitionOutProgress: number | null = null;
      let activeTransition: ActiveTransitionState | null = null;
      let transitionAlpha = 1;

      if (
        clip.transitionIn &&
        clip.transitionIn.duration > 0 &&
        localTime < clip.transitionIn.duration
      ) {
        const raw = clamp01(localTime / clip.transitionIn.duration);
        transitionInProgress = applyEasing(raw, clip.transitionIn.easing);
        activeTransition = {
          type: clip.transitionIn.type,
          progress: transitionInProgress,
          direction: 'in',
        };
        if (clip.transitionIn.type === 'fade' || clip.transitionIn.type === 'dissolve') {
          transitionAlpha *= transitionInProgress;
        }
      }

      const remaining = clip.duration - localTime;
      if (
        clip.transitionOut &&
        clip.transitionOut.duration > 0 &&
        remaining < clip.transitionOut.duration
      ) {
        const raw = clamp01(remaining / clip.transitionOut.duration);
        transitionOutProgress = applyEasing(raw, clip.transitionOut.easing);
        activeTransition = {
          type: clip.transitionOut.type,
          progress: transitionOutProgress,
          direction: 'out',
        };
        if (clip.transitionOut.type === 'fade' || clip.transitionOut.type === 'dissolve') {
          transitionAlpha *= transitionOutProgress;
        }
      }

      const effectiveOpacity = clamp01(combinedTransform.opacity * transitionAlpha);
      const effectiveBlendMode =
        parentBlendMode && parentBlendMode !== 'normal' ? parentBlendMode : clip.blendMode;

      // Expand nested compound clips recursively
      if (clip.source.kind === 'compound') {
        const compoundId = clip.source.compoundId;
        const compoundDef = project.compoundClips[compoundId];
        if (!compoundDef || visitedCompounds.has(compoundId)) {
          continue;
        }
        const nextVisited = new Set(visitedCompounds);
        nextVisited.add(compoundId);
        evaluateTracksRecursive(
          project,
          compoundDef.tracks,
          sourceTime,
          { ...combinedTransform, opacity: effectiveOpacity },
          effectiveBlendMode,
          `${keyPrefix}${clip.id}/`,
          nextVisited,
          depth + 1,
          outLayers,
          outGlobalEffects,
        );
        continue;
      }

      if (effectiveOpacity <= 0.0001) continue;

      outLayers.push({
        layerKey: `${keyPrefix}${clip.id}`,
        clipId: clip.id,
        trackId: track.id,
        clipType: clip.type,
        source: clip.source,
        localTime,
        sourceTime,
        normalizedTime,
        transform: combinedTransform,
        blendMode: effectiveBlendMode,
        mask: evaluatedMask,
        effects: evaluatedEffects,
        effectiveOpacity,
        transitionInProgress,
        transitionOutProgress,
        activeTransition,
        textRevealRatio: animated.textRevealRatio,
      });
    }
  }
}

/**
 * Pure, deterministic scene-graph evaluator.
 * Given the exact same (project, time), always returns the exact same EvaluatedScene.
 */
export function evaluateSceneAtTime(project: Project, time: number): EvaluatedScene {
  const safeTime = Number.isFinite(time) ? Math.max(0, time) : 0;
  const frameIndex = Math.round(safeTime * project.canvas.fps);
  const layers: EvaluatedLayer[] = [];
  const globalEffects: EffectInstance[] = [];

  evaluateTracksRecursive(
    project,
    project.tracks,
    safeTime,
    null,
    null,
    '',
    new Set<string>(),
    0,
    layers,
    globalEffects,
  );

  return {
    time: safeTime,
    frameIndex,
    canvas: project.canvas,
    layers,
    globalEffects,
  };
}
