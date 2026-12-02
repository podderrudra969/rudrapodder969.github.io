/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { TopNav, type StudioRoute } from "./components/TopNav";
import { LandingView } from "./components/LandingView";
import { EditorWorkspace } from "./components/EditorWorkspace";
import { CloudVaultView } from "./components/CloudVaultView";
import { CustomerOrderView } from "./components/CustomerOrderView";
import { CustomerReviewsView } from "./components/CustomerReviewsView";
import { SupportView } from "./components/SupportView";
import { NotFoundView } from "./components/NotFoundView";
import { AuthModal } from "./components/AuthModal";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { useStudioSocket } from "./hooks/useStudioSocket";
import {
  auth,
  consumePendingGoogleRedirect,
  isStudioAdminEmail,
  loadOrCreateUserProfile,
  signInWithGoogle,
  signOutStudio,
  updateUserProfileInFirestore,
  type StudioRole,
  type StudioUserProfile,
} from "./lib/firebase";
import { BottomAccessDock } from "@/components/ui/bottom-access-dock";
import { LiquidGlassSurface } from "@/components/ui/liquid-glass-surface";
import { Lock } from "lucide-react";
import { downloadStudioMedia } from "./lib/download";
import type { StudioAsset, TimelineClip } from "./types/studio";

const PROTECTED_SERVICE_ROUTES = new Set<StudioRoute>([
  "editor",
  "vault",
  "reviews",
]);

const SERVICE_ROUTE_LABELS: Partial<Record<StudioRoute, string>> = {
  editor: "Live Timeline",
  vault: "Cloud Vault",
  reviews: "Customer Reviews",
};

function getInitialRoomId(): string {
  const params = new URLSearchParams(window.location.search);
  return (
    params.get("room")?.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) ||
    "obsidian-cut"
  );
}

const KNOWN_LEAF_SEGMENTS = new Set([
  "index.html",
  "overview",
  "home",
  "rudra-edits",
  "editor",
  "timeline",
  "live",
  "vault",
  "orders",
  "order",
  "submit",
  "reviews",
  "review",
  "support",
]);

function getBasePrefix(): string {
  const raw = import.meta.env.BASE_URL || "/";
  if (raw !== "./" && raw !== "/") {
    return raw.replace(/\/+$/, "");
  }
  if (typeof window !== "undefined") {
    const host = window.location.hostname.toLowerCase();
    const firstSeg = window.location.pathname
      .split("/")
      .filter(Boolean)[0]
      ?.toLowerCase();
    if (
      firstSeg &&
      !KNOWN_LEAF_SEGMENTS.has(firstSeg) &&
      (host.endsWith(".github.io") || firstSeg.endsWith(".github.io"))
    ) {
      return `/${firstSeg}`;
    }
  }
  return "";
}

function isRelativeAssetDeployment(): boolean {
  return (
    import.meta.env.BASE_URL === "./" ||
    (typeof window !== "undefined" &&
      (Boolean(window.__RUDRA_INLINE_ASSETS__) ||
        (window.location.hostname.toLowerCase().endsWith(".github.io") &&
          (import.meta.env.BASE_URL || "/") === "/"))) ||
    (typeof document !== "undefined" &&
      Boolean(document.querySelector('script[src^="./"]')))
  );
}

function getInitialRoute(): StudioRoute {
  const basePrefix = getBasePrefix();
  let path = window.location.pathname.toLowerCase().replace(/\/+$/, "") || "/";
  if (basePrefix && path.startsWith(basePrefix.toLowerCase())) {
    path = path.slice(basePrefix.length) || "/";
  }
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const params = new URLSearchParams(window.location.search);
  const view = params.get("view")?.toLowerCase();

  if (view !== undefined) {
    if (view === "overview" || view === "home") return "overview";
    if (view === "editor" || view === "timeline" || view === "live") return "editor";
    if (view === "vault") return "vault";
    if (view === "orders" || view === "order" || view === "submit") return "orders";
    if (view === "reviews" || view === "review") return "reviews";
    if (view === "support") return "support";
    return "not-found";
  }

  if (params.get("room")) {
    return "editor";
  }

  if (
    normalizedPath === "/" ||
    normalizedPath === "/index.html" ||
    normalizedPath === "/overview" ||
    normalizedPath === "/home" ||
    normalizedPath === "/rudra-edits"
  ) {
    return "overview";
  }
  if (
    normalizedPath === "/editor" ||
    normalizedPath === "/timeline" ||
    normalizedPath === "/live"
  ) {
    return "editor";
  }
  if (normalizedPath === "/vault") {
    return "vault";
  }
  if (
    normalizedPath === "/orders" ||
    normalizedPath === "/order" ||
    normalizedPath === "/submit"
  ) {
    return "orders";
  }
  if (normalizedPath === "/reviews" || normalizedPath === "/review") {
    return "reviews";
  }
  if (normalizedPath === "/support") {
    return "support";
  }
  return "not-found";
}

export default function App() {
  const [initialRouteAtLoad] = useState<StudioRoute>(() => getInitialRoute());
  const [route, setRoute] = useState<StudioRoute>(initialRouteAtLoad);
  const routeRef = useRef<StudioRoute>(route);
  routeRef.current = route;
  const [hasMountedOverview, setHasMountedOverview] = useState<boolean>(
    () => initialRouteAtLoad === "overview"
  );
  const savedOverviewScrollYRef = useRef<number>(0);
  const prevRouteRef = useRef<StudioRoute>(route);
  const getSavedOverviewScrollY = useCallback(
    () => savedOverviewScrollYRef.current,
    []
  );
  const [roomId, setRoomId] = useState<string>(getInitialRoomId);
  const roomIdRef = useRef<string>(roomId);
  roomIdRef.current = roomId;
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem("rudra_theme_mode") === "dark";
    } catch {
      return false;
    }
  });
  const [userProfile, setUserProfile] = useState<StudioUserProfile | null>(null);
  const userProfileRef = useRef<StudioUserProfile | null>(null);
  userProfileRef.current = userProfile;
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const authLoadingRef = useRef<boolean>(true);
  authLoadingRef.current = authLoading;
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [requiredServiceLabel, setRequiredServiceLabel] = useState<string | null>(null);
  const [pendingService, setPendingService] = useState<{
    route: StudioRoute;
    room?: string;
  } | null>(null);
  const pendingServiceRef = useRef<{ route: StudioRoute; room?: string } | null>(null);
  pendingServiceRef.current = pendingService;
  const pendingDownloadAssetRef = useRef<StudioAsset | null>(null);
  const [overviewScrollProgress, setOverviewScrollProgress] = useState<number>(0);

  const {
    localUser,
    roomState,
    connectionStatus,
    remoteCollaborators,
    updateLocalUserProfile,
    broadcastPresence,
    addClip,
    updateClip,
    deleteClip,
    updateTrack,
    addComment,
    toggleComment,
    deleteComment,
    updateSettings,
    registerLocalAsset,
    removeLocalAsset,
  } = useStudioSocket(roomId);

  useEffect(() => {
    consumePendingGoogleRedirect().catch(() => null);
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        userProfileRef.current = null;
        setUserProfile(null);
        authLoadingRef.current = false;
        setAuthLoading(false);
        return;
      }
      try {
        const profile = await loadOrCreateUserProfile(fbUser);
        userProfileRef.current = profile;
        setUserProfile(profile);
        updateLocalUserProfile(profile.displayName, profile.studioRole);
        try {
          const rawSaved = window.sessionStorage.getItem(
            "rudra_pending_redirect_service"
          );
          if (rawSaved) {
            window.sessionStorage.removeItem("rudra_pending_redirect_service");
            const parsed = JSON.parse(rawSaved) as {
              route?: StudioRoute;
              room?: string;
            };
            if (parsed.route && parsed.route !== "not-found") {
              setPendingService({ route: parsed.route, room: parsed.room });
            }
          }
        } catch {
          // Ignore storage restrictions
        }
      } catch (err) {
        console.error("Failed to sync user profile:", err);
      } finally {
        authLoadingRef.current = false;
        setAuthLoading(false);
      }
    });
    return () => unsub();
  }, [updateLocalUserProfile]);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    try {
      window.localStorage.setItem("rudra_theme_mode", isDark ? "dark" : "light");
    } catch {
      // Ignore storage access restrictions
    }
  }, [isDark]);

  useEffect(() => {
    const onPopState = () => {
      const next = getInitialRoute();
      if (routeRef.current === "overview" && next !== "overview") {
        savedOverviewScrollYRef.current = window.scrollY;
      }
      if (next === "overview") {
        setHasMountedOverview(true);
      }
      setRoute(next);
      setRoomId(getInitialRoomId());
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useLayoutEffect(() => {
    const prev = prevRouteRef.current;
    prevRouteRef.current = route;
    if (prev === route) return;
    if (route === "overview") {
      setHasMountedOverview(true);
    } else {
      window.scrollTo({ top: 0, behavior: "auto" });
    }
  }, [route]);

  const commitRouteNavigation = useCallback(
    (nextRoute: StudioRoute, targetRoom?: string) => {
      if (nextRoute === "not-found") {
        if (routeRef.current === "overview") {
          savedOverviewScrollYRef.current = window.scrollY;
        }
        setRoute("not-found");
        return;
      }
      const cleanRoom = targetRoom
        ? targetRoom.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || "obsidian-cut"
        : roomIdRef.current;
      if (targetRoom) {
        setRoomId(cleanRoom);
      }
      if (routeRef.current === "overview" && nextRoute !== "overview") {
        savedOverviewScrollYRef.current = window.scrollY;
      } else if (routeRef.current === "overview" && nextRoute === "overview") {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
      if (nextRoute === "overview") {
        setHasMountedOverview(true);
      }
      setRoute(nextRoute);
      if (nextRoute !== "overview") {
        setOverviewScrollProgress(0);
      }
      if (isRelativeAssetDeployment()) {
        const currentPath = window.location.pathname || "/";
        const nextUrl =
          nextRoute === "overview"
            ? currentPath
            : nextRoute === "editor"
              ? `${currentPath}?view=editor&room=${encodeURIComponent(cleanRoom)}`
              : `${currentPath}?view=${nextRoute}`;
        if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
          window.history.pushState({}, "", nextUrl);
        }
        return;
      }
      const basePrefix = getBasePrefix();
      const nextUrl =
        nextRoute === "overview"
          ? `${basePrefix}/`
          : nextRoute === "editor"
            ? `${basePrefix}/editor?room=${encodeURIComponent(cleanRoom)}`
            : `${basePrefix}/${nextRoute}`;
      if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
        window.history.pushState({}, "", nextUrl);
      }
    },
    []
  );

  const navigateTo = useCallback(
    (nextRoute: StudioRoute, targetRoom?: string) => {
      if (
        PROTECTED_SERVICE_ROUTES.has(nextRoute) &&
        !userProfileRef.current
      ) {
        setPendingService({ route: nextRoute, room: targetRoom });
        setRequiredServiceLabel(
          SERVICE_ROUTE_LABELS[nextRoute] ?? "Studio Services"
        );
        setAuthModalOpen(true);
        return;
      }
      setPendingService(null);
      setRequiredServiceLabel(null);
      commitRouteNavigation(nextRoute, targetRoom);
    },
    [commitRouteNavigation]
  );

  useEffect(() => {
    if (!authLoading && !userProfile && PROTECTED_SERVICE_ROUTES.has(route)) {
      setPendingService({ route, room: roomIdRef.current });
      setRequiredServiceLabel(SERVICE_ROUTE_LABELS[route] ?? "Studio Services");
      setAuthModalOpen(true);
    }
  }, [authLoading, userProfile, route]);

  useEffect(() => {
    if (userProfile && pendingDownloadAssetRef.current) {
      const assetToDownload = pendingDownloadAssetRef.current;
      pendingDownloadAssetRef.current = null;
      setRequiredServiceLabel(null);
      setAuthModalOpen(false);
      downloadStudioMedia(assetToDownload.url, assetToDownload.name);
    }
    if (userProfile && pendingServiceRef.current) {
      const target = pendingServiceRef.current;
      setPendingService(null);
      setRequiredServiceLabel(null);
      setAuthModalOpen(false);
      commitRouteNavigation(target.route, target.room);
    }
  }, [userProfile, commitRouteNavigation]);

  const handleDownloadVaultAsset = useCallback((asset: StudioAsset) => {
    if (!userProfileRef.current) {
      pendingDownloadAssetRef.current = asset;
      setPendingService(null);
      setRequiredServiceLabel("Vault Video Downloads");
      setAuthModalOpen(true);
      return;
    }
    downloadStudioMedia(asset.url, asset.name);
  }, []);

  const openOverview = useCallback(() => navigateTo("overview"), [navigateTo]);
  const openEditor = useCallback(() => navigateTo("editor"), [navigateTo]);
  const openVault = useCallback(() => navigateTo("vault"), [navigateTo]);
  const openOrders = useCallback(() => navigateTo("orders"), [navigateTo]);
  const openReviews = useCallback(() => navigateTo("reviews"), [navigateTo]);
  const openSupport = useCallback(() => navigateTo("support"), [navigateTo]);
  const openAuthModal = useCallback(() => {
    setRequiredServiceLabel(null);
    setPendingService(null);
    setAuthModalOpen(true);
  }, []);
  const handleGoBack = useCallback(() => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      navigateTo("overview");
    }
  }, [navigateTo]);

  const handleRoomChange = (newRoom: string) => {
    const clean = newRoom.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || "obsidian-cut";
    setRoomId(clean);
    if (isRelativeAssetDeployment()) {
      const currentPath = window.location.pathname || "/";
      const nextUrl =
        route === "editor"
          ? `${currentPath}?view=editor&room=${encodeURIComponent(clean)}`
          : `${currentPath}?room=${encodeURIComponent(clean)}`;
      window.history.replaceState({}, "", nextUrl);
      return;
    }
    const basePrefix = getBasePrefix();
    const nextUrl =
      route === "editor"
        ? `${basePrefix}/editor?room=${encodeURIComponent(clean)}`
        : `${basePrefix}/?room=${encodeURIComponent(clean)}`;
    window.history.replaceState({}, "", nextUrl);
  };

  const handleInsertAssetFromVault = (asset: StudioAsset) => {
    if (!roomState) return;
    const targetTrack = asset.type === "audio" ? "track-a1" : "track-v1";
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

    addClip(newClip);
    navigateTo("editor");
  };

  const handleGoogleSignIn = async (): Promise<StudioUserProfile | null> => {
    if (pendingServiceRef.current) {
      try {
        window.sessionStorage.setItem(
          "rudra_pending_redirect_service",
          JSON.stringify(pendingServiceRef.current)
        );
      } catch {
        // Ignore storage restrictions
      }
    }
    const fbUser = await signInWithGoogle();
    if (!fbUser) {
      return null;
    }
    try {
      window.sessionStorage.removeItem("rudra_pending_redirect_service");
    } catch {
      // Ignore
    }
    const profile = await loadOrCreateUserProfile(fbUser);
    userProfileRef.current = profile;
    setUserProfile(profile);
    updateLocalUserProfile(profile.displayName, profile.studioRole);
    const queued = pendingServiceRef.current;
    if (queued) {
      setPendingService(null);
      setRequiredServiceLabel(null);
      commitRouteNavigation(queued.route, queued.room);
    }
    return profile;
  };

  const handleUpdateAuthProfile = async (
    displayName: string,
    studioRole: StudioRole
  ) => {
    if (!userProfile) return;
    const effectiveRole: StudioRole = isStudioAdminEmail(userProfile.email)
      ? studioRole
      : "Client";
    await updateUserProfileInFirestore(
      userProfile.uid,
      displayName,
      effectiveRole,
      userProfile.photoURL
    );
    const next = { ...userProfile, displayName, studioRole: effectiveRole };
    userProfileRef.current = next;
    setUserProfile(next);
    updateLocalUserProfile(displayName, effectiveRole);
  };

  const handleSignOut = async () => {
    await signOutStudio();
    userProfileRef.current = null;
    setUserProfile(null);
    setPendingService(null);
    setRequiredServiceLabel(null);
    if (PROTECTED_SERVICE_ROUTES.has(route)) {
      commitRouteNavigation("overview");
    }
  };

  const isServiceLocked = PROTECTED_SERVICE_ROUTES.has(route) && !userProfile;

  return (
    <ErrorBoundary>
      <div
        className={`min-h-screen ${
          route === "overview"
            ? "bg-[#05070a] text-[#dfe7e0]"
            : "bg-background text-foreground pb-20 sm:pb-24"
        }`}
      >
        <TopNav
          activeRoute={route}
          userProfile={userProfile}
          isDark={isDark}
          onThemeChange={setIsDark}
          onNavigate={navigateTo}
          onAuthAction={openAuthModal}
        />

      {hasMountedOverview && (
        <div
          className={route === "overview" ? "block" : "hidden"}
          aria-hidden={route !== "overview"}
        >
          <LandingView
            isActive={route === "overview"}
            skipPreloader={initialRouteAtLoad !== "overview"}
            getRestoreScrollY={getSavedOverviewScrollY}
            assetCount={roomState?.assets.length ?? 5}
            collaboratorCount={(roomState?.collaborators.length ?? 1)}
            vaultVideos={roomState?.assets.filter((a) => a.type === "video")}
            onOpenEditor={openEditor}
            onOpenVault={openVault}
            onOpenOrders={openOrders}
            onOpenReviews={openReviews}
            onOpenSupport={openSupport}
            onDownloadVideo={handleDownloadVaultAsset}
            onScrollProgressChange={setOverviewScrollProgress}
          />
        </div>
      )}

      {isServiceLocked && (
        <main className="min-h-[calc(100vh-3.5rem)] flex items-center justify-center bg-[#e9eff6] dark:bg-[#05070a] px-4 py-12 transition-colors duration-200">
          <LiquidGlassSurface
            as="section"
            radiusClass="rounded-[24px]"
            className="w-full max-w-md"
            innerClassName="p-7 sm:p-8 text-center space-y-5"
          >
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-[14px] bg-slate-900/[0.06] dark:bg-white/[0.08] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.12)]">
              <Lock className="h-5 w-5 text-slate-800 dark:text-[#f5f5f7]" />
            </div>
            {authLoading ? (
              <div className="space-y-2">
                <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-[#f5f5f7]">
                  Checking Studio Session
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-[#a1a1aa]">
                  Verifying your account before opening {SERVICE_ROUTE_LABELS[route] ?? "this service"}...
                </p>
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-[#f5f5f7]">
                    Sign in first
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-[#a1a1aa] leading-relaxed">
                    Sign in with your Google account to unlock{" "}
                    <span className="font-medium text-slate-900 dark:text-[#f5f5f7]">
                      {SERVICE_ROUTE_LABELS[route] ?? "Studio Services"}
                    </span>{" "}
                    and every feature on RUDRA EDITS.
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setRequiredServiceLabel(
                        SERVICE_ROUTE_LABELS[route] ?? "Studio Services"
                      );
                      setPendingService({ route, room: roomIdRef.current });
                      setAuthModalOpen(true);
                    }}
                    className="w-full sm:w-auto rounded-[14px] bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-100 px-5 py-2.5 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                  >
                    Sign In with Google
                  </button>
                  <button
                    type="button"
                    onClick={() => commitRouteNavigation("overview")}
                    className="w-full sm:w-auto rounded-[14px] bg-slate-900/[0.06] hover:bg-slate-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-4 py-2.5 text-xs sm:text-sm font-medium text-slate-700 dark:text-[#d4d4d8] transition-colors cursor-pointer"
                  >
                    Back to Overview
                  </button>
                </div>
              </>
            )}
          </LiquidGlassSurface>
        </main>
      )}

      {!isServiceLocked && route === "editor" && (
        roomState ? (
          <EditorWorkspace
            roomState={roomState}
            localUser={localUser}
            connectionStatus={connectionStatus}
            remoteCollaborators={remoteCollaborators}
            isDark={isDark}
            onToggleTheme={() => setIsDark((d) => !d)}
            onChangeRoom={handleRoomChange}
            onUpdateProfile={updateLocalUserProfile}
            onBroadcastPresence={broadcastPresence}
            onAddClip={addClip}
            onUpdateClip={updateClip}
            onDeleteClip={deleteClip}
            onUpdateTrack={updateTrack}
            onAddComment={addComment}
            onToggleComment={toggleComment}
            onDeleteComment={deleteComment}
            onUpdateSettings={updateSettings}
            onOpenVault={() => navigateTo("vault")}
            isStudioAdmin={isStudioAdminEmail(userProfile?.email)}
          />
        ) : (
          <div className="mx-auto max-w-[1440px] px-6 py-16 text-center text-sm text-muted-foreground">
            Loading collaborative studio session...
          </div>
        )
      )}

      {!isServiceLocked && route === "vault" && (
        <CloudVaultView
          assets={roomState?.assets ?? []}
          uploaderName={localUser.name}
          onAssetUploaded={registerLocalAsset}
          onAssetDeleted={removeLocalAsset}
          onInsertToTimeline={handleInsertAssetFromVault}
          onDownloadAsset={handleDownloadVaultAsset}
        />
      )}

      {!isServiceLocked && route === "orders" && (
        <CustomerOrderView
          defaultName={userProfile?.displayName ?? ""}
          defaultEmail={userProfile?.email ?? ""}
          currentUserUid={userProfile?.uid ?? ""}
          isStudioAdmin={isStudioAdminEmail(userProfile?.email)}
          onOrderAssetsCreated={(created) => {
            for (const asset of created) {
              if (asset.url) registerLocalAsset(asset);
            }
          }}
          onOpenAssetsInTimeline={(orderAssets) => {
            let offset =
              roomState?.clips.length
                ? Math.max(
                    ...roomState.clips.map((c) => c.startSec + c.durationSec)
                  )
                : 0;
            for (const asset of orderAssets) {
              registerLocalAsset(asset);
              const dur = Math.min(Math.max(asset.durationSec, 3), 15);
              addClip({
                id: `clip-${crypto.randomUUID().slice(0, 8)}`,
                assetId: asset.id,
                trackId: asset.type === "audio" ? "track-a1" : "track-v1",
                label: asset.name.slice(0, 32),
                type: asset.type,
                startSec: Number(offset.toFixed(2)),
                durationSec: dur,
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
              });
              offset += dur;
            }
            navigateTo("editor");
          }}
        />
      )}

      {!isServiceLocked && route === "reviews" && (
        <CustomerReviewsView
          userProfile={userProfile}
          onRequireSignIn={handleGoogleSignIn}
          onOpenOrders={openOrders}
        />
      )}

      {route === "support" && (
        <SupportView
          onOpenOrders={openOrders}
          onOpenEditor={openEditor}
          onOpenVault={openVault}
          onOpenReviews={openReviews}
        />
      )}

      {route === "not-found" && (
        <NotFoundView
          attemptedPath={`${window.location.pathname}${window.location.search}`}
          onGoHome={openOverview}
          onGoBack={handleGoBack}
          onOpenEditor={openEditor}
          onOpenVault={openVault}
          onOpenOrders={openOrders}
          onOpenSupport={openSupport}
          onOpenReviews={openReviews}
        />
      )}

        <BottomAccessDock
          activeRoute={route}
          onNavigate={navigateTo}
          scrollProgress={route === "overview" ? overviewScrollProgress : undefined}
        />

        <AuthModal
          open={authModalOpen}
          userProfile={userProfile}
          authLoading={authLoading}
          requiredServiceLabel={requiredServiceLabel}
          onClose={() => {
            setAuthModalOpen(false);
            pendingDownloadAssetRef.current = null;
            if (!PROTECTED_SERVICE_ROUTES.has(route)) {
              setPendingService(null);
              setRequiredServiceLabel(null);
            }
          }}
          onGoogleSignIn={async () => {
            await handleGoogleSignIn();
          }}
          onUpdateProfile={handleUpdateAuthProfile}
          onSignOut={handleSignOut}
        />
      </div>
    </ErrorBoundary>
  );
}
