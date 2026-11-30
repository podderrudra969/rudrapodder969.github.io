import React, { useEffect, useRef, useState, useCallback, useMemo } from "react";
import type {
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
} from "lucide-react";
import { LiquidGlassThemeSlider } from "@/components/ui/liquid-glass-theme-slider";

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

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const timelineScrollRef = useRef<HTMLDivElement>(null);
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const videoCacheRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const audioCacheRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const playheadRef = useRef(playheadSec);
  playheadRef.current = playheadSec;

  const lastBroadcastRef = useRef(0);

  useEffect(() => {
    setRoomInput(roomState.roomId);
  }, [roomState.roomId]);

  // Keep selected clip valid
  const selectedClip = useMemo(
    () => roomState.clips.find((c) => c.id === selectedClipId) ?? null,
    [roomState.clips, selectedClipId]
  );

  // Total timeline end
  const maxClipEnd = useMemo(() => {
    const ends = roomState.clips.map((c) => c.startSec + c.durationSec);
    return Math.max(roomState.settings.durationSec, ...ends, 24);
  }, [roomState.clips, roomState.settings.durationSec]);

  // Preload media elements for assets referenced by timeline clips
  useEffect(() => {
    for (const asset of roomState.assets) {
      const resolvedUrl = mediaUrl(asset.url);
      if (asset.type === "image" && !imageCacheRef.current.has(asset.id)) {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.src = resolvedUrl;
        imageCacheRef.current.set(asset.id, img);
      } else if (asset.type === "video" && !videoCacheRef.current.has(asset.id)) {
        const vid = document.createElement("video");
        vid.crossOrigin = "anonymous";
        vid.preload = "auto";
        vid.playsInline = true;
        vid.onloadedmetadata = () => {
          if (vid.currentTime === 0) {
            vid.currentTime = 0.05;
          }
        };
        vid.src = resolvedUrl;
        videoCacheRef.current.set(asset.id, vid);
      } else if (asset.type === "audio" && !audioCacheRef.current.has(asset.id)) {
        const aud = document.createElement("audio");
        aud.crossOrigin = "anonymous";
        aud.preload = "auto";
        aud.src = resolvedUrl;
        audioCacheRef.current.set(asset.id, aud);
      }
    }
  }, [roomState.assets]);

  // Throttled presence broadcast
  const emitPresence = useCallback(
    (timeSec: number, playing: boolean, trackId?: string) => {
      const now = performance.now();
      if (now - lastBroadcastRef.current > 90) {
        lastBroadcastRef.current = now;
        onBroadcastPresence(Number(timeSec.toFixed(2)), playing, trackId);
      }
    },
    [onBroadcastPresence]
  );

  // Playback animation loop
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = ((now - lastTs) / 1000) * playbackRate;
      lastTs = now;
      setPlayheadSec((prev) => {
        const next = prev + dt;
        const loopEnd = Math.max(
          ...roomState.clips.map((c) => c.startSec + c.durationSec),
          8
        );
        const wrapped = next >= loopEnd ? 0 : next;
        emitPresence(wrapped, true, selectedClip?.trackId);
        return wrapped;
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, playbackRate, roomState.clips, emitPresence, selectedClip?.trackId]);

  // Sync HTML5 video/audio elements during playback & scrubbing
  useEffect(() => {
    const audioTrackMuted = roomState.tracks.find((t) => t.kind === "audio")?.muted ?? false;

    for (const clip of roomState.clips) {
      const track = roomState.tracks.find((t) => t.id === clip.trackId);
      const isInWindow =
        playheadSec >= clip.startSec &&
        playheadSec < clip.startSec + clip.durationSec &&
        !track?.muted;

      if (clip.type === "video") {
        const vid = videoCacheRef.current.get(clip.assetId);
        if (vid) {
          vid.muted = Boolean(track?.muted);
          const targetTime = Math.max(0, playheadSec - clip.startSec + clip.trimOffsetSec);
          if (isInWindow) {
            if (Math.abs(vid.currentTime - targetTime) > 0.25) {
              vid.currentTime = targetTime;
            }
            if (isPlaying && vid.paused) {
              vid.play().catch(() => {});
            } else if (!isPlaying && !vid.paused) {
              vid.pause();
            }
          } else if (!vid.paused) {
            vid.pause();
          }
        }
      }

      if (clip.type === "audio") {
        const aud = audioCacheRef.current.get(clip.assetId);
        if (aud) {
          aud.muted = audioTrackMuted;
          const targetTime = Math.max(0, playheadSec - clip.startSec + clip.trimOffsetSec);
          if (isInWindow && isPlaying) {
            if (Math.abs(aud.currentTime - targetTime) > 0.25) {
              aud.currentTime = targetTime;
            }
            if (aud.paused) aud.play().catch(() => {});
          } else if (!aud.paused) {
            aud.pause();
          }
        }
      }
    }
  }, [playheadSec, isPlaying, roomState.clips, roomState.tracks]);

  // Render composite frame to Program Monitor Canvas
  const renderFrame = useCallback(
    (timeSec: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const W = canvas.width;
      const H = canvas.height;

      ctx.save();
      ctx.fillStyle = "#050507";
      ctx.fillRect(0, 0, W, H);

      // Draw video/image tracks bottom-up: V1 then V2
      const trackOrder = ["track-v1", "track-v2"];
      let drewAnyVisual = false;

      for (const trackId of trackOrder) {
        const track = roomState.tracks.find((t) => t.id === trackId);
        if (!track || track.muted) continue;

        const activeClips = roomState.clips.filter(
          (c) =>
            c.trackId === trackId &&
            timeSec >= c.startSec &&
            timeSec <= c.startSec + c.durationSec
        );

        for (const clip of activeClips) {
          const localTime = timeSec - clip.startSec;
          let alpha = clip.opacity / 100;
          if (clip.fadeInSec > 0 && localTime < clip.fadeInSec) {
            alpha *= Math.max(0, localTime / clip.fadeInSec);
          }
          if (
            clip.fadeOutSec > 0 &&
            localTime > clip.durationSec - clip.fadeOutSec
          ) {
            alpha *= Math.max(
              0,
              (clip.durationSec - localTime) / clip.fadeOutSec
            );
          }

          const g = clip.colorGrade;
          const brightness = 100 + g.exposure * 1.4;
          const lutFilter =
            roomState.settings.masterLut === "Kodak 2383 Print"
              ? "contrast(108%) saturate(112%)"
              : roomState.settings.masterLut === "Bleach Bypass"
                ? "contrast(122%) saturate(68%)"
                : roomState.settings.masterLut === "Obsidian Teal"
                  ? "contrast(106%) saturate(96%)"
                  : "";

          ctx.save();
          ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
          ctx.filter = `brightness(${brightness}%) contrast(${g.contrast}%) saturate(${g.saturation}%) ${lutFilter}`.trim();

          let sourceEl: HTMLImageElement | HTMLVideoElement | undefined;
          let srcW = 0;
          let srcH = 0;

          if (clip.type === "video") {
            const vid = videoCacheRef.current.get(clip.assetId);
            if (vid && vid.readyState >= 2) {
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

          if (sourceEl && srcW > 0 && srcH > 0) {
            drewAnyVisual = true;
            // Subtle slow motion push on stills for cinematic preview feel
            const kenBurns =
              clip.type === "image"
                ? 1 + (localTime / Math.max(1, clip.durationSec)) * 0.04
                : 1;
            const totalScale = (clip.scale / 100) * kenBurns;

            const coverRatio = Math.max(W / srcW, H / srcH) * totalScale;
            const drawW = srcW * coverRatio;
            const drawH = srcH * coverRatio;
            const dx = (W - drawW) / 2;
            const dy = (H - drawH) / 2;
            ctx.drawImage(sourceEl, dx, dy, drawW, drawH);
          }

          ctx.filter = "none";

          // Temperature tint overlay
          if (g.temperature !== 0) {
            ctx.fillStyle =
              g.temperature > 0
                ? `rgba(255, 165, 80, ${Math.abs(g.temperature) * 0.004})`
                : `rgba(80, 160, 255, ${Math.abs(g.temperature) * 0.004})`;
            ctx.fillRect(0, 0, W, H);
          }

          // Obsidian Teal subtle shadow wash
          if (roomState.settings.masterLut === "Obsidian Teal") {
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

          ctx.restore();
        }
      }

      if (!drewAnyVisual) {
        ctx.fillStyle = "#18181b";
        ctx.font = "500 16px 'JetBrains Mono', monospace";
        ctx.textAlign = "center";
        ctx.fillText("No active picture clip at playhead", W / 2, H / 2);
      }

      // Draw Title Track (T1)
      const titleTrack = roomState.tracks.find((t) => t.id === "track-t1");
      if (titleTrack && !titleTrack.muted) {
        const activeTitles = roomState.clips.filter(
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
          if (
            tClip.fadeOutSec > 0 &&
            localTime > tClip.durationSec - tClip.fadeOutSec
          ) {
            alpha *= Math.max(0, (tClip.durationSec - localTime) / tClip.fadeOutSec);
          }
          ctx.save();
          ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
          ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
          ctx.fillRect(0, H - 110, W, 76);
          ctx.fillStyle = "#ffffff";
          ctx.font = `700 ${Math.round(34 * (tClip.scale / 100))}px 'Plus Jakarta Sans', sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(tClip.overlayText || tClip.label, W / 2, H - 72);
          ctx.restore();
        }
      }

      ctx.restore();
    },
    [roomState.clips, roomState.tracks, roomState.settings.masterLut]
  );

  // Trigger canvas redraw whenever playhead or state changes
  useEffect(() => {
    renderFrame(playheadSec);
  }, [playheadSec, renderFrame]);

  // Also redraw gently while images load asynchronously
  useEffect(() => {
    const timer = setInterval(() => {
      renderFrame(playheadRef.current);
    }, 350);
    return () => clearInterval(timer);
  }, [renderFrame]);

  // Keyboard shortcuts (Space to Play/Pause, ArrowLeft/Right to step frame)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.code === "Space") {
        e.preventDefault();
        setIsPlaying((p) => {
          const next = !p;
          onBroadcastPresence(playheadRef.current, next, selectedClipId ?? undefined);
          return next;
        });
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        setIsPlaying(false);
        const step = 1 / roomState.settings.fps;
        setPlayheadSec((prev) => {
          const next = Math.min(maxClipEnd, prev + step);
          emitPresence(next, false);
          return next;
        });
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        setIsPlaying(false);
        const step = 1 / roomState.settings.fps;
        setPlayheadSec((prev) => {
          const next = Math.max(0, prev - step);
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
  ]);

  const seekTo = useCallback(
    (sec: number) => {
      const clamped = Math.max(0, Math.min(maxClipEnd, sec));
      setPlayheadSec(clamped);
      emitPresence(clamped, isPlaying, selectedClip?.trackId);
    },
    [maxClipEnd, emitPresence, isPlaying, selectedClip?.trackId]
  );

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
      colorGrade: {
        exposure: 0,
        contrast: 100,
        saturation: 100,
        temperature: 0,
        vignette: 0,
      },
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
      colorGrade: {
        exposure: 0,
        contrast: 100,
        saturation: 100,
        temperature: 0,
        vignette: 0,
      },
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
      id: `clip-${crypto.randomUUID().slice(0, 8)}`,
      startSec: Number(playheadSec.toFixed(2)),
      durationSec: remainingDuration,
      trimOffsetSec: Number((target.trimOffsetSec + splitOffset).toFixed(2)),
      updatedBy: localUser.name,
    };
    onAddClip(rightHalf);
    setSelectedClipId(rightHalf.id);
  };

  // Real browser MediaRecorder WebM Export
  const handleExportMaster = async () => {
    const canvas = canvasRef.current;
    if (!canvas || isExporting) return;

    const exportEnd = Math.max(
      ...roomState.clips.map((c) => c.startSec + c.durationSec),
      4
    );

    setIsPlaying(false);
    setIsExporting(true);
    setExportProgress(0);

    try {
      const stream = canvas.captureStream(roomState.settings.fps);
      const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
        ? "video/webm;codecs=vp9"
        : "video/webm";
      const recorder = new MediaRecorder(stream, { mimeType });
      const chunks: BlobPart[] = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      const finished = new Promise<void>((resolve) => {
        recorder.onstop = () => {
          const blob = new Blob(chunks, { type: "video/webm" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `${roomState.settings.title
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")}.webm`;
          a.click();
          URL.revokeObjectURL(url);
          resolve();
        };
      });

      recorder.start();
      const stepSec = 1 / 24;
      for (let t = 0; t <= exportEnd; t += stepSec) {
        setPlayheadSec(t);
        renderFrame(t);
        setExportProgress(Math.min(99, Math.round((t / exportEnd) * 100)));
        await new Promise((r) => setTimeout(r, 28));
      }
      recorder.stop();
      await finished;
      setExportProgress(100);
    } catch {
      // ignore unsupported MediaRecorder environments
    } finally {
      setIsExporting(false);
      setExportProgress(0);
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

          <button
            type="button"
            onClick={handleExportMaster}
            disabled={isExporting}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <Download className="h-3.5 w-3.5" />
            <span>
              {isExporting ? `Rendering ${exportProgress}%` : "Export WebM"}
            </span>
          </button>
        </div>
      </div>

      {/* Main 3-Column Studio Area */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Left: Cloud Asset Bin */}
        <aside className="lg:col-span-3 rounded-xl border border-border bg-card flex flex-col max-h-[480px]">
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

        {/* Center: Program Monitor & Transport */}
        <section className="lg:col-span-6 rounded-xl border border-border bg-card flex flex-col justify-between overflow-hidden">
          <div className="px-4 py-2.5 border-b border-border flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 text-xs">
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
            <div className="font-mono text-sm font-semibold tabular-nums text-primary">
              {formatTimecode(playheadSec, roomState.settings.fps)}
            </div>
          </div>

          <div className="relative bg-black flex items-center justify-center p-3 flex-1 min-h-[280px]">
            <canvas
              ref={canvasRef}
              width={960}
              height={540}
              className="w-full aspect-video rounded border border-zinc-800 bg-black object-contain"
            />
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
                  setIsPlaying(next);
                  onBroadcastPresence(playheadSec, next, selectedClip?.trackId);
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
        <aside className="lg:col-span-3 rounded-xl border border-border bg-card flex flex-col max-h-[480px]">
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
                  <div className="space-y-2.5 pt-2 border-t border-border">
                    <p className="font-semibold text-foreground">Color Grade</p>
                    {(
                      [
                        { key: "exposure", label: "Exposure", min: -40, max: 40 },
                        { key: "contrast", label: "Contrast", min: 60, max: 150 },
                        { key: "saturation", label: "Saturation", min: 0, max: 180 },
                        { key: "temperature", label: "Temperature", min: -40, max: 40 },
                        { key: "vignette", label: "Vignette", min: 0, max: 100 },
                      ] as const
                    ).map((ctrl) => (
                      <label key={ctrl.key} className="block space-y-1">
                        <div className="flex justify-between text-muted-foreground font-mono tabular-nums">
                          <span>{ctrl.label}</span>
                          <span>{selectedClip.colorGrade[ctrl.key]}</span>
                        </div>
                        <input
                          type="range"
                          min={ctrl.min}
                          max={ctrl.max}
                          value={selectedClip.colorGrade[ctrl.key]}
                          onChange={(e) =>
                            onUpdateClip(selectedClip.id, {
                              colorGrade: {
                                ...selectedClip.colorGrade,
                                [ctrl.key]: Number(e.target.value),
                              },
                              updatedBy: localUser.name,
                            })
                          }
                          className="w-full accent-primary"
                        />
                      </label>
                    ))}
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
                            <p className="font-mono text-[10px] text-muted-foreground tabular-nums">
                              {clip.durationSec.toFixed(1)}s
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
