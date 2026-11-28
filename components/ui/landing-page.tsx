import React, { useEffect, useRef, useState, useCallback, useMemo } from "react";
import Globe from "@/components/ui/globe";
import { cn } from "@/lib/utils";

// Reusable ScrollGlobe component following shadcn/ui patterns
export interface ScrollGlobeSection {
  id: string;
  badge?: string;
  title: string;
  subtitle?: string;
  description: string;
  align?: "left" | "center" | "right";
  features?: { title: string; description: string }[];
  actions?: { label: string; variant: "primary" | "secondary"; onClick?: () => void }[];
}

export interface ScrollGlobeProps {
  sections: ScrollGlobeSection[];
  globeConfig?: {
    positions: {
      top: string;
      left: string;
      scale: number;
    }[];
  };
  onScrollProgressChange?: (progress: number) => void;
  className?: string;
}

const defaultGlobeConfig = {
  positions: [
    { top: "50%", left: "75%", scale: 1.4 },  // Hero: Right side, balanced
    { top: "25%", left: "50%", scale: 0.9 },  // Innovation: Top side, subtle
    { top: "15%", left: "90%", scale: 2 },    // Discovery: Left side, medium
    { top: "50%", left: "50%", scale: 1.8 },  // Future: Center, large backdrop
  ],
};

// Parse percentage string to number
const parsePercent = (str: string): number => parseFloat(str.replace("%", ""));

export function ScrollGlobe({
  sections,
  globeConfig = defaultGlobeConfig,
  onScrollProgressChange,
  className,
}: ScrollGlobeProps) {
  const [activeSection, setActiveSection] = useState(0);
  const [globeTransform, setGlobeTransform] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef<(HTMLElement | null)[]>([]);
  const animationFrameId = useRef<number | undefined>(undefined);

  // Pre-calculate positions for performance
  const calculatedPositions = useMemo(() => {
    return globeConfig.positions.map((pos) => ({
      top: parsePercent(pos.top),
      left: parsePercent(pos.left),
      scale: pos.scale,
    }));
  }, [globeConfig.positions]);

  // Simple, direct scroll tracking
  const updateScrollPosition = useCallback(() => {
    const scrollTop = window.pageYOffset;
    const docHeight = Math.max(
      document.documentElement.scrollHeight - window.innerHeight,
      1
    );
    const progress = Math.min(Math.max(scrollTop / docHeight, 0), 1);

    onScrollProgressChange?.(progress);

    // Simple section detection
    const viewportCenter = window.innerHeight / 2;
    let newActiveSection = 0;
    let minDistance = Infinity;

    sectionRefs.current.forEach((ref, index) => {
      if (ref) {
        const rect = ref.getBoundingClientRect();
        const sectionCenter = rect.top + rect.height / 2;
        const distance = Math.abs(sectionCenter - viewportCenter);

        if (distance < minDistance) {
          minDistance = distance;
          newActiveSection = index;
        }
      }
    });

    // Direct position update - no interpolation
    const currentPos =
      calculatedPositions[newActiveSection] ?? calculatedPositions[0];
    if (currentPos) {
      const transform = `translate3d(${currentPos.left}vw, ${currentPos.top}vh, 0) translate3d(-50%, -50%, 0) scale3d(${currentPos.scale}, ${currentPos.scale}, 1)`;
      setGlobeTransform(transform);
    }

    setActiveSection(newActiveSection);
  }, [calculatedPositions, onScrollProgressChange]);

  // Throttled scroll handler with RAF
  useEffect(() => {
    let ticking = false;

    const handleScroll = () => {
      if (!ticking) {
        animationFrameId.current = requestAnimationFrame(() => {
          updateScrollPosition();
          ticking = false;
        });
        ticking = true;
      }
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    updateScrollPosition();

    return () => {
      window.removeEventListener("scroll", handleScroll);
      if (animationFrameId.current !== undefined) {
        cancelAnimationFrame(animationFrameId.current);
      }
    };
  }, [updateScrollPosition]);

  // Initial globe position
  useEffect(() => {
    const initialPos = calculatedPositions[0];
    if (initialPos) {
      const initialTransform = `translate3d(${initialPos.left}vw, ${initialPos.top}vh, 0) translate3d(-50%, -50%, 0) scale3d(${initialPos.scale}, ${initialPos.scale}, 1)`;
      setGlobeTransform(initialTransform);
    }
  }, [calculatedPositions]);

  return (
    <div
      ref={containerRef}
      className={cn(
        "relative w-full max-w-screen overflow-x-hidden min-h-screen bg-background text-foreground",
        className
      )}
    >
      {/* Enhanced Navigation with auto-hiding labels - Fully Responsive */}
      <div className="hidden sm:flex fixed right-2 sm:right-4 lg:right-8 top-1/2 -translate-y-1/2 z-40">
        <div className="space-y-3 sm:space-y-4 lg:space-y-6">
          {sections.map((section, index) => (
            <div key={section.id} className="relative group">
              <div
                className={cn(
                  "nav-label absolute right-5 sm:right-6 lg:right-8 top-1/2 -translate-y-1/2",
                  "px-2 sm:px-3 lg:px-4 py-1 sm:py-1.5 lg:py-2 rounded-md sm:rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap",
                  "bg-background/95 backdrop-blur-md border border-border/60 shadow-xl z-50 pointer-events-none",
                  activeSection === index
                    ? "animate-fadeOut"
                    : "opacity-0 group-hover:opacity-100 transition-opacity duration-200"
                )}
              >
                <span className="text-xs sm:text-sm">
                  {section.badge || `Section ${index + 1}`}
                </span>
              </div>

              <button
                type="button"
                onClick={() => {
                  sectionRefs.current[index]?.scrollIntoView({
                    behavior: "smooth",
                    block: "center",
                  });
                }}
                className={cn(
                  "relative w-2.5 h-2.5 lg:w-3 lg:h-3 rounded-full border-2 transition-all duration-300 hover:scale-125",
                  activeSection === index
                    ? "bg-primary border-primary shadow-lg"
                    : "bg-transparent border-muted-foreground/40 hover:border-primary/60 hover:bg-primary/10"
                )}
                aria-label={`Go to ${section.badge || `section ${index + 1}`}`}
              />
            </div>
          ))}
        </div>

        <div className="absolute left-1/2 top-0 bottom-0 w-px bg-gradient-to-b from-transparent via-primary/20 to-transparent -translate-x-1/2 -z-10" />
      </div>

      {/* Ultra-smooth Globe with responsive scaling */}
      <div
        className="fixed z-10 pointer-events-none will-change-transform transition-all duration-[1400ms] ease-[cubic-bezier(0.23,1,0.32,1)]"
        style={{
          transform: globeTransform,
          filter: `opacity(${activeSection === 3 ? 0.35 : 0.78})`,
        }}
      >
        <div className="scale-75 sm:scale-90 lg:scale-100">
          <Globe />
        </div>
      </div>

      {/* Dynamic sections - fully responsive */}
      {sections.map((section, index) => (
        <section
          key={section.id}
          ref={(el) => {
            sectionRefs.current[index] = el;
          }}
          className={cn(
            "relative min-h-screen flex flex-col justify-center px-4 sm:px-6 md:px-8 lg:px-16 z-20 py-16 sm:py-20",
            "w-full max-w-full overflow-hidden",
            section.align === "center" && "items-center text-center",
            section.align === "right" && "items-end text-right",
            section.align !== "center" &&
              section.align !== "right" &&
              "items-start text-left"
          )}
        >
          <div
            className={cn(
              "w-full max-w-sm sm:max-w-lg md:max-w-2xl lg:max-w-4xl will-change-transform transition-all duration-700",
              "opacity-100 translate-y-0"
            )}
          >
            {section.badge && (
              <p className="text-xs font-medium tracking-wider text-primary mb-3">
                {section.badge}
              </p>
            )}

            <h1
              className={cn(
                "font-display font-bold mb-6 sm:mb-8 leading-[1.08] tracking-tight text-balance",
                index === 0
                  ? "text-4xl sm:text-5xl md:text-6xl lg:text-7xl"
                  : "text-3xl sm:text-4xl md:text-5xl lg:text-6xl"
              )}
            >
              {section.subtitle ? (
                <div className="space-y-1 sm:space-y-2">
                  <div className="text-foreground">{section.title}</div>
                  <div className="text-muted-foreground text-[0.62em] font-medium tracking-tight">
                    {section.subtitle}
                  </div>
                </div>
              ) : (
                <div className="text-foreground">{section.title}</div>
              )}
            </h1>

            <div
              className={cn(
                "text-muted-foreground leading-relaxed mb-8 sm:mb-10 text-base sm:text-lg lg:text-xl font-normal max-w-2xl",
                section.align === "center" && "mx-auto text-center"
              )}
            >
              <p className="mb-3 sm:mb-4">{section.description}</p>
            </div>

            {section.features && (
              <div className="grid sm:grid-cols-3 gap-4 mb-8 sm:mb-10 text-left">
                {section.features.map((feature) => (
                  <div
                    key={feature.title}
                    className={cn(
                      "p-5 rounded-xl border border-border bg-card/85 backdrop-blur-md transition-colors duration-200",
                      "hover:border-primary/40"
                    )}
                  >
                    <div className="space-y-1.5 min-w-0">
                      <h3 className="font-semibold text-card-foreground text-base">
                        {feature.title}
                      </h3>
                      <p className="text-muted-foreground leading-relaxed text-sm">
                        {feature.description}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {section.actions && (
              <div
                className={cn(
                  "flex flex-col sm:flex-row flex-wrap gap-3 sm:gap-4",
                  section.align === "center" && "justify-center",
                  section.align === "right" && "justify-end",
                  (!section.align || section.align === "left") && "justify-start"
                )}
              >
                {section.actions.map((action) => (
                  <button
                    key={action.label}
                    type="button"
                    onClick={action.onClick}
                    className={cn(
                      "px-6 py-3 rounded-lg font-medium transition-all duration-200 text-sm whitespace-nowrap shrink-0",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 w-full sm:w-auto cursor-pointer",
                      action.variant === "primary"
                        ? "bg-primary text-primary-foreground hover:bg-primary/90 shadow-sm"
                        : "border border-border bg-background/70 backdrop-blur-sm hover:bg-accent text-foreground"
                    )}
                  >
                    {action.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}

// Default Demo component showcasing the ScrollGlobe
export default function GlobeScrollDemo() {
  const demoSections: ScrollGlobeSection[] = [
    {
      id: "hero",
      badge: "Global Post-Production",
      title: "Cut Together",
      subtitle: "From Any Suite on Earth",
      description:
        "RUDRA EDITS unifies multi-track video editing, frame-accurate WebSocket collaboration, and high-resolution cloud asset storage in one browser-native workspace.",
      align: "left",
      actions: [
        {
          label: "Open Timeline Studio",
          variant: "primary",
          onClick: () => console.log("Open studio"),
        },
        {
          label: "Browse Cloud Vault",
          variant: "secondary",
          onClick: () => console.log("Open vault"),
        },
      ],
    },
    {
      id: "innovation",
      badge: "Live Synchronization",
      title: "Frame-Accurate Collaboration",
      description:
        "Watch assistant editors trim B-roll, colorists refine exposure curves, and directors drop timecode notes in real time with sub-frame WebSocket state sync.",
      align: "center",
    },
    {
      id: "discovery",
      badge: "Cloud Asset Vault",
      title: "RAW & ProRes",
      subtitle: "Streamed Instantly",
      description:
        "Upload camera originals up to 4K DCI directly into your studio vault. Stream instant range-requested playback into your shared timeline without waiting on file transfers.",
      align: "left",
      features: [
        {
          title: "01. Instant Range Streaming",
          description:
            "Byte-range HTTP delivery lets distributed editors scrub 4K masters directly from the cloud vault.",
        },
        {
          title: "02. Shared Timeline Locks",
          description:
            "Track-level locking, live playhead cursors, and optimistic conflict-free edits across rooms.",
        },
        {
          title: "03. Browser Master Render",
          description:
            "Composite multi-track video, color grades, and lower-thirds straight to downloadable WebM masters.",
        },
      ],
    },
    {
      id: "future",
      badge: "Ready for Delivery",
      title: "One Vault",
      subtitle: "Every Cut Preserved",
      description:
        "Keep every revision, color grade, and timecode review thread anchored to your studio storage so remote post teams finish faster.",
      align: "center",
      actions: [
        {
          label: "Launch Collaborative Cut",
          variant: "primary",
          onClick: () => console.log("Launch cut"),
        },
        {
          label: "Inspect Asset Storage",
          variant: "secondary",
          onClick: () => console.log("Inspect vault"),
        },
      ],
    },
  ];

  return (
    <ScrollGlobe
      sections={demoSections}
      className="bg-background"
    />
  );
}
