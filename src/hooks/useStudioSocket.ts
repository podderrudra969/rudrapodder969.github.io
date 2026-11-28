import { useEffect, useRef, useState, useCallback } from "react";
import type {
  Collaborator,
  ProjectRoomState,
  ProjectSettings,
  ReviewComment,
  StudioAsset,
  TimelineClip,
  TimelineTrack,
  WSClientMessage,
  WSServerMessage,
} from "../types/studio";
import { apiUrl, wsUrl } from "../lib/api";

export interface LocalUser {
  id: string;
  name: string;
  role: string;
  color: string;
}

const COLLABORATOR_COLORS = [
  "#e11d48",
  "#0ea5e9",
  "#10b981",
  "#f59e0b",
  "#8b5cf6",
  "#ec4899",
];

function getOrCreateLocalUser(): LocalUser {
  try {
    const saved = sessionStorage.getItem("rudra-studio-user");
    if (saved) {
      return JSON.parse(saved) as LocalUser;
    }
  } catch {
    // ignore storage access issues
  }
  const suffix = Math.floor(100 + Math.random() * 899);
  const user: LocalUser = {
    id: `editor-${crypto.randomUUID().slice(0, 8)}`,
    name: `Editor ${suffix}`,
    role: "Lead Editor",
    color: COLLABORATOR_COLORS[suffix % COLLABORATOR_COLORS.length],
  };
  try {
    sessionStorage.setItem("rudra-studio-user", JSON.stringify(user));
  } catch {
    // ignore
  }
  return user;
}

export function useStudioSocket(roomId: string) {
  const [localUser, setLocalUser] = useState<LocalUser>(() => getOrCreateLocalUser());
  const [roomState, setRoomState] = useState<ProjectRoomState | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<"connecting" | "connected" | "reconnecting">("connecting");

  const wsRef = useRef<WebSocket | null>(null);
  const queueRef = useRef<WSClientMessage[]>([]);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const localUserRef = useRef(localUser);
  localUserRef.current = localUser;

  const sendMessage = useCallback((msg: WSClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    } else {
      queueRef.current.push(msg);
    }
  }, []);

  // Fetch initial REST state immediately so UI renders without waiting for WS handshake
  useEffect(() => {
    let cancelled = false;
    fetch(apiUrl(`/api/rooms/${encodeURIComponent(roomId)}`))
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ProjectRoomState | null) => {
        if (!cancelled && data) {
          setRoomState((prev) => prev ?? data);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [roomId]);

  useEffect(() => {
    let closedByEffect = false;

    const connect = () => {
      if (closedByEffect) return;
      const ws = new WebSocket(wsUrl("/ws"));
      wsRef.current = ws;

      ws.onopen = () => {
        if (closedByEffect) {
          ws.close();
          return;
        }
        setConnectionStatus("connected");
        ws.send(
          JSON.stringify({
            type: "room:join",
            roomId,
            user: localUserRef.current,
          } satisfies WSClientMessage)
        );
        while (queueRef.current.length > 0) {
          const queued = queueRef.current.shift();
          if (queued) ws.send(JSON.stringify(queued));
        }
      };

      ws.onmessage = (event) => {
        let msg: WSServerMessage;
        try {
          msg = JSON.parse(event.data as string) as WSServerMessage;
        } catch {
          return;
        }

        switch (msg.type) {
          case "room:state":
            setRoomState(msg.state);
            break;

          case "presence:list":
            setRoomState((prev) =>
              prev ? { ...prev, collaborators: msg.collaborators } : prev
            );
            break;

          case "clip:added":
            setRoomState((prev) => {
              if (!prev) return prev;
              if (prev.clips.some((c) => c.id === msg.clip.id)) return prev;
              const endSec = msg.clip.startSec + msg.clip.durationSec;
              return {
                ...prev,
                clips: [...prev.clips, msg.clip],
                settings:
                  endSec > prev.settings.durationSec
                    ? { ...prev.settings, durationSec: Math.ceil(endSec + 4) }
                    : prev.settings,
              };
            });
            break;

          case "clip:updated":
            setRoomState((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                clips: prev.clips.map((c) =>
                  c.id === msg.clipId ? { ...c, ...msg.patch } : c
                ),
              };
            });
            break;

          case "clip:deleted":
            setRoomState((prev) =>
              prev
                ? { ...prev, clips: prev.clips.filter((c) => c.id !== msg.clipId) }
                : prev
            );
            break;

          case "track:updated":
            setRoomState((prev) =>
              prev
                ? {
                    ...prev,
                    tracks: prev.tracks.map((t) =>
                      t.id === msg.trackId ? { ...t, ...msg.patch } : t
                    ),
                  }
                : prev
            );
            break;

          case "comment:added":
            setRoomState((prev) => {
              if (!prev) return prev;
              if (prev.comments.some((c) => c.id === msg.comment.id)) return prev;
              return { ...prev, comments: [msg.comment, ...prev.comments] };
            });
            break;

          case "comment:toggled":
            setRoomState((prev) =>
              prev
                ? {
                    ...prev,
                    comments: prev.comments.map((c) =>
                      c.id === msg.commentId ? { ...c, resolved: msg.resolved } : c
                    ),
                  }
                : prev
            );
            break;

          case "comment:deleted":
            setRoomState((prev) =>
              prev
                ? {
                    ...prev,
                    comments: prev.comments.filter((c) => c.id !== msg.commentId),
                  }
                : prev
            );
            break;

          case "asset:created":
            setRoomState((prev) => {
              if (!prev) return prev;
              if (prev.assets.some((a) => a.id === msg.asset.id)) return prev;
              return { ...prev, assets: [msg.asset, ...prev.assets] };
            });
            break;

          case "asset:deleted":
            setRoomState((prev) =>
              prev
                ? {
                    ...prev,
                    assets: prev.assets.filter((a) => a.id !== msg.assetId),
                  }
                : prev
            );
            break;

          case "project:settings_updated":
            setRoomState((prev) =>
              prev ? { ...prev, settings: { ...prev.settings, ...msg.patch } } : prev
            );
            break;
        }
      };

      ws.onclose = () => {
        if (closedByEffect) return;
        setConnectionStatus("reconnecting");
        reconnectTimerRef.current = setTimeout(connect, 1500);
      };
    };

    connect();

    return () => {
      closedByEffect = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, [roomId]);

  const updateLocalUserProfile = useCallback(
    (name: string, role: string) => {
      const updated = { ...localUserRef.current, name, role };
      setLocalUser(updated);
      try {
        sessionStorage.setItem("rudra-studio-user", JSON.stringify(updated));
      } catch {
        // ignore
      }
      sendMessage({
        type: "presence:update",
        roomId,
        userId: updated.id,
        playheadSec: 0,
        isPlaying: false,
        name: updated.name,
        role: updated.role,
      });
    },
    [roomId, sendMessage]
  );

  const broadcastPresence = useCallback(
    (playheadSec: number, isPlaying: boolean, activeTrackId?: string) => {
      sendMessage({
        type: "presence:update",
        roomId,
        userId: localUserRef.current.id,
        playheadSec,
        isPlaying,
        activeTrackId,
        name: localUserRef.current.name,
        role: localUserRef.current.role,
      });
    },
    [roomId, sendMessage]
  );

  const addClip = useCallback(
    (clip: TimelineClip) => {
      setRoomState((prev) => {
        if (!prev || prev.clips.some((c) => c.id === clip.id)) return prev;
        const endSec = clip.startSec + clip.durationSec;
        return {
          ...prev,
          clips: [...prev.clips, clip],
          settings:
            endSec > prev.settings.durationSec
              ? { ...prev.settings, durationSec: Math.ceil(endSec + 4) }
              : prev.settings,
        };
      });
      sendMessage({ type: "clip:add", roomId, clip });
    },
    [roomId, sendMessage]
  );

  const updateClip = useCallback(
    (clipId: string, patch: Partial<TimelineClip>) => {
      setRoomState((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          clips: prev.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)),
        };
      });
      sendMessage({ type: "clip:update", roomId, clipId, patch });
    },
    [roomId, sendMessage]
  );

  const deleteClip = useCallback(
    (clipId: string) => {
      setRoomState((prev) =>
        prev ? { ...prev, clips: prev.clips.filter((c) => c.id !== clipId) } : prev
      );
      sendMessage({ type: "clip:delete", roomId, clipId });
    },
    [roomId, sendMessage]
  );

  const updateTrack = useCallback(
    (trackId: string, patch: Partial<TimelineTrack>) => {
      setRoomState((prev) =>
        prev
          ? {
              ...prev,
              tracks: prev.tracks.map((t) =>
                t.id === trackId ? { ...t, ...patch } : t
              ),
            }
          : prev
      );
      sendMessage({ type: "track:update", roomId, trackId, patch });
    },
    [roomId, sendMessage]
  );

  const addComment = useCallback(
    (timecodeSec: number, text: string) => {
      const comment: ReviewComment = {
        id: `cmt-${crypto.randomUUID().slice(0, 8)}`,
        timecodeSec,
        authorId: localUserRef.current.id,
        authorName: localUserRef.current.name,
        authorRole: localUserRef.current.role,
        authorColor: localUserRef.current.color,
        text,
        createdAt: new Date().toISOString(),
        resolved: false,
      };
      setRoomState((prev) =>
        prev ? { ...prev, comments: [comment, ...prev.comments] } : prev
      );
      sendMessage({ type: "comment:add", roomId, comment });
    },
    [roomId, sendMessage]
  );

  const toggleComment = useCallback(
    (commentId: string) => {
      setRoomState((prev) =>
        prev
          ? {
              ...prev,
              comments: prev.comments.map((c) =>
                c.id === commentId ? { ...c, resolved: !c.resolved } : c
              ),
            }
          : prev
      );
      sendMessage({ type: "comment:toggle", roomId, commentId });
    },
    [roomId, sendMessage]
  );

  const deleteComment = useCallback(
    (commentId: string) => {
      setRoomState((prev) =>
        prev
          ? { ...prev, comments: prev.comments.filter((c) => c.id !== commentId) }
          : prev
      );
      sendMessage({ type: "comment:delete", roomId, commentId });
    },
    [roomId, sendMessage]
  );

  const updateSettings = useCallback(
    (patch: Partial<ProjectSettings>) => {
      setRoomState((prev) =>
        prev ? { ...prev, settings: { ...prev.settings, ...patch } } : prev
      );
      sendMessage({ type: "project:settings", roomId, patch });
    },
    [roomId, sendMessage]
  );

  const registerLocalAsset = useCallback((asset: StudioAsset) => {
    setRoomState((prev) => {
      if (!prev || prev.assets.some((a) => a.id === asset.id)) return prev;
      return { ...prev, assets: [asset, ...prev.assets] };
    });
  }, []);

  const removeLocalAsset = useCallback((assetId: string) => {
    setRoomState((prev) =>
      prev
        ? { ...prev, assets: prev.assets.filter((a) => a.id !== assetId) }
        : prev
    );
  }, []);

  const remoteCollaborators: Collaborator[] = (roomState?.collaborators ?? []).filter(
    (c) => c.id !== localUser.id
  );

  return {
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
  };
}
