import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  MessageSquarePlus,
  Radio,
  Users,
  X,
} from 'lucide-react';
import {
  ChoronaCollabSession,
  CollabComment,
  CollabPeerPresence,
  CollabRole,
} from '@/collab';
import { formatTimecode } from '@/utils/timecode';
import { useEditorStore } from '@/store/useEditorStore';

interface CollabModalProps {
  open: boolean;
  onClose: () => void;
  session: ChoronaCollabSession | null;
  peers: CollabPeerPresence[];
  comments: CollabComment[];
  connectionState: string;
  onJoinRoom: (roomId: string, displayName: string, role: CollabRole) => void;
  onLeaveRoom: () => void;
}

export function CollabModal({
  open,
  onClose,
  session,
  peers,
  comments,
  connectionState,
  onJoinRoom,
  onLeaveRoom,
}: CollabModalProps) {
  const currentTime = useEditorStore((s) => s.currentTime);
  const setCurrentTime = useEditorStore((s) => s.setCurrentTime);

  const [roomInput, setRoomInput] = useState('chorona-studio');
  const [nameInput, setNameInput] = useState('Creator');
  const [roleInput, setRoleInput] = useState<CollabRole>('editor');
  const [commentText, setCommentText] = useState('');
  const [copiedRole, setCopiedRole] = useState<CollabRole | null>(null);

  // Serverless WebRTC SDP handshake fields
  const [sdpLocal, setSdpLocal] = useState('');
  const [sdpRemote, setSdpRemote] = useState('');
  const [rtcMessage, setRtcMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleCopyShareLink = (shareRole: CollabRole) => {
    if (!session) return;
    const link = session.buildShareUrl(shareRole);
    void navigator.clipboard?.writeText(link).catch(() => {});
    setCopiedRole(shareRole);
    setTimeout(() => setCopiedRole(null), 1800);
  };

  const handleAddComment = () => {
    if (!session || !commentText.trim()) return;
    session.addComment(commentText, currentTime);
    setCommentText('');
  };

  const handleCreateOffer = async () => {
    if (!session) return;
    try {
      const offer = await session.createWebRtcOffer();
      setSdpLocal(offer);
      setRtcMessage('Offer generated! Send this code to your peer, then paste their Answer below.');
    } catch (err) {
      setRtcMessage(err instanceof Error ? err.message : 'WebRTC offer failed.');
    }
  };

  const handleAcceptOffer = async () => {
    if (!session || !sdpRemote.trim()) return;
    try {
      const answer = await session.acceptWebRtcOffer(sdpRemote);
      setSdpLocal(answer);
      setRtcMessage('Answer generated! Send this Answer back to the host to complete P2P sync.');
    } catch (err) {
      setRtcMessage(err instanceof Error ? err.message : 'Invalid SDP offer.');
    }
  };

  const handleApplyAnswer = async () => {
    if (!session || !sdpRemote.trim()) return;
    try {
      await session.applyWebRtcAnswer(sdpRemote);
      setRtcMessage('WebRTC Answer applied — direct P2P DataChannel connecting!');
    } catch (err) {
      setRtcMessage(err instanceof Error ? err.message : 'Invalid SDP answer.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="collab-modal-title"
      data-testid="collab-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col gap-3.5 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-cyan-500" aria-hidden="true" />
            <h2 id="collab-modal-title" className="text-base font-bold">
              Real-Time Collaboration (Yjs + P2P WebRTC)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close collaboration modal"
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {!session ? (
          <div className="flex flex-col gap-3 text-xs">
            <p className="text-slate-500">
              Start a peer-to-peer Yjs room with zero paid backend. Share the room link for instant
              local multi-tab sync or direct browser-to-browser WebRTC sync with presence, roles,
              and timecoded review comments.
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <label className="flex flex-col gap-1">
                <span className="font-medium">Room Name</span>
                <input
                  type="text"
                  data-testid="collab-room-input"
                  value={roomInput}
                  onChange={(e) => setRoomInput(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium">Display Name</span>
                <input
                  type="text"
                  data-testid="collab-name-input"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium">Role</span>
                <select
                  data-testid="collab-role-select"
                  value={roleInput}
                  onChange={(e) => setRoleInput(e.target.value as CollabRole)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="editor">Editor (Read &amp; Write)</option>
                  <option value="viewer">Viewer (Read &amp; Comment)</option>
                </select>
              </label>
            </div>
            <button
              type="button"
              data-testid="join-collab-room-btn"
              onClick={() => onJoinRoom(roomInput, nameInput, roleInput)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 font-semibold text-slate-950 hover:bg-cyan-400"
            >
              <Radio className="h-4 w-4" /> Start / Join Room
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3 text-xs">
            {/* Active Room Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-3">
              <div>
                <div className="font-semibold text-cyan-700 dark:text-cyan-300">
                  Room: <span className="font-mono">{session.roomId}</span> ({session.role})
                </div>
                <div className="text-[11px] text-slate-500">
                  P2P Status: <span className="font-mono">{connectionState}</span> • {peers.length}{' '}
                  active peer(s)
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="copy-editor-link-btn"
                  onClick={() => handleCopyShareLink('editor')}
                  className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 px-2.5 py-1 font-semibold hover:bg-cyan-500/15"
                >
                  {copiedRole === 'editor' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Link2 className="h-3.5 w-3.5" />
                  )}
                  Editor Link
                </button>
                <button
                  type="button"
                  onClick={() => handleCopyShareLink('viewer')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  {copiedRole === 'viewer' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  Viewer Link
                </button>
                <button
                  type="button"
                  onClick={onLeaveRoom}
                  className="rounded-lg bg-rose-500/15 px-2.5 py-1 font-semibold text-rose-600 hover:bg-rose-500/25 dark:text-rose-300"
                >
                  Leave
                </button>
              </div>
            </div>

            {/* Active Presence */}
            <div className="flex flex-wrap items-center gap-2">
              {peers.map((peer) => (
                <span
                  key={peer.peerId}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium dark:border-slate-700 dark:bg-slate-800"
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: peer.color }}
                  />
                  {peer.name} ({peer.role}) · {formatTimecode(peer.playheadTime)}
                </span>
              ))}
            </div>

            {/* Timecoded Comments */}
            <div className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <div className="font-semibold">
                Timecoded Review Comments ({comments.length})
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  data-testid="collab-comment-input"
                  placeholder={`Comment at ${formatTimecode(currentTime)}…`}
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddComment();
                  }}
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                />
                <button
                  type="button"
                  data-testid="add-collab-comment-btn"
                  onClick={handleAddComment}
                  className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-3 py-1.5 font-semibold text-slate-950 hover:bg-amber-400"
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" /> Post
                </button>
              </div>
              <div className="flex max-h-36 flex-col gap-1.5 overflow-y-auto">
                {comments.length === 0 ? (
                  <p className="text-[11px] text-slate-500">
                    No comments yet. Click a comment&apos;s timestamp to jump the playhead.
                  </p>
                ) : (
                  comments.map((cmt) => (
                    <div
                      key={cmt.id}
                      data-testid={`collab-comment-${cmt.id}`}
                      className={`flex items-start justify-between gap-2 rounded-lg border p-2 ${
                        cmt.resolved
                          ? 'border-emerald-500/30 bg-emerald-500/5 opacity-70'
                          : 'border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setCurrentTime(cmt.timeSeconds)}
                            className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-700 hover:bg-amber-500/30 dark:text-amber-300"
                          >
                            {formatTimecode(cmt.timeSeconds)}
                          </button>
                          <span className="font-semibold">{cmt.author}</span>
                          <span className="text-[10px] text-slate-400">({cmt.role})</span>
                        </div>
                        <p className={`mt-0.5 ${cmt.resolved ? 'line-through' : ''}`}>
                          {cmt.text}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => session.toggleResolveComment(cmt.id)}
                        className="rounded px-2 py-0.5 text-[10px] font-medium text-emerald-600 hover:bg-emerald-500/15 dark:text-emerald-400"
                      >
                        {cmt.resolved ? 'Reopen' : 'Resolve'}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Serverless WebRTC SDP Exchange */}
            <details className="rounded-xl border border-slate-200 p-2.5 dark:border-slate-800">
              <summary className="cursor-pointer font-semibold text-slate-600 dark:text-slate-300">
                Cross-Device Serverless WebRTC P2P Handshake (Optional)
              </summary>
              <div className="mt-2 flex flex-col gap-2">
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCreateOffer()}
                    className="rounded-lg bg-cyan-500/15 px-2.5 py-1 font-semibold text-cyan-700 hover:bg-cyan-500/25 dark:text-cyan-300"
                  >
                    1. Create Offer (Host)
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleAcceptOffer()}
                    className="rounded-lg bg-slate-200 px-2.5 py-1 font-medium hover:bg-slate-300 dark:bg-slate-800"
                  >
                    2. Accept Offer → Answer (Guest)
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleApplyAnswer()}
                    className="rounded-lg bg-emerald-500/15 px-2.5 py-1 font-semibold text-emerald-700 dark:text-emerald-300"
                  >
                    3. Apply Answer (Host)
                  </button>
                </div>
                {rtcMessage && <p className="text-[11px] text-cyan-600 dark:text-cyan-300">{rtcMessage}</p>}
                {sdpLocal && (
                  <textarea
                    readOnly
                    rows={2}
                    aria-label="Local SDP code"
                    value={sdpLocal}
                    className="w-full rounded border border-slate-300 bg-slate-50 p-1.5 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-950"
                  />
                )}
                <textarea
                  rows={2}
                  aria-label="Remote SDP code"
                  placeholder="Paste remote peer's Offer or Answer here…"
                  value={sdpRemote}
                  onChange={(e) => setSdpRemote(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white p-1.5 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </details>
          </div>
        )}
      </div>
    </div>
  );
}
