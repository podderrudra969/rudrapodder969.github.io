import React, { useEffect, useRef, useState } from "react";
import type { AssetType, StudioAsset } from "../types/studio";
import { apiUrl, mediaUrl, staticUrl } from "../lib/api";
import { formatBytes, formatShortTime } from "../lib/timecode";
import {
  captureVideoThumbnailWithMediaRecorder,
  type VideoThumbnailResult,
} from "../lib/videoThumbnail";
import { LiquidGlassSurface } from "@/components/ui/liquid-glass-surface";
import {
  Upload,
  Search,
  Film,
  Image as ImageIcon,
  Music,
  Plus,
  Trash2,
  Download,
  X,
  HardDrive,
  Play,
  Camera,
  Loader2,
} from "lucide-react";

interface CloudVaultViewProps {
  assets: StudioAsset[];
  uploaderName: string;
  onAssetUploaded: (asset: StudioAsset) => void;
  onAssetDeleted: (assetId: string) => void;
  onInsertToTimeline: (asset: StudioAsset) => void;
}

export const CloudVaultView: React.FC<CloudVaultViewProps> = ({
  assets,
  uploaderName,
  onAssetUploaded,
  onAssetDeleted,
  onInsertToTimeline,
}) => {
  const [filter, setFilter] = useState<"all" | AssetType>("all");
  const [query, setQuery] = useState("");
  const [selectedAsset, setSelectedAsset] = useState<StudioAsset | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [videoThumbnails, setVideoThumbnails] = useState<Record<string, VideoThumbnailResult>>({});
  const [capturingIds, setCapturingIds] = useState<Record<string, boolean>>({});
  const [captureError, setCaptureError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const inspectorVideoRef = useRef<HTMLVideoElement | null>(null);
  const attemptedThumbIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    const pendingVideos = assets.filter(
      (asset) =>
        asset.type === "video" &&
        !asset.thumbnailUrl &&
        !attemptedThumbIdsRef.current.has(asset.id)
    );

    if (pendingVideos.length === 0) return;

    const runQueue = async () => {
      for (const asset of pendingVideos) {
        if (cancelled) break;
        attemptedThumbIdsRef.current.add(asset.id);
        setCapturingIds((prev) => ({ ...prev, [asset.id]: true }));
        try {
          const thumb = await captureVideoThumbnailWithMediaRecorder(mediaUrl(asset.url), {
            maxWidth: 320,
          });
          if (!cancelled) {
            setVideoThumbnails((prev) => ({ ...prev, [asset.id]: thumb }));
          }
        } catch {
          // Video element fallback remains rendered in the card if capture cannot run
        } finally {
          if (!cancelled) {
            setCapturingIds((prev) => {
              const next = { ...prev };
              delete next[asset.id];
              return next;
            });
          }
        }
      }
    };

    void runQueue();

    return () => {
      cancelled = true;
    };
  }, [assets]);

  const handleCaptureFrame = async (asset: StudioAsset) => {
    if (asset.type !== "video" || capturingIds[asset.id]) return;
    setCaptureError(null);
    setCapturingIds((prev) => ({ ...prev, [asset.id]: true }));
    try {
      const liveVideo =
        selectedAsset?.id === asset.id &&
        inspectorVideoRef.current &&
        inspectorVideoRef.current.readyState >= 2
          ? inspectorVideoRef.current
          : null;

      const thumb = await captureVideoThumbnailWithMediaRecorder(
        liveVideo ?? mediaUrl(asset.url),
        { maxWidth: 320 }
      );
      attemptedThumbIdsRef.current.add(asset.id);
      setVideoThumbnails((prev) => ({ ...prev, [asset.id]: thumb }));
    } catch {
      setCaptureError("Could not capture frame yet. Wait for video playback data to buffer.");
    } finally {
      setCapturingIds((prev) => {
        const next = { ...prev };
        delete next[asset.id];
        return next;
      });
    }
  };

  const totalBytes = assets.reduce((sum, a) => sum + a.sizeBytes, 0);
  const studioBackdrop = staticUrl(
    "/src/assets/images/hero_color_suite_1795585783818.jpg"
  );

  const filteredAssets = assets.filter((asset) => {
    if (filter !== "all" && asset.type !== filter) return false;
    if (query.trim()) {
      const q = query.toLowerCase();
      return (
        asset.name.toLowerCase().includes(q) ||
        asset.codec.toLowerCase().includes(q) ||
        asset.uploadedBy.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const probeMediaMetadata = async (
    file: File
  ): Promise<{ resolution: string; durationSec: number }> => {
    const objectUrl = URL.createObjectURL(file);
    try {
      if (file.type.startsWith("video/")) {
        return await new Promise((resolve) => {
          const video = document.createElement("video");
          video.preload = "metadata";
          video.onloadedmetadata = () => {
            resolve({
              resolution: `${video.videoWidth || 1920}x${video.videoHeight || 1080}`,
              durationSec: Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 8,
            });
          };
          video.onerror = () => resolve({ resolution: "1920x1080", durationSec: 8 });
          video.src = objectUrl;
        });
      }
      if (file.type.startsWith("image/")) {
        return await new Promise((resolve) => {
          const img = new Image();
          img.onload = () => {
            resolve({
              resolution: `${img.naturalWidth || 3840}x${img.naturalHeight || 2160}`,
              durationSec: 6,
            });
          };
          img.onerror = () => resolve({ resolution: "3840x2160", durationSec: 6 });
          img.src = objectUrl;
        });
      }
      if (file.type.startsWith("audio/")) {
        return await new Promise((resolve) => {
          const audio = document.createElement("audio");
          audio.preload = "metadata";
          audio.onloadedmetadata = () => {
            resolve({
              resolution: "48kHz / 24-bit",
              durationSec: Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 12,
            });
          };
          audio.onerror = () => resolve({ resolution: "48kHz / 24-bit", durationSec: 12 });
          audio.src = objectUrl;
        });
      }
      return { resolution: "3840x2160", durationSec: 8 };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  };

  const handleUploadFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadError(null);
    const file = fileList[0];

    const meta = await probeMediaMetadata(file);
    const formData = new FormData();
    formData.append("file", file);
    formData.append("resolution", meta.resolution);
    formData.append("durationSec", String(meta.durationSec));
    formData.append("fps", "24");
    formData.append("uploadedBy", uploaderName);

    setUploadProgress(0);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", apiUrl("/api/assets"));

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable) {
        setUploadProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };

    xhr.onload = () => {
      setUploadProgress(null);
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const data = JSON.parse(xhr.responseText) as { asset: StudioAsset };
          onAssetUploaded(data.asset);
          setSelectedAsset(data.asset);
          if (file.type.startsWith("video/")) {
            const localVideoUrl = URL.createObjectURL(file);
            attemptedThumbIdsRef.current.add(data.asset.id);
            setCapturingIds((prev) => ({ ...prev, [data.asset.id]: true }));
            captureVideoThumbnailWithMediaRecorder(localVideoUrl, { maxWidth: 320 })
              .then((thumb) => {
                setVideoThumbnails((prev) => ({ ...prev, [data.asset.id]: thumb }));
              })
              .catch(() => {
                // Allow background effect fallback if needed
                attemptedThumbIdsRef.current.delete(data.asset.id);
              })
              .finally(() => {
                URL.revokeObjectURL(localVideoUrl);
                setCapturingIds((prev) => {
                  const next = { ...prev };
                  delete next[data.asset.id];
                  return next;
                });
              });
          }
        } catch {
          setUploadError("Upload succeeded but server response could not be parsed.");
        }
      } else {
        setUploadError("Upload failed. Ensure file is under 512 MB.");
      }
    };

    xhr.onerror = () => {
      setUploadProgress(null);
      setUploadError("Network error during cloud upload.");
    };

    xhr.send(formData);
  };

  const handleDelete = async (asset: StudioAsset) => {
    const res = await fetch(apiUrl(`/api/assets/${encodeURIComponent(asset.id)}`), {
      method: "DELETE",
    });
    if (res.ok) {
      onAssetDeleted(asset.id);
      if (selectedAsset?.id === asset.id) setSelectedAsset(null);
    }
  };

  return (
    <main className="relative isolate overflow-x-clip min-h-[calc(100vh-3.5rem)] bg-[#05070a] text-[#f5f5f7]">
      {/* Diffused cinema studio backdrop for iOS dark liquid glass refraction */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#05070a]"
      >
        <img
          src={studioBackdrop}
          alt=""
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover scale-105 opacity-32 blur-md saturate-[1.35]"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#05070a]/72 via-[#05070a]/55 to-[#05070a]/94" />
      </div>

      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        {/* Header & Metrics Bar */}
        <LiquidGlassSurface as="section" innerClassName="p-6 sm:p-8">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div>
              <p className="text-xs font-medium text-primary mb-1.5">
                RUDRA EDITS · Media Storage
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#f5f5f7]">
                Cloud Asset Vault
              </h1>
              <p className="text-sm text-[#a1a1aa] mt-1.5 max-w-2xl">
                Persistent server storage for high-resolution camera originals, plates, stills, and audio stems. Streamed via HTTP byte-range directly to the shared timeline.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-6 sm:gap-10 shrink-0">
              <div>
                <p className="text-xs text-[#a1a1aa]">Stored Volume</p>
                <p className="font-mono text-lg font-semibold tabular-nums text-[#f5f5f7] mt-0.5">
                  {formatBytes(totalBytes)}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#a1a1aa]">Vault Items</p>
                <p className="font-mono text-lg font-semibold tabular-nums text-[#f5f5f7] mt-0.5">
                  {assets.length}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#a1a1aa]">Delivery Mode</p>
                <p className="font-mono text-lg font-semibold tabular-nums text-[#f5f5f7] mt-0.5">
                  Range 206
                </p>
              </div>
            </div>
          </div>
        </LiquidGlassSurface>

        {/* Drag & Drop Upload Zone */}
        <LiquidGlassSurface
          radiusClass="rounded-[24px]"
          className={isDragging ? "ring-1 ring-primary bg-primary/[0.08]" : ""}
          innerClassName="p-5 sm:p-7"
        >
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              handleUploadFiles(e.dataTransfer.files);
            }}
            className={`rounded-[18px] border border-dashed p-5 sm:p-6 transition-colors ${
              isDragging
                ? "border-primary bg-primary/10"
                : "border-white/[0.12] bg-white/[0.03] hover:border-white/[0.22]"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="video/*,image/*,audio/*"
              className="hidden"
              onChange={(e) => {
                handleUploadFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-white/[0.07] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] shrink-0">
                  <Upload className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-[#f5f5f7]">
                    Upload High-Resolution Project Media
                  </h2>
                  <p className="text-xs text-[#a1a1aa] mt-0.5">
                    Drop MP4, WebM, MOV, WAV, MP3, PNG, or JPEG files here up to 512 MB. Uploaded assets sync live to all room editors.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadProgress !== null}
                className="px-4 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold shadow-[0_4px_14px_-4px_rgba(225,29,72,0.5)] hover:bg-primary/90 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                {uploadProgress !== null ? `Uploading ${uploadProgress}%` : "Select File"}
              </button>
            </div>

            {uploadProgress !== null && (
              <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                <div
                  className="h-full bg-primary transition-all duration-150"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            )}

            {uploadError && (
              <p className="mt-3 text-xs text-red-400 font-medium">{uploadError}</p>
            )}
          </div>
        </LiquidGlassSurface>

        {/* Filter & Search Toolbar */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
          <div className="flex items-center gap-1 p-1 rounded-[16px] w-fit [transform:translate3d(0,0,0)] bg-[rgba(15,16,20,0.62)] backdrop-blur-[32px] backdrop-saturate-[185%] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1),0_10px_28px_-10px_rgba(0,0,0,0.55)]">
            {(
              [
                { id: "all", label: "All Assets" },
                { id: "video", label: "Video" },
                { id: "image", label: "Frames" },
                { id: "audio", label: "Audio" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 rounded-[12px] text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === tab.id
                    ? "bg-white/[0.15] text-white shadow-[inset_0_0.5px_0_rgba(255,255,255,0.12)]"
                    : "text-[#a1a1aa] hover:text-white"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#8e8e93] z-10" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by filename, codec, uploader..."
              className="w-full rounded-[16px] bg-[rgba(15,16,20,0.62)] backdrop-blur-[32px] backdrop-saturate-[185%] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1),0_10px_28px_-10px_rgba(0,0,0,0.55)] pl-10 pr-3.5 py-2.5 text-xs text-[#f5f5f7] placeholder:text-[#8e8e93] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
            />
          </div>
        </div>

        {/* Vault Grid + Preview Split */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className={selectedAsset ? "lg:col-span-8" : "lg:col-span-12"}>
            {filteredAssets.length === 0 ? (
              <LiquidGlassSurface innerClassName="p-12 text-center">
                <HardDrive className="h-8 w-8 text-[#8e8e93] mx-auto mb-3" />
                <p className="text-sm font-medium text-[#f5f5f7]">
                  No matching project assets
                </p>
                <p className="text-xs text-[#a1a1aa] mt-1">
                  Adjust your search filter or upload a new media file above.
                </p>
              </LiquidGlassSurface>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                {filteredAssets.map((asset) => {
                  const isSelected = selectedAsset?.id === asset.id;
                  const generatedThumb = videoThumbnails[asset.id];
                  const isCapturingThumb = Boolean(capturingIds[asset.id]);
                  return (
                    <div
                      key={asset.id}
                      onClick={() => {
                        setCaptureError(null);
                        setSelectedAsset(asset);
                      }}
                      className={`group rounded-[22px] overflow-hidden [transform:translate3d(0,0,0)] bg-[rgba(15,16,20,0.62)] hover:bg-[rgba(20,22,28,0.72)] backdrop-blur-[36px] backdrop-saturate-[185%] transition-[background-color,box-shadow] duration-200 cursor-pointer shadow-[0_20px_48px_-14px_rgba(0,0,0,0.65),inset_0_0.5px_0_rgba(255,255,255,0.1)] ${
                        isSelected ? "ring-1 ring-primary/80" : ""
                      }`}
                    >
                      <div className="relative aspect-video bg-[#08090d] overflow-hidden flex items-center justify-center">
                        {asset.type === "image" && asset.thumbnailUrl ? (
                          <img
                            src={mediaUrl(asset.thumbnailUrl)}
                            alt={asset.name}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                        ) : asset.type === "video" ? (
                          <>
                            {generatedThumb?.imageUrl || asset.thumbnailUrl ? (
                              <img
                                src={generatedThumb?.imageUrl || mediaUrl(asset.thumbnailUrl!)}
                                alt={`${asset.name} thumbnail preview`}
                                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                              />
                            ) : (
                              <video
                                src={`${mediaUrl(asset.url)}#t=0.5`}
                                muted
                                playsInline
                                preload="metadata"
                                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                              />
                            )}
                            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[rgba(14,15,19,0.62)] text-[#f5f5f7] backdrop-blur-[24px] backdrop-saturate-[180%] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.45)] transition-transform duration-200 group-hover:scale-110">
                                {isCapturingThumb ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <Play className="h-4 w-4 fill-current translate-x-[1px]" />
                                )}
                              </span>
                            </div>
                          </>
                        ) : (
                          <div className="flex flex-col items-center gap-2 text-[#a1a1aa]">
                            <Music className="h-8 w-8" />
                            <span className="font-mono text-xs">{asset.codec}</span>
                          </div>
                        )}

                        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent p-3 flex items-center justify-between text-[11px] font-mono text-zinc-200 tabular-nums pointer-events-none">
                          <span>{asset.resolution}</span>
                          <span>{formatShortTime(asset.durationSec)}</span>
                        </div>
                      </div>

                      <div className="p-4 space-y-3">
                        <div>
                          <h3 className="text-sm font-semibold text-[#f5f5f7] truncate">
                            {asset.name}
                          </h3>
                          <p className="text-xs text-[#a1a1aa] mt-1 font-mono tabular-nums">
                            {asset.codec} · {formatBytes(asset.sizeBytes)} · {asset.uploadedBy}
                          </p>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-white/[0.08]">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onInsertToTimeline(asset);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.08] hover:bg-primary px-3 py-1.5 text-xs font-medium text-[#f5f5f7] hover:text-white shadow-[inset_0_0.5px_0_rgba(255,255,255,0.09)] transition-colors cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>Add to Timeline</span>
                          </button>

                          {!asset.isDefault && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDelete(asset);
                              }}
                              aria-label={`Delete ${asset.name}`}
                              className="p-1.5 rounded-lg text-[#8e8e93] hover:text-red-400 hover:bg-red-500/15 transition-colors cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Asset Inspector Drawer */}
          {selectedAsset && (
            <aside className="lg:col-span-4 rounded-[24px] [transform:translate3d(0,0,0)] bg-[rgba(15,16,20,0.68)] backdrop-blur-[40px] backdrop-saturate-[185%] p-5 space-y-5 sticky top-20 shadow-[0_24px_60px_-14px_rgba(0,0,0,0.72),inset_0_0.5px_0_rgba(255,255,255,0.1)]">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-[#a1a1aa] flex items-center gap-1.5">
                    {selectedAsset.type === "video" && <Film className="h-3.5 w-3.5 text-primary" />}
                    {selectedAsset.type === "image" && <ImageIcon className="h-3.5 w-3.5 text-primary" />}
                    {selectedAsset.type === "audio" && <Music className="h-3.5 w-3.5 text-primary" />}
                    <span className="capitalize">{selectedAsset.type} Asset</span>
                  </p>
                  <h3 className="text-sm font-semibold text-[#f5f5f7] mt-1 break-all">
                    {selectedAsset.name}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedAsset(null)}
                  className="p-1.5 rounded-lg text-[#8e8e93] hover:text-white hover:bg-white/[0.1] transition-colors cursor-pointer"
                  aria-label="Close inspector"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="rounded-[16px] overflow-hidden bg-black aspect-video flex items-center justify-center shadow-[inset_0_0.5px_0_rgba(255,255,255,0.08)]">
                {selectedAsset.type === "video" ? (
                  <video
                    ref={inspectorVideoRef}
                    key={selectedAsset.id}
                    src={mediaUrl(selectedAsset.url)}
                    controls
                    autoPlay
                    playsInline
                    className="h-full w-full object-contain"
                  />
                ) : selectedAsset.type === "audio" ? (
                  <div className="p-4 w-full">
                    <audio key={selectedAsset.id} src={mediaUrl(selectedAsset.url)} controls className="w-full" />
                  </div>
                ) : (
                  <img
                    src={mediaUrl(selectedAsset.url)}
                    alt={selectedAsset.name}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-contain"
                  />
                )}
              </div>

              {selectedAsset.type === "video" && (
                <div className="rounded-[16px] bg-white/[0.05] p-3 space-y-2.5 shadow-[inset_0_0.5px_0_rgba(255,255,255,0.08)]">
                  <div className="flex items-center gap-3">
                    <div className="w-24 aspect-video rounded-[10px] overflow-hidden bg-black/80 shrink-0 flex items-center justify-center shadow-[inset_0_0.5px_0_rgba(255,255,255,0.08)]">
                      {videoThumbnails[selectedAsset.id]?.imageUrl ? (
                        <img
                          src={videoThumbnails[selectedAsset.id].imageUrl}
                          alt={`${selectedAsset.name} captured frame`}
                          className="h-full w-full object-cover"
                        />
                      ) : capturingIds[selectedAsset.id] ? (
                        <Loader2 className="h-4 w-4 animate-spin text-[#a1a1aa]" />
                      ) : (
                        <Camera className="h-4 w-4 text-[#8e8e93]" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-[#f5f5f7]">
                        Frame Thumbnail
                      </p>
                      <p className="text-[11px] font-mono text-[#a1a1aa] tabular-nums mt-0.5 truncate">
                        {capturingIds[selectedAsset.id]
                          ? "Capturing frame..."
                          : videoThumbnails[selectedAsset.id]
                            ? `@ ${formatShortTime(videoThumbnails[selectedAsset.id].capturedAtSec)} · ${videoThumbnails[selectedAsset.id].width}×${videoThumbnails[selectedAsset.id].height}`
                            : "No thumbnail captured yet"}
                      </p>

                      <div className="flex items-center gap-2 mt-2">
                        <button
                          type="button"
                          onClick={() => handleCaptureFrame(selectedAsset)}
                          disabled={Boolean(capturingIds[selectedAsset.id])}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.1] hover:bg-white/[0.16] px-2.5 py-1 text-[11px] font-medium text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <Camera className="h-3 w-3 text-primary" />
                          <span>Capture Frame</span>
                        </button>

                        {videoThumbnails[selectedAsset.id]?.imageUrl && (
                          <a
                            href={videoThumbnails[selectedAsset.id].imageUrl}
                            download={`${selectedAsset.name.replace(/\.[^.]+$/, "")}-thumbnail.jpg`}
                            className="inline-flex items-center justify-center rounded-lg bg-white/[0.07] hover:bg-white/[0.14] p-1.5 text-[#a1a1aa] hover:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.08)] transition-colors"
                            aria-label="Download captured thumbnail"
                            title="Download thumbnail image"
                          >
                            <Download className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>

                  {captureError && (
                    <p className="text-[11px] text-red-400">{captureError}</p>
                  )}
                </div>
              )}

              <dl className="divide-y divide-white/[0.08] text-xs">
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-[#a1a1aa]">Resolution</dt>
                  <dd className="font-mono tabular-nums text-[#f5f5f7]">{selectedAsset.resolution}</dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-[#a1a1aa]">Codec</dt>
                  <dd className="font-mono text-[#f5f5f7]">{selectedAsset.codec}</dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-[#a1a1aa]">Color Space</dt>
                  <dd className="font-mono text-[#f5f5f7]">{selectedAsset.colorSpace}</dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-[#a1a1aa]">Frame Rate</dt>
                  <dd className="font-mono tabular-nums text-[#f5f5f7]">{selectedAsset.fps} fps</dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-[#a1a1aa]">File Size</dt>
                  <dd className="font-mono tabular-nums text-[#f5f5f7]">{formatBytes(selectedAsset.sizeBytes)}</dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-[#a1a1aa]">Uploaded By</dt>
                  <dd className="text-[#f5f5f7]">{selectedAsset.uploadedBy}</dd>
                </div>
              </dl>

              <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => onInsertToTimeline(selectedAsset)}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground shadow-[0_4px_14px_-4px_rgba(225,29,72,0.5)] hover:bg-primary/90 transition-colors cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Send to Timeline</span>
                </button>
                <a
                  href={mediaUrl(selectedAsset.url)}
                  download={selectedAsset.name}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] px-4 py-2.5 text-xs font-medium text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download</span>
                </a>
              </div>
            </aside>
          )}
        </div>
      </div>
    </main>
  );
};
