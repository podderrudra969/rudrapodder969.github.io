import React, { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  MessageSquareQuote,
  Quote,
  Send,
  Star,
  Trash2,
} from "lucide-react";
import { LiquidGlassSurface } from "@/components/ui/liquid-glass-surface";
import { staticUrl } from "../lib/api";
import {
  createCustomerReview,
  deleteCustomerReview,
  REVIEW_PROJECT_TYPES,
  subscribeToCustomerReviews,
  type CustomerReview,
  type ReviewProjectType,
  type StudioUserProfile,
} from "../lib/firebase";

const ADMIN_EMAILS = new Set([
  "sungjinhu1977@gmail.com",
  "podderrudra969@gmail.com",
]);

interface CustomerReviewsViewProps {
  userProfile: StudioUserProfile | null;
  onRequireSignIn: () => Promise<StudioUserProfile | null>;
  onOpenOrders: () => void;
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

export const CustomerReviewsView: React.FC<CustomerReviewsViewProps> = ({
  userProfile,
  onRequireSignIn,
  onOpenOrders,
}) => {
  const [reviews, setReviews] = useState<CustomerReview[]>([]);
  const [loadingReviews, setLoadingReviews] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [customerName, setCustomerName] = useState<string>(
    userProfile?.displayName ?? ""
  );
  const [quote, setQuote] = useState<string>("");
  const [projectType, setProjectType] = useState<ReviewProjectType>("Full Edit");
  const [rating, setRating] = useState<number>(5);
  const [hoverRating, setHoverRating] = useState<number | null>(null);

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [justPublishedId, setJustPublishedId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const studioBackdrop = staticUrl(
    "/src/assets/images/hero_color_suite_1795585783818.jpg"
  );

  useEffect(() => {
    if (userProfile?.displayName && !customerName.trim()) {
      setCustomerName(userProfile.displayName);
    }
  }, [userProfile, customerName]);

  useEffect(() => {
    setLoadingReviews(true);
    setLoadError(null);
    const unsub = subscribeToCustomerReviews(
      (items) => {
        setReviews(items);
        setLoadingReviews(false);
      },
      (err) => {
        console.error("Failed to subscribe to reviews:", err);
        setLoadError("Unable to load customer reviews right now.");
        setLoadingReviews(false);
      }
    );
    return () => unsub();
  }, []);

  const averageRating = useMemo(() => {
    if (reviews.length === 0) return null;
    const sum = reviews.reduce((acc, r) => acc + r.rating, 0);
    return (sum / reviews.length).toFixed(1);
  }, [reviews]);

  const isStudioAdmin = Boolean(
    userProfile?.email && ADMIN_EMAILS.has(userProfile.email)
  );

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const trimmedName = customerName.trim();
    const trimmedQuote = quote.trim();
    if (trimmedName.length < 1) {
      setSubmitError("Please enter your name before submitting.");
      return;
    }
    if (trimmedQuote.length < 4) {
      setSubmitError("Please write a quote of at least 4 characters.");
      return;
    }

    setSubmitting(true);
    try {
      if (!userProfile) {
        const signedInProfile = await onRequireSignIn();
        if (!signedInProfile) {
          setSubmitError("Google verification is required to publish a review.");
          return;
        }
      }

      const created = await createCustomerReview({
        customerName: trimmedName,
        quote: trimmedQuote,
        projectType,
        rating,
      });

      setQuote("");
      setRating(5);
      setJustPublishedId(created.id);
      setTimeout(() => {
        setJustPublishedId((prev) => (prev === created.id ? null : prev));
      }, 4500);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Could not publish your review.";
      if (msg.includes("popup-closed-by-user")) {
        setSubmitError("Sign-in window was closed before publishing your review.");
      } else {
        setSubmitError(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (reviewId: string) => {
    setDeletingId(reviewId);
    try {
      await deleteCustomerReview(reviewId);
    } catch (err) {
      console.error("Failed to remove review:", err);
      setSubmitError("Unable to delete that review right now.");
    } finally {
      setDeletingId(null);
    }
  };

  const activeStarValue = hoverRating ?? rating;

  return (
    <main className="relative isolate overflow-x-clip min-h-[calc(100vh-3.5rem)] bg-[#e9eff6] dark:bg-[#05070a] text-slate-900 dark:text-[#f5f5f7] transition-colors duration-200">
      {/* Diffused studio backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#e9eff6] dark:bg-[#05070a] transition-colors duration-200"
      >
        <img
          src={studioBackdrop}
          alt=""
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover scale-105 opacity-20 dark:opacity-35 blur-md brightness-125 dark:brightness-100 saturate-[0.95] dark:saturate-[1.35] transition-opacity duration-200"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#f5f8fc]/84 via-[#e9f0f7]/72 to-[#dde6f2]/92 dark:from-[#05070a]/74 dark:via-[#05070a]/55 dark:to-[#05070a]/92" />
      </div>

      <div className="mx-auto max-w-[1440px] px-3 sm:px-6 lg:px-8 py-6 sm:py-10 space-y-6 sm:space-y-8">
        {/* Dual-theme Liquid Glass Header */}
        <LiquidGlassSurface as="section" innerClassName="p-6 sm:p-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div className="space-y-2.5 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-[#a1a1aa]">
                <span className="font-medium text-primary">RUDRA EDITS</span>
                <span aria-hidden="true">·</span>
                <span>Permanent Client Voices</span>
              </div>
              <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-[#f5f5f7] text-balance">
                Customer Reviews
              </h1>
              <p className="text-sm sm:text-base text-slate-600 dark:text-[#a1a1aa] leading-relaxed">
                Every customer review stays permanently showcased below with your name and quote in its own highlighted box.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4 sm:gap-6 shrink-0">
              <div className="space-y-0.5">
                <p className="text-[11px] font-mono uppercase tracking-[0.16em] text-slate-500 dark:text-[#8e8e93]">
                  Reviews Published
                </p>
                <p className="font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-[#f5f5f7]">
                  {reviews.length}
                </p>
              </div>
              <div className="h-8 w-px bg-slate-900/10 dark:bg-white/10" aria-hidden="true" />
              <div className="space-y-0.5">
                <p className="text-[11px] font-mono uppercase tracking-[0.16em] text-slate-500 dark:text-[#8e8e93]">
                  Studio Score
                </p>
                <div className="flex items-center gap-1.5">
                  <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                  <span className="font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-[#f5f5f7]">
                    {averageRating ?? "—"}
                  </span>
                  {averageRating && (
                    <span className="text-xs text-slate-500 dark:text-[#8e8e93]">
                      / 5.0
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenOrders}
                className="inline-flex items-center gap-1.5 rounded-[14px] bg-slate-900/[0.06] hover:bg-slate-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-3.5 py-2 text-xs font-medium text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Send className="h-3.5 w-3.5 text-primary" />
                <span>Submit Task</span>
              </button>
            </div>
          </div>
        </LiquidGlassSurface>

        {/* Layout: Submission Form + Highlighted Quote Boxes Wall */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Review Submission Form */}
          <LiquidGlassSurface
            as="section"
            radiusClass="rounded-[24px]"
            className="lg:col-span-4 lg:sticky lg:top-20"
            innerClassName="p-5 sm:p-6 space-y-5"
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-mono text-primary">
                <MessageSquareQuote className="h-4 w-4" />
                <span>Share Your Experience</span>
              </div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-[#f5f5f7]">
                Write a Review
              </h2>
              <p className="text-xs text-slate-600 dark:text-[#a1a1aa] leading-relaxed">
                Add your name and quote—each submission automatically adds a permanent highlighted box to the review wall.
              </p>
            </div>

            <form onSubmit={handleSubmitReview} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="review-customer-name"
                  className="text-xs font-medium text-slate-800 dark:text-[#e5e5ea]"
                >
                  Customer Name
                </label>
                <input
                  id="review-customer-name"
                  type="text"
                  required
                  maxLength={60}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full rounded-[14px] border border-slate-900/[0.1] dark:border-white/[0.12] bg-white/75 dark:bg-white/[0.05] px-3.5 py-2.5 text-sm text-slate-900 dark:text-[#f5f5f7] placeholder:text-slate-400 dark:placeholder:text-[#71717a] focus:outline-none focus:ring-2 focus:ring-primary/40 transition-colors"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3.5">
                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-slate-800 dark:text-[#e5e5ea]">
                    Rating
                  </span>
                  <div
                    className="inline-flex items-center gap-1 rounded-[14px] border border-slate-900/[0.1] dark:border-white/[0.12] bg-white/75 dark:bg-white/[0.05] px-3 py-2"
                    onMouseLeave={() => setHoverRating(null)}
                  >
                    {[1, 2, 3, 4, 5].map((star) => {
                      const filled = star <= activeStarValue;
                      return (
                        <button
                          key={star}
                          type="button"
                          onMouseEnter={() => setHoverRating(star)}
                          onClick={() => setRating(star)}
                          aria-label={`Rate ${star} out of 5 stars`}
                          className="p-0.5 transition-transform duration-150 hover:scale-110 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded"
                        >
                          <Star
                            className={`h-5 w-5 transition-colors ${
                              filled
                                ? "fill-amber-400 text-amber-400"
                                : "text-slate-300 dark:text-zinc-600"
                            }`}
                          />
                        </button>
                      );
                    })}
                    <span className="ml-2 font-mono text-xs tabular-nums text-slate-600 dark:text-[#a1a1aa]">
                      {rating}.0
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="review-project-type"
                    className="text-xs font-medium text-slate-800 dark:text-[#e5e5ea]"
                  >
                    Service Type
                  </label>
                  <select
                    id="review-project-type"
                    value={projectType}
                    onChange={(e) =>
                      setProjectType(e.target.value as ReviewProjectType)
                    }
                    className="w-full rounded-[14px] border border-slate-900/[0.1] dark:border-white/[0.12] bg-white/75 dark:bg-white/[0.05] [color-scheme:light] dark:[color-scheme:dark] px-3.5 py-2.5 text-sm text-slate-900 dark:text-[#f5f5f7] focus:outline-none focus:ring-2 focus:ring-primary/40 transition-colors"
                  >
                    {REVIEW_PROJECT_TYPES.map((type) => (
                      <option
                        key={type}
                        value={type}
                        className="bg-white text-slate-900 dark:bg-zinc-900 dark:text-zinc-100"
                      >
                        {type}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="review-quote"
                    className="text-xs font-medium text-slate-800 dark:text-[#e5e5ea]"
                  >
                    Your Quote
                  </label>
                  <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-[#8e8e93]">
                    {quote.length} / 600
                  </span>
                </div>
                <textarea
                  id="review-quote"
                  required
                  minLength={4}
                  maxLength={600}
                  rows={4}
                  value={quote}
                  onChange={(e) => setQuote(e.target.value)}
                  placeholder="Write what stood out about the edit, color grade, turnaround, or communication..."
                  className="w-full resize-none rounded-[14px] border border-slate-900/[0.1] dark:border-white/[0.12] bg-white/75 dark:bg-white/[0.05] px-3.5 py-2.5 text-sm text-slate-900 dark:text-[#f5f5f7] placeholder:text-slate-400 dark:placeholder:text-[#71717a] focus:outline-none focus:ring-2 focus:ring-primary/40 transition-colors leading-relaxed"
                />
              </div>

              {submitError && (
                <div className="rounded-[14px] border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
                  {submitError}
                </div>
              )}

              {justPublishedId && (
                <div className="flex items-center gap-2 rounded-[14px] border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>
                    Published! Your highlighted review box is now permanently live.
                  </span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-[16px] bg-primary px-4 py-3 text-xs sm:text-sm font-semibold text-primary-foreground shadow-[0_6px_18px_-4px_rgba(225,29,72,0.5)] hover:bg-primary/90 transition-colors cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <Send className="h-4 w-4 shrink-0" />
                <span>
                  {submitting
                    ? "Publishing Review..."
                    : userProfile
                      ? "Publish Review Box"
                      : "Verify with Google & Publish Review"}
                </span>
              </button>

              {!userProfile && (
                <p className="text-[11px] text-slate-500 dark:text-[#8e8e93] leading-relaxed">
                  One-tap Google verification confirms authentic reviews before adding your permanent highlighted box.
                </p>
              )}
            </form>
          </LiquidGlassSurface>

          {/* Highlighted Quote Boxes Wall */}
          <section
            aria-label="Published customer reviews"
            className="lg:col-span-8 space-y-4"
          >
            <div className="flex items-center justify-between gap-3 px-1">
              <h2 className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-[#f5f5f7]">
                Verified Customer Highlights
              </h2>
              <span className="font-mono text-xs text-slate-500 dark:text-[#8e8e93] tabular-nums">
                {reviews.length === 1
                  ? "1 highlighted box"
                  : `${reviews.length} highlighted boxes`}
              </span>
            </div>

            {loadError && (
              <LiquidGlassSurface
                radiusClass="rounded-[22px]"
                innerClassName="p-6 text-sm text-rose-700 dark:text-rose-300"
              >
                {loadError}
              </LiquidGlassSurface>
            )}

            {loadingReviews ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {[0, 1].map((idx) => (
                  <LiquidGlassSurface
                    key={idx}
                    radiusClass="rounded-[24px]"
                    innerClassName="p-6 space-y-4 animate-pulse"
                  >
                    <div className="h-4 w-24 rounded bg-slate-900/10 dark:bg-white/10" />
                    <div className="h-20 rounded-xl bg-slate-900/10 dark:bg-white/10" />
                    <div className="h-4 w-36 rounded bg-slate-900/10 dark:bg-white/10" />
                  </LiquidGlassSurface>
                ))}
              </div>
            ) : reviews.length === 0 ? (
              <LiquidGlassSurface
                radiusClass="rounded-[24px]"
                innerClassName="p-8 sm:p-12 text-center space-y-3"
              >
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  <Quote className="h-6 w-6" />
                </div>
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-[#f5f5f7]">
                  Be the First to Leave a Review
                </h3>
                <p className="mx-auto max-w-md text-xs sm:text-sm text-slate-600 dark:text-[#a1a1aa] leading-relaxed">
                  No customer review boxes have been added yet. Submit your name and quote on the left to display the first permanent highlighted review box.
                </p>
              </LiquidGlassSurface>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {reviews.map((review) => {
                  const canRemove =
                    isStudioAdmin ||
                    Boolean(
                      userProfile?.uid && userProfile.uid === review.authorUid
                    );
                  const isNewlyAdded = review.id === justPublishedId;

                  return (
                    <LiquidGlassSurface
                      key={review.id}
                      as="article"
                      radiusClass="rounded-[24px]"
                      className={
                        isNewlyAdded
                          ? "ring-2 ring-primary/60 transition-all duration-300"
                          : "transition-all duration-200"
                      }
                      innerClassName="h-full flex flex-col justify-between p-5 sm:p-6 space-y-4"
                    >
                      {/* Top Bar: Rating Stars + Service Category */}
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

                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-mono text-primary">
                            {review.projectType}
                          </span>
                          {canRemove && (
                            <button
                              type="button"
                              disabled={deletingId === review.id}
                              onClick={() => handleDelete(review.id)}
                              title="Remove review"
                              aria-label={`Remove review by ${review.customerName}`}
                              className="inline-flex items-center justify-center rounded-lg p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-500/10 dark:text-zinc-500 dark:hover:text-rose-400 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Highlighted Quote Box */}
                      <blockquote className="relative rounded-[18px] bg-gradient-to-br from-rose-500/[0.08] via-white/[0.78] to-sky-500/[0.06] dark:from-rose-500/[0.13] dark:via-white/[0.05] dark:to-sky-400/[0.05] p-4 sm:p-5 shadow-[inset_0_0_0_0.5px_rgba(225,29,72,0.22),inset_0_0.5px_0_rgba(255,255,255,0.92),0_6px_18px_-8px_rgba(15,23,42,0.08)] dark:shadow-[inset_0_0_0_0.5px_rgba(225,29,72,0.28),inset_0_0.5px_0_rgba(255,255,255,0.12),0_8px_20px_-8px_rgba(0,0,0,0.45)]">
                        <Quote
                          aria-hidden="true"
                          className="h-5 w-5 text-primary/60 mb-2"
                        />
                        <p className="text-sm sm:text-[15px] font-medium text-slate-900 dark:text-[#f5f5f7] leading-relaxed break-words">
                          &ldquo;{review.quote}&rdquo;
                        </p>
                      </blockquote>

                      {/* Customer Attribution Footer */}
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
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
};
