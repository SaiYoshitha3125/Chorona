/**
 * Browser-native capture helpers for Camera/Mic (getUserMedia) and Screen (getDisplayMedia).
 * Zero external dependencies; outputs a standard File ready for importMediaFile().
 */

export type CaptureMode = 'camera' | 'audio' | 'screen';

export interface ActiveRecordingSession {
  mode: CaptureMode;
  stream: MediaStream;
  stop: () => Promise<File>;
  cancel: () => void;
}

function pickRecorderMimeType(audioOnly: boolean): string {
  const candidates = audioOnly
    ? ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
    : [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
        'video/mp4',
      ];
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
}

export async function startLocalRecording(mode: CaptureMode): Promise<ActiveRecordingSession> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices) {
    throw new Error('Media capture is not supported in this browser.');
  }
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('MediaRecorder API is not supported in this browser.');
  }

  let stream: MediaStream;
  if (mode === 'screen') {
    if (typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
      throw new Error('Screen recording (getDisplayMedia) is unavailable in this browser.');
    }
    stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
  } else if (mode === 'audio') {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
  } else {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: true,
    });
  }

  const mimeType = pickRecorderMimeType(mode === 'audio');
  const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
  const chunks: Blob[] = [];

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      chunks.push(ev.data);
    }
  };

  recorder.start(250);

  const stopTracks = () => {
    for (const track of stream.getTracks()) {
      track.stop();
    }
  };

  return {
    mode,
    stream,
    stop: () =>
      new Promise<File>((resolve, reject) => {
        recorder.onstop = () => {
          stopTracks();
          const finalMime = recorder.mimeType || mimeType || (mode === 'audio' ? 'audio/webm' : 'video/webm');
          const ext = finalMime.includes('mp4') ? 'mp4' : 'webm';
          const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
          const blob = new Blob(chunks, { type: finalMime });
          resolve(new File([blob], `recording-${mode}-${stamp}.${ext}`, { type: finalMime }));
        };
        recorder.onerror = () => {
          stopTracks();
          reject(new Error('Recording failed unexpectedly.'));
        };
        if (recorder.state !== 'inactive') {
          recorder.stop();
        } else {
          stopTracks();
          reject(new Error('Recorder is already stopped.'));
        }
      }),
    cancel: () => {
      if (recorder.state !== 'inactive') {
        recorder.onstop = null;
        recorder.stop();
      }
      stopTracks();
    },
  };
}
