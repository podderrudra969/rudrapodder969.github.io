import React, { useEffect, useRef, useState, useCallback, useMemo } from "react";
import type {
  ClipColorGrade,
  Collaborator,
  ProjectRoomState,
  ProjectSettings,
  StudioAsset,
  TimelineClip,
  TimelineTrack,
} from "../types/studio";
import type { LocalUser } from "../hooks/useStudioSocket";
import { mediaUrl } from "../lib/api";
import { formatBytes, formatShortTime, formatTimecode } from "../lib/timecode";
import {
  Play,
  Pause,
  SkipBack,
  ChevronLeft,
  ChevronRight,
  Scissors,
  Trash2,
  Plus,
  Lock,
  Unlock,
  Volume2,
  VolumeX,
  MessageSquare,
  Sliders,
  Share2,
  Download,
  Check,
  Type,
  Upload,
  ZoomIn,
  ZoomOut,
  Users,
  Sparkles,
  Eye,
  RotateCcw,
  Loader2,
  X,
} from "lucide-react";
import { LiquidGlassThemeSlider } from "@/components/ui/liquid-glass-theme-slider";

interface VideoEditPreset {
  id: string;
  name: string;
  shortLabel: string;
  description: string;
  accent: string;
  grade: ClipColorGrade;
}

const NEUTRAL_COLOR_GRADE: ClipColorGrade = {
  exposure: 0,
  contrast: 100,
  saturation: 100,
  temperature: 0,
  vignette: 0,
  glow: 0,
  clarity: 0,
  presetName: undefined,
};

const VIDEO_EDIT_PRESETS: VideoEditPreset[] = [
  {
    id: "cinematic-video",
    name: "Cinematic Video",
    shortLabel: "1. Cinematic",
    description: "Filmic contrast, teal-amber tone split & soft vignette",
    accent: "from-amber-500/20 to-cyan-500/20 border-amber-500/40",
    grade: {
      exposure: -4,
      contrast: 118,
      saturation: 94,
      temperature: -6,
      vignette: 38,
      glow: 18,
      clarity: 22,
      presetName: "Cinematic Video",
    },
  },
  {
    id: "pro-editor-glow",
    name: "Pro Editor Glow",
    shortLabel: "2. Pro Glow",
    description: "Dreamy highlight halation & luminous studio bloom",
    accent: "from-fuchsia-500/20 to-amber-400/20 border-fuchsia-400/40",
    grade: {
      exposure: 6,
      contrast: 110,
      saturation: 112,
      temperature: 4,
      vignette: 16,
      glow: 68,
      clarity: 16,
      presetName: "Pro Editor Glow",
    },
  },
  {
    id: "quality-enhancement",
    name: "Quality Enhancement",
    shortLabel: "3. Quality Boost",
    description: "Crisp micro-detail clarity, clean highlights & edge pop",
    accent: "from-sky-500/20 to-emerald-400/20 border-sky-400/40",
    grade: {
      exposure: 4,
      contrast: 115,
      saturation: 110,
      temperature: 2,
      vignette: 8,
      glow: 8,
      clarity: 75,
      presetName: "Quality Enhancement",
    },
  },
  {
    id: "pro-color-correction",
    name: "Pro Color Correction",
    shortLabel: "4. Pro Color",
    description: "Balanced broadcast skin tones & dynamic range calibration",
    accent: "from-emerald-500/20 to-teal-400/20 border-emerald-400/40",
    grade: {
      exposure: 2,
      contrast: 112,
      saturation: 106,
      temperature: 5,
      vignette: 12,
      glow: 12,
      clarity: 32,
      presetName: "Pro Color Correction",
    },
  },
  {
    id: "deep-colors",
    name: "Deep Colors",
    shortLabel: "5. Deep Colors",
    description: "Rich crushed blacks, dense chroma & dramatic depth",
    accent: "from-rose-500/20 to-indigo-500/20 border-rose-500/40",
    grade: {
      exposure: -6,
      contrast: 126,
      saturation: 142,
      temperature: 6,
      vignette: 28,
      glow: 14,
      clarity: 28,
      presetName: "Deep Colors",
    },
  },
];

interface ExportQualityPreset {
  id: string;
  label: string;
  shortLabel: string;
  resolution: ProjectSettings["resolution"];
  width: number;
  height: number;
  fps: 30 | 60;
  videoBitsPerSecond: number;
}

const EXPORT_QUALITY_PRESETS: ExportQualityPreset[] = [
  { id: "720p-30", label: "720p 30fps", shortLabel: "720p 30fps", resolution: "1280x720", width: 1280, height: 720, fps: 30, videoBitsPerSecond: 6_000_000 },
  { id: "720p-60", label: "720p 60fps", shortLabel: "720p 60fps", resolution: "1280x720", width: 1280, height: 720, fps: 60, videoBitsPerSecond: 9_000_000 },
  { id: "1080p-30", label: "1080p 30fps", shortLabel: "1080p 30fps", resolution: "1920x1080", width: 1920, height: 1080, fps: 30, videoBitsPerSecond: 12_000_000 },
  { id: "1080p-60", label: "1080p 60fps", shortLabel: "1080p 60fps", resolution: "1920x1080", width: 1920, height: 1080, fps: 60, videoBitsPerSecond: 18_000_000 },
  { id: "4k-30", label: "4K 30fps", shortLabel: "4K 30fps", resolution: "3840x2160", width: 3840, height: 2160, fps: 30, videoBitsPerSecond: 28_000_000 },
];

interface EditorWorkspaceProps {
  roomState: ProjectRoomState;
  localUser: LocalUser;
  connectionStatus: "connecting" | "connected" | "reconnecting";
  remoteCollaborators: Collaborator[];
  isDark: boolean;
  onToggleTheme: () => void;
  onChangeRoom: (newRoomId: string) => void;
  onUpdateProfile: (name: string, role: string) => void;
  onBroadcastPresence: (playheadSec: number, isPlaying: boolean, activeTrackId?: string) => void;
  onAddClip: (clip: TimelineClip) => void;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>) => void;
  onDeleteClip: (clipId: string) => void;
  onUpdateTrack: (trackId: string, patch: Partial<TimelineTrack>) => void;
  onAddComment: (timecodeSec: number, text: string) => void;
  onToggleComment: (commentId: string) => void;
  onDeleteComment: (commentId: string) => void;
  onUpdateSettings: (patch: Partial<ProjectSettings>) => void;
  onOpenVault: () => void;
  isStudioAdmin?: boolean;
}

export const EditorWorkspace: React.FC<EditorWorkspaceProps> = ({
  roomState,
  localUser,
  connectionStatus,
  remoteCollaborators,
  isDark,
  onToggleTheme,
  onChangeRoom,
  onUpdateProfile,
  onBroadcastPresence,
  onAddClip,
  onUpdateClip,
  onDeleteClip,
  onUpdateTrack,
  onAddComment,
  onToggleComment,
  onDeleteComment,
  onUpdateSettings,
  onOpenVault,
  isStudioAdmin = false,
}) => {
  const [playheadSec, setPlayheadSec] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<1 | 2>(1);
  const [previewMode, setPreviewMode] = useState<"after" | "before">("after");
  const [isBuffering, setIsBuffering] = useState(false);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(
    roomState.clips[0]?.id ?? null
  );
  const [rightTab, setRightTab] = useState<"inspector" | "review">("inspector");
  const [pixelsPerSec, setPixelsPerSec] = useState(28);
  const [binFilter, setBinFilter] = useState<"all" | "video" | "image" | "audio">("all");
  const [commentDraft, setCommentDraft] = useState("");
  const [copiedLink, setCopiedLink] = useState(false);
  const [showProfileEdit, setShowProfileEdit] = useState(false);
  const [profileName, setProfileName] = useState(localUser.name);
  const [profileRole, setProfileRole] = useState(localUser.role);
  const [roomInput, setRoomInput] = useState(roomState.roomId);
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportPresetId, setExportPresetId] = useState<string>(() => {
    const match = EXPORT_QUALITY_PRESETS.find(
      (p) =>
        `${p.width}x${p.height}` === roomState.settings.resolution &&
        p.fps === roomState.settings.fps
    );
    return match ? match.id : "1080p-30";
  });

  const exportPreset = useMemo(
    () =>
      EXPORT_QUALITY_PRESETS.find((p) => p.id === exportPresetId) ??
      EXPORT_QUALITY_PRESETS[2],
    [exportPresetId]
  );

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const timelineScrollRef = useRef<HTMLDivElement>(null);
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  // Pool media elements per clipId so back-to-back, split, or multi-track clips never fight over currentTime
  const videoPoolRef = useRef<
    Map<string, { el: HTMLVideoElement; assetId: string; url: string }>
  >(new Map());
  const audioPoolRef = useRef<
    Map<string, { el: HTMLAudioElement; assetId: string; url: string }>
  >(new Map());
  const glowCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const clarityCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastFrameCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hasLastFrameRef = useRef(false);
  const exportLastFrameCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hasExportLastFrameRef = useRef(false);

  // Web Audio graph for clean multi-track audio capture during WebM export
  const audioCtxRef = useRef<AudioContext | null>(null);
  const speakerGainRef = useRef<GainNode | null>(null);
  const exportGainRef = useRef<GainNode | null>(null);
  const mediaSourceNodesRef = useRef<WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>>(
    new WeakMap()
  );
  const keepaliveStartedRef = useRef(false);

  const playheadRef = useRef(playheadSec);
  playheadRef.current = playheadSec;

  const clipsRef = useRef(roomState.clips);
  clipsRef.current = roomState.clips;

  const tracksRef = useRef(roomState.tracks);
  tracksRef.current = roomState.tracks;

  const settingsRef = useRef(roomState.settings);
  settingsRef.current = roomState.settings;

  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  const playbackRateRef = useRef(playbackRate);
  playbackRateRef.current = playbackRate;

  const previewModeRef = useRef(previewMode);
  previewModeRef.current = previewMode;

  const isExportingRef = useRef(isExporting);
  isExportingRef.current = isExporting;

  const exportPresetRef = useRef(exportPreset);
  exportPresetRef.current = exportPreset;

  const exportCancelledRef = useRef(false);
  const selectedClipTrackRef = useRef<string | undefined>(undefined);
  const lastBroadcastRef = useRef(0);
  const renderFrameRef = useRef<
    (timeSec: number, forceEdited?: boolean, targetCanvas?: HTMLCanvasElement | null) => void
  >(() => {});

  useEffect(() => {
    setRoomInput(roomState.roomId);
  }, [roomState.roomId]);

  // Keep selected clip valid (or fall back smoothly to clip under playhead for presets)
  const selectedClip = useMemo(
    () => roomState.clips.find((c) => c.id === selectedClipId) ?? null,
    [roomState.clips, selectedClipId]
  );
  selectedClipTrackRef.current = selectedClip?.trackId;

  const activePictureClip = useMemo(() => {
    if (selectedClip && selectedClip.type !== "title" && selectedClip.type !== "audio") {
      return selectedClip;
    }
    const t = playheadSec;
    return (
      roomState.clips.find(
        (c) =>
          (c.type === "video" || c.type === "image") &&
          t >= c.startSec &&
          t < c.startSec + c.durationSec
      ) ??
      roomState.clips.find((c) => c.type === "video" || c.type === "image") ??
      null
    );
  }, [selectedClip, roomState.clips, playheadSec]);

  // Total timeline end
  const maxClipEnd = useMemo(() => {
    const ends = roomState.clips.map((c) => c.startSec + c.durationSec);
    return Math.max(roomState.settings.durationSec, ...ends, 24);
  }, [roomState.clips, roomState.settings.durationSec]);

  // Preload image assets + maintain per-clip pre-buffered video/audio pools
  useEffect(() => {
    const assetById = new Map(roomState.assets.map((a) => [a.id, a]));

    for (const asset of roomState.assets) {
      if (asset.type === "image" && !imageCacheRef.current.has(asset.id)) {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          renderFrameRef.current(playheadRef.current);
        };
        img.src = mediaUrl(asset.url);
        imageCacheRef.current.set(asset.id, img);
      }
    }

    const activeVideoClipIds = new Set<string>();
    const activeAudioClipIds = new Set<string>();

    for (const clip of roomState.clips) {
      const asset = assetById.get(clip.assetId);
      if (!asset) continue;
      const resolvedUrl = mediaUrl(asset.url);

      if (clip.type === "video") {
        activeVideoClipIds.add(clip.id);
        const existing = videoPoolRef.current.get(clip.id);
        if (!existing || existing.assetId !== clip.assetId || existing.url !== resolvedUrl) {
          if (existing) {
            existing.el.pause();
            existing.el.removeAttribute("src");
            existing.el.load();
          }
          const vid = document.createElement("video");
          vid.crossOrigin = "anonymous";
          vid.preload = "auto";
          vid.playsInline = true;
          vid.muted = true;

          const redrawIfCurrent = () => {
            if (!isPlayingRef.current && !isExportingRef.current) {
              renderFrameRef.current(playheadRef.current);
            }
          };

          const initOffset = Math.max(0.01, clip.trimOffsetSec);
          vid.addEventListener("loadedmetadata", () => {
            if (Math.abs(vid.currentTime - initOffset) > 0.05 && !vid.seeking) {
              try {
                vid.currentTime = initOffset;
              } catch {
                // ignore
              }
            }
          });
          vid.addEventListener("loadeddata", redrawIfCurrent);
          vid.addEventListener("canplay", redrawIfCurrent);
          vid.addEventListener("seeked", redrawIfCurrent);

          vid.src = resolvedUrl;
          vid.load();
          videoPoolRef.current.set(clip.id, {
            el: vid,
            assetId: clip.assetId,
            url: resolvedUrl,
          });
        }
      } else if (clip.type === "audio") {
        activeAudioClipIds.add(clip.id);
        const existing = audioPoolRef.current.get(clip.id);
        if (!existing || existing.assetId !== clip.assetId || existing.url !== resolvedUrl) {
          if (existing) {
            existing.el.pause();
            existing.el.removeAttribute("src");
            existing.el.load();
          }
          const aud = document.createElement("audio");
          aud.crossOrigin = "anonymous";
          aud.preload = "auto";
          aud.src = resolvedUrl;
          aud.load();
          audioPoolRef.current.set(clip.id, {
            el: aud,
            assetId: clip.assetId,
            url: resolvedUrl,
          });
        }
      }
    }

    // Dispose removed clips cleanly
    for (const [clipId, entry] of videoPoolRef.current.entries()) {
      if (!activeVideoClipIds.has(clipId)) {
        entry.el.pause();
        entry.el.removeAttribute("src");
        entry.el.load();
        videoPoolRef.current.delete(clipId);
      }
    }
    for (const [clipId, entry] of audioPoolRef.current.entries()) {
      if (!activeAudioClipIds.has(clipId)) {
        entry.el.pause();
        entry.el.removeAttribute("src");
        entry.el.load();
        audioPoolRef.current.delete(clipId);
      }
    }
  }, [roomState.assets, roomState.clips]);

  // Cleanup all pooled elements on unmount
  useEffect(() => {
    return () => {
      for (const entry of videoPoolRef.current.values()) {
        entry.el.pause();
        entry.el.removeAttribute("src");
        entry.el.load();
      }
      videoPoolRef.current.clear();
      for (const entry of audioPoolRef.current.values()) {
        entry.el.pause();
        entry.el.removeAttribute("src");
        entry.el.load();
      }
      audioPoolRef.current.clear();
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, []);

  // Throttled presence broadcast
  const emitPresence = useCallback(
    (timeSec: number, playing: boolean, trackId?: string) => {
      const now = performance.now();
      if (now - lastBroadcastRef.current > 95) {
        lastBroadcastRef.current = now;
        onBroadcastPresence(Number(timeSec.toFixed(2)), playing, trackId);
      }
    },
    [onBroadcastPresence]
  );
  const emitPresenceRef = useRef(emitPresence);
  emitPresenceRef.current = emitPresence;

  // Non-thrashing media sync + upcoming clip pre-warmer
  const syncMediaAtTime = useCallback(
    (
      timeSec: number,
      playing: boolean,
      rate: number,
      isExportMode = false
    ): { activeClipWaiting: boolean } => {
      const clips = clipsRef.current;
      const tracks = tracksRef.current;
      const trackById = new Map(tracks.map((t) => [t.id, t]));
      const audioTrackMuted =
        tracks.find((t) => t.kind === "audio")?.muted ?? false;
      const loopEnd = Math.max(
        ...clips.map((c) => c.startSec + c.durationSec),
        8
      );

      let activeClipWaiting = false;

      for (const clip of clips) {
        const track = trackById.get(clip.trackId);
        const isTrackMuted = Boolean(track?.muted);
        const isInWindow =
          timeSec >= clip.startSec &&
          timeSec < clip.startSec + clip.durationSec &&
          !isTrackMuted;
        const rawTargetTime = Math.max(
          0,
          clip.trimOffsetSec + (timeSec - clip.startSec)
        );

        if (clip.type === "video") {
          const vid = videoPoolRef.current.get(clip.id)?.el;
          if (!vid) continue;

          const hasDuration =
            Number.isFinite(vid.duration) && vid.duration > 0.1;
          const targetTime = hasDuration
            ? Math.min(rawTargetTime, Math.max(0, vid.duration - 0.04))
            : rawTargetTime;

          vid.muted = isTrackMuted;
          if (vid.volume !== 1) vid.volume = 1;
          if (vid.playbackRate !== rate) {
            vid.playbackRate = rate;
          }

          if (isInWindow) {
            if (vid.readyState < 2 || vid.seeking) {
              activeClipWaiting = true;
            }

            if (playing) {
              if (vid.paused) {
                if (vid.ended && targetTime < (hasDuration ? vid.duration - 0.08 : targetTime + 1)) {
                  try {
                    vid.currentTime = targetTime;
                  } catch {
                    // ignore
                  }
                } else if (!vid.seeking && Math.abs(vid.currentTime - targetTime) > 0.35) {
                  try {
                    vid.currentTime = targetTime;
                  } catch {
                    // ignore
                  }
                } else if (vid.readyState >= 2 && !vid.seeking && !vid.ended) {
                  vid.play().catch(() => {
                    if (!isExportMode) {
                      vid.muted = true;
                      vid.play().catch(() => {});
                    }
                  });
                }
              } else if (!isExportMode) {
                // During live playback: only correct huge drift (>1.5s) so continuous decode never stutters
                if (!vid.seeking && Math.abs(vid.currentTime - targetTime) > 1.5) {
                  try {
                    vid.currentTime = targetTime;
                  } catch {
                    // ignore
                  }
                }
              }
            } else {
              if (!vid.paused) vid.pause();
              if (!vid.seeking && Math.abs(vid.currentTime - targetTime) > 0.035) {
                try {
                  vid.currentTime = targetTime;
                } catch {
                  // ignore
                }
              }
            }
          } else {
            if (!vid.paused) vid.pause();

            // Pre-warm upcoming clips starting within the next 4.0s (or wrapping to 0)
            const timeUntilStart = clip.startSec - timeSec;
            const wrapsToStart =
              timeSec > loopEnd - 4.0 && clip.startSec < 1.5;
            if (
              !isTrackMuted &&
              ((timeUntilStart > 0 && timeUntilStart <= 4.0) || wrapsToStart)
            ) {
              const prewarmTime = Math.max(0.01, clip.trimOffsetSec);
              if (
                !vid.seeking &&
                vid.readyState >= 1 &&
                Math.abs(vid.currentTime - prewarmTime) > 0.1
              ) {
                try {
                  vid.currentTime = prewarmTime;
                } catch {
                  // ignore
                }
              }
            }
          }
        } else if (clip.type === "audio") {
          const aud = audioPoolRef.current.get(clip.id)?.el;
          if (!aud) continue;

          aud.muted = audioTrackMuted || isTrackMuted;
          if (aud.volume !== 1) aud.volume = 1;
          if (aud.playbackRate !== rate) aud.playbackRate = rate;

          if (isInWindow && playing) {
            if (aud.paused) {
              if (!aud.seeking && Math.abs(aud.currentTime - rawTargetTime) > 0.12) {
                try {
                  aud.currentTime = rawTargetTime;
                } catch {
                  // ignore
                }
              }
              aud.play().catch(() => {});
            } else if (!isExportMode && !aud.seeking && Math.abs(aud.currentTime - rawTargetTime) > 0.45) {
              try {
                aud.currentTime = rawTargetTime;
              } catch {
                // ignore
              }
            }
          } else {
            if (!aud.paused) aud.pause();
            if (!playing && !aud.seeking && Math.abs(aud.currentTime - rawTargetTime) > 0.08) {
              try {
                aud.currentTime = rawTargetTime;
              } catch {
                // ignore
              }
            }
          }
        }
      }

      return { activeClipWaiting };
    },
    []
  );

  // Render composite frame to Program Monitor Canvas or native-resolution export canvas
  const renderFrame = useCallback(
    (timeSec: number, forceEdited = false, targetCanvas?: HTMLCanvasElement | null) => {
      const canvas = targetCanvas || canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d", {
        alpha: false,
        willReadFrequently: Boolean(targetCanvas),
      });
      if (!ctx) return;

      const cacheCanvasRef = targetCanvas ? exportLastFrameCanvasRef : lastFrameCanvasRef;
      const hasCacheRef = targetCanvas ? hasExportLastFrameRef : hasLastFrameRef;

      const W = canvas.width;
      const H = canvas.height;
      const scaleFactor = H / 720;
      const bypassEdits = !forceEdited && previewModeRef.current === "before";

    const clips = clipsRef.current;
    const tracks = tracksRef.current;
    const settings = settingsRef.current;

    const trackOrder = ["track-v1", "track-v2"];
    let hasActivePictureClip = false;

    for (const trackId of trackOrder) {
      const track = tracks.find((t) => t.id === trackId);
      if (!track || track.muted) continue;
      if (
        clips.some(
          (c) =>
            c.trackId === trackId &&
            timeSec >= c.startSec &&
            timeSec < c.startSec + c.durationSec
        )
      ) {
        hasActivePictureClip = true;
        break;
      }
    }

    // Check if any active video/image is actually decoded and ready to paint
    let canDrawAnyVisual = false;
    for (const trackId of trackOrder) {
      const track = tracks.find((t) => t.id === trackId);
      if (!track || track.muted) continue;
      const activeClips = clips.filter(
        (c) =>
          c.trackId === trackId &&
          timeSec >= c.startSec &&
          timeSec < c.startSec + c.durationSec
      );
      for (const clip of activeClips) {
        if (clip.type === "video") {
          const vid = videoPoolRef.current.get(clip.id)?.el;
          if (vid && vid.readyState >= 2 && vid.videoWidth > 0) {
            canDrawAnyVisual = true;
            break;
          }
        } else if (clip.type === "image") {
          const img = imageCacheRef.current.get(clip.assetId);
          if (img && img.complete && img.naturalWidth > 0) {
            canDrawAnyVisual = true;
            break;
          }
        }
      }
      if (canDrawAnyVisual) break;
    }

    ctx.save();
    ctx.fillStyle = "#050507";
    ctx.fillRect(0, 0, W, H);

    let drewAnyVisual = false;
    let maxDrawnAlpha = 0;

    // If a picture clip IS at playhead but still decoding a frame after a seek, keep last frame instead of flashing black (and still render titles on top)
    if (hasActivePictureClip && !canDrawAnyVisual && hasCacheRef.current && cacheCanvasRef.current) {
      ctx.drawImage(cacheCanvasRef.current, 0, 0, W, H);
    } else {

    for (const trackId of trackOrder) {
      const track = tracks.find((t) => t.id === trackId);
      if (!track || track.muted) continue;

      const activeClips = clips.filter(
        (c) =>
          c.trackId === trackId &&
          timeSec >= c.startSec &&
          timeSec < c.startSec + c.durationSec
      );

      for (const clip of activeClips) {
        const localTime = timeSec - clip.startSec;
        let alpha = bypassEdits ? 1 : clip.opacity / 100;
        if (!bypassEdits) {
          if (clip.fadeInSec > 0 && localTime < clip.fadeInSec) {
            alpha *= Math.max(0, localTime / clip.fadeInSec);
          }
          if (clip.fadeOutSec > 0 && localTime > clip.durationSec - clip.fadeOutSec) {
            alpha *= Math.max(0, (clip.durationSec - localTime) / clip.fadeOutSec);
          }
        }

        let sourceEl: HTMLImageElement | HTMLVideoElement | undefined;
        let srcW = 0;
        let srcH = 0;

        if (clip.type === "video") {
          const vid = videoPoolRef.current.get(clip.id)?.el;
          if (vid && vid.readyState >= 2 && vid.videoWidth > 0) {
            sourceEl = vid;
            srcW = vid.videoWidth;
            srcH = vid.videoHeight;
          }
        } else if (clip.type === "image") {
          const img = imageCacheRef.current.get(clip.assetId);
          if (img && img.complete && img.naturalWidth > 0) {
            sourceEl = img;
            srcW = img.naturalWidth;
            srcH = img.naturalHeight;
          }
        }

        if (!sourceEl || srcW <= 0 || srcH <= 0) continue;
        drewAnyVisual = true;
        maxDrawnAlpha = Math.max(maxDrawnAlpha, alpha);

        const g = clip.colorGrade;
        const glowVal = bypassEdits ? 0 : g.glow ?? 0;
        const clarityVal = bypassEdits ? 0 : g.clarity ?? 0;
        const brightness = bypassEdits ? 100 : 100 + g.exposure * 1.4;
        const contrast = bypassEdits
          ? 100
          : g.contrast + clarityVal * 0.08;
        const saturation = bypassEdits ? 100 : g.saturation;

        const lutFilter = bypassEdits
          ? ""
          : settings.masterLut === "Kodak 2383 Print"
            ? "contrast(108%) saturate(112%)"
            : settings.masterLut === "Bleach Bypass"
              ? "contrast(122%) saturate(68%)"
              : settings.masterLut === "Obsidian Teal"
                ? "contrast(106%) saturate(96%)"
                : "";

        const kenBurns =
          !bypassEdits && clip.type === "image"
            ? 1 + (localTime / Math.max(1, clip.durationSec)) * 0.04
            : 1;
        const totalScale = ((bypassEdits ? 100 : clip.scale) / 100) * kenBurns;

        const coverRatio = Math.max(W / srcW, H / srcH) * totalScale;
        const drawW = srcW * coverRatio;
        const drawH = srcH * coverRatio;
        const dx = (W - drawW) / 2;
        const dy = (H - drawH) / 2;

        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
        ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%) ${lutFilter}`.trim();
        ctx.drawImage(sourceEl, dx, dy, drawW, drawH);
        ctx.filter = "none";

        if (!bypassEdits) {
          // Quality Enhancement / Clarity crisp micro-contrast pass (fast 480x270 buffer)
          if (clarityVal > 0) {
            if (!clarityCanvasRef.current) {
              const cc = document.createElement("canvas");
              cc.width = 480;
              cc.height = 270;
              clarityCanvasRef.current = cc;
            }
            const cCanvas = clarityCanvasRef.current;
            const cCtx = cCanvas.getContext("2d");
            if (cCtx) {
              const cw = cCanvas.width;
              const ch = cCanvas.height;
              cCtx.clearRect(0, 0, cw, ch);
              cCtx.filter = `contrast(${118 + clarityVal * 0.45}%) brightness(102%) saturate(${102 + clarityVal * 0.12}%)`;
              cCtx.drawImage(
                sourceEl,
                (dx / W) * cw,
                (dy / H) * ch,
                (drawW / W) * cw,
                (drawH / H) * ch
              );
              cCtx.filter = "none";
              ctx.save();
              ctx.globalCompositeOperation = "soft-light";
              ctx.globalAlpha = Math.min(0.45, (clarityVal / 100) * 0.42) * alpha;
              ctx.drawImage(cCanvas, 0, 0, W, H);
              ctx.restore();
            }
          }

          // Pro Editor Glow / Highlight Halation Bloom pass (ultra-fast 160x90 halation buffer)
          if (glowVal > 0) {
            if (!glowCanvasRef.current) {
              const gc = document.createElement("canvas");
              gc.width = 160;
              gc.height = 90;
              glowCanvasRef.current = gc;
            }
            const gCanvas = glowCanvasRef.current;
            const gCtx = gCanvas.getContext("2d");
            if (gCtx) {
              const gw = gCanvas.width;
              const gh = gCanvas.height;
              gCtx.clearRect(0, 0, gw, gh);
              const blurPx = 2.5 + (glowVal / 100) * 6;
              gCtx.filter = `blur(${blurPx.toFixed(1)}px) brightness(${125 + glowVal * 0.45}%) contrast(135%) saturate(120%)`;
              gCtx.drawImage(
                sourceEl,
                (dx / W) * gw,
                (dy / H) * gh,
                (drawW / W) * gw,
                (drawH / H) * gh
              );
              gCtx.filter = "none";
              ctx.save();
              ctx.globalCompositeOperation = "screen";
              ctx.globalAlpha = Math.min(0.65, (glowVal / 100) * 0.58) * alpha;
              ctx.drawImage(gCanvas, 0, 0, W, H);
              ctx.restore();
            }
          }

          // Cinematic Video preset subtle shadow/highlight split tone
          if (g.presetName === "Cinematic Video") {
            ctx.save();
            ctx.globalCompositeOperation = "soft-light";
            const splitGrad = ctx.createLinearGradient(0, 0, 0, H);
            splitGrad.addColorStop(0, "rgba(255, 196, 130, 0.14)");
            splitGrad.addColorStop(0.5, "rgba(0, 0, 0, 0)");
            splitGrad.addColorStop(1, "rgba(18, 92, 118, 0.22)");
            ctx.fillStyle = splitGrad;
            ctx.fillRect(0, 0, W, H);
            ctx.restore();
          }

          // Temperature tint overlay
          if (g.temperature !== 0) {
            ctx.fillStyle =
              g.temperature > 0
                ? `rgba(255, 165, 80, ${Math.abs(g.temperature) * 0.004})`
                : `rgba(80, 160, 255, ${Math.abs(g.temperature) * 0.004})`;
            ctx.fillRect(0, 0, W, H);
          }

          // Obsidian Teal subtle shadow wash
          if (settings.masterLut === "Obsidian Teal") {
            ctx.fillStyle = "rgba(12, 34, 48, 0.08)";
            ctx.fillRect(0, 0, W, H);
          }

          // Vignette
          if (g.vignette > 0) {
            const grad = ctx.createRadialGradient(
              W / 2,
              H / 2,
              W * 0.25,
              W / 2,
              H / 2,
              W * 0.72
            );
            grad.addColorStop(0, "rgba(0,0,0,0)");
            grad.addColorStop(1, `rgba(0,0,0,${(g.vignette / 100) * 0.75})`);
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, W, H);
          }
        }

        ctx.restore();
      }
    }
    }

    if (!drewAnyVisual && !hasActivePictureClip) {
      hasCacheRef.current = false;
      ctx.fillStyle = "#71717a";
      ctx.font = `500 ${Math.round(16 * scaleFactor)}px 'JetBrains Mono', monospace`;
      ctx.textAlign = "center";
      ctx.fillText("No active picture clip at playhead", W / 2, H / 2);
    }

    // Draw Title Track (T1) when in Edited / Export mode (scaled proportionally to export resolution)
    const titleTrack = tracks.find((t) => t.id === "track-t1");
    if (!bypassEdits && titleTrack && !titleTrack.muted) {
      const activeTitles = clips.filter(
        (c) =>
          c.trackId === "track-t1" &&
          timeSec >= c.startSec &&
          timeSec <= c.startSec + c.durationSec
      );
      for (const tClip of activeTitles) {
        const localTime = timeSec - tClip.startSec;
        let alpha = tClip.opacity / 100;
        if (tClip.fadeInSec > 0 && localTime < tClip.fadeInSec) {
          alpha *= Math.max(0, localTime / tClip.fadeInSec);
        }
        if (tClip.fadeOutSec > 0 && localTime > tClip.durationSec - tClip.fadeOutSec) {
          alpha *= Math.max(0, (tClip.durationSec - localTime) / tClip.fadeOutSec);
        }
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
        const barTop = H - Math.round(140 * scaleFactor);
        const barH = Math.round(92 * scaleFactor);
        const textY = H - Math.round(94 * scaleFactor);
        ctx.fillStyle = "rgba(0, 0, 0, 0.38)";
        ctx.fillRect(0, barTop, W, barH);
        ctx.fillStyle = "#ffffff";
        ctx.font = `700 ${Math.round(42 * scaleFactor * (tClip.scale / 100))}px 'Plus Jakarta Sans', sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(tClip.overlayText || tClip.label, W / 2, textY);
        ctx.restore();
      }
    }

    // Cache last cleanly rendered non-faded picture frame to mask single-frame cut decodes (never cache black fade-in frame)
    if (drewAnyVisual && maxDrawnAlpha >= 0.25) {
      if (!cacheCanvasRef.current) {
        const lfc = document.createElement("canvas");
        lfc.width = W;
        lfc.height = H;
        cacheCanvasRef.current = lfc;
      } else if (
        cacheCanvasRef.current.width !== W ||
        cacheCanvasRef.current.height !== H
      ) {
        cacheCanvasRef.current.width = W;
        cacheCanvasRef.current.height = H;
      }
      const lCtx = cacheCanvasRef.current.getContext("2d");
      if (lCtx) {
        lCtx.drawImage(canvas, 0, 0, W, H);
        hasCacheRef.current = true;
      }
    }

    ctx.restore();
  }, []);

  renderFrameRef.current = renderFrame;

  // Smooth rAF playback engine — decoupled from clip edits so timeline changes never restart or buffer playback
  useEffect(() => {
    if (!isPlaying || isExporting) {
      setIsBuffering(false);
      return;
    }

    let rafId = 0;
    let lastTs = performance.now();
    let stallStartedAt = 0;
    let lastUiUpdate = 0;

    const tick = (now: number) => {
      if (isExportingRef.current) return;
      const dt = Math.min(0.25, (now - lastTs) / 1000) * playbackRateRef.current;
      lastTs = now;

      const clips = clipsRef.current;
      const loopEnd = Math.max(
        ...clips.map((c) => c.startSec + c.durationSec),
        8
      );

      const { activeClipWaiting } = syncMediaAtTime(
        playheadRef.current,
        true,
        playbackRateRef.current
      );

      if (activeClipWaiting) {
        if (stallStartedAt === 0) stallStartedAt = now;
        if (now - stallStartedAt > 300) {
          setIsBuffering(true);
        }
      } else {
        stallStartedAt = 0;
        setIsBuffering(false);
      }

      // Lock playhead smoothly to active decoding video so playback never drifts or stutters
      let rawNext = playheadRef.current;
      const trackById = new Map(tracksRef.current.map((t) => [t.id, t]));
      const activeVideoClip = clips.find((c) => {
        if (c.type !== "video") return false;
        const tr = trackById.get(c.trackId);
        if (!tr || tr.muted) return false;
        return rawNext >= c.startSec && rawNext < c.startSec + c.durationSec;
      });
      const activeVid = activeVideoClip
        ? videoPoolRef.current.get(activeVideoClip.id)?.el
        : undefined;

      const holdForBuffer = activeClipWaiting && now - stallStartedAt < 1500;

      if (!holdForBuffer) {
        if (
          activeVideoClip &&
          activeVid &&
          !activeVid.paused &&
          !activeVid.seeking &&
          !activeVid.ended &&
          activeVid.readyState >= 2
        ) {
          const vidTimelineSec =
            activeVideoClip.startSec +
            (activeVid.currentTime - activeVideoClip.trimOffsetSec);
          const clipEnd = activeVideoClip.startSec + activeVideoClip.durationSec;
          if (vidTimelineSec >= clipEnd - 0.025) {
            rawNext = Math.max(rawNext + dt, clipEnd + 0.005);
          } else {
            rawNext = Math.max(
              rawNext,
              Math.min(clipEnd, Math.max(vidTimelineSec, rawNext + dt * 0.25))
            );
          }
        } else {
          rawNext = playheadRef.current + dt;
        }
      }

      const nextTime = rawNext >= loopEnd ? 0 : rawNext;

      playheadRef.current = nextTime;
      renderFrame(nextTime);

      if (now - lastUiUpdate > 30) {
        lastUiUpdate = now;
        setPlayheadSec(nextTime);
        emitPresenceRef.current(nextTime, true, selectedClipTrackRef.current);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      setIsBuffering(false);
    };
  }, [isPlaying, isExporting, syncMediaAtTime, renderFrame]);

  // Paused / scrubbing / edit synchronization
  useEffect(() => {
    if (isPlaying || isExporting) return;
    const { activeClipWaiting } = syncMediaAtTime(playheadSec, false, playbackRate);
    setIsBuffering(activeClipWaiting);
    renderFrame(playheadSec);
  }, [
    playheadSec,
    isPlaying,
    isExporting,
    playbackRate,
    previewMode,
    roomState.clips,
    roomState.tracks,
    roomState.settings.masterLut,
    syncMediaAtTime,
    renderFrame,
  ]);

  // Immediate redraw when previewMode or grade changes mid-playback
  useEffect(() => {
    renderFrame(playheadRef.current);
  }, [previewMode, roomState.clips, roomState.tracks, roomState.settings.masterLut, renderFrame]);

  // Keyboard shortcuts (Space to Play/Pause, B to toggle Before/After, ArrowLeft/Right to step frame)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.code === "Space") {
        e.preventDefault();
        setIsPlaying((p) => {
          const next = !p;
          if (next) {
            if (audioCtxRef.current?.state === "suspended") {
              audioCtxRef.current.resume().catch(() => {});
            }
            syncMediaAtTime(playheadRef.current, true, playbackRateRef.current);
          }
          onBroadcastPresence(playheadRef.current, next, selectedClipId ?? undefined);
          return next;
        });
      } else if (e.code === "KeyB") {
        e.preventDefault();
        setPreviewMode((m) => (m === "after" ? "before" : "after"));
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        setIsPlaying(false);
        const step = 1 / roomState.settings.fps;
        setPlayheadSec((prev) => {
          const next = Math.min(maxClipEnd, prev + step);
          playheadRef.current = next;
          emitPresence(next, false);
          return next;
        });
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        setIsPlaying(false);
        const step = 1 / roomState.settings.fps;
        setPlayheadSec((prev) => {
          const next = Math.max(0, prev - step);
          playheadRef.current = next;
          emitPresence(next, false);
          return next;
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    roomState.settings.fps,
    maxClipEnd,
    emitPresence,
    onBroadcastPresence,
    selectedClipId,
    syncMediaAtTime,
  ]);

  const seekTo = useCallback(
    (sec: number) => {
      const clamped = Math.max(0, Math.min(maxClipEnd, sec));
      playheadRef.current = clamped;
      setPlayheadSec(clamped);
      emitPresence(clamped, isPlayingRef.current, selectedClipTrackRef.current);
    },
    [maxClipEnd, emitPresence]
  );

  const handleApplyPreset = useCallback(
    (preset: VideoEditPreset) => {
      const target = activePictureClip;
      if (!target) return;
      setSelectedClipId(target.id);
      setPreviewMode("after");
      onUpdateClip(target.id, {
        colorGrade: { ...preset.grade },
        updatedBy: localUser.name,
      });
    },
    [activePictureClip, onUpdateClip, localUser.name]
  );

  const handleApplyPresetToAll = useCallback(
    (preset: VideoEditPreset) => {
      setPreviewMode("after");
      for (const clip of roomState.clips) {
        if (clip.type === "video" || clip.type === "image") {
          onUpdateClip(clip.id, {
            colorGrade: { ...preset.grade },
            updatedBy: localUser.name,
          });
        }
      }
    },
    [roomState.clips, onUpdateClip, localUser.name]
  );

  const handleResetGrade = useCallback(() => {
    const target = activePictureClip;
    if (!target) return;
    onUpdateClip(target.id, {
      colorGrade: { ...NEUTRAL_COLOR_GRADE },
      updatedBy: localUser.name,
    });
  }, [activePictureClip, onUpdateClip, localUser.name]);

  const handleInsertAsset = (asset: StudioAsset) => {
    const targetTrack =
      asset.type === "audio" ? "track-a1" : "track-v1";
    const trackClips = roomState.clips.filter((c) => c.trackId === targetTrack);
    const endOfTrack =
      trackClips.length > 0
        ? Math.max(...trackClips.map((c) => c.startSec + c.durationSec))
        : 0;

    const newClip: TimelineClip = {
      id: `clip-${crypto.randomUUID().slice(0, 8)}`,
      assetId: asset.id,
      trackId: targetTrack,
      label: asset.name.replace(/\.[^.]+$/, "").slice(0, 32),
      type: asset.type,
      startSec: Number(endOfTrack.toFixed(2)),
      durationSec: Math.min(Math.max(asset.durationSec, 3), 20),
      trimOffsetSec: 0,
      opacity: 100,
      scale: 100,
      fadeInSec: 0.3,
      fadeOutSec: 0.3,
      colorGrade: { ...NEUTRAL_COLOR_GRADE },
      updatedBy: localUser.name,
    };
    onAddClip(newClip);
    setSelectedClipId(newClip.id);
    setRightTab("inspector");
  };

  const handleAddTitleClip = () => {
    const newClip: TimelineClip = {
      id: `clip-${crypto.randomUUID().slice(0, 8)}`,
      assetId: "title-node",
      trackId: "track-t1",
      label: "Lower Third Title",
      type: "title",
      startSec: Number(playheadSec.toFixed(2)),
      durationSec: 4,
      trimOffsetSec: 0,
      opacity: 100,
      scale: 100,
      overlayText: "SCENE 04 · DIRECTOR'S CUT",
      fadeInSec: 0.3,
      fadeOutSec: 0.3,
      colorGrade: { ...NEUTRAL_COLOR_GRADE },
      updatedBy: localUser.name,
    };
    onAddClip(newClip);
    setSelectedClipId(newClip.id);
    setRightTab("inspector");
  };

  const handleSplitAtPlayhead = () => {
    const target =
      selectedClip &&
      playheadSec > selectedClip.startSec + 0.3 &&
      playheadSec < selectedClip.startSec + selectedClip.durationSec - 0.3
        ? selectedClip
        : roomState.clips.find(
            (c) =>
              playheadSec > c.startSec + 0.3 &&
              playheadSec < c.startSec + c.durationSec - 0.3
          );

    if (!target) return;
    const splitOffset = Number((playheadSec - target.startSec).toFixed(2));
    const remainingDuration = Number((target.durationSec - splitOffset).toFixed(2));

    onUpdateClip(target.id, { durationSec: splitOffset, updatedBy: localUser.name });

    const rightHalf: TimelineClip = {
      ...target,
      colorGrade: { ...target.colorGrade },
      id: `clip-${crypto.randomUUID().slice(0, 8)}`,
      startSec: Number(playheadSec.toFixed(2)),
      durationSec: remainingDuration,
      trimOffsetSec: Number((target.trimOffsetSec + splitOffset).toFixed(2)),
      updatedBy: localUser.name,
    };
    onAddClip(rightHalf);
    setSelectedClipId(rightHalf.id);
  };

  // Helper: wait until a video element finishes seeking/decoding at targetTime
  const waitForVideoReadyAtTime = (
    vid: HTMLVideoElement,
    targetTime: number,
    timeoutMs = 1500
  ): Promise<void> => {
    return new Promise((resolve) => {
      const clampedTarget =
        Number.isFinite(vid.duration) && vid.duration > 0.1
          ? Math.min(targetTime, Math.max(0, vid.duration - 0.04))
          : targetTime;

      if (
        vid.readyState >= 2 &&
        !vid.seeking &&
        Math.abs(vid.currentTime - clampedTarget) <= 0.12
      ) {
        resolve();
        return;
      }

      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        vid.removeEventListener("seeked", checkReady);
        vid.removeEventListener("canplay", checkReady);
        vid.removeEventListener("loadeddata", checkReady);
        resolve();
      };

      const checkReady = () => {
        if (vid.readyState >= 2 && !vid.seeking) {
          done();
        }
      };

      const timer = setTimeout(done, timeoutMs);
      vid.addEventListener("seeked", checkReady);
      vid.addEventListener("canplay", checkReady);
      vid.addEventListener("loadeddata", checkReady);

      if (!vid.seeking && Math.abs(vid.currentTime - clampedTarget) > 0.08) {
        try {
          vid.currentTime = clampedTarget;
        } catch {
          done();
        }
      }
    });
  };

  // Initialize shared Web Audio routing so media elements stream seamlessly to both speakers and WebM export
  const ensureAudioGraph = () => {
    const AudioCtxCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtxCtor) return null;

    if (!audioCtxRef.current) {
      const ctx = new AudioCtxCtor();
      const speakerGain = ctx.createGain();
      speakerGain.gain.value = isExportingRef.current ? 0 : 1;
      speakerGain.connect(ctx.destination);

      const exportGain = ctx.createGain();
      exportGain.gain.value = 1;

      audioCtxRef.current = ctx;
      speakerGainRef.current = speakerGain;
      exportGainRef.current = exportGain;
    }

    const ctx = audioCtxRef.current;
    const speakerGain = speakerGainRef.current!;
    const exportGain = exportGainRef.current!;

    if (!keepaliveStartedRef.current) {
      keepaliveStartedRef.current = true;
      try {
        const osc = ctx.createOscillator();
        const silenceGain = ctx.createGain();
        silenceGain.gain.value = 0;
        osc.connect(silenceGain);
        silenceGain.connect(exportGain);
        osc.start();
      } catch {
        // ignore
      }
    }

    const connectElement = (el: HTMLMediaElement) => {
      if (mediaSourceNodesRef.current.has(el)) return;
      try {
        const src = ctx.createMediaElementSource(el);
        mediaSourceNodesRef.current.set(el, src);
        src.connect(speakerGain);
        src.connect(exportGain);
      } catch {
        // ignore if already connected or unsupported
      }
    };

    for (const entry of videoPoolRef.current.values()) {
      connectElement(entry.el);
    }
    for (const entry of audioPoolRef.current.values()) {
      connectElement(entry.el);
    }

    return { ctx, speakerGain, exportGain };
  };

  // Buffer-free, native-quality WebM Export with full audio muxing
  const handleExportMaster = async () => {
    const previewCanvas = canvasRef.current;
    if (!previewCanvas || isExporting) return;

    const chosenPreset = exportPresetRef.current;
    const exportEnd = Math.max(
      ...clipsRef.current.map((c) => c.startSec + c.durationSec),
      4
    );
    const savedPlayhead = playheadRef.current;

    exportCancelledRef.current = false;
    setIsPlaying(false);
    setIsBuffering(false);
    setIsExporting(true);
    isExportingRef.current = true;
    setExportProgress(0);
    hasLastFrameRef.current = false;
    hasExportLastFrameRef.current = false;

    const audioGraph = ensureAudioGraph();
    let exportDest: MediaStreamAudioDestinationNode | null = null;
    if (audioGraph) {
      audioGraph.speakerGain.gain.setValueAtTime(0, audioGraph.ctx.currentTime);
      audioGraph.speakerGain.gain.value = 0;
      if (audioGraph.ctx.state === "suspended") {
        try {
          await audioGraph.ctx.resume();
        } catch {
          // ignore
        }
      }
      exportDest = audioGraph.ctx.createMediaStreamDestination();
      audioGraph.exportGain.connect(exportDest);
    }

    let stream: MediaStream | null = null;
    let recorder: MediaRecorder | null = null;
    let exportCanvas: HTMLCanvasElement | null = null;

    try {
      // Pause all media and pre-decode ALL video & audio clips at their starting trimOffset BEFORE recording begins
      syncMediaAtTime(0, false, 1, true);
      const initialWaiters: Promise<void>[] = [];
      for (const clip of clipsRef.current) {
        const targetStart = Math.max(0.01, clip.trimOffsetSec);
        if (clip.type === "video") {
          const vid = videoPoolRef.current.get(clip.id)?.el;
          if (vid) initialWaiters.push(waitForVideoReadyAtTime(vid, targetStart, 4500));
        } else if (clip.type === "audio") {
          const aud = audioPoolRef.current.get(clip.id)?.el;
          if (aud && aud.readyState < 2) {
            initialWaiters.push(
              new Promise<void>((resolve) => {
                const timer = setTimeout(resolve, 2500);
                const done = () => {
                  clearTimeout(timer);
                  aud.removeEventListener("canplay", done);
                  resolve();
                };
                aud.addEventListener("canplay", done);
              })
            );
          }
        }
      }
      await Promise.all(initialWaiters);

      const fps = chosenPreset.fps;
      const frameWaitMs = Math.max(14, Math.floor(1000 / fps));

      exportCanvas = document.createElement("canvas");
      exportCanvas.width = chosenPreset.width;
      exportCanvas.height = chosenPreset.height;
      exportCanvas.style.cssText =
        "position:fixed;left:-9999px;top:-9999px;width:2px;height:2px;opacity:0;pointer-events:none;";
      document.body.appendChild(exportCanvas);
      // Warm 2D context with willReadFrequently for reliable captureStream ticks in headless/desktop Chromium
      exportCanvas.getContext("2d", {
        alpha: false,
        willReadFrequently: true,
      });

      const previewCtx = previewCanvas.getContext("2d", { alpha: false });
      const paintExportFrame = (tSec: number) => {
        if (!exportCanvas) return;
        renderFrame(tSec, true, exportCanvas);
        if (previewCtx) {
          previewCtx.drawImage(
            exportCanvas,
            0,
            0,
            previewCanvas.width,
            previewCanvas.height
          );
        }
      };

      paintExportFrame(0);
      const videoStream = exportCanvas.captureStream(fps);
      const captureTrack = videoStream.getVideoTracks()[0] as
        | (MediaStreamTrack & { requestFrame?: () => void })
        | undefined;
      const audioTracks = exportDest ? exportDest.stream.getAudioTracks() : [];
      stream = new MediaStream([...videoStream.getVideoTracks(), ...audioTracks]);

      const hasAudioTrack = audioTracks.length > 0;
      const candidates = hasAudioTrack
        ? [
            "video/webm;codecs=vp8,opus",
            "video/webm",
            "video/webm;codecs=vp9,opus",
            "video/webm;codecs=vp8",
          ]
        : [
            "video/webm;codecs=vp8",
            "video/webm",
            "video/webm;codecs=vp9",
          ];
      const mimeType = candidates.find((m) => MediaRecorder.isTypeSupported(m));

      try {
        recorder = mimeType
          ? new MediaRecorder(stream, {
              mimeType,
              videoBitsPerSecond: chosenPreset.videoBitsPerSecond,
              audioBitsPerSecond: hasAudioTrack ? 128_000 : undefined,
            })
          : new MediaRecorder(stream, {
              videoBitsPerSecond: chosenPreset.videoBitsPerSecond,
            });
      } catch {
        try {
          recorder = mimeType
            ? new MediaRecorder(stream, { mimeType })
            : new MediaRecorder(stream);
        } catch {
          recorder = new MediaRecorder(stream);
        }
      }
      const chunks: BlobPart[] = [];

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      const qualitySlug = chosenPreset.shortLabel.toLowerCase().replace(/\s+/g, "-");
      const finished = new Promise<void>((resolve) => {
        if (!recorder) {
          resolve();
          return;
        }
        recorder.onstop = () => {
          if (!exportCancelledRef.current && chunks.length > 0) {
            const blob = new Blob(chunks, { type: "video/webm" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.style.display = "none";
            a.href = url;
            a.download = `${settingsRef.current.title
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-")}-${qualitySlug}-edited.webm`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1500);
          }
          resolve();
        };
      });

      recorder.start(250);
      captureTrack?.requestFrame?.();
      syncMediaAtTime(0, true, 1, true);

      // Clock-locked export loop: advances synchronized with the actively playing video element so frames & audio stay in sync
      let exportTime = 0;
      let lastLoopTs = performance.now();
      let cutWaitStartTs = 0;
      let lastUiUpdate = 0;

      while (exportTime < exportEnd && !exportCancelledRef.current) {
        await new Promise<void>((resolve) => {
          const stepStart = performance.now();
          const targetDelay = chosenPreset.fps <= 30 ? frameWaitMs - 2 : 0;
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            resolve();
          };
          const waitNextTick = () => {
            const timerId = setTimeout(finish, frameWaitMs);
            requestAnimationFrame(() => {
              clearTimeout(timerId);
              if (performance.now() - stepStart >= targetDelay) {
                finish();
              } else {
                waitNextTick();
              }
            });
          };
          waitNextTick();
        });
        if (exportCancelledRef.current) break;

        const now = performance.now();
        const dt = Math.min(0.1, (now - lastLoopTs) / 1000);
        lastLoopTs = now;

        const { activeClipWaiting } = syncMediaAtTime(exportTime, true, 1, true);
        const trackById = new Map(tracksRef.current.map((t) => [t.id, t]));
        const activeVidClip = clipsRef.current.find((c) => {
          if (c.type !== "video") return false;
          const tr = trackById.get(c.trackId);
          if (!tr || tr.muted) return false;
          return exportTime >= c.startSec && exportTime < c.startSec + c.durationSec;
        });
        const activeVid = activeVidClip
          ? videoPoolRef.current.get(activeVidClip.id)?.el
          : undefined;

        if (activeVidClip && activeVid) {
          const isReadyPlaying =
            !activeVid.paused &&
            !activeVid.seeking &&
            !activeVid.ended &&
            activeVid.readyState >= 2;
          if (isReadyPlaying) {
            cutWaitStartTs = 0;
            const vidTimelineSec =
              activeVidClip.startSec +
              (activeVid.currentTime - activeVidClip.trimOffsetSec);
            const clipEnd = activeVidClip.startSec + activeVidClip.durationSec;
            if (vidTimelineSec >= clipEnd - 0.025) {
              exportTime = Math.max(exportTime + dt, clipEnd + 0.005);
            } else {
              exportTime = Math.max(
                exportTime,
                Math.min(clipEnd, Math.max(vidTimelineSec, exportTime + dt * 0.2))
              );
            }
          } else {
            // Brief wait (<2s) for cut transition decode before advancing clock so frames never freeze
            if (cutWaitStartTs === 0) cutWaitStartTs = now;
            if (activeVid.ended || (!activeClipWaiting && now - cutWaitStartTs > 250) || now - cutWaitStartTs > 2000) {
              exportTime = Math.min(exportEnd, exportTime + dt);
            }
          }
        } else {
          cutWaitStartTs = 0;
          exportTime = Math.min(exportEnd, exportTime + dt);
        }

        paintExportFrame(exportTime);
        captureTrack?.requestFrame?.();
        playheadRef.current = exportTime;

        if (now - lastUiUpdate > 60) {
          lastUiUpdate = now;
          setPlayheadSec(exportTime);
          setExportProgress(Math.min(99, Math.round((exportTime / exportEnd) * 100)));
        }
      }

      if (!exportCancelledRef.current) {
        paintExportFrame(Math.max(0, exportEnd - 0.01));
        captureTrack?.requestFrame?.();
        setExportProgress(100);
      }

      if (recorder.state !== "inactive") {
        recorder.stop();
      }
      await finished;
    } catch {
      // ignore unsupported MediaRecorder environments
    } finally {
      if (stream) {
        for (const t of stream.getTracks()) t.stop();
      }
      if (audioGraph) {
        if (exportDest) {
          try {
            audioGraph.exportGain.disconnect(exportDest);
          } catch {
            // ignore
          }
        }
        audioGraph.speakerGain.gain.setValueAtTime(1, audioGraph.ctx.currentTime);
        audioGraph.speakerGain.gain.value = 1;
      }
      if (exportCanvas) {
        exportCanvas.remove();
      }
      const hiddenExports = document.querySelectorAll(
        'canvas[style*="-9999px"]'
      );
      hiddenExports.forEach((el) => el.remove());
      exportLastFrameCanvasRef.current = null;
      hasExportLastFrameRef.current = false;
      hasLastFrameRef.current = false;
      playheadRef.current = savedPlayhead;
      syncMediaAtTime(savedPlayhead, false, playbackRateRef.current);

      const restoreWaiters: Promise<void>[] = [];
      for (const clip of clipsRef.current) {
        if (
          clip.type === "video" &&
          savedPlayhead >= clip.startSec &&
          savedPlayhead < clip.startSec + clip.durationSec
        ) {
          const vid = videoPoolRef.current.get(clip.id)?.el;
          if (vid) {
            const targetTime = Math.max(
              0.01,
              clip.trimOffsetSec + (savedPlayhead - clip.startSec)
            );
            restoreWaiters.push(waitForVideoReadyAtTime(vid, targetTime, 800));
          }
        }
      }
      if (restoreWaiters.length > 0) {
        await Promise.all(restoreWaiters);
      }

      isExportingRef.current = false;
      setIsExporting(false);
      setIsBuffering(false);
      setExportProgress(0);
      setPlayheadSec(savedPlayhead);
      renderFrame(savedPlayhead);
    }
  };

  // Timeline drag / trim handlers
  const startClipDrag = (
    e: React.PointerEvent,
    clip: TimelineClip,
    mode: "move" | "resize-right"
  ) => {
    e.stopPropagation();
    const track = roomState.tracks.find((t) => t.id === clip.trackId);
    if (track?.locked) return;

    setSelectedClipId(clip.id);
    const startX = e.clientX;
    const origStart = clip.startSec;
    const origDuration = clip.durationSec;

    const onMove = (moveEvt: PointerEvent) => {
      const deltaSec = (moveEvt.clientX - startX) / pixelsPerSec;
      if (mode === "move") {
        const nextStart = Math.max(0, Number((origStart + deltaSec).toFixed(2)));
        onUpdateClip(clip.id, { startSec: nextStart, updatedBy: localUser.name });
      } else {
        const nextDur = Math.max(1, Number((origDuration + deltaSec).toFixed(2)));
        onUpdateClip(clip.id, { durationSec: nextDur, updatedBy: localUser.name });
      }
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const handleRulerScrub = (e: React.PointerEvent<HTMLDivElement>) => {
    const container = e.currentTarget;
    const updateFromClientX = (clientX: number) => {
      const rect = container.getBoundingClientRect();
      const x = Math.max(0, clientX - rect.left);
      seekTo(x / pixelsPerSec);
    };
    updateFromClientX(e.clientX);

    const onMove = (moveEvt: PointerEvent) => updateFromClientX(moveEvt.clientX);
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const handleCopyInvite = () => {
    const url = new URL(window.location.href);
    url.searchParams.set("room", roomState.roomId);
    navigator.clipboard?.writeText(url.toString()).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const filteredBinAssets = roomState.assets.filter((a) =>
    binFilter === "all" ? true : a.type === binFilter
  );

  const timelineWidthPx = Math.max(960, Math.ceil(maxClipEnd * pixelsPerSec) + 120);

  return (
    <div className="mx-auto max-w-[1440px] px-4 sm:px-6 py-4 space-y-4">
      {/* Studio Session Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card px-4 py-3">
        <div className="flex flex-wrap items-center gap-4 min-w-0">
          <div className="min-w-0">
            <input
              type="text"
              value={roomState.settings.title}
              onChange={(e) => onUpdateSettings({ title: e.target.value })}
              aria-label="Project title"
              className="font-display text-sm font-bold bg-transparent text-foreground border-b border-transparent hover:border-border focus:border-primary focus:outline-none truncate max-w-[260px]"
            />
            <div className="flex items-center gap-2 text-xs text-muted-foreground font-mono tabular-nums mt-0.5">
              <span>{roomState.settings.resolution}</span>
              <span aria-hidden="true">·</span>
              <span>{roomState.settings.fps} fps</span>
              <span aria-hidden="true">·</span>
              <span className="flex items-center gap-1.5">
                <span
                  className={`inline-block h-1.5 w-1.5 rounded-full ${
                    connectionStatus === "connected"
                      ? "bg-emerald-500"
                      : "bg-amber-500"
                  }`}
                />
                {connectionStatus === "connected" ? "Live Sync" : "Reconnecting"}
              </span>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (roomInput.trim()) onChangeRoom(roomInput.trim());
            }}
            className="hidden xl:flex items-center gap-1.5 border-l border-border pl-4"
          >
            <span className="text-xs text-muted-foreground">Room:</span>
            <input
              type="text"
              value={roomInput}
              onChange={(e) => setRoomInput(e.target.value)}
              className="w-28 rounded-md border border-border bg-background px-2 py-1 font-mono text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            />
            <button
              type="submit"
              className="rounded-md border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-accent cursor-pointer"
            >
              Join
            </button>
          </form>
        </div>

        {/* Collaborator Presence & Actions */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex items-center gap-1.5 pr-2 border-r border-border">
            <Users className="h-3.5 w-3.5 text-muted-foreground mr-1" />
            <button
              type="button"
              onClick={() => setShowProfileEdit((v) => !v)}
              className="flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-accent cursor-pointer"
              title="Edit your collaborator identity"
            >
              <span
                className="h-2 w-2 rounded-full shrink-0"
                style={{ backgroundColor: localUser.color }}
              />
              <span className="max-w-[110px] truncate">{localUser.name} (You)</span>
            </button>

            {remoteCollaborators.map((collab) => (
              <button
                key={collab.id}
                type="button"
                onClick={() => seekTo(collab.playheadSec)}
                title={`${collab.name} (${collab.role}) — Click to jump to ${formatShortTime(collab.playheadSec)}`}
                className="flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1 text-xs text-foreground hover:border-primary/50 cursor-pointer"
              >
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: collab.color }}
                />
                <span className="max-w-[90px] truncate">{collab.name}</span>
                <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                  {formatShortTime(collab.playheadSec)}
                </span>
              </button>
            ))}

            {showProfileEdit && (
              <div className="absolute right-0 top-10 z-50 w-64 rounded-xl border border-border bg-popover p-4 shadow-xl space-y-3">
                <p className="text-xs font-semibold text-foreground">
                  Collaborator Identity
                </p>
                <div className="space-y-2">
                  <input
                    type="text"
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    placeholder="Display name"
                    className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                  />
                  {isStudioAdmin ? (
                    <select
                      value={profileRole}
                      onChange={(e) => setProfileRole(e.target.value)}
                      className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                    >
                      <option value="Lead Editor">Lead Editor</option>
                      <option value="Senior Colorist">Senior Colorist</option>
                      <option value="VFX Supervisor">VFX Supervisor</option>
                      <option value="Director">Director</option>
                      <option value="Sound Designer">Sound Designer</option>
                      <option value="Client">Client</option>
                    </select>
                  ) : (
                    <div className="w-full rounded-md border border-border bg-muted/40 px-2.5 py-1.5 text-xs font-medium text-foreground">
                      Client
                    </div>
                  )}
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowProfileEdit(false)}
                    className="px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateProfile(
                        profileName.trim() || localUser.name,
                        isStudioAdmin ? profileRole : "Client"
                      );
                      setShowProfileEdit(false);
                    }}
                    className="px-3 py-1 rounded-md bg-primary text-primary-foreground text-xs font-medium cursor-pointer"
                  >
                    Save
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleCopyInvite}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copiedLink ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-500" />
                <span>Link Copied</span>
              </>
            ) : (
              <>
                <Share2 className="h-3.5 w-3.5" />
                <span>Share Room</span>
              </>
            )}
          </button>

          <LiquidGlassThemeSlider
            isDark={isDark}
            onChange={(nextDark) => {
              if (nextDark !== isDark) onToggleTheme();
            }}
            compact
          />

          <div className="flex items-center gap-1.5 shrink-0">
            <select
              aria-label="Export quality"
              value={exportPreset.id}
              disabled={isExporting}
              onChange={(e) => {
                const nextPreset = EXPORT_QUALITY_PRESETS.find(
                  (p) => p.id === e.target.value
                );
                if (!nextPreset) return;
                setExportPresetId(nextPreset.id);
                onUpdateSettings({
                  resolution: nextPreset.resolution,
                  fps: nextPreset.fps,
                });
              }}
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-xs font-medium text-foreground focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50 cursor-pointer"
              title="Select export resolution and frame rate"
            >
              {EXPORT_QUALITY_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.shortLabel}
                </option>
              ))}
            </select>

            {isExporting ? (
              <button
                type="button"
                onClick={() => {
                  exportCancelledRef.current = true;
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-destructive/40 bg-destructive/15 px-3.5 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="Cancel export"
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Rendering {exportProgress}%</span>
                <X className="h-3.5 w-3.5 ml-0.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleExportMaster}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export WebM</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main 3-Column Studio Area */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Left: Cloud Asset Bin */}
        <aside className="lg:col-span-3 rounded-xl border border-border bg-card flex flex-col max-h-[540px]">
          <div className="p-3.5 border-b border-border flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-foreground">
              Cloud Asset Bin
            </h2>
            <button
              type="button"
              onClick={onOpenVault}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer"
            >
              <Upload className="h-3 w-3" />
              <span>Upload</span>
            </button>
          </div>

          <div className="px-3 pt-2.5 pb-2 flex items-center gap-1 border-b border-border">
            {(["all", "video", "image", "audio"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setBinFilter(t)}
                className={`px-2 py-1 rounded text-[11px] font-medium capitalize transition-colors cursor-pointer ${
                  binFilter === t
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground hover:bg-accent"
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
            {filteredBinAssets.map((asset) => (
              <div
                key={asset.id}
                className="group flex items-center gap-2.5 rounded-lg border border-border bg-background/60 p-2 hover:border-primary/40 transition-colors"
              >
                <div className="h-10 w-16 rounded overflow-hidden bg-muted shrink-0 flex items-center justify-center">
                  {asset.type === "image" && asset.thumbnailUrl ? (
                    <img
                      src={mediaUrl(asset.thumbnailUrl)}
                      alt={asset.name}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="font-mono text-[10px] uppercase text-muted-foreground">
                      {asset.type}
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-foreground truncate">
                    {asset.name}
                  </p>
                  <p className="font-mono text-[10px] text-muted-foreground tabular-nums mt-0.5">
                    {asset.resolution} · {formatBytes(asset.sizeBytes)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleInsertAsset(asset)}
                  title="Append clip to timeline"
                  className="p-1.5 rounded-md bg-secondary text-secondary-foreground hover:bg-primary hover:text-primary-foreground transition-colors shrink-0 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="p-3 border-t border-border">
            <button
              type="button"
              onClick={handleAddTitleClip}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium text-foreground hover:bg-accent transition-colors cursor-pointer"
            >
              <Type className="h-3.5 w-3.5" />
              <span>Insert Title Overlay</span>
            </button>
          </div>
        </aside>

        {/* Center: Program Monitor, Presets & Transport */}
        <section className="lg:col-span-6 rounded-xl border border-border bg-card flex flex-col justify-between overflow-hidden">
          <div className="px-4 py-2.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 text-xs">
              <span className="font-semibold text-foreground">Program Monitor</span>
              <span className="text-muted-foreground">·</span>
              <select
                value={roomState.settings.masterLut}
                onChange={(e) =>
                  onUpdateSettings({
                    masterLut: e.target.value as ProjectSettings["masterLut"],
                  })
                }
                aria-label="Master color LUT"
                className="rounded border border-border bg-background px-2 py-0.5 text-xs text-foreground focus:outline-none"
              >
                <option value="Rec.709 Neutral">Rec.709 Neutral</option>
                <option value="Obsidian Teal">Obsidian Teal</option>
                <option value="Kodak 2383 Print">Kodak 2383 Print</option>
                <option value="Bleach Bypass">Bleach Bypass</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <div
                className="inline-flex rounded-md border border-border bg-background p-0.5 text-[11px]"
                title="Compare Before (Original) vs After (Edited) smoothly (Shortcut: B)"
              >
                <button
                  type="button"
                  onClick={() => setPreviewMode("before")}
                  className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition-colors cursor-pointer ${
                    previewMode === "before"
                      ? "bg-muted text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Eye className="h-3 w-3" />
                  <span>Before</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode("after")}
                  className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition-colors cursor-pointer ${
                    previewMode === "after"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Sparkles className="h-3 w-3" />
                  <span>After (Edited)</span>
                </button>
              </div>
              <div className="font-mono text-sm font-semibold tabular-nums text-primary">
                {formatTimecode(playheadSec, roomState.settings.fps)}
              </div>
            </div>
          </div>

          <div className="relative bg-black flex items-center justify-center p-3 flex-1 min-h-[260px]">
            <canvas
              ref={canvasRef}
              width={1280}
              height={720}
              className="w-full aspect-video rounded border border-zinc-800 bg-black object-contain"
            />
            {isBuffering && (
              <div className="pointer-events-none absolute top-5 left-5 inline-flex items-center gap-1.5 rounded-md bg-black/75 border border-white/15 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-xs">
                <Loader2 className="h-3 w-3 animate-spin text-primary" />
                <span>Buffering frame...</span>
              </div>
            )}
            {previewMode === "before" && (
              <div className="pointer-events-none absolute top-5 right-5 rounded-md bg-black/75 border border-white/15 px-2 py-0.5 text-[10px] font-mono uppercase tracking-wider text-zinc-200">
                Original Footage
              </div>
            )}
          </div>

          {/* 5 Pro Video Editing Presets Strip */}
          <div className="px-3.5 py-2 border-t border-border bg-muted/25 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                <Sparkles className="h-3 w-3 text-primary" />
                <span>Video Presets</span>
                {activePictureClip && (
                  <span className="font-normal text-muted-foreground truncate max-w-[160px]">
                    · {activePictureClip.label}
                  </span>
                )}
              </span>
              {activePictureClip?.colorGrade.presetName && (
                <button
                  type="button"
                  onClick={handleResetGrade}
                  className="inline-flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <RotateCcw className="h-2.5 w-2.5" />
                  <span>Reset</span>
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
              {VIDEO_EDIT_PRESETS.map((preset) => {
                const isActive =
                  activePictureClip?.colorGrade.presetName === preset.name;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={!activePictureClip}
                    onClick={() => handleApplyPreset(preset)}
                    title={preset.description}
                    className={`rounded-md border px-2 py-1.5 text-left transition-all cursor-pointer disabled:opacity-40 ${
                      isActive
                        ? `bg-gradient-to-br ${preset.accent} text-foreground ring-1 ring-primary`
                        : "border-border bg-background hover:border-primary/40 hover:bg-accent/50 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <p className="text-[11px] font-semibold leading-tight truncate">
                      {preset.shortLabel}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Transport Bar */}
          <div className="px-4 py-3 border-t border-border flex flex-wrap items-center justify-between gap-3 bg-card">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  seekTo(0);
                }}
                title="Jump to start"
                className="p-2 rounded-lg border border-border hover:bg-accent text-foreground cursor-pointer"
              >
                <SkipBack className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  seekTo(playheadSec - 1 / roomState.settings.fps);
                }}
                title="Step back 1 frame"
                className="p-2 rounded-lg border border-border hover:bg-accent text-foreground cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = !isPlaying;
                  if (next) {
                    if (audioCtxRef.current?.state === "suspended") {
                      audioCtxRef.current.resume().catch(() => {});
                    }
                    syncMediaAtTime(playheadRef.current, true, playbackRateRef.current);
                  }
                  setIsPlaying(next);
                  onBroadcastPresence(playheadRef.current, next, selectedClip?.trackId);
                }}
                className="px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
              >
                {isPlaying ? (
                  <>
                    <Pause className="h-3.5 w-3.5" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" />
                    <span>Play</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  seekTo(playheadSec + 1 / roomState.settings.fps);
                }}
                title="Step forward 1 frame"
                className="p-2 rounded-lg border border-border hover:bg-accent text-foreground cursor-pointer"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setPlaybackRate((r) => (r === 1 ? 2 : 1))}
                className="px-2.5 py-2 rounded-lg border border-border text-xs font-mono tabular-nums text-foreground hover:bg-accent cursor-pointer"
                title="Toggle shuttle speed"
              >
                {playbackRate}x
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSplitAtPlayhead}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent cursor-pointer"
              >
                <Scissors className="h-3.5 w-3.5" />
                <span>Split</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setRightTab("review");
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent cursor-pointer"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>Add Note</span>
              </button>
            </div>
          </div>
        </section>

        {/* Right: Inspector & Timecode Review */}
        <aside className="lg:col-span-3 rounded-xl border border-border bg-card flex flex-col max-h-[540px]">
          <div className="p-2 border-b border-border grid grid-cols-2 gap-1">
            <button
              type="button"
              onClick={() => setRightTab("inspector")}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                rightTab === "inspector"
                  ? "bg-background text-foreground shadow-xs border border-border"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Sliders className="h-3.5 w-3.5" />
              <span>Inspector</span>
            </button>
            <button
              type="button"
              onClick={() => setRightTab("review")}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                rightTab === "review"
                  ? "bg-background text-foreground shadow-xs border border-border"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              <span>Review ({roomState.comments.length})</span>
            </button>
          </div>

          {rightTab === "inspector" ? (
            selectedClip ? (
              <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <input
                    type="text"
                    value={selectedClip.label}
                    onChange={(e) =>
                      onUpdateClip(selectedClip.id, {
                        label: e.target.value,
                        updatedBy: localUser.name,
                      })
                    }
                    className="font-semibold text-sm bg-transparent border-b border-border focus:border-primary focus:outline-none w-full py-0.5 text-foreground"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteClip(selectedClip.id);
                      setSelectedClipId(null);
                    }}
                    title="Delete clip"
                    className="p-1.5 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {selectedClip.type === "title" && (
                  <div className="space-y-1.5">
                    <label className="text-muted-foreground">Title Text</label>
                    <input
                      type="text"
                      value={selectedClip.overlayText ?? ""}
                      onChange={(e) =>
                        onUpdateClip(selectedClip.id, {
                          overlayText: e.target.value,
                          updatedBy: localUser.name,
                        })
                      }
                      className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-muted-foreground">Start (s)</label>
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      value={selectedClip.startSec}
                      onChange={(e) =>
                        onUpdateClip(selectedClip.id, {
                          startSec: Math.max(0, Number(e.target.value)),
                          updatedBy: localUser.name,
                        })
                      }
                      className="w-full rounded-md border border-border bg-background px-2 py-1 font-mono tabular-nums text-foreground"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-muted-foreground">Duration (s)</label>
                    <input
                      type="number"
                      min={0.5}
                      step={0.1}
                      value={selectedClip.durationSec}
                      onChange={(e) =>
                        onUpdateClip(selectedClip.id, {
                          durationSec: Math.max(0.5, Number(e.target.value)),
                          updatedBy: localUser.name,
                        })
                      }
                      className="w-full rounded-md border border-border bg-background px-2 py-1 font-mono tabular-nums text-foreground"
                    />
                  </div>
                </div>

                <div className="space-y-2.5 pt-2 border-t border-border">
                  <p className="font-semibold text-foreground">Transform & Fades</p>
                  <label className="block space-y-1">
                    <div className="flex justify-between text-muted-foreground font-mono tabular-nums">
                      <span>Scale</span>
                      <span>{selectedClip.scale}%</span>
                    </div>
                    <input
                      type="range"
                      min={50}
                      max={160}
                      value={selectedClip.scale}
                      onChange={(e) =>
                        onUpdateClip(selectedClip.id, {
                          scale: Number(e.target.value),
                          updatedBy: localUser.name,
                        })
                      }
                      className="w-full accent-primary"
                    />
                  </label>
                  <label className="block space-y-1">
                    <div className="flex justify-between text-muted-foreground font-mono tabular-nums">
                      <span>Opacity</span>
                      <span>{selectedClip.opacity}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={selectedClip.opacity}
                      onChange={(e) =>
                        onUpdateClip(selectedClip.id, {
                          opacity: Number(e.target.value),
                          updatedBy: localUser.name,
                        })
                      }
                      className="w-full accent-primary"
                    />
                  </label>
                </div>

                {selectedClip.type !== "title" && selectedClip.type !== "audio" && (
                  <div className="space-y-3 pt-2 border-t border-border">
                    <div className="flex items-center justify-between">
                      <p className="font-semibold text-foreground">Editing Presets</p>
                      <button
                        type="button"
                        onClick={handleResetGrade}
                        className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>Reset</span>
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {VIDEO_EDIT_PRESETS.map((preset) => {
                        const isActive =
                          selectedClip.colorGrade.presetName === preset.name;
                        return (
                          <div
                            key={preset.id}
                            className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 transition-colors ${
                              isActive
                                ? `bg-gradient-to-r ${preset.accent} ring-1 ring-primary`
                                : "border-border bg-background/70 hover:border-primary/40"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleApplyPreset(preset)}
                              className="min-w-0 flex-1 text-left cursor-pointer"
                            >
                              <p className="text-xs font-semibold text-foreground truncate">
                                {preset.name}
                              </p>
                              <p className="text-[10px] text-muted-foreground truncate">
                                {preset.description}
                              </p>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApplyPresetToAll(preset)}
                              title="Apply preset to all timeline clips"
                              className="shrink-0 rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:text-foreground hover:border-primary/50 cursor-pointer"
                            >
                              All
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    <div className="space-y-2.5 pt-2 border-t border-border">
                      <p className="font-semibold text-foreground">Color & FX Grade</p>
                      {(
                        [
                          { key: "exposure", label: "Exposure", min: -40, max: 40, fallback: 0 },
                          { key: "contrast", label: "Contrast", min: 60, max: 150, fallback: 100 },
                          { key: "saturation", label: "Saturation", min: 0, max: 180, fallback: 100 },
                          { key: "temperature", label: "Temperature", min: -40, max: 40, fallback: 0 },
                          { key: "vignette", label: "Vignette", min: 0, max: 100, fallback: 0 },
                          { key: "glow", label: "Pro Editor Glow", min: 0, max: 100, fallback: 0 },
                          { key: "clarity", label: "Quality Clarity", min: 0, max: 100, fallback: 0 },
                        ] as const
                      ).map((ctrl) => {
                        const value = selectedClip.colorGrade[ctrl.key] ?? ctrl.fallback;
                        return (
                          <label key={ctrl.key} className="block space-y-1">
                            <div className="flex justify-between text-muted-foreground font-mono tabular-nums">
                              <span>{ctrl.label}</span>
                              <span>{value}</span>
                            </div>
                            <input
                              type="range"
                              min={ctrl.min}
                              max={ctrl.max}
                              value={value}
                              onChange={(e) =>
                                onUpdateClip(selectedClip.id, {
                                  colorGrade: {
                                    ...selectedClip.colorGrade,
                                    [ctrl.key]: Number(e.target.value),
                                    presetName: undefined,
                                  },
                                  updatedBy: localUser.name,
                                })
                              }
                              className="w-full accent-primary"
                            />
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                <p className="text-[11px] text-muted-foreground pt-2 border-t border-border">
                  Last edited by {selectedClip.updatedBy}
                </p>
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center p-6 text-center text-xs text-muted-foreground">
                Select any clip on the timeline to adjust timing, scale, and color grading.
              </div>
            )
          ) : (
            <div className="flex-1 flex flex-col overflow-hidden">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!commentDraft.trim()) return;
                  onAddComment(Number(playheadSec.toFixed(2)), commentDraft.trim());
                  setCommentDraft("");
                }}
                className="p-3 border-b border-border space-y-2"
              >
                <div className="flex items-center justify-between text-[11px] text-muted-foreground font-mono tabular-nums">
                  <span>Pin note at</span>
                  <span className="text-primary font-semibold">
                    {formatTimecode(playheadSec, roomState.settings.fps)}
                  </span>
                </div>
                <textarea
                  rows={2}
                  value={commentDraft}
                  onChange={(e) => setCommentDraft(e.target.value)}
                  placeholder="Write frame-accurate review note..."
                  className="w-full rounded-lg border border-border bg-background p-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary resize-none"
                />
                <button
                  type="submit"
                  className="w-full rounded-md bg-primary py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 cursor-pointer"
                >
                  Post Timecode Note
                </button>
              </form>

              <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                {roomState.comments.length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-6">
                    No review notes yet in this room.
                  </p>
                ) : (
                  roomState.comments.map((c) => (
                    <div
                      key={c.id}
                      onClick={() => seekTo(c.timecodeSec)}
                      className={`rounded-lg border p-3 space-y-1.5 cursor-pointer transition-colors ${
                        c.resolved
                          ? "border-border bg-background/40 opacity-70"
                          : "border-border bg-background hover:border-primary/40"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: c.authorColor }}
                          />
                          <span className="text-xs font-semibold truncate text-foreground">
                            {c.authorName}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-primary tabular-nums shrink-0">
                          {formatTimecode(c.timecodeSec, roomState.settings.fps)}
                        </span>
                      </div>

                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {c.text}
                      </p>

                      <div className="flex items-center justify-between pt-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleComment(c.id);
                          }}
                          className="text-[11px] font-medium text-foreground hover:text-primary cursor-pointer"
                        >
                          {c.resolved ? "Reopen" : "Mark Resolved"}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteComment(c.id);
                          }}
                          className="text-[11px] text-muted-foreground hover:text-destructive cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* Bottom: Multi-Track Collaborative Timeline */}
      <section className="rounded-xl border border-border bg-card overflow-hidden">
        <div className="px-4 py-2.5 border-b border-border flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-xs">
            <span className="font-semibold text-foreground">Timeline</span>
            <span className="text-muted-foreground font-mono tabular-nums">
              {roomState.clips.length} Clips · {formatShortTime(maxClipEnd)} Total
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPixelsPerSec((z) => Math.max(14, z - 6))}
              aria-label="Zoom out timeline"
              className="p-1.5 rounded border border-border hover:bg-accent text-foreground cursor-pointer"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <input
              type="range"
              min={14}
              max={64}
              value={pixelsPerSec}
              onChange={(e) => setPixelsPerSec(Number(e.target.value))}
              aria-label="Timeline zoom"
              className="w-24 accent-primary"
            />
            <button
              type="button"
              onClick={() => setPixelsPerSec((z) => Math.min(64, z + 6))}
              aria-label="Zoom in timeline"
              className="p-1.5 rounded border border-border hover:bg-accent text-foreground cursor-pointer"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex">
          {/* Track Headers Column */}
          <div className="w-40 sm:w-44 shrink-0 border-r border-border bg-background/60">
            <div className="h-8 border-b border-border px-3 flex items-center text-[11px] font-mono text-muted-foreground">
              TIMECODE
            </div>
            {roomState.tracks.map((track) => (
              <div
                key={track.id}
                className="h-14 border-b border-border last:border-b-0 px-3 flex items-center justify-between gap-2"
              >
                <span className="text-xs font-medium text-foreground truncate">
                  {track.name}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateTrack(track.id, { muted: !track.muted })
                    }
                    title={track.muted ? "Unmute track" : "Mute track"}
                    className={`p-1 rounded transition-colors cursor-pointer ${
                      track.muted
                        ? "bg-destructive/15 text-destructive"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {track.muted ? (
                      <VolumeX className="h-3.5 w-3.5" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateTrack(track.id, { locked: !track.locked })
                    }
                    title={track.locked ? "Unlock track" : "Lock track"}
                    className={`p-1 rounded transition-colors cursor-pointer ${
                      track.locked
                        ? "bg-amber-500/15 text-amber-500"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {track.locked ? (
                      <Lock className="h-3.5 w-3.5" />
                    ) : (
                      <Unlock className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Scrollable Tracks & Playhead Canvas */}
          <div
            ref={timelineScrollRef}
            className="liquid-scrollbar flex-1 overflow-x-auto relative select-none"
          >
            <div style={{ width: `${timelineWidthPx}px` }} className="relative">
              {/* Scrubbing Ruler */}
              <div
                onPointerDown={handleRulerScrub}
                className="h-8 border-b border-border bg-muted/40 relative cursor-ew-resize"
              >
                {Array.from({ length: Math.ceil(maxClipEnd) + 2 }).map((_, sec) => {
                  const showLabel = sec % 2 === 0;
                  return (
                    <div
                      key={sec}
                      style={{ left: `${sec * pixelsPerSec}px` }}
                      className="absolute top-0 bottom-0 border-l border-border/70 pointer-events-none"
                    >
                      {showLabel && (
                        <span className="ml-1 text-[10px] font-mono tabular-nums text-muted-foreground">
                          {sec}s
                        </span>
                      )}
                    </div>
                  );
                })}

                {/* Review Comment Pins */}
                {roomState.comments.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      seekTo(c.timecodeSec);
                      setRightTab("review");
                    }}
                    title={`${c.authorName}: ${c.text}`}
                    style={{
                      left: `${c.timecodeSec * pixelsPerSec}px`,
                      backgroundColor: c.authorColor,
                    }}
                    className="absolute bottom-1 -translate-x-1/2 h-2.5 w-2.5 rounded-full ring-2 ring-background cursor-pointer z-20"
                  />
                ))}
              </div>

              {/* Tracks */}
              {roomState.tracks.map((track) => {
                const trackClips = roomState.clips.filter(
                  (c) => c.trackId === track.id
                );
                return (
                  <div
                    key={track.id}
                    className={`h-14 border-b border-border last:border-b-0 relative ${
                      track.muted ? "opacity-50" : ""
                    }`}
                  >
                    {trackClips.map((clip) => {
                      const isSelected = selectedClipId === clip.id;
                      const left = clip.startSec * pixelsPerSec;
                      const width = Math.max(24, clip.durationSec * pixelsPerSec);
                      const bgClass =
                        clip.type === "title"
                          ? "bg-amber-500/20 border-amber-500/50"
                          : clip.type === "audio"
                            ? "bg-emerald-500/20 border-emerald-500/50"
                            : "bg-primary/20 border-primary/50";

                      return (
                        <div
                          key={clip.id}
                          onPointerDown={(e) => startClipDrag(e, clip, "move")}
                          style={{ left: `${left}px`, width: `${width}px` }}
                          className={`absolute top-1.5 bottom-1.5 rounded-md border px-2 flex items-center justify-between overflow-hidden cursor-grab active:cursor-grabbing ${bgClass} ${
                            isSelected ? "ring-2 ring-foreground" : ""
                          }`}
                        >
                          <div className="min-w-0 pr-2">
                            <p className="text-[11px] font-medium text-foreground truncate">
                              {clip.label}
                            </p>
                            <p className="font-mono text-[10px] text-muted-foreground tabular-nums truncate">
                              {clip.durationSec.toFixed(1)}s
                              {clip.colorGrade.presetName
                                ? ` · ${clip.colorGrade.presetName}`
                                : ""}
                            </p>
                          </div>

                          {/* Trim Handle */}
                          <div
                            onPointerDown={(e) =>
                              startClipDrag(e, clip, "resize-right")
                            }
                            title="Drag to trim duration"
                            className="w-2 h-full cursor-ew-resize bg-foreground/20 hover:bg-foreground/50 shrink-0 -mr-2"
                          />
                        </div>
                      );
                    })}
                  </div>
                );
              })}

              {/* Remote Collaborator Playhead Needles */}
              {remoteCollaborators.map((collab) => (
                <div
                  key={collab.id}
                  style={{ left: `${collab.playheadSec * pixelsPerSec}px` }}
                  className="absolute top-0 bottom-0 w-px pointer-events-none z-20"
                >
                  <div
                    className="h-full w-px"
                    style={{ backgroundColor: collab.color }}
                  />
                  <div
                    className="absolute top-0 -translate-x-1/2 px-1.5 py-0.5 rounded text-[10px] font-medium text-white whitespace-nowrap shadow"
                    style={{ backgroundColor: collab.color }}
                  >
                    {collab.name}
                  </div>
                </div>
              ))}

              {/* Local Playhead Needle */}
              <div
                style={{ left: `${playheadSec * pixelsPerSec}px` }}
                className="absolute top-0 bottom-0 w-0.5 bg-primary pointer-events-none z-30"
              >
                <div className="h-3 w-3 -ml-[5px] bg-primary rotate-45 -mt-1" />
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
