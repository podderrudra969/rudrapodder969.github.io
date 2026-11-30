import React, { useRef, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

interface LiquidGlassThemeSliderProps {
  isDark: boolean;
  onChange: (isDark: boolean) => void;
  compact?: boolean;
  className?: string;
}

/**
 * Interactive Apple iOS-style Liquid Glass Theme Slider.
 * Supports clicking either half, dragging the frosted refractive glass capsule
 * horizontally, and standard keyboard Left/Right/Space/Enter interactions.
 */
export const LiquidGlassThemeSlider: React.FC<LiquidGlassThemeSliderProps> = ({
  isDark,
  onChange,
  compact = false,
  className,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const startXRef = useRef(0);
  const movedRef = useRef(false);
  const [dragRatio, setDragRatio] = useState<number | null>(null);

  const activeRatio = dragRatio !== null ? dragRatio : isDark ? 1 : 0;

  const computeRatioFromClientX = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return isDark ? 1 : 0;
    const rect = el.getBoundingClientRect();
    const usableWidth = Math.max(1, rect.width - 8);
    const rel = (clientX - rect.left - 4) / usableWidth;
    return Math.max(0, Math.min(1, rel));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = true;
    movedRef.current = false;
    startXRef.current = e.clientX;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    if (Math.abs(e.clientX - startXRef.current) > 4) {
      movedRef.current = true;
    }
    if (movedRef.current) {
      setDragRatio(computeRatioFromClientX(e.clientX));
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (cancelled) {
      setDragRatio(null);
      return;
    }

    if (movedRef.current && dragRatio !== null) {
      onChange(dragRatio >= 0.5);
    } else {
      const rect = trackRef.current?.getBoundingClientRect();
      if (rect) {
        const clickedRightHalf = e.clientX - rect.left >= rect.width / 2;
        if (clickedRightHalf !== isDark) {
          onChange(clickedRightHalf);
        } else {
          onChange(!isDark);
        }
      } else {
        onChange(!isDark);
      }
    }
    setDragRatio(null);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      onChange(false);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      onChange(true);
    } else if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      onChange(!isDark);
    }
  };

  const thumbPercent = activeRatio * 100;

  return (
    <div
      ref={trackRef}
      role="switch"
      aria-checked={isDark}
      aria-label={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishPointer(e, false)}
      onPointerCancel={(e) => finishPointer(e, true)}
      title={isDark ? "Slide left for Light Mode" : "Slide right for Dark Mode"}
      className={cn(
        "relative inline-flex items-center select-none touch-none cursor-pointer rounded-full p-1",
        "transition-[background-color,box-shadow] duration-200",
        "bg-slate-900/[0.07] hover:bg-slate-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.12]",
        "backdrop-blur-[28px] backdrop-saturate-[185%]",
        "shadow-[inset_0_1px_3px_rgba(15,23,42,0.12),inset_0_-0.5px_0_rgba(255,255,255,0.9),0_2px_8px_-4px_rgba(15,23,42,0.12)]",
        "dark:shadow-[inset_0_1px_3px_rgba(0,0,0,0.65),inset_0_-0.5px_0_rgba(255,255,255,0.12),0_4px_12px_-4px_rgba(0,0,0,0.5)]",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50",
        compact ? "h-8 w-[64px]" : "h-8 w-[66px] sm:h-9 sm:w-[132px]",
        className
      )}
    >
      {/* Hidden native range input for assistive slider semantics */}
      <input
        type="range"
        min={0}
        max={1}
        step={1}
        value={isDark ? 1 : 0}
        onChange={(e) => onChange(Number(e.target.value) === 1)}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only pointer-events-none"
      />

      {/* Sliding Liquid Glass Capsule Thumb */}
      <div
        aria-hidden="true"
        style={{
          transform: `translate3d(${thumbPercent}%, 0, 0)`,
        }}
        className={cn(
          "pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-full",
          dragRatio === null
            ? "transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]"
            : "transition-none",
          "bg-gradient-to-b from-white/95 via-white/85 to-slate-100/80",
          "dark:from-white/[0.22] dark:via-white/[0.14] dark:to-white/[0.08]",
          "backdrop-blur-[24px] backdrop-saturate-[200%]",
          "shadow-[0_4px_12px_-2px_rgba(15,23,42,0.16),0_1px_3px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,1),inset_0_-0.5px_0_rgba(15,23,42,0.06)]",
          "dark:shadow-[0_6px_16px_-3px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.28),inset_0_-0.5px_0_rgba(0,0,0,0.45)]"
        )}
      />

      {/* Light Zone */}
      <span
        aria-hidden="true"
        className={cn(
          "relative z-10 flex-1 inline-flex items-center justify-center gap-1 text-[11px] font-medium whitespace-nowrap transition-colors duration-200",
          activeRatio < 0.5
            ? "text-slate-900 dark:text-white"
            : "text-slate-500 dark:text-[#98989d]"
        )}
      >
        <Sun
          className={cn(
            "h-3.5 w-3.5 shrink-0 transition-transform duration-200",
            activeRatio < 0.5 ? "text-amber-500 scale-105" : "text-current opacity-80"
          )}
        />
        {!compact && <span className="hidden sm:inline">Light</span>}
      </span>

      {/* Dark Zone */}
      <span
        aria-hidden="true"
        className={cn(
          "relative z-10 flex-1 inline-flex items-center justify-center gap-1 text-[11px] font-medium whitespace-nowrap transition-colors duration-200",
          activeRatio >= 0.5
            ? "text-slate-900 dark:text-white"
            : "text-slate-500 dark:text-[#98989d]"
        )}
      >
        <Moon
          className={cn(
            "h-3.5 w-3.5 shrink-0 transition-transform duration-200",
            activeRatio >= 0.5
              ? "text-sky-600 dark:text-sky-300 scale-105"
              : "text-current opacity-80"
          )}
        />
        {!compact && <span className="hidden sm:inline">Dark</span>}
      </span>
    </div>
  );
};
