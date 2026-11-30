import React, { useState } from "react";
import { Check, Copy, ExternalLink, Instagram, Mail, Send } from "lucide-react";
import { copyToClipboard } from "@/src/lib/clipboard";
import { staticUrl } from "@/src/lib/api";

const INSTAGRAM_URL =
  "https://www.instagram.com/rudra_podder_?lqvp=bjRoNTlwb3NoMnE4";
const SUPPORT_EMAIL = "podderrudra969@gmail.com";

interface LiquidGlassSupportProps {
  compact?: boolean;
  pinned?: boolean;
  onOpenSubmitTask?: () => void;
}

export const LiquidGlassSupport: React.FC<LiquidGlassSupportProps> = ({
  compact = false,
  pinned = false,
  onOpenSubmitTask,
}) => {
  const [copiedEmail, setCopiedEmail] = useState(false);

  const handleCopyEmail = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    await copyToClipboard(SUPPORT_EMAIL);
    setCopiedEmail(true);
    setTimeout(() => setCopiedEmail(false), 2000);
  };

  if (compact) {
    return (
      <div
        className={`pointer-events-auto relative overflow-hidden rounded-[22px] [transform:translate3d(0,0,0)] bg-white/[0.76] hover:bg-white/[0.84] dark:bg-[rgba(15,16,20,0.64)] dark:hover:bg-[rgba(19,20,25,0.7)] backdrop-blur-[40px] backdrop-saturate-[185%] text-slate-900 dark:text-[#f5f5f7] transition-colors duration-200 ${
          pinned
            ? "px-2.5 py-2 sm:px-4 sm:py-2.5 shadow-[0_18px_46px_-14px_rgba(15,23,42,0.16),inset_0_0.5px_0_rgba(255,255,255,0.92)] dark:shadow-[0_20px_48px_-14px_rgba(0,0,0,0.72),inset_0_0.5px_0_rgba(255,255,255,0.11)]"
            : "px-3 py-2.5 sm:px-5 sm:py-3.5 shadow-[0_16px_38px_-12px_rgba(15,23,42,0.12),inset_0_0.5px_0_rgba(255,255,255,0.9)] dark:shadow-[0_16px_38px_-12px_rgba(0,0,0,0.62),inset_0_0.5px_0_rgba(255,255,255,0.1)]"
        }`}
      >
        <div className="flex items-center justify-between gap-2 sm:gap-3 text-xs min-w-0">
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0 min-w-0">
            <img
              src={staticUrl("/assets/aistudio/IMG-20260708-WA0000_78ffaa86.jpg")}
              alt="RUDRA EDITS Support"
              title="RUDRA EDITS Direct Support"
              referrerPolicy="no-referrer"
              className="h-6 w-6 sm:h-7 sm:w-7 rounded-full object-cover shrink-0"
            />
            <span className="sr-only sm:not-sr-only font-medium text-slate-900 dark:text-[#f5f5f7] whitespace-nowrap truncate max-w-[130px] lg:max-w-none">
              <span className="hidden lg:inline">RUDRA EDITS Direct Support</span>
              <span className="lg:hidden">Direct Support</span>
            </span>
          </div>

          <div className="flex items-center justify-end gap-1.5 sm:gap-2.5 min-w-0 flex-1 sm:flex-initial">
            <a
              href={INSTAGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900/[0.06] hover:bg-slate-900/[0.11] dark:bg-white/[0.07] dark:hover:bg-white/[0.12] px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-medium text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <Instagram className="h-3.5 w-3.5 text-primary shrink-0" />
              <span>@rudra_podder_</span>
            </a>

            <div className="inline-flex items-center rounded-xl bg-slate-900/[0.06] dark:bg-white/[0.07] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] min-w-0 max-w-full overflow-hidden">
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                title={`Email ${SUPPORT_EMAIL}`}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 font-medium text-slate-900 dark:text-[#f5f5f7] hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.08] transition-colors min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <Mail className="h-3.5 w-3.5 text-primary shrink-0" />
                <span className="truncate font-mono text-[11px] sm:text-xs">
                  {SUPPORT_EMAIL}
                </span>
              </a>
              <button
                type="button"
                onClick={handleCopyEmail}
                title="Copy support email"
                aria-label="Copy support email"
                className="shrink-0 border-l border-slate-900/[0.1] dark:border-white/[0.08] px-2 sm:px-2.5 py-1.5 text-slate-600 hover:text-slate-950 hover:bg-slate-900/[0.06] dark:text-[#a1a1aa] dark:hover:text-white dark:hover:bg-white/[0.08] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                {copiedEmail ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </div>

            {onOpenSubmitTask && (
              <button
                type="button"
                onClick={onOpenSubmitTask}
                className="hidden md:inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground shadow-[0_4px_14px_-4px_rgba(225,29,72,0.48)] hover:bg-primary/90 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <Send className="h-3 w-3" />
                <span>Submit Task</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden rounded-[26px] [transform:translate3d(0,0,0)] bg-white/[0.72] hover:bg-white/[0.82] dark:bg-[rgba(15,16,20,0.62)] dark:hover:bg-[rgba(19,20,25,0.68)] backdrop-blur-[40px] backdrop-saturate-[185%] text-slate-900 dark:text-[#f5f5f7] transition-colors duration-200 p-5 sm:p-8 lg:p-9 shadow-[0_20px_50px_-14px_rgba(15,23,42,0.12),0_4px_16px_-4px_rgba(15,23,42,0.06),inset_0_0.5px_0_rgba(255,255,255,0.95)] dark:shadow-[0_24px_60px_-14px_rgba(0,0,0,0.68),0_4px_16px_-4px_rgba(0,0,0,0.45),inset_0_0.5px_0_rgba(255,255,255,0.1)]">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-center">
        {/* Left Identity & Support Context */}
        <div className="lg:col-span-5 space-y-4">
          <div className="flex items-center gap-4">
            <img
              src={staticUrl("/assets/aistudio/IMG-20260708-WA0000_78ffaa86.jpg")}
              alt="Rudra Podder Studio Support"
              referrerPolicy="no-referrer"
              className="h-14 w-14 rounded-full object-cover shadow-[0_6px_18px_rgba(15,23,42,0.18)] dark:shadow-[0_6px_18px_rgba(0,0,0,0.45)] shrink-0"
            />
            <div>
              <p className="text-xs font-medium text-primary">
                Direct Studio Support
              </p>
              <h3 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-[#f5f5f7]">
                Connect With Rudra
              </h3>
            </div>
          </div>

          <p className="text-sm text-slate-600 dark:text-[#a1a1aa] leading-relaxed">
            Reach out directly for high-resolution asset ingest assistance, collaborative room setup, or submit your editing task with videos and photos to receive an Order ID.
          </p>

          {onOpenSubmitTask && (
            <button
              type="button"
              onClick={onOpenSubmitTask}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground shadow-[0_4px_16px_-4px_rgba(225,29,72,0.5)] hover:bg-primary/90 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Submit Task &amp; Get Order ID</span>
            </button>
          )}
        </div>

        {/* Right Nested Glass Channel Tiles */}
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Instagram Tile */}
          <a
            href={INSTAGRAM_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="group relative overflow-hidden rounded-[20px] bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] p-5 transition-[background-color,transform] duration-200 hover:-translate-y-0.5 shadow-[inset_0_0.5px_0_rgba(255,255,255,0.9),0_8px_22px_-12px_rgba(15,23,42,0.14)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.09),0_10px_28px_-12px_rgba(0,0,0,0.5)]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-white/80 dark:bg-white/[0.07] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.95),0_2px_6px_rgba(15,23,42,0.08)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)]">
                <Instagram className="h-5 w-5 text-primary" />
              </div>
              <ExternalLink className="h-4 w-4 text-slate-500 group-hover:text-slate-900 dark:text-[#8e8e93] dark:group-hover:text-white transition-colors" />
            </div>

            <div className="mt-4 space-y-1">
              <p className="text-xs text-slate-600 dark:text-[#a1a1aa]">Instagram Support</p>
              <p className="font-display text-base font-semibold text-slate-900 dark:text-[#f5f5f7] truncate">
                @rudra_podder_
              </p>
              <p className="text-xs text-slate-600 dark:text-[#a1a1aa] pt-1">
                Message on Instagram
              </p>
            </div>
          </a>

          {/* Gmail Tile */}
          <div className="group relative overflow-hidden rounded-[20px] bg-slate-900/[0.045] hover:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] p-5 transition-[background-color,transform] duration-200 hover:-translate-y-0.5 shadow-[inset_0_0.5px_0_rgba(255,255,255,0.9),0_8px_22px_-12px_rgba(15,23,42,0.14)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.09),0_10px_28px_-12px_rgba(0,0,0,0.5)] flex flex-col justify-between">
            <div className="flex items-start justify-between gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-white/80 dark:bg-white/[0.07] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.95),0_2px_6px_rgba(15,23,42,0.08)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)]">
                <Mail className="h-5 w-5 text-primary" />
              </div>
              <button
                type="button"
                onClick={handleCopyEmail}
                aria-label="Copy support email address"
                className="inline-flex items-center gap-1 rounded-[10px] bg-white/80 hover:bg-white dark:bg-white/[0.08] dark:hover:bg-white/[0.15] px-2.5 py-1 text-[11px] font-medium text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.95),0_2px_6px_rgba(15,23,42,0.08)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] transition-colors cursor-pointer"
              >
                {copiedEmail ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>

            <a href={`mailto:${SUPPORT_EMAIL}`} className="mt-4 block space-y-1">
              <p className="text-xs text-slate-600 dark:text-[#a1a1aa]">Support Gmail</p>
              <p className="font-mono text-xs sm:text-[13px] font-semibold text-slate-900 dark:text-[#f5f5f7] break-all">
                {SUPPORT_EMAIL}
              </p>
              <p className="text-xs text-slate-600 dark:text-[#a1a1aa] pt-1 group-hover:text-slate-950 dark:group-hover:text-white transition-colors">
                Send support email
              </p>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
