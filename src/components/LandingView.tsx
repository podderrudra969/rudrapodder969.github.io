import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Download, Instagram, Mail, Play } from "lucide-react";
import { mediaUrl, staticUrl } from "../lib/api";
import { copyToClipboard } from "../lib/clipboard";
import type { StudioAsset } from "../types/studio";
import { ReviewsShowcaseSection } from "./ReviewsShowcaseSection";
import { SupportExperience } from "./SupportExperience";
import {
  mountSanctuaryEngine,
  type SanctuaryController,
} from "../lib/sanctuaryEngine";
import { cvs, mulberry32 } from "../lib/sanctuaryTextures";

let hasCompletedSanctuaryBoot = false;

const INSTAGRAM_URL =
  "https://www.instagram.com/rudra_podder_?lqvp=bjRoNTlwb3NoMnE4";
const SUPPORT_EMAIL = "podderrudra969@gmail.com";

const FALLBACK_VAULT_VIDEOS: StudioAsset[] = [
  {
    id: "asset-edit-055135",
    name: "VID_20261022_055135_917.mp4",
    type: "video",
    mimeType: "video/mp4",
    url: "/assets/aistudio/VID_20261022_055135_917_0a248171.mp4",
    sizeBytes: 8_806_839,
    durationSec: 23.36,
    resolution: "1024x1280",
    fps: 30,
    codec: "H.264 / MP4",
    colorSpace: "Rec.709",
    uploadedBy: "Rudra Lead",
    uploadedAt: "2026-11-27T04:54:10.000Z",
    isDefault: true,
  },
  {
    id: "asset-tycee-montagem-blue",
    name: "Tycee - Montagem Shirt Blue (Genshin Girls Compilation 4K).webm",
    type: "video",
    mimeType: "video/webm",
    url: "/assets/aistudio/Tycee_-_Montagem_Shirt_Blue_____Genshin_Girls_Compilation___10_10_Live_Wallpaper_47bd3401.webm",
    sizeBytes: 22_657_336,
    durationSec: 19.87,
    resolution: "3840x2160",
    fps: 30,
    codec: "AV1 / WebM",
    colorSpace: "Rec.709",
    uploadedBy: "Rudra Lead",
    uploadedAt: "2026-11-27T04:49:00.000Z",
    isDefault: true,
  },
  {
    id: "asset-vogueworld-hollywood",
    name: "VogueWorld Hollywood Edit (720p).mp4",
    type: "video",
    mimeType: "video/mp4",
    url: "/assets/aistudio/____thv________gracieabrams____dojacat____VogueWorld-_Hollywood__________________________________4e610bb7.mp4",
    sizeBytes: 11_153_850,
    durationSec: 17.16,
    resolution: "1280x720",
    fps: 30,
    codec: "H.264 / MP4",
    colorSpace: "Rec.709",
    uploadedBy: "Rudra Lead",
    uploadedAt: "2026-11-27T04:54:20.000Z",
    isDefault: true,
  },
  {
    id: "asset-edit-055207",
    name: "VID_20261022_055207_555.mp4",
    type: "video",
    mimeType: "video/mp4",
    url: "/assets/aistudio/VID_20261022_055207_555_8918da77.mp4",
    sizeBytes: 18_292_323,
    durationSec: 17.77,
    resolution: "1080x1080",
    fps: 60,
    codec: "H.264 / MP4",
    colorSpace: "Rec.709",
    uploadedBy: "Rudra Lead",
    uploadedAt: "2026-11-27T04:54:00.000Z",
    isDefault: true,
  },
  {
    id: "asset-navia-montagem-white",
    name: "4K Live Wallpaper - Navia Montagem Shirt White (Anime Dance Loop).webm",
    type: "video",
    mimeType: "video/webm",
    url: "/assets/aistudio/4k_Live_Wallpaper_-_Navia_Montagem_Shirt_White_4K_Live_Wallpaper___Anime_Girls_Dance_Loop_Background__PC_Free_Download_2a8462a1.webm",
    sizeBytes: 12_910_848,
    durationSec: 19.91,
    resolution: "1920x1080",
    fps: 60,
    codec: "AV1 / WebM",
    colorSpace: "Rec.709",
    uploadedBy: "Rudra Lead",
    uploadedAt: "2026-11-27T04:48:00.000Z",
    isDefault: true,
  },
];

const RAIL_LABELS = [
  "00 · Sanctuary",
  "01 · The Suite",
  "02 · Plates",
  "03 · Studio Craft",
  "04 · Dispatch",
  "Colophon",
];

interface LandingViewProps {
  isActive?: boolean;
  skipPreloader?: boolean;
  getRestoreScrollY?: () => number;
  assetCount: number;
  collaboratorCount: number;
  vaultVideos?: StudioAsset[];
  onOpenEditor: () => void;
  onOpenVault: () => void;
  onOpenOrders: () => void;
  onOpenReviews?: () => void;
  onOpenSupport?: () => void;
  onDownloadVideo?: (asset: StudioAsset) => void;
  onScrollProgressChange?: (progress: number) => void;
}

export const LandingView: React.FC<LandingViewProps> = React.memo(({
  isActive = true,
  skipPreloader = false,
  getRestoreScrollY,
  assetCount,
  collaboratorCount,
  vaultVideos,
  onOpenEditor,
  onOpenVault,
  onOpenOrders,
  onOpenReviews,
  onOpenSupport,
  onDownloadVideo,
  onScrollProgressChange,
}) => {
  const skipBootCurtain = skipPreloader || hasCompletedSanctuaryBoot;
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const grainRef = useRef<HTMLDivElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  const preFillRef = useRef<HTMLElement>(null);
  const engineRef = useRef<SanctuaryController | null>(null);
  const scrollProgressCbRef = useRef(onScrollProgressChange);
  scrollProgressCbRef.current = onScrollProgressChange;
  const isActiveRef = useRef<boolean>(isActive);
  isActiveRef.current = isActive;
  const getRestoreScrollYRef = useRef(getRestoreScrollY);
  getRestoreScrollYRef.current = getRestoreScrollY;
  const applyHeroExitRef = useRef<(() => void) | null>(null);
  const startCursorRef = useRef<(() => void) | null>(null);
  const stopCursorRef = useRef<(() => void) | null>(null);
  const ensureHeroRevealedRef = useRef<(() => void) | null>(null);

  const [loadPct, setLoadPct] = useState<number>(skipBootCurtain ? 100 : 0);
  const [ready, setReady] = useState<boolean>(() => skipBootCurtain);
  const [noWebgl, setNoWebgl] = useState<boolean>(false);
  const [activeSec, setActiveSec] = useState<number>(0);
  const [hoverChip, setHoverChip] = useState<number>(-1);
  const [copiedEmail, setCopiedEmail] = useState<boolean>(false);
  const [playingVideoId, setPlayingVideoId] = useState<string | null>(null);
  const plateVideoRefs = useRef<Record<string, HTMLVideoElement | null>>({});

  const handlePlayPlateVideo = (videoId: string) => {
    if (playingVideoId === videoId) return;
    const target = plateVideoRefs.current[videoId];
    if (!target) return;

    for (const [id, el] of Object.entries(plateVideoRefs.current)) {
      if (id !== videoId && el && !el.paused) {
        el.pause();
      }
    }

    if (target.currentTime > 0 && target.currentTime <= 0.65) {
      target.currentTime = 0;
    }
    target.muted = false;
    setPlayingVideoId(videoId);
    target.play().catch(() => {
      target.muted = true;
      target.play().catch(() => {});
    });
  };

  const handleCopyEmail = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    await copyToClipboard(SUPPORT_EMAIL);
    setCopiedEmail(true);
    window.setTimeout(() => setCopiedEmail(false), 2000);
  };

  useEffect(() => {
    const root = rootRef.current;
    const canvas = canvasRef.current;
    if (!root || !canvas) return;

    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    const isCoarse = window.matchMedia("(hover: none)").matches;

    // Generate subtle procedural film grain overlay
    if (grainRef.current) {
      const S = 180;
      const gCvs = cvs(S, S);
      const gCtx = gCvs.getContext("2d");
      if (gCtx) {
        const im = gCtx.createImageData(S, S);
        const d = im.data;
        const r = mulberry32(9);
        for (let i = 0; i < S * S; i++) {
          const v = 110 + r() * 90;
          d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
          d[i * 4 + 3] = 255;
        }
        gCtx.putImageData(im, 0, 0);
        grainRef.current.style.backgroundImage = `url(${gCvs.toDataURL("image/png")})`;
      }
    }

    // Split display headings into word masks
    if (!reduceMotion) {
      root
        .querySelectorAll<HTMLElement>("h1.sanctuary-display, h2.sanctuary-display")
        .forEach((heading) => {
          const lines = heading.querySelectorAll<HTMLElement>(
            ".sanctuary-mask-line"
          );
          const targets = lines.length ? Array.from(lines) : [heading];
          targets.forEach((target) => {
            if (target.dataset.wordReady === "true") return;
            const phrase = (target.textContent || "")
              .replace(/\s+/g, " ")
              .trim();
            if (!phrase) return;
            target.dataset.wordReady = "true";
            target.classList.add("word-reveal");
            target.setAttribute("aria-label", phrase);
            target.textContent = "";
            phrase.split(" ").forEach((word, i) => {
              if (i) target.appendChild(document.createTextNode(" "));
              const mask = document.createElement("span");
              const inner = document.createElement("span");
              mask.className = "sanctuary-word-mask";
              mask.setAttribute("aria-hidden", "true");
              inner.className = "sanctuary-word";
              inner.textContent = word;
              inner.style.setProperty("--word-delay", `${i * 72}ms`);
              mask.appendChild(inner);
              target.appendChild(mask);
            });
          });
        });
    }

    // Scroll reveal observer
    const items = Array.from(
      root.querySelectorAll<HTMLElement>("[data-rv], .sanctuary-mask-line")
    );
    const groups = new Map<HTMLElement | null, HTMLElement[]>();
    items.forEach((el) => {
      const key = el.parentElement;
      const arr = groups.get(key) || [];
      arr.push(el);
      groups.set(key, arr);
    });
    groups.forEach((arr) =>
      arr.forEach((el, i) => {
        el.dataset.rvd = String(i * 85);
      })
    );

    const revealTimers: number[] = [];
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (!e.isIntersecting) return;
          io.unobserve(e.target);
          const el = e.target as HTMLElement;
          const d = parseFloat(el.dataset.rvd || "0");
          const tid = window.setTimeout(
            () => el.classList.add("rv-in"),
            reduceMotion ? 0 : d
          );
          revealTimers.push(tid);
        });
      },
      { rootMargin: "0px 0px -10% 0px", threshold: 0.04 }
    );
    items.forEach((el) => {
      if (!el.closest("#sanctuary-hero")) io.observe(el);
    });

    // Staggered hero exit on scroll
    const hero = root.querySelector<HTMLElement>("#sanctuary-hero");
    const seq = hero
      ? [
          { el: hero.querySelector<HTMLElement>(".sanctuary-peek"), at: 0.0, span: 0.26, blur: 10, shift: false },
          { el: hero.querySelector<HTMLElement>(".sanctuary-hero-cue"), at: 0.1, span: 0.3, blur: 0, shift: true },
          ...Array.from(hero.querySelectorAll<HTMLElement>(".sanctuary-chip")).map(
            (el, i) => ({ el, at: 0.2 + i * 0.1, span: 0.3, blur: 0, shift: true })
          ),
          { el: hero.querySelector<HTMLElement>(".sanctuary-chapters"), at: 0.6, span: 0.3, blur: 0, shift: false },
          { el: hero.querySelector<HTMLElement>(".sanctuary-hero-side"), at: 0.7, span: 0.3, blur: 0, shift: false },
        ].filter((item): item is { el: HTMLElement; at: number; span: number; blur: number; shift: boolean } => Boolean(item.el))
      : [];

    const smoothStep = (e0: number, e1: number, x: number) => {
      const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
      return t * t * (3 - 2 * t);
    };

    let heroExitActive = false;
    const applyHeroExit = () => {
      if (!isActiveRef.current) return;
      const vh = window.innerHeight || 800;
      const t = Math.max(0, Math.min(1, window.scrollY / Math.max(1, vh * 0.58)));
      if (t <= 0) {
        if (!heroExitActive) return;
        seq.forEach((o) => {
          o.el.style.opacity = "";
          o.el.style.transform = "";
          o.el.style.filter = "";
          o.el.style.pointerEvents = "";
          o.el.style.transition = "";
        });
        heroExitActive = false;
        return;
      }
      heroExitActive = true;
      seq.forEach((o) => {
        o.el.style.transition = "none";
        const a = 1 - smoothStep(o.at, o.at + o.span, t);
        o.el.style.opacity = a.toFixed(3);
        if (o.shift) {
          o.el.style.transform = `translate3d(0,${((1 - a) * 15).toFixed(1)}px,0)`;
        }
        if (o.blur) {
          o.el.style.filter = a > 0.999 ? "" : `blur(${((1 - a) * o.blur).toFixed(1)}px)`;
        }
        o.el.style.pointerEvents = a < 0.05 ? "none" : "";
      });
    };
    applyHeroExitRef.current = applyHeroExit;
    window.addEventListener("scroll", applyHeroExit, { passive: true });
    window.addEventListener("resize", applyHeroExit, { passive: true });

    // Custom pointer follower
    let cursorRaf = 0;
    let cursorRunning = false;
    const dot = cursorRef.current;
    let cx = (window.innerWidth || 1280) / 2;
    let cy = (window.innerHeight || 720) / 2;
    let tx = cx;
    let ty = cy;
    const onPointerMove = (e: PointerEvent) => {
      if (!isActiveRef.current) return;
      tx = e.clientX;
      ty = e.clientY;
    };
    const onCursorOver = (e: Event) => {
      if (!isActiveRef.current) return;
      const target = e.target as HTMLElement | null;
      if (!dot || !target) return;
      if (target.closest("[data-cursor]")) dot.classList.add("act");
      else dot.classList.remove("act");
    };
    const tickCursor = () => {
      if (!cursorRunning || !dot || !isActiveRef.current) {
        cursorRunning = false;
        return;
      }
      cx += (tx - cx) * 0.18;
      cy += (ty - cy) * 0.18;
      dot.style.transform = `translate3d(${cx.toFixed(1)}px,${cy.toFixed(1)}px,0)`;
      cursorRaf = requestAnimationFrame(tickCursor);
    };
    const startCursorLoop = () => {
      if (isCoarse || !dot || cursorRunning || !isActiveRef.current) return;
      cursorRunning = true;
      cursorRaf = requestAnimationFrame(tickCursor);
    };
    const stopCursorLoop = () => {
      cursorRunning = false;
      cancelAnimationFrame(cursorRaf);
      dot?.classList.remove("act");
    };
    startCursorRef.current = startCursorLoop;
    stopCursorRef.current = stopCursorLoop;

    if (!isCoarse && dot) {
      window.addEventListener("pointermove", onPointerMove, { passive: true });
      root.addEventListener("pointerover", onCursorOver, { passive: true });
      if (isActiveRef.current) {
        startCursorLoop();
      }
    }

    // Vault videos play natively inside Chapter 02 frames without static JPG cloth overlays

    // Mount Three.js Nocturnal Sanctuary World
    const sectionEls = Array.from(
      root.querySelectorAll<HTMLElement>("[data-cam]")
    );
    let heroRevealed = false;
    const ensureHeroRevealedImmediate = () => {
      root
        .querySelectorAll<HTMLElement>(
          "#sanctuary-hero [data-rv], #sanctuary-hero .sanctuary-mask-line"
        )
        .forEach((el) => el.classList.add("rv-in"));
    };
    ensureHeroRevealedRef.current = ensureHeroRevealedImmediate;

    const revealHero = (immediate = false) => {
      if (heroRevealed) return;
      heroRevealed = true;
      if (immediate || reduceMotion) {
        ensureHeroRevealedImmediate();
        return;
      }
      const delay = 180;
      const t = window.setTimeout(() => {
        root
          .querySelectorAll<HTMLElement>(
            "#sanctuary-hero [data-rv], #sanctuary-hero .sanctuary-mask-line"
          )
          .forEach((el, idx) => {
            const id = window.setTimeout(
              () => el.classList.add("rv-in"),
              90 + idx * 85
            );
            revealTimers.push(id);
          });
      }, delay);
      revealTimers.push(t);
    };

    if (skipBootCurtain) {
      revealHero(true);
    }

    const engine = mountSanctuaryEngine(canvas, sectionEls, {
      onProgress: (pct) => {
        setLoadPct(pct);
        if (preFillRef.current) {
          preFillRef.current.style.right = `${(100 - pct).toFixed(1)}%`;
        }
      },
      onReady: () => {
        hasCompletedSanctuaryBoot = true;
        setReady(true);
        revealHero(skipBootCurtain);
      },
      onFallback: () => {
        hasCompletedSanctuaryBoot = true;
        setNoWebgl(true);
        setReady(true);
        heroRevealed = true;
        root
          .querySelectorAll<HTMLElement>("[data-rv], .sanctuary-mask-line")
          .forEach((el) => el.classList.add("rv-in"));
      },
      onSectionChange: (index) => setActiveSec(index),
      onScrollFractionChange: (fraction) => scrollProgressCbRef.current?.(fraction),
    });
    engine.setActive(isActiveRef.current);
    engineRef.current = engine;

    // Fallback safety timeout so preloader never locks if fonts hang
    const safetyTid = window.setTimeout(() => {
      hasCompletedSanctuaryBoot = true;
      setReady(true);
      revealHero(true);
    }, 2200);

    return () => {
      window.clearTimeout(safetyTid);
      revealTimers.forEach((id) => window.clearTimeout(id));
      io.disconnect();
      window.removeEventListener("scroll", applyHeroExit);
      window.removeEventListener("resize", applyHeroExit);
      window.removeEventListener("pointermove", onPointerMove);
      root.removeEventListener("pointerover", onCursorOver);
      stopCursorLoop();
      applyHeroExitRef.current = null;
      startCursorRef.current = null;
      stopCursorRef.current = null;
      ensureHeroRevealedRef.current = null;
      engine.destroy();
      engineRef.current = null;
      scrollProgressCbRef.current?.(0);
    };
  }, []);

  useLayoutEffect(() => {
    isActiveRef.current = isActive;
    if (!isActive) {
      for (const el of Object.values(plateVideoRefs.current)) {
        if (el && !el.paused) {
          el.pause();
        }
      }
      setPlayingVideoId(null);
      stopCursorRef.current?.();
      engineRef.current?.setActive(false);
      return;
    }

    const restoreY = getRestoreScrollYRef.current?.() ?? 0;
    if (Math.abs(window.scrollY - restoreY) > 1) {
      window.scrollTo({ top: restoreY, behavior: "auto" });
    }
    ensureHeroRevealedRef.current?.();
    applyHeroExitRef.current?.();
    engineRef.current?.setActive(true);
    startCursorRef.current?.();
  }, [isActive]);

  const jumpToChapter = (index: number) => {
    engineRef.current?.jumpToSection(index);
  };

  const motionVideos = useMemo(() => {
    const source = vaultVideos && vaultVideos.length > 0 ? vaultVideos : FALLBACK_VAULT_VIDEOS;
    const preferredOrder = [
      "asset-edit-055135",
      "asset-tycee-montagem-blue",
      "asset-vogueworld-hollywood",
      "asset-edit-055207",
      "asset-navia-montagem-white",
    ];
    return [...source].sort((a, b) => {
      const ia = preferredOrder.indexOf(a.id);
      const ib = preferredOrder.indexOf(b.id);
      if (ia === -1 && ib === -1) return 0;
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });
  }, [vaultVideos]);

  const primaryMotionVideos = motionVideos.slice(0, 3);
  const secondaryMotionVideos = motionVideos.slice(3);

  const heroSuiteImg = staticUrl(
    "/src/assets/images/hero_color_suite_1795585783818.jpg"
  );

  return (
    <div
      ref={rootRef}
      className={`sanctuary-root ${noWebgl ? "no-webgl" : ""}`}
    >
      <canvas ref={canvasRef} className="sanctuary-gl" aria-hidden="true" />
      <div className="sanctuary-vignette" aria-hidden="true" />
      <div ref={grainRef} className="sanctuary-grain" aria-hidden="true" />
      <div ref={cursorRef} className="sanctuary-cur-dot" aria-hidden="true" />

      {/* Preloader */}
      <div className={`sanctuary-pre ${ready ? "done" : ""}`} aria-hidden={ready}>
        <div className="sanctuary-pre-in">
          <div className="sanctuary-pre-mark">
            <svg viewBox="0 0 44 44" fill="none" aria-hidden="true">
              <circle cx="22" cy="24" r="9.5" stroke="#e0231c" strokeWidth="1.2" />
              <path
                d="M6 12h32M9.5 17h25M22 8v28"
                stroke="#dfe7e0"
                strokeWidth="1.2"
              />
            </svg>
          </div>
          <div className="sanctuary-pre-jp sanctuary-jp">影編集室 · RUDRA EDITS</div>
          <div className="sanctuary-pre-bar">
            <i ref={preFillRef} />
          </div>
          <div className="sanctuary-pre-meta">
            <span>Preparing nocturnal suite</span>
            <b>{loadPct}%</b>
          </div>
        </div>
      </div>

      <div className="sanctuary-page" id="sanctuary-top">
        {/* ======================================================= HERO */}
        <section className="sanctuary-hero" id="sanctuary-hero" data-cam="0">
          <div className="sanctuary-hero-top">
            <div className="sanctuary-eyebrow" data-rv="fade">
              <span className="mark" aria-hidden="true" />
              <span>Chapter 00 — The Finishing Sanctuary</span>
            </div>
            <h1 className="sanctuary-display sanctuary-h-hero">
              <span className="sanctuary-mask-line">
                <span>Where stillness</span>
              </span>
              <span className="sanctuary-mask-line">
                <span>sharpens every</span>
              </span>
              <span className="sanctuary-mask-line">
                <span>single cut.</span>
              </span>
            </h1>
            <p className="sanctuary-hero-sub sanctuary-body" data-rv="up">
              Collaborative 4K timeline editing, byte-range cloud storage, and
              precision color finishing inside one shared room.
            </p>
          </div>

          <div className="sanctuary-hero-spacer" />

          <div className="sanctuary-hero-foot">
            <div className="sanctuary-hero-cue" data-rv="fade">
              <span>Scroll to enter</span>
              <span className="track">
                <i />
              </span>
            </div>
            <div className="sanctuary-chapters">
              {[
                { idx: 1, num: "01", label: "Suite" },
                { idx: 2, num: "02", label: "Plates" },
                { idx: 3, num: "03", label: "Craft" },
                { idx: 4, num: "04", label: "Dispatch" },
              ].map((chip, i) => (
                <button
                  key={chip.num}
                  type="button"
                  data-cursor
                  onClick={() => jumpToChapter(chip.idx)}
                  onMouseEnter={() => {
                    setHoverChip(i);
                    engineRef.current?.setFocus(i);
                  }}
                  onMouseLeave={() => {
                    setHoverChip(-1);
                    engineRef.current?.setFocus(-1);
                  }}
                  className={`sanctuary-chip ${hoverChip === i ? "on" : ""}`}
                  data-rv="up"
                >
                  <span className="sanctuary-num">{chip.num}</span>
                  <span className="tx">
                    <b>{chip.label}</b>
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Floating Hero Suite Window -> opens Editor */}
          <button
            type="button"
            onClick={onOpenEditor}
            className="sanctuary-peek"
            data-rv="fade"
            data-cursor
            aria-label="Open Live Collaborative Timeline"
          >
            <span className="sanctuary-peek-fr">
              <img
                src={heroSuiteImg}
                alt="RUDRA EDITS color suite"
                referrerPolicy="no-referrer"
              />
            </span>
            <span className="sanctuary-peek-play">
              <svg viewBox="0 0 22 22" fill="none" aria-hidden="true">
                <path d="M8 5.6 16.4 11 8 16.4z" fill="#dfe7e0" />
              </svg>
            </span>
            <span className="sanctuary-peek-cap">
              <b className="sanctuary-jp">編集室</b>
              <i>Live Suite — Enter Timeline</i>
            </span>
          </button>

          <div className="sanctuary-word-fb" aria-hidden="true">
            RUDRA EDITS
          </div>

          <div className="sanctuary-hero-side" data-rv="up">
            <span className="v sanctuary-jp">影編集</span>
          </div>
        </section>

        {/* ======================================================= CHAPTER I */}
        <section className="sanctuary-sec" id="gate" data-cam="1">
          <div className="sanctuary-sec-head" data-rv="fade">
            <span className="k">
              <b>01</b> — The Finishing Hall
            </span>
            <span className="sanctuary-rule" />
            <span className="k sanctuary-jp">編集場</span>
          </div>
          <div className="sanctuary-gate-grid">
            <h2 className="sanctuary-display sanctuary-h-sec" data-rv="up">
              Charred slate, color scopes, one timeline open to all.
            </h2>
            <div className="sanctuary-gate-copy">
              <p className="lead" data-rv="up">
                RUDRA EDITS begins where proxy transfers stop: multi-track
                editing built straight over an HTTP byte-range vault and
                WebSocket room transport.
              </p>
              <p className="sanctuary-body" data-rv="up">
                Cut picture, layer titles, dial exposure and temperature curves,
                and pin frame-locked notes for directors across the globe—without
                leaving the grading suite.
              </p>
              <button
                type="button"
                onClick={onOpenEditor}
                className="sanctuary-arrowlink"
                data-rv="fade"
                data-cursor
              >
                <span>Open Live Timeline</span>
                <span className="ar">
                  <svg viewBox="0 0 14 14" fill="none" aria-hidden="true">
                    <path
                      d="M3 11 11 3M5 3h6v6"
                      stroke="#dfe7e0"
                      strokeWidth="1.3"
                    />
                  </svg>
                </span>
              </button>
            </div>
          </div>

          <div className="sanctuary-gate-stats" data-rv="up">
            <div>
              <b>{String(assetCount).padStart(2, "0")}</b>
              <span>Cloud Masters</span>
            </div>
            <div>
              <b>{String(Math.max(1, collaboratorCount)).padStart(2, "0")}</b>
              <span>Active Suite Seats</span>
            </div>
            <div>
              <b>24 / 60</b>
              <span>FPS Cadence</span>
            </div>
            <div>
              <b>206</b>
              <span>Range Streamed</span>
            </div>
          </div>
        </section>

        {/* ======================================================= CHAPTER II (VAULT COLOR & MOTION PLATES) */}
        <section className="sanctuary-sec" id="pathways" data-cam="2">
          <div className="sanctuary-sec-head" data-rv="fade">
            <span className="k">
              <b>02</b> — Color &amp; Motion Plates
            </span>
            <span className="sanctuary-rule" />
            <span className="k sanctuary-jp">色彩幕</span>
          </div>

          <div className="sanctuary-cards">
            {primaryMotionVideos.map((video, idx) => {
              const cardAction =
                idx === 0 ? onOpenEditor : idx === 1 ? onOpenVault : onOpenOrders;
              const actionLabel =
                idx === 0 ? "Open Timeline" : idx === 1 ? "Open Vault" : "Submit Task";
              const jpTag = idx === 0 ? "編集室" : idx === 1 ? "雲保管庫" : "直接発注";
              const subtitle =
                idx === 0
                  ? "Live Compositor & Cut Room"
                  : idx === 1
                    ? "4K Cloud Vault Master"
                    : "Motion Reference & Dispatch";
              const displayTitle = video.name.replace(/\.[^.]+$/, "");
              const isVideoPlaying = playingVideoId === video.id;
              return (
                <article
                  key={video.id}
                  className="sanctuary-card"
                  data-rv="up"
                  data-cursor
                  onClick={() => handlePlayPlateVideo(video.id)}
                >
                  <div className={`sanctuary-card-fr ${isVideoPlaying ? "is-playing" : ""}`}>
                      <video
                        ref={(el) => {
                          plateVideoRefs.current[video.id] = el;
                        }}
                        src={`${mediaUrl(video.url)}#t=0.5`}
                        controls={isVideoPlaying}
                        controlsList="nodownload"
                        onContextMenu={(e) => e.preventDefault()}
                        playsInline
                        loop
                        preload="metadata"
                        onPlay={() => setPlayingVideoId(video.id)}
                        onPause={() =>
                          setPlayingVideoId((prev) => (prev === video.id ? null : prev))
                        }
                        className="sanctuary-card-video"
                      />
                    <div className="sanctuary-card-play" aria-hidden="true">
                      <span>
                        <Play className="h-5 w-5 fill-current translate-x-[1px]" />
                      </span>
                    </div>
                    <span className="sanctuary-card-ar">
                      <svg viewBox="0 0 14 14" fill="none" aria-hidden="true">
                        <path
                          d="M3 11 11 3M5 3h6v6"
                          stroke="#dfe7e0"
                          strokeWidth="1.3"
                        />
                      </svg>
                    </span>
                    <div className="sanctuary-card-lab">
                      <b>
                        {displayTitle} · {video.resolution}
                      </b>
                      <span className="sanctuary-jp">{jpTag}</span>
                    </div>
                  </div>
                  <div className="sanctuary-card-meta">
                    <span>
                      {subtitle} · {video.fps} fps
                    </span>
                    <div className="flex items-center gap-3">
                      {onDownloadVideo && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDownloadVideo(video);
                          }}
                          className="inline-flex items-center gap-1 text-[#dfe7e0]/85 hover:text-[#e0231c] transition-colors cursor-pointer uppercase tracking-[0.14em]"
                        >
                          <Download className="h-3 w-3" />
                          <span>Download</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          cardAction();
                        }}
                        className="text-[#dfe7e0]/80 hover:text-[#e0231c] transition-colors cursor-pointer uppercase tracking-[0.14em]"
                      >
                        {actionLabel} ↗
                      </button>
                      <span>
                        0{idx + 1} / 0{motionVideos.length}
                      </span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {secondaryMotionVideos.length > 0 && (
            <div className="sanctuary-cards-pair">
              {secondaryMotionVideos.map((video, idx) => {
                const overallIdx = idx + 3;
                const displayTitle = video.name.replace(/\.[^.]+$/, "");
                const isVideoPlaying = playingVideoId === video.id;
                return (
                  <article
                    key={video.id}
                    className="sanctuary-card"
                    data-rv="up"
                    data-cursor
                    onClick={() => handlePlayPlateVideo(video.id)}
                  >
                    <div className={`sanctuary-card-fr ${isVideoPlaying ? "is-playing" : ""}`}>
                      <video
                        ref={(el) => {
                          plateVideoRefs.current[video.id] = el;
                        }}
                        src={`${mediaUrl(video.url)}#t=0.5`}
                        controls={isVideoPlaying}
                        controlsList="nodownload"
                        onContextMenu={(e) => e.preventDefault()}
                        playsInline
                        loop
                        preload="metadata"
                        onPlay={() => setPlayingVideoId(video.id)}
                        onPause={() =>
                          setPlayingVideoId((prev) => (prev === video.id ? null : prev))
                        }
                        className="sanctuary-card-video"
                      />
                      <div className="sanctuary-card-play" aria-hidden="true">
                        <span>
                          <Play className="h-5 w-5 fill-current translate-x-[1px]" />
                        </span>
                      </div>
                      <span className="sanctuary-card-ar">
                        <svg viewBox="0 0 14 14" fill="none" aria-hidden="true">
                          <path
                            d="M3 11 11 3M5 3h6v6"
                            stroke="#dfe7e0"
                            strokeWidth="1.3"
                          />
                        </svg>
                      </span>
                      <div className="sanctuary-card-lab">
                        <b>
                          {displayTitle} · {video.resolution}
                        </b>
                        <span className="sanctuary-jp">保管映像</span>
                      </div>
                    </div>
                    <div className="sanctuary-card-meta">
                      <span>
                        Vault Video Master · {video.fps} fps
                      </span>
                      <div className="flex items-center gap-3">
                        {onDownloadVideo && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDownloadVideo(video);
                            }}
                            className="inline-flex items-center gap-1 text-[#dfe7e0]/85 hover:text-[#e0231c] transition-colors cursor-pointer uppercase tracking-[0.14em]"
                          >
                            <Download className="h-3 w-3" />
                            <span>Download</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenVault();
                          }}
                          className="text-[#dfe7e0]/80 hover:text-[#e0231c] transition-colors cursor-pointer uppercase tracking-[0.14em]"
                        >
                          Open Vault ↗
                        </button>
                        <span>
                          0{overallIdx + 1} / 0{motionVideos.length}
                        </span>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* ======================================================= CHAPTER III (STUDIO CRAFT ATLAS) */}
        <section className="sanctuary-sec" id="lessons" data-cam="3">
          <div className="sanctuary-sec-head" data-rv="fade">
            <span className="k">
              <b>03</b> — Studio Craft
            </span>
            <span className="sanctuary-rule" />
            <span className="k sanctuary-jp">手業</span>
          </div>

          <div className="sanctuary-cur-head">
            <h2 className="sanctuary-display sanctuary-h-sec" data-rv="up">
              Five disciplines. Frame accurate. Zero proxy wait.
            </h2>
            <p className="sanctuary-body-lg" data-rv="up">
              Every plate below connects directly to the active workspace:
              collaborate on the multi-track cut, manage camera originals in the
              cloud vault, or dispatch a finishing brief straight to Rudra.
            </p>
          </div>

          <div className="sanctuary-cur">
            {[
              {
                num: "01",
                title: "Multi-Track Editorial",
                jp: "切替",
                desc: "Arrange Picture, Overlay, Title, and Audio tracks with split-at-playhead, live remote playheads, and instant persistence.",
                tag: "Enter Timeline",
                action: onOpenEditor,
              },
              {
                num: "02",
                title: "Byte-Range Cloud Vault",
                jp: "保管",
                desc: "Upload MP4, WebM, WAV, and still plates directly to disk-backed storage with instant HTTP 206 seeking.",
                tag: "Browse Vault",
                action: onOpenVault,
              },
              {
                num: "03",
                title: "Look & Color Grading",
                jp: "調色",
                desc: "Shape exposure, contrast, saturation, white balance temperature, and vignette passes live on the compositor canvas.",
                tag: "Grade Live",
                action: onOpenEditor,
              },
              {
                num: "04",
                title: "Timecode Review Notes",
                jp: "注釈",
                desc: "Drop frame-pinned comments directly onto the timeline ruler so distributed directors stay locked on every beat.",
                tag: "Inspect Notes",
                action: onOpenEditor,
              },
              {
                num: "05",
                title: "Direct Studio Dispatch",
                jp: "発注",
                desc: "Upload camera rolls and edit briefs directly to Rudra Edits for commercial cuts, VFX plates, and master exports.",
                tag: "Submit Task",
                action: onOpenOrders,
              },
            ].map((item, idx) => (
              <button
                key={item.num}
                type="button"
                className="sanctuary-les"
                data-cursor
                onClick={item.action}
                onMouseEnter={() => engineRef.current?.setFocus(idx % 4)}
                onMouseLeave={() => engineRef.current?.setFocus(-1)}
              >
                <span className="k">{item.num}</span>
                <h3>
                  {item.title}
                  <em>{item.jp}</em>
                </h3>
                <p>{item.desc}</p>
                <span className="t">{item.tag}</span>
                <i className="bar" />
              </button>
            ))}
          </div>
        </section>

        {/* ======================================================= CHAPTER IV (AFTERLIGHT / DISPATCH) */}
        <section className="sanctuary-sec sanctuary-fin" id="eternity" data-cam="4">
          <div className="sanctuary-eyebrow" data-rv="fade">
            Chapter 04 — Afterlight &amp; Direct Dispatch
          </div>
          <h2 className="sanctuary-display" data-rv="up">
            Afterlight
          </h2>
          <p className="sanctuary-body-lg fin-copy" data-rv="up">
            Hand off your camera originals, book a rush commercial cut, or open a
            shared finishing room with Rudra Edits—any hour the cut is due.
          </p>
          <div className="fin-actions" data-rv="fade">
            <button
              type="button"
              onClick={onOpenOrders}
              className="sanctuary-cta"
              data-cursor
            >
              <i />
              <span>Submit Editing Task</span>
              <svg viewBox="0 0 14 14" fill="none" width="13" height="13" aria-hidden="true">
                <path
                  d="M3 11 11 3M5 3h6v6"
                  stroke="#dfe7e0"
                  strokeWidth="1.3"
                />
              </svg>
            </button>

            <div className="flex flex-wrap items-center gap-4 text-xs text-[#aab4ad] pt-1">
              <a
                href={INSTAGRAM_URL}
                target="_blank"
                rel="noopener noreferrer"
                data-cursor
                className="inline-flex items-center gap-2 hover:text-[#dfe7e0] transition-colors"
              >
                <Instagram className="h-3.5 w-3.5 text-[#e0231c]" />
                <span>@rudra_podder_</span>
              </a>
              <span className="h-3 w-px bg-white/15" aria-hidden="true" />
              <div className="inline-flex items-center gap-2">
                <a
                  href={`mailto:${SUPPORT_EMAIL}`}
                  data-cursor
                  className="inline-flex items-center gap-2 hover:text-[#dfe7e0] transition-colors font-mono text-[11px]"
                >
                  <Mail className="h-3.5 w-3.5 text-[#e0231c]" />
                  <span>{SUPPORT_EMAIL}</span>
                </a>
                <button
                  type="button"
                  onClick={handleCopyEmail}
                  aria-label="Copy support email"
                  title="Copy support email"
                  className="inline-flex items-center justify-center rounded p-1 text-[#78837c] hover:text-[#dfe7e0] transition-colors cursor-pointer"
                >
                  {copiedEmail ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
              {onOpenReviews && (
                <>
                  <span className="h-3 w-px bg-white/15" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={onOpenReviews}
                    data-cursor
                    className="inline-flex items-center gap-1.5 text-[#dfe7e0] hover:text-white underline underline-offset-4 decoration-white/30 transition-colors cursor-pointer"
                  >
                    <span>Customer Reviews</span>
                  </button>
                </>
              )}
              {onOpenSupport && (
                <>
                  <span className="h-3 w-px bg-white/15" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={onOpenSupport}
                    data-cursor
                    className="inline-flex items-center gap-1.5 text-[#dfe7e0] hover:text-white underline underline-offset-4 decoration-white/30 transition-colors cursor-pointer"
                  >
                    <span>Support Page</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </section>

        {/* ======================================================= REVIEWS STAGE (BEFORE STUDIO SUPPORT) */}
        <ReviewsShowcaseSection
          backdropImg={heroSuiteImg}
          onOpenReviews={onOpenReviews}
        />

        {/* ======================================================= SUPPORT STAGE (LAST MAIN SECTION) */}
        <section
          id="sanctuary-support"
          aria-label="Direct Studio Support"
          className="relative isolate overflow-hidden border-t border-slate-900/10 dark:border-white/10 bg-[#e9eff6] dark:bg-[#05070a] py-16 sm:py-24 text-slate-900 dark:text-[#f4f4f5] transition-colors duration-200"
        >
          {/* Container-local studio backdrop for dual-theme iOS Liquid Glass refraction */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden bg-[#e9eff6] dark:bg-[#05070a] transition-colors duration-200"
          >
            <img
              src={heroSuiteImg}
              alt=""
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover scale-105 opacity-20 dark:opacity-36 blur-md brightness-125 dark:brightness-100 saturate-[0.95] dark:saturate-[1.3]"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-[#f5f8fc]/84 via-[#e9f0f7]/72 to-[#dde6f2]/92 dark:from-[#05070a]/85 dark:via-[#05070a]/55 dark:to-[#05070a]/92" />
          </div>

          <div className="relative z-10">
            <div className="mx-auto max-w-[1440px] px-3 sm:px-6 lg:px-8 mb-6">
              <div className="flex items-baseline gap-4" data-rv="fade">
                <span className="text-[10px] font-medium tracking-[0.24em] uppercase text-slate-600 dark:text-[#78837c]">
                  <b className="text-primary font-medium">06</b> — Studio Support
                </span>
                <span className="flex-1 h-px bg-slate-900/10 dark:bg-white/10" />
                <span className="text-[10px] font-medium tracking-[0.24em] uppercase text-slate-600 dark:text-[#78837c] sanctuary-jp">
                  支援室
                </span>
              </div>
            </div>

            <SupportExperience
              embedded
              onOpenOrders={onOpenOrders}
              onOpenEditor={onOpenEditor}
              onOpenVault={onOpenVault}
              onOpenReviews={onOpenReviews}
              onOpenSupportPage={onOpenSupport}
              titleAs="h2"
            />
          </div>
        </section>

        {/* ======================================================= FOOTER */}
        <footer
          className="sanctuary-foot !py-8 !pb-28 sm:!pb-32 flex items-center justify-center text-center"
          data-cam="5"
        >
          <p className="text-xs tracking-[0.14em] text-[#8f9a93]">
            @2026 all rights reserved by rudra edits
          </p>
        </footer>
      </div>

      {/* Chapter Progress Rail */}
      <div className="sanctuary-rail" aria-label="Chapter navigation">
        {RAIL_LABELS.map((label, idx) => (
          <button
            key={label}
            type="button"
            title={label}
            aria-label={label}
            onClick={() => jumpToChapter(idx)}
            className={activeSec === idx ? "on" : ""}
          >
            <i />
          </button>
        ))}
      </div>
    </div>
  );
});
