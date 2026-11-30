import React, { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, MessageSquareQuote, Quote, Star } from "lucide-react";
import { LiquidGlassSurface } from "@/components/ui/liquid-glass-surface";
import {
  subscribeToCustomerReviews,
  type CustomerReview,
} from "../lib/firebase";

interface ReviewsShowcaseSectionProps {
  backdropImg: string;
  onOpenReviews?: () => void;
}

function formatReviewDate(ms: number): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(new Date(ms));
  } catch {
    return "Verified";
  }
}

export const ReviewsShowcaseSection: React.FC<ReviewsShowcaseSectionProps> = ({
  backdropImg,
  onOpenReviews,
}) => {
  const [reviews, setReviews] = useState<CustomerReview[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    const unsub = subscribeToCustomerReviews(
      (items) => {
        setReviews(items);
        setLoading(false);
      },
      () => {
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  const averageRating = useMemo(() => {
    if (reviews.length === 0) return null;
    const sum = reviews.reduce((acc, item) => acc + item.rating, 0);
    return (sum / reviews.length).toFixed(1);
  }, [reviews]);

  const visibleReviews = reviews.slice(0, 6);

  return (
    <section
      id="sanctuary-reviews"
      aria-label="Customer Reviews"
      className="relative isolate overflow-hidden border-t border-slate-900/10 dark:border-white/10 bg-[#e9eff6] dark:bg-[#05070a] py-16 sm:py-24 text-slate-900 dark:text-[#f4f4f5] transition-colors duration-200"
    >
      {/* Container-local studio backdrop for dual-theme iOS Liquid Glass refraction */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden bg-[#e9eff6] dark:bg-[#05070a] transition-colors duration-200"
      >
        <img
          src={backdropImg}
          alt=""
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover scale-105 opacity-20 dark:opacity-32 blur-md brightness-125 dark:brightness-100 saturate-[0.95] dark:saturate-[1.3]"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#f5f8fc]/84 via-[#e9f0f7]/72 to-[#dde6f2]/92 dark:from-[#05070a]/85 dark:via-[#05070a]/55 dark:to-[#05070a]/92" />
      </div>

      <div className="relative z-10 mx-auto max-w-[1440px] px-3 sm:px-6 lg:px-8 space-y-6 sm:space-y-8">
        {/* Chapter Header Rail */}
        <div className="flex items-baseline gap-4" data-rv="fade">
          <span className="text-[10px] font-medium tracking-[0.24em] uppercase text-slate-600 dark:text-[#78837c]">
            <b className="text-primary font-medium">05</b> — Customer Reviews
          </span>
          <span className="flex-1 h-px bg-slate-900/10 dark:bg-white/10" />
          <span className="text-[10px] font-medium tracking-[0.24em] uppercase text-slate-600 dark:text-[#78837c] sanctuary-jp">
            顧客の声
          </span>
        </div>

        {/* Section Header Card */}
        <LiquidGlassSurface as="div" innerClassName="p-6 sm:p-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div className="space-y-2.5 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-[#a1a1aa]">
                <span className="font-medium text-primary">RUDRA EDITS</span>
                <span aria-hidden="true">·</span>
                <span>Permanent Client Voices</span>
                {averageRating && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums text-slate-800 dark:text-[#f5f5f7]">
                      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                      {averageRating} / 5.0 ({reviews.length})
                    </span>
                  </>
                )}
              </div>
              <h2 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-[#f5f5f7] text-balance">
                Customer Reviews
              </h2>
              <p className="text-sm sm:text-base text-slate-600 dark:text-[#a1a1aa] leading-relaxed">
                Verified feedback from creators and brands we have edited for—each customer review is displayed permanently with their name and quote in its own highlighted box.
              </p>
            </div>

            {onOpenReviews && (
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={onOpenReviews}
                  className="inline-flex items-center gap-1.5 rounded-[14px] bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground shadow-[0_4px_16px_-4px_rgba(225,29,72,0.5)] hover:bg-primary/90 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                  <MessageSquareQuote className="h-3.5 w-3.5 shrink-0" />
                  <span>Write a Review</span>
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                </button>
              </div>
            )}
          </div>
        </LiquidGlassSurface>

        {/* Highlighted Customer Quote Boxes */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {[0, 1, 2].map((idx) => (
              <LiquidGlassSurface
                key={idx}
                radiusClass="rounded-[24px]"
                innerClassName="p-6 space-y-4 animate-pulse"
              >
                <div className="h-4 w-24 rounded bg-slate-900/10 dark:bg-white/10" />
                <div className="h-20 rounded-xl bg-slate-900/10 dark:bg-white/10" />
                <div className="h-4 w-32 rounded bg-slate-900/10 dark:bg-white/10" />
              </LiquidGlassSurface>
            ))}
          </div>
        ) : visibleReviews.length === 0 ? (
          <LiquidGlassSurface
            radiusClass="rounded-[24px]"
            innerClassName="p-8 sm:p-10 flex flex-col sm:flex-row sm:items-center justify-between gap-6"
          >
            <div className="flex items-start gap-4 max-w-xl">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-primary/10 text-primary">
                <Quote className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h3 className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-[#f5f5f7]">
                  Share the First Client Review
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-[#a1a1aa] leading-relaxed">
                  No customer review boxes have been added yet. Publish your review and your name and quote will stay highlighted right here.
                </p>
              </div>
            </div>
            {onOpenReviews && (
              <button
                type="button"
                onClick={onOpenReviews}
                className="inline-flex items-center justify-center gap-2 rounded-[14px] bg-slate-900/[0.06] hover:bg-slate-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-4 py-2.5 text-xs font-semibold text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>Open Review Desk</span>
                <ArrowUpRight className="h-3.5 w-3.5 text-primary" />
              </button>
            )}
          </LiquidGlassSurface>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {visibleReviews.map((review) => (
                <LiquidGlassSurface
                  key={review.id}
                  as="article"
                  radiusClass="rounded-[24px]"
                  innerClassName="h-full flex flex-col justify-between p-5 sm:p-6 space-y-4"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div
                      className="flex items-center gap-0.5"
                      aria-label={`${review.rating} out of 5 stars`}
                    >
                      {[1, 2, 3, 4, 5].map((star) => (
                        <Star
                          key={star}
                          className={`h-3.5 w-3.5 ${
                            star <= review.rating
                              ? "fill-amber-400 text-amber-400"
                              : "text-slate-300 dark:text-zinc-700"
                          }`}
                        />
                      ))}
                    </div>
                    <span className="text-[11px] font-mono text-primary">
                      {review.projectType}
                    </span>
                  </div>

                  <blockquote className="relative rounded-[18px] bg-gradient-to-br from-rose-500/[0.08] via-white/[0.78] to-sky-500/[0.06] dark:from-rose-500/[0.13] dark:via-white/[0.05] dark:to-sky-400/[0.05] p-4 sm:p-5 shadow-[inset_0_0_0_0.5px_rgba(225,29,72,0.22),inset_0_0.5px_0_rgba(255,255,255,0.92),0_6px_18px_-8px_rgba(15,23,42,0.08)] dark:shadow-[inset_0_0_0_0.5px_rgba(225,29,72,0.28),inset_0_0.5px_0_rgba(255,255,255,0.12),0_8px_20px_-8px_rgba(0,0,0,0.45)]">
                    <Quote
                      aria-hidden="true"
                      className="h-4 w-4 text-primary/60 mb-1.5"
                    />
                    <p className="text-sm font-medium text-slate-900 dark:text-[#f5f5f7] leading-relaxed break-words">
                      &ldquo;{review.quote}&rdquo;
                    </p>
                  </blockquote>

                  <footer className="flex items-center justify-between gap-3 pt-1 border-t border-slate-900/[0.08] dark:border-white/[0.08]">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary font-display text-xs font-bold">
                        {review.customerName.slice(0, 1).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="font-display text-sm font-bold text-slate-900 dark:text-[#f5f5f7] truncate">
                          {review.customerName}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-[#8e8e93]">
                          Verified Client
                        </p>
                      </div>
                    </div>
                    <time className="font-mono text-[11px] text-slate-500 dark:text-[#8e8e93] shrink-0 tabular-nums">
                      {formatReviewDate(review.createdAtMs)}
                    </time>
                  </footer>
                </LiquidGlassSurface>
              ))}
            </div>

            {reviews.length > 6 && onOpenReviews && (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={onOpenReviews}
                  className="inline-flex items-center gap-1.5 rounded-[14px] bg-white/[0.76] hover:bg-white dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-4 py-2 text-xs font-semibold text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.9),0_4px_14px_-4px_rgba(15,23,42,0.1)] transition-colors cursor-pointer"
                >
                  <span>View All {reviews.length} Customer Reviews</span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-primary" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
