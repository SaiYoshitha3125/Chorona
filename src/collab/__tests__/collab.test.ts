import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { ChoronaCollabSession } from '@/collab';
import { createPhase0DemoProject } from '@/model';

describe('Phase 5 Real-Time Collaboration (Yjs CRDT, Roles & Timecoded Comments)', () => {
  it('syncs project state and timecoded comments between Yjs peers and enforces viewer role', () => {
    const proj = createPhase0DemoProject();
    let receivedName = '';

    const editor = new ChoronaCollabSession({
      roomId: 'unit-room-1',
      displayName: 'Alice',
      role: 'editor',
      initialProject: proj,
    });

    const viewer = new ChoronaCollabSession(
      {
        roomId: 'unit-room-1',
        displayName: 'Bob',
        role: 'viewer',
      },
      {
        onRemoteProject: (remote) => {
          receivedName = remote.name;
        },
      },
    );

    try {
      // Simulate transport delivery of Yjs update from editor to viewer
      const initialUpdate = Y.encodeStateAsUpdate(editor.doc);
      Y.applyUpdate(viewer.doc, initialUpdate, 'remote');
      expect(receivedName).toBe(proj.name);

      // Viewer cannot mutate shared project snapshot
      const viewerPushResult = viewer.pushProjectSnapshot({
        ...proj,
        name: 'Unauthorized Change',
      });
      expect(viewerPushResult).toBe(false);

      // Viewer CAN post a timecoded review comment
      const cmt = viewer.addComment('Tighten transition here', 2.45);
      expect(cmt).not.toBeNull();
      const commentUpdate = Y.encodeStateAsUpdate(viewer.doc);
      Y.applyUpdate(editor.doc, commentUpdate, 'remote');

      const editorComments = editor.getComments();
      expect(editorComments).toHaveLength(1);
      expect(editorComments[0].text).toBe('Tighten transition here');
      expect(editorComments[0].timeSeconds).toBe(2.45);

      // Resolve comment and verify share URL format
      editor.toggleResolveComment(editorComments[0].id);
      expect(editor.getComments()[0].resolved).toBe(true);
      expect(editor.buildShareUrl('viewer')).toContain('room=unit-room-1');
      expect(editor.buildShareUrl('viewer')).toContain('role=viewer');
    } finally {
      editor.dispose();
      viewer.dispose();
    }
  });
});
