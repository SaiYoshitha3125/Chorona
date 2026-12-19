import * as Y from 'yjs';
import { Project, createId, parseProjectJson } from '@/model';

export type CollabRole = 'editor' | 'viewer';

export interface CollabPeerPresence {
  peerId: string;
  name: string;
  color: string;
  role: CollabRole;
  playheadTime: number;
  selectedClipId: string | null;
  lastSeenAt: number;
}

export interface CollabComment {
  id: string;
  author: string;
  role: CollabRole;
  timeSeconds: number;
  text: string;
  resolved: boolean;
  createdAt: string;
}

type WirePacket =
  | { kind: 'yjs-update'; senderId: string; update: number[] }
  | { kind: 'sync-request'; senderId: string }
  | { kind: 'presence'; peer: CollabPeerPresence };

export interface CollabSessionCallbacks {
  onRemoteProject?: (project: Project) => void;
  onPeersChange?: (peers: CollabPeerPresence[]) => void;
  onCommentsChange?: (comments: CollabComment[]) => void;
  onConnectionStateChange?: (state: string) => void;
}

const PEER_COLORS = ['#f59e0b', '#06b6d4', '#10b981', '#ec4899', '#8b5cf6', '#f97316'];

/**
 * Browser-native Yjs CRDT collaboration session over BroadcastChannel + WebRTC DataChannel.
 * Zero paid servers required: works across tabs via BroadcastChannel and across devices
 * via direct serverless WebRTC SDP Offer/Answer exchange.
 */
export class ChoronaCollabSession {
  readonly roomId: string;
  readonly peerId: string;
  readonly role: CollabRole;
  readonly displayName: string;
  readonly color: string;

  readonly doc: Y.Doc;
  private readonly metaMap: Y.Map<string>;
  private readonly commentsArray: Y.Array<CollabComment>;
  private readonly callbacks: CollabSessionCallbacks;

  private channel: BroadcastChannel | null = null;
  private peerConnection: RTCPeerConnection | null = null;
  private dataChannel: RTCDataChannel | null = null;
  private peers = new Map<string, CollabPeerPresence>();
  private lastAppliedJson = '';
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private disposed = false;

  constructor(
    options: {
      roomId: string;
      displayName: string;
      role: CollabRole;
      initialProject?: Project;
    },
    callbacks: CollabSessionCallbacks = {},
  ) {
    this.roomId = options.roomId.trim() || `chorona-${createId('rm').slice(-6)}`;
    this.peerId = createId('peer');
    this.role = options.role;
    this.displayName = options.displayName.trim() || 'Guest Editor';
    this.color = PEER_COLORS[Math.floor(Math.random() * PEER_COLORS.length)];
    this.callbacks = callbacks;

    this.doc = new Y.Doc();
    this.metaMap = this.doc.getMap<string>('projectState');
    this.commentsArray = this.doc.getArray<CollabComment>('comments');

    // Observe CRDT updates to broadcast over BroadcastChannel & WebRTC DataChannel
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== 'remote') {
        this.broadcastPacket({
          kind: 'yjs-update',
          senderId: this.peerId,
          update: Array.from(update),
        });
      }
      this.emitComments();
      this.checkRemoteProjectChange(origin);
    });

    if (options.initialProject && this.role === 'editor') {
      const json = JSON.stringify(options.initialProject);
      this.lastAppliedJson = json;
      this.doc.transact(() => {
        this.metaMap.set('projectJson', json);
      }, 'local-init');
    }

    // Open BroadcastChannel for instant multi-tab sync
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(`chorona-collab:${this.roomId}`);
      this.channel.onmessage = (ev: MessageEvent<WirePacket>) => {
        this.handleWirePacket(ev.data);
      };
      this.broadcastPacket({ kind: 'sync-request', senderId: this.peerId });
    }

    // Seed self presence & start periodic presence heartbeat
    this.updatePresence(0, null);
    this.heartbeatTimer = setInterval(() => {
      this.pruneStalePeers();
      const self = this.peers.get(this.peerId);
      if (self) {
        this.broadcastPacket({ kind: 'presence', peer: { ...self, lastSeenAt: Date.now() } });
      }
    }, 3000);
  }

  private broadcastPacket(packet: WirePacket): void {
    if (this.disposed) return;
    try {
      this.channel?.postMessage(packet);
    } catch {
      // BroadcastChannel closed
    }
    if (this.dataChannel && this.dataChannel.readyState === 'open') {
      try {
        this.dataChannel.send(JSON.stringify(packet));
      } catch {
        // Ignore transient data channel write errors
      }
    }
  }

  private handleWirePacket(packet: WirePacket): void {
    if (!packet || this.disposed) return;
    if (packet.kind === 'yjs-update') {
      if (packet.senderId === this.peerId) return;
      Y.applyUpdate(this.doc, new Uint8Array(packet.update), 'remote');
      return;
    }
    if (packet.kind === 'sync-request') {
      if (packet.senderId === this.peerId) return;
      const fullUpdate = Y.encodeStateAsUpdate(this.doc);
      this.broadcastPacket({
        kind: 'yjs-update',
        senderId: this.peerId,
        update: Array.from(fullUpdate),
      });
      const self = this.peers.get(this.peerId);
      if (self) this.broadcastPacket({ kind: 'presence', peer: self });
      return;
    }
    if (packet.kind === 'presence') {
      this.peers.set(packet.peer.peerId, packet.peer);
      this.emitPeers();
    }
  }

  private checkRemoteProjectChange(origin: unknown): void {
    if (origin !== 'remote') return;
    const json = this.metaMap.get('projectJson');
    if (!json || json === this.lastAppliedJson) return;
    try {
      const parsed = parseProjectJson(json);
      this.lastAppliedJson = json;
      this.callbacks.onRemoteProject?.(parsed);
    } catch {
      // Ignore malformed interim payload
    }
  }

  private pruneStalePeers(): void {
    const cutoff = Date.now() - 12_000;
    let changed = false;
    for (const [id, peer] of this.peers.entries()) {
      if (id !== this.peerId && peer.lastSeenAt < cutoff) {
        this.peers.delete(id);
        changed = true;
      }
    }
    if (changed) this.emitPeers();
  }

  private emitPeers(): void {
    this.callbacks.onPeersChange?.(Array.from(this.peers.values()));
  }

  private emitComments(): void {
    this.callbacks.onCommentsChange?.(this.commentsArray.toArray());
  }

  /**
   * Pushes a local project snapshot to the shared Yjs document.
   * Strictly blocked when this peer joined in read-only 'viewer' role.
   */
  pushProjectSnapshot(project: Project): boolean {
    if (this.role !== 'editor' || this.disposed) return false;
    const json = JSON.stringify(project);
    if (json === this.lastAppliedJson) return false;
    this.lastAppliedJson = json;
    this.doc.transact(() => {
      this.metaMap.set('projectJson', json);
    }, 'local');
    return true;
  }

  updatePresence(playheadTime: number, selectedClipId: string | null): void {
    const self: CollabPeerPresence = {
      peerId: this.peerId,
      name: this.displayName,
      color: this.color,
      role: this.role,
      playheadTime,
      selectedClipId,
      lastSeenAt: Date.now(),
    };
    this.peers.set(this.peerId, self);
    this.emitPeers();
    this.broadcastPacket({ kind: 'presence', peer: self });
  }

  addComment(text: string, timeSeconds: number): CollabComment | null {
    const clean = text.trim();
    if (!clean || this.disposed) return null;
    const comment: CollabComment = {
      id: createId('cmt'),
      author: this.displayName,
      role: this.role,
      timeSeconds: Number(Math.max(0, timeSeconds).toFixed(2)),
      text: clean,
      resolved: false,
      createdAt: new Date().toISOString(),
    };
    this.doc.transact(() => {
      this.commentsArray.push([comment]);
    }, 'local');
    return comment;
  }

  toggleResolveComment(commentId: string): void {
    const list = this.commentsArray.toArray();
    const idx = list.findIndex((c) => c.id === commentId);
    if (idx < 0) return;
    const updated: CollabComment = { ...list[idx], resolved: !list[idx].resolved };
    this.doc.transact(() => {
      this.commentsArray.delete(idx, 1);
      this.commentsArray.insert(idx, [updated]);
    }, 'local');
  }

  getComments(): CollabComment[] {
    return this.commentsArray.toArray();
  }

  getPeers(): CollabPeerPresence[] {
    return Array.from(this.peers.values());
  }

  /**
   * Creates a serverless WebRTC SDP Offer (copy-pasteable to a remote peer).
   */
  async createWebRtcOffer(): Promise<string> {
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('RTCPeerConnection is unavailable in this browser.');
    }
    this.peerConnection?.close();
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    this.peerConnection = pc;
    this.attachPcListeners(pc);

    const dc = pc.createDataChannel(`chorona-${this.roomId}`);
    this.attachDataChannel(dc);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await this.waitForIceGathering(pc);
    return btoa(JSON.stringify(pc.localDescription));
  }

  /**
   * Accepts a remote WebRTC SDP Offer and returns a copy-pasteable SDP Answer.
   */
  async acceptWebRtcOffer(encodedOffer: string): Promise<string> {
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('RTCPeerConnection is unavailable in this browser.');
    }
    const remoteDesc = JSON.parse(atob(encodedOffer.trim())) as RTCSessionDescriptionInit;
    this.peerConnection?.close();
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    this.peerConnection = pc;
    this.attachPcListeners(pc);
    pc.ondatachannel = (ev) => this.attachDataChannel(ev.channel);

    await pc.setRemoteDescription(remoteDesc);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await this.waitForIceGathering(pc);
    return btoa(JSON.stringify(pc.localDescription));
  }

  /**
   * Completes the WebRTC P2P handshake on the host side after receiving the remote Answer.
   */
  async applyWebRtcAnswer(encodedAnswer: string): Promise<void> {
    if (!this.peerConnection) throw new Error('Create a WebRTC offer first.');
    const remoteDesc = JSON.parse(atob(encodedAnswer.trim())) as RTCSessionDescriptionInit;
    await this.peerConnection.setRemoteDescription(remoteDesc);
  }

  private attachPcListeners(pc: RTCPeerConnection): void {
    pc.onconnectionstatechange = () => {
      this.callbacks.onConnectionStateChange?.(pc.connectionState);
    };
  }

  private attachDataChannel(dc: RTCDataChannel): void {
    this.dataChannel = dc;
    dc.onopen = () => {
      this.callbacks.onConnectionStateChange?.('connected');
      const fullUpdate = Y.encodeStateAsUpdate(this.doc);
      this.broadcastPacket({
        kind: 'yjs-update',
        senderId: this.peerId,
        update: Array.from(fullUpdate),
      });
      const self = this.peers.get(this.peerId);
      if (self) this.broadcastPacket({ kind: 'presence', peer: self });
    };
    dc.onmessage = (ev) => {
      try {
        const packet = JSON.parse(String(ev.data)) as WirePacket;
        this.handleWirePacket(packet);
      } catch {
        // ignore invalid message
      }
    };
  }

  private waitForIceGathering(pc: RTCPeerConnection): Promise<void> {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((resolve) => {
      const timeout = setTimeout(resolve, 1800);
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === 'complete') {
          clearTimeout(timeout);
          resolve();
        }
      };
    });
  }

  buildShareUrl(shareRole: CollabRole = 'editor'): string {
    if (typeof window === 'undefined') return `?room=${this.roomId}&role=${shareRole}`;
    const url = new URL(window.location.href);
    url.searchParams.set('room', this.roomId);
    url.searchParams.set('role', shareRole);
    return url.toString();
  }

  dispose(): void {
    this.disposed = true;
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    try {
      this.channel?.close();
    } catch {
      // ignore
    }
    try {
      this.dataChannel?.close();
      this.peerConnection?.close();
    } catch {
      // ignore
    }
    this.doc.destroy();
  }
}
