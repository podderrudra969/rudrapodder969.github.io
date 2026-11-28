export interface VideoThumbnailResult {
  imageUrl: string;
  width: number;
  height: number;
  capturedAtSec: number;
  mimeType: string;
  usedMediaRecorder: boolean;
}

interface CaptureOptions {
  timeSec?: number;
  maxWidth?: number;
  timeoutMs?: number;
}

const PREFERRED_RECORDER_MIME_TYPES = [
  "video/webm;codecs=vp9",
  "video/webm;codecs=vp8",
  "video/webm",
  "video/mp4",
] as const;

function getSupportedRecorderMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return undefined;
  }
  return PREFERRED_RECORDER_MIME_TYPES.find((mime) => {
    try {
      return MediaRecorder.isTypeSupported(mime);
    } catch {
      return false;
    }
  });
}

function loadVideoAtTime(
  src: string,
  requestedTimeSec?: number,
  timeoutMs = 10000
): Promise<{ video: HTMLVideoElement; cleanup: () => void }> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.crossOrigin = "anonymous";

    let settled = false;
    const cleanup = () => {
      video.onloadedmetadata = null;
      video.onloadeddata = null;
      video.onseeked = null;
      video.onerror = null;
      try {
        video.pause();
        video.removeAttribute("src");
        video.load();
      } catch {
        // Ignore cleanup errors on detached element
      }
    };

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("Timed out loading video frame for thumbnail capture."));
    }, timeoutMs);

    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve({ video, cleanup });
    };

    video.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      reject(new Error("Unable to decode video stream for thumbnail capture."));
    };

    video.onloadeddata = () => {
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      const defaultSeek =
        duration > 1.5
          ? Math.min(1.2, Math.max(0.4, duration * 0.16))
          : duration > 0.4
            ? duration * 0.25
            : 0;
      const targetTime =
        typeof requestedTimeSec === "number" && Number.isFinite(requestedTimeSec)
          ? Math.max(0, duration > 0 ? Math.min(requestedTimeSec, Math.max(0, duration - 0.08)) : requestedTimeSec)
          : defaultSeek;

      if (Math.abs(video.currentTime - targetTime) <= 0.08 || targetTime <= 0.05) {
        finish();
        return;
      }

      video.onseeked = () => finish();
      try {
        video.currentTime = targetTime;
      } catch {
        finish();
      }
    };

    video.src = src;
  });
}

function recordCanvasFrameWithMediaRecorder(
  canvas: HTMLCanvasElement,
  drawFrame: () => void,
  timeoutMs = 3000
): Promise<{ blob: Blob | null; mimeType: string; usedMediaRecorder: boolean }> {
  return new Promise((resolve) => {
    const canRecord =
      typeof MediaRecorder !== "undefined" &&
      typeof (canvas as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }).captureStream === "function";

    if (!canRecord) {
      resolve({ blob: null, mimeType: "image/jpeg", usedMediaRecorder: false });
      return;
    }

    let stream: MediaStream;
    try {
      stream = (canvas as HTMLCanvasElement & { captureStream: (fps?: number) => MediaStream }).captureStream(15);
    } catch {
      resolve({ blob: null, mimeType: "image/jpeg", usedMediaRecorder: false });
      return;
    }

    const supportedMime = getSupportedRecorderMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(
        stream,
        supportedMime ? { mimeType: supportedMime, videoBitsPerSecond: 600_000 } : undefined
      );
    } catch {
      stream.getTracks().forEach((track) => track.stop());
      resolve({ blob: null, mimeType: "image/jpeg", usedMediaRecorder: false });
      return;
    }

    const chunks: BlobPart[] = [];
    let settled = false;

    const finalize = (blob: Blob | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(safetyTimer);
      stream.getTracks().forEach((track) => track.stop());
      resolve({
        blob,
        mimeType: recorder.mimeType || supportedMime || "video/webm",
        usedMediaRecorder: true,
      });
    };

    const safetyTimer = window.setTimeout(() => {
      try {
        if (recorder.state !== "inactive") recorder.stop();
      } catch {
        // Ignore stop errors
      }
      finalize(chunks.length > 0 ? new Blob(chunks, { type: recorder.mimeType || "video/webm" }) : null);
    }, timeoutMs);

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        chunks.push(event.data);
      }
    };

    recorder.onerror = () => {
      finalize(null);
    };

    recorder.onstop = () => {
      const recorded = chunks.length > 0 ? new Blob(chunks, { type: recorder.mimeType || "video/webm" }) : null;
      finalize(recorded && recorded.size > 0 ? recorded : null);
    };

    try {
      recorder.start(40);
      drawFrame();
      const videoTrack = stream.getVideoTracks()[0] as (MediaStreamTrack & { requestFrame?: () => void }) | undefined;
      videoTrack?.requestFrame?.();

      window.setTimeout(() => {
        drawFrame();
        videoTrack?.requestFrame?.();
        window.setTimeout(() => {
          try {
            if (recorder.state !== "inactive") {
              recorder.requestData?.();
              recorder.stop();
            }
          } catch {
            finalize(null);
          }
        }, 70);
      }, 30);
    } catch {
      finalize(null);
    }
  });
}

function decodeRecordedBlobToImageUrl(
  blob: Blob,
  width: number,
  height: number,
  timeoutMs = 2500
): Promise<string | null> {
  return new Promise((resolve) => {
    const blobUrl = URL.createObjectURL(blob);
    const decoder = document.createElement("video");
    decoder.muted = true;
    decoder.playsInline = true;
    decoder.preload = "auto";

    let settled = false;
    const finish = (dataUrl: string | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      decoder.onloadeddata = null;
      decoder.onerror = null;
      try {
        decoder.pause();
        decoder.removeAttribute("src");
        decoder.load();
      } catch {
        // Ignore cleanup errors
      }
      URL.revokeObjectURL(blobUrl);
      resolve(dataUrl);
    };

    const timer = window.setTimeout(() => finish(null), timeoutMs);

    decoder.onerror = () => finish(null);

    decoder.onloadeddata = () => {
      try {
        const outCanvas = document.createElement("canvas");
        outCanvas.width = width;
        outCanvas.height = height;
        const outCtx = outCanvas.getContext("2d");
        if (!outCtx) {
          finish(null);
          return;
        }
        outCtx.drawImage(decoder, 0, 0, width, height);
        finish(outCanvas.toDataURL("image/jpeg", 0.85));
      } catch {
        finish(null);
      }
    };

    decoder.src = blobUrl;
  });
}

export async function captureVideoThumbnailWithMediaRecorder(
  source: string | HTMLVideoElement,
  options: CaptureOptions = {}
): Promise<VideoThumbnailResult> {
  const maxWidth = options.maxWidth ?? 320;
  const timeoutMs = options.timeoutMs ?? 10000;

  let video: HTMLVideoElement;
  let cleanup: (() => void) | null = null;

  if (typeof source === "string") {
    const loaded = await loadVideoAtTime(source, options.timeSec, timeoutMs);
    video = loaded.video;
    cleanup = loaded.cleanup;
  } else {
    video = source;
    if (video.readyState < 2) {
      throw new Error("Video player frame is not ready yet.");
    }
  }

  try {
    const rawW = video.videoWidth || 1280;
    const rawH = video.videoHeight || 720;
    const scale = Math.min(1, maxWidth / rawW);
    const width = Math.max(2, Math.round((rawW * scale) / 2) * 2);
    const height = Math.max(2, Math.round((rawH * scale) / 2) * 2);
    const capturedAtSec = Number.isFinite(video.currentTime) ? video.currentTime : 0;

    const captureCanvas = document.createElement("canvas");
    captureCanvas.width = width;
    captureCanvas.height = height;
    const ctx = captureCanvas.getContext("2d");
    if (!ctx) {
      throw new Error("2D canvas context unavailable for thumbnail capture.");
    }

    const drawFrame = () => {
      ctx.drawImage(video, 0, 0, width, height);
    };
    drawFrame();

    const fallbackImageUrl = captureCanvas.toDataURL("image/jpeg", 0.85);

    const { blob, usedMediaRecorder } = await recordCanvasFrameWithMediaRecorder(
      captureCanvas,
      drawFrame,
      3000
    );

    let finalImageUrl = fallbackImageUrl;
    if (blob) {
      const decodedUrl = await decodeRecordedBlobToImageUrl(blob, width, height, 2500);
      if (decodedUrl) {
        finalImageUrl = decodedUrl;
      }
    }

    return {
      imageUrl: finalImageUrl,
      width,
      height,
      capturedAtSec,
      mimeType: "image/jpeg",
      usedMediaRecorder,
    };
  } finally {
    cleanup?.();
  }
}
