import { describe, expect, it } from 'vitest';
import { createPhase0DemoProject } from '@/model';
import { collectSnapTargets, snapTimeToTargets } from '@/utils/timelineSnap';

describe('Timeline Magnetic Snapping', () => {
  it('collects clip boundaries, markers, playhead, and 0s origin while excluding dragged clip', () => {
    const project = createPhase0DemoProject();
    const targets = collectSnapTargets(project, 2.25, 'clp_card_left');

    expect(targets).toContain(0);
    expect(targets).toContain(2.25);
    expect(targets).toContain(4.0); // marker
    expect(targets).toContain(0.5); // clp_card_right start
    expect(targets).toContain(8.0); // clp_card_right end
  });

  it('snaps candidate timestamps within threshold and leaves distant values untouched', () => {
    const targets = [0, 1.5, 4.0, 8.0];
    expect(snapTimeToTargets(3.94, targets, 0.1)).toEqual({
      snapped: 4.0,
      didSnap: true,
      target: 4.0,
    });
    expect(snapTimeToTargets(2.6, targets, 0.1)).toEqual({
      snapped: 2.6,
      didSnap: false,
      target: null,
    });
  });
});
