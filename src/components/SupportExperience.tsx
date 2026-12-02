import React from "react";
import { ArrowUpRight, Film, FolderOpen, MessageSquareQuote } from "lucide-react";
import { LiquidGlassSupport } from "@/components/ui/liquid-glass-support";
import { LiquidGlassSurface } from "@/components/ui/liquid-glass-surface";

interface SupportExperienceProps {
  onOpenOrders: () => void;
  onOpenEditor: () => void;
  onOpenVault: () => void;
  onOpenReviews?: () => void;
  onOpenSupportPage?: () => void;
  embedded?: boolean;
  titleAs?: "h1" | "h2";
}

export const SupportExperience: React.FC<SupportExperienceProps> = ({
  onOpenOrders,
  onOpenEditor,
  onOpenVault,
  onOpenReviews,
  onOpenSupportPage,
  embedded = false,
  titleAs: TitleTag = "h2",
}) => {
  return (
    <div className="mx-auto max-w-[1440px] px-3 sm:px-6 lg:px-8 py-6 sm:py-10 space-y-6 sm:space-y-8">
      {/* Dual-Theme Liquid Glass Studio Header */}
      <LiquidGlassSurface as="section" innerClassName="p-6 sm:p-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-[#a1a1aa]">
              <span className="font-medium text-primary">RUDRA EDITS</span>
              <span aria-hidden="true">·</span>
              <span>Studio Support &amp; Client Desk</span>
            </div>
            <TitleTag className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-[#f5f5f7] text-balance">
              Direct Studio Support
            </TitleTag>
            <p className="text-sm sm:text-base text-slate-600 dark:text-[#a1a1aa] leading-relaxed">
              Connect directly with Rudra for camera ingest, color grading rooms, and rush delivery briefs, or submit your project media to generate a tracked Order ID.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onOpenEditor}
              className="inline-flex items-center gap-1.5 rounded-[14px] bg-slate-900/[0.06] hover:bg-slate-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-3.5 py-2 text-xs font-medium text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <Film className="h-3.5 w-3.5 text-primary" />
              <span>Live Timeline</span>
            </button>
            <button
              type="button"
              onClick={onOpenVault}
              className="inline-flex items-center gap-1.5 rounded-[14px] bg-slate-900/[0.06] hover:bg-slate-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-3.5 py-2 text-xs font-medium text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <FolderOpen className="h-3.5 w-3.5 text-primary" />
              <span>Cloud Vault</span>
            </button>
            {onOpenReviews && (
              <button
                type="button"
                onClick={onOpenReviews}
                className="inline-flex items-center gap-1.5 rounded-[14px] bg-slate-900/[0.06] hover:bg-slate-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-3.5 py-2 text-xs font-medium text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <MessageSquareQuote className="h-3.5 w-3.5 text-primary" />
                <span>Customer Reviews</span>
              </button>
            )}
            {embedded && onOpenSupportPage && (
              <button
                type="button"
                onClick={onOpenSupportPage}
                className="inline-flex items-center gap-1.5 rounded-[14px] bg-slate-900/[0.06] hover:bg-slate-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-3.5 py-2 text-xs font-medium text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <span>Open Full Page</span>
                <ArrowUpRight className="h-3.5 w-3.5 text-primary" />
              </button>
            )}
            <button
              type="button"
              onClick={onOpenOrders}
              className="inline-flex items-center gap-1.5 rounded-[14px] bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-[0_4px_16px_-4px_rgba(225,29,72,0.5)] hover:bg-primary/90 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <span>Submit Editing Task</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </LiquidGlassSurface>

      {/* Direct Support Channels */}
      <section aria-label="Direct support channels">
        <LiquidGlassSupport onOpenSubmitTask={onOpenOrders} />
      </section>

      {/* Studio Intake & Collaboration Guide */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <LiquidGlassSurface
          radiusClass="rounded-[22px]"
          innerClassName="p-6 space-y-2.5 h-full"
        >
          <p className="text-xs font-mono text-primary tabular-nums">01. Ingest</p>
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-[#f5f5f7]">
            Camera Originals &amp; Media
          </h3>
          <p className="text-xs sm:text-[13px] text-slate-600 dark:text-[#a1a1aa] leading-relaxed">
            Upload MP4, MOV, WebM, WAV audio stems, or high-resolution still plates up to 512 MB per file directly through Submit Task or the Cloud Vault.
          </p>
        </LiquidGlassSurface>

        <LiquidGlassSurface
          radiusClass="rounded-[22px]"
          innerClassName="p-6 space-y-2.5 h-full"
        >
          <p className="text-xs font-mono text-primary tabular-nums">02. Collaborate</p>
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-[#f5f5f7]">
            Shared Finishing Rooms
          </h3>
          <p className="text-xs sm:text-[13px] text-slate-600 dark:text-[#a1a1aa] leading-relaxed">
            Share any room URL with your director or colorist to sync playhead position, timeline edits, and frame-locked review notes over WebSockets.
          </p>
        </LiquidGlassSurface>

        <LiquidGlassSurface
          radiusClass="rounded-[22px]"
          innerClassName="p-6 space-y-2.5 h-full"
        >
          <p className="text-xs font-mono text-primary tabular-nums">03. Dispatch</p>
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-[#f5f5f7]">
            Order Tracking &amp; Delivery
          </h3>
          <p className="text-xs sm:text-[13px] text-slate-600 dark:text-[#a1a1aa] leading-relaxed">
            Every submitted project generates a persistent Order ID ready to send via Instagram or Telegram with direct asset playback inside the studio timeline.
          </p>
        </LiquidGlassSurface>
      </section>
    </div>
  );
};
