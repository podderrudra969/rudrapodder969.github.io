/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { TopNav, type StudioRoute } from "./components/TopNav";
import { LandingView } from "./components/LandingView";
import { EditorWorkspace } from "./components/EditorWorkspace";
import { CloudVaultView } from "./components/CloudVaultView";
import { CustomerOrderView } from "./components/CustomerOrderView";
import { SupportView } from "./components/SupportView";
import { NotFoundView } from "./components/NotFoundView";
import { AuthModal } from "./components/AuthModal";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { useStudioSocket } from "./hooks/useStudioSocket";
import {
  auth,
  loadOrCreateUserProfile,
  signInWithGoogle,
  signOutStudio,
  updateUserProfileInFirestore,
  type StudioRole,
  type StudioUserProfile,
} from "./lib/firebase";
import { BottomAccessDock } from "@/components/ui/bottom-access-dock";
import type { StudioAsset, TimelineClip } from "./types/studio";

function getInitialRoomId(): string {
  const params = new URLSearchParams(window.location.search);
  return (
    params.get("room")?.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) ||
    "obsidian-cut"
  );
}

function getBasePrefix(): string {
  const raw = import.meta.env.BASE_URL || "/";
  if (raw === "./" || raw === "/") return "";
  return raw.replace(/\/+$/, "");
}

function isRelativeAssetDeployment(): boolean {
  return (
    import.meta.env.BASE_URL === "./" ||
    (typeof window !== "undefined" &&
      (Boolean(window.__RUDRA_INLINE_ASSETS__) ||
        (window.location.hostname.toLowerCase().endsWith(".github.io") &&
          getBasePrefix() === ""))) ||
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
  if (normalizedPath === "/support") {
    return "support";
  }
  return "not-found";
}

export default function App() {
  const [route, setRoute] = useState<StudioRoute>(getInitialRoute);
  const [roomId, setRoomId] = useState<string>(getInitialRoomId);
  const roomIdRef = useRef<string>(roomId);
  roomIdRef.current = roomId;
  const [isDark, setIsDark] = useState<boolean>(true);
  const [userProfile, setUserProfile] = useState<StudioUserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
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
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setUserProfile(null);
        setAuthLoading(false);
        return;
      }
      try {
        const profile = await loadOrCreateUserProfile(fbUser);
        setUserProfile(profile);
        updateLocalUserProfile(profile.displayName, profile.studioRole);
      } catch (err) {
        console.error("Failed to sync user profile:", err);
      } finally {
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
  }, [isDark]);

  useEffect(() => {
    const onPopState = () => {
      setRoute(getInitialRoute());
      setRoomId(getInitialRoomId());
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const navigateTo = useCallback((nextRoute: StudioRoute, targetRoom?: string) => {
    if (nextRoute === "not-found") {
      setRoute("not-found");
      return;
    }
    const cleanRoom = targetRoom
      ? targetRoom.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || "obsidian-cut"
      : roomIdRef.current;
    if (targetRoom) {
      setRoomId(cleanRoom);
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
  }, []);

  const openOverview = useCallback(() => navigateTo("overview"), [navigateTo]);
  const openEditor = useCallback(() => navigateTo("editor"), [navigateTo]);
  const openVault = useCallback(() => navigateTo("vault"), [navigateTo]);
  const openOrders = useCallback(() => navigateTo("orders"), [navigateTo]);
  const openSupport = useCallback(() => navigateTo("support"), [navigateTo]);
  const openAuthModal = useCallback(() => setAuthModalOpen(true), []);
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

  const handleGoogleSignIn = async () => {
    const fbUser = await signInWithGoogle();
    const profile = await loadOrCreateUserProfile(fbUser);
    setUserProfile(profile);
    updateLocalUserProfile(profile.displayName, profile.studioRole);
  };

  const handleUpdateAuthProfile = async (
    displayName: string,
    studioRole: StudioRole
  ) => {
    if (!userProfile) return;
    await updateUserProfileInFirestore(
      userProfile.uid,
      displayName,
      studioRole,
      userProfile.photoURL
    );
    const next = { ...userProfile, displayName, studioRole };
    setUserProfile(next);
    updateLocalUserProfile(displayName, studioRole);
  };

  const handleSignOut = async () => {
    await signOutStudio();
    setUserProfile(null);
  };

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
          onNavigate={navigateTo}
          onAuthAction={openAuthModal}
        />

      {route === "overview" && (
        <LandingView
          assetCount={roomState?.assets.length ?? 5}
          collaboratorCount={(roomState?.collaborators.length ?? 1)}
          vaultVideos={roomState?.assets.filter((a) => a.type === "video")}
          onOpenEditor={openEditor}
          onOpenVault={openVault}
          onOpenOrders={openOrders}
          onOpenSupport={openSupport}
          onScrollProgressChange={setOverviewScrollProgress}
        />
      )}

      {route === "editor" && (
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
          />
        ) : (
          <div className="mx-auto max-w-[1440px] px-6 py-16 text-center text-sm text-muted-foreground">
            Loading collaborative studio session...
          </div>
        )
      )}

      {route === "vault" && (
        <CloudVaultView
          assets={roomState?.assets ?? []}
          uploaderName={localUser.name}
          onAssetUploaded={registerLocalAsset}
          onAssetDeleted={removeLocalAsset}
          onInsertToTimeline={handleInsertAssetFromVault}
        />
      )}

      {route === "orders" && (
        <CustomerOrderView
          defaultName={userProfile?.displayName ?? ""}
          defaultEmail={userProfile?.email ?? ""}
          onOrderAssetsCreated={(created) => {
            for (const asset of created) registerLocalAsset(asset);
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

      {route === "support" && (
        <SupportView
          onOpenOrders={openOrders}
          onOpenEditor={openEditor}
          onOpenVault={openVault}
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
          onClose={() => setAuthModalOpen(false)}
          onGoogleSignIn={handleGoogleSignIn}
          onUpdateProfile={handleUpdateAuthProfile}
          onSignOut={handleSignOut}
        />
      </div>
    </ErrorBoundary>
  );
}
