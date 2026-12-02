import React, { useCallback, useEffect, useRef, useState } from "react";
import type {
  CustomerOrder,
  EmailDispatchStatus,
  OrderStatus,
  StudioAsset,
} from "../types/studio";
import {
  apiUrl,
  getApiBaseOrigin,
  getFallbackBackendOrigin,
  mediaUrl,
  staticUrl,
} from "../lib/api";
import { copyToClipboard } from "../lib/clipboard";
import {
  deleteOrderFromFirestore,
  getOrderByIdFromFirestore,
  recordCompletedOrderInFirestoreStats,
  recordNewOrderInFirestoreStats,
  saveOrderToFirestore,
  subscribeToOrdersInFirestore,
  subscribeToOrderStatsInFirestore,
  updateOrderStatusInFirestore,
  type StudioOrderStats,
} from "../lib/firebase";
import { downloadStudioMedia } from "../lib/download";
import { formatBytes } from "../lib/timecode";
import { LiquidGlassSurface } from "@/components/ui/liquid-glass-surface";
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Instagram,
  Music,
  Paperclip,
  Plus,
  Search,
  Send,
  Share2,
  Trash2,
  Upload,
  X,
} from "lucide-react";

const INSTAGRAM_DM_URL = "https://ig.me/m/rudra_podder_";
const TELEGRAM_DM_BASE_URL = "https://t.me/tech_rudra_07";
const MAX_FILES_PER_ORDER = 12;
const MAX_FILE_BYTES = 512 * 1024 * 1024;
const LOCAL_ORDERS_KEY = "rudra_recent_orders_v1";
const LOCAL_LATEST_ORDER_ID_KEY = "rudra_latest_order_id_v1";
const LOCAL_ORDER_STATS_KEY = "rudra_order_stats_v1";

const ALLOWED_MEDIA_EXTENSIONS = new Set([
  ".mp4",
  ".mov",
  ".webm",
  ".mkv",
  ".avi",
  ".m4v",
  ".r3d",
  ".braw",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".heic",
  ".dng",
  ".wav",
  ".mp3",
  ".aac",
  ".flac",
  ".m4a",
]);

function isSupportedMediaFile(file: File): boolean {
  const mime = (file.type || "").toLowerCase();
  if (
    mime.startsWith("video/") ||
    mime.startsWith("image/") ||
    mime.startsWith("audio/")
  ) {
    return true;
  }
  const dotIdx = file.name.lastIndexOf(".");
  const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : "";
  return ALLOWED_MEDIA_EXTENSIONS.has(ext);
}

function isVideoFile(file: File): boolean {
  if (file.type.startsWith("video/")) return true;
  const dotIdx = file.name.lastIndexOf(".");
  const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : "";
  return [".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v", ".r3d", ".braw"].includes(
    ext
  );
}

function isAudioFile(file: File): boolean {
  if (file.type.startsWith("audio/")) return true;
  const dotIdx = file.name.lastIndexOf(".");
  const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : "";
  return [".wav", ".mp3", ".aac", ".flac", ".m4a", ".ogg"].includes(ext);
}

function normalizeOrder(raw: CustomerOrder): CustomerOrder {
  const status: OrderStatus =
    raw.status === "Queued" ||
    raw.status === "In Progress" ||
    raw.status === "Completed"
      ? raw.status
      : "Queued";
  return {
    ...raw,
    status,
    attachments: Array.isArray(raw.attachments) ? raw.attachments : [],
  };
}

function readCachedOrders(): CustomerOrder[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_ORDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CustomerOrder[];
    return Array.isArray(parsed) ? parsed.map(normalizeOrder) : [];
  } catch {
    return [];
  }
}

function readCachedOrderStats(minOrders = 0): StudioOrderStats {
  const fallback: StudioOrderStats = { totalOrders: minOrders, completedOrders: 0 };
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(LOCAL_ORDER_STATS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<StudioOrderStats>;
    return {
      totalOrders: Math.max(
        minOrders,
        typeof parsed.totalOrders === "number" && Number.isFinite(parsed.totalOrders)
          ? Math.max(0, Math.floor(parsed.totalOrders))
          : 0
      ),
      completedOrders:
        typeof parsed.completedOrders === "number" &&
        Number.isFinite(parsed.completedOrders)
          ? Math.max(0, Math.floor(parsed.completedOrders))
          : 0,
    };
  } catch {
    return fallback;
  }
}

function persistCachedOrderStats(stats: StudioOrderStats) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_ORDER_STATS_KEY, JSON.stringify(stats));
  } catch {
    // Ignore storage quota errors
  }
}

function persistCachedOrders(nextOrders: CustomerOrder[], latestId?: string | null) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      LOCAL_ORDERS_KEY,
      JSON.stringify(nextOrders.slice(0, 30))
    );
    if (latestId) {
      window.localStorage.setItem(LOCAL_LATEST_ORDER_ID_KEY, latestId);
    }
  } catch {
    // Ignore storage quota errors
  }
}

function mergeSingleOrder(
  base: CustomerOrder,
  incoming: CustomerOrder
): CustomerOrder {
  const baseHasMediaUrls = base.attachments.some((a) => Boolean(a.url));
  const incomingHasMediaUrls = incoming.attachments.some((a) => Boolean(a.url));
  const attachments =
    incomingHasMediaUrls || !baseHasMediaUrls
      ? incoming.attachments.length > 0
        ? incoming.attachments
        : base.attachments
      : base.attachments;

  return normalizeOrder({
    ...base,
    ...incoming,
    dispatchNote: incoming.dispatchNote ?? base.dispatchNote,
    lastDispatchedAt: incoming.lastDispatchedAt ?? base.lastDispatchedAt,
    attachments,
  });
}

function mergeOrderLists(
  primary: CustomerOrder[],
  fallback: CustomerOrder[]
): CustomerOrder[] {
  const map = new Map<string, CustomerOrder>();
  for (const item of fallback) {
    const norm = normalizeOrder(item);
    map.set(norm.orderId.toUpperCase(), norm);
  }
  for (const item of primary) {
    const norm = normalizeOrder(item);
    const key = norm.orderId.toUpperCase();
    const existing = map.get(key);
    map.set(key, existing ? mergeSingleOrder(existing, norm) : norm);
  }
  return Array.from(map.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

function formatDispatchLabel(status: EmailDispatchStatus): string {
  switch (status) {
    case "instagram_redirect":
      return "Sent via Instagram (@rudra_podder_)";
    case "telegram_redirect":
      return "Sent via Telegram (@tech_rudra_07)";
    default:
      return "Ready for Instagram or Telegram";
  }
}

function getOrderStatusStyle(status: OrderStatus) {
  switch (status) {
    case "Completed":
      return {
        pill: "bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 ring-1 ring-emerald-500/35",
        dot: "bg-emerald-500",
        select:
          "bg-emerald-500/15 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200 ring-1 ring-emerald-500/40",
      };
    case "In Progress":
      return {
        pill: "bg-orange-500/15 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300 ring-1 ring-orange-500/35",
        dot: "bg-orange-500",
        select:
          "bg-orange-500/15 text-orange-800 dark:bg-orange-500/20 dark:text-orange-200 ring-1 ring-orange-500/40",
      };
    case "Queued":
    default:
      return {
        pill: "bg-red-500/15 text-red-700 dark:bg-red-500/20 dark:text-red-300 ring-1 ring-red-500/35",
        dot: "bg-red-500",
        select:
          "bg-red-500/15 text-red-800 dark:bg-red-500/20 dark:text-red-200 ring-1 ring-red-500/40",
      };
  }
}

function OrderStatusBadge({
  status,
  compact = false,
}: {
  status: OrderStatus;
  compact?: boolean;
}) {
  const styles = getOrderStatusStyle(status);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-lg font-medium whitespace-nowrap ${
        compact ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs"
      } ${styles.pill}`}
    >
      {status === "Completed" ? (
        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
      ) : (
        <span
          aria-hidden="true"
          className={`h-2 w-2 rounded-full shrink-0 ${styles.dot}`}
        />
      )}
      <span>{status}</span>
    </span>
  );
}

interface CustomerOrderViewProps {
  defaultName?: string;
  defaultEmail?: string;
  currentUserUid?: string;
  isStudioAdmin?: boolean;
  onOrderAssetsCreated: (assets: StudioAsset[]) => void;
  onOpenAssetsInTimeline: (assets: StudioAsset[]) => void;
}

function generateClientOrderId(): string {
  const now = new Date();
  const yy = String(now.getUTCFullYear()).slice(-2);
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(now.getUTCDate()).padStart(2, "0");
  const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 4).toUpperCase();
  return `RDR-${yy}${mm}${dd}-${suffix}`;
}

function buildSocialOrderPayload(order: CustomerOrder) {
  const origin =
    getApiBaseOrigin() ||
    (typeof window !== "undefined" ? window.location.origin : "");
  const attachments = Array.isArray(order.attachments) ? order.attachments : [];
  const mediaLines =
    attachments.length > 0
      ? attachments
          .map((a, idx) => {
            const sizeLabel = a.sizeBytes > 0 ? `, ${formatBytes(a.sizeBytes)}` : "";
            if (!a.url || a.url.startsWith("blob:") || a.url.startsWith("data:")) {
              return `${idx + 1}. ${a.name} (${a.type.toUpperCase()}${sizeLabel})\n   Video/Media File: Selected from device (attach directly or share via mobile app).`;
            }
            const fullUrl = a.url.startsWith("http") ? a.url : `${origin}${a.url}`;
            const downloadJoin = fullUrl.includes("?") ? "&" : "?";
            const downloadLink = `${fullUrl}${downloadJoin}download=1&filename=${encodeURIComponent(
              a.name
            )}`;
            return `${idx + 1}. ${a.name} (${a.type.toUpperCase()}${sizeLabel})\n   Stream Video/File: ${fullUrl}\n   Download Video/File: ${downloadLink}`;
          })
          .join("\n")
      : "No media files attached.";

  const title = `Order ${order.orderId} — ${order.taskTitle}`;
  const message = [
    `RUDRA EDITS — Editing Order`,
    `Order ID: ${order.orderId}`,
    `Task Title: ${order.taskTitle}`,
    `Customer Name: ${order.customerName}`,
    `Customer Email: ${order.customerEmail}`,
    `Editing Scope: ${order.editType}`,
    `Delivery Format: ${order.deliveryFormat}`,
    ``,
    `Full Editing Query:`,
    order.instructions,
    ``,
    `Video / Media Files (${attachments.length}):`,
    mediaLines,
  ].join("\n");

  const instagramUrl = INSTAGRAM_DM_URL;
  const telegramUrl = `${TELEGRAM_DM_BASE_URL}?text=${encodeURIComponent(message)}`;

  return { title, message, instagramUrl, telegramUrl };
}

function createLocalFallbackOrder(params: {
  orderId?: string;
  customerName: string;
  customerEmail: string;
  taskTitle: string;
  editType: string;
  deliveryFormat: string;
  instructions: string;
  files: File[];
}): CustomerOrder {
  const now = new Date();
  const orderId = params.orderId || generateClientOrderId();

  const attachments: StudioAsset[] = params.files.map((file) => {
    const assetType: StudioAsset["type"] = isVideoFile(file)
      ? "video"
      : isAudioFile(file)
        ? "audio"
        : "image";
    const localUrl = URL.createObjectURL(file);
    return {
      id: `asset-${crypto.randomUUID().slice(0, 8)}`,
      name: file.name,
      type: assetType,
      mimeType: file.type || "application/octet-stream",
      url: localUrl,
      thumbnailUrl: assetType === "image" ? localUrl : undefined,
      sizeBytes: file.size,
      durationSec: assetType === "image" ? 6 : 8,
      resolution:
        assetType === "audio"
          ? "48kHz / 24-bit"
          : assetType === "image"
            ? "3840x2160"
            : "1920x1080",
      fps: 30,
      codec:
        assetType === "audio"
          ? "PCM / AAC Stereo"
          : assetType === "image"
            ? "JPEG / PNG"
            : "H.264 / MP4",
      colorSpace: assetType === "audio" ? "Stereo 2.0" : "Rec.709",
      uploadedBy: params.customerName,
      uploadedAt: now.toISOString(),
      isDefault: false,
    };
  });

  return {
    orderId,
    customerName: params.customerName,
    customerEmail: params.customerEmail,
    taskTitle: params.taskTitle,
    editType: params.editType,
    instructions: params.instructions,
    deliveryFormat: params.deliveryFormat,
    forwardTarget: INSTAGRAM_DM_URL,
    emailDispatchStatus: "queued_for_mail_client",
    dispatchNote: `Order ${orderId} saved. Choose Instagram (@rudra_podder_) or Telegram (@tech_rudra_07) to send your Order ID, video file, and full query.`,
    status: "Queued",
    attachments,
    createdAt: now.toISOString(),
  };
}

export const CustomerOrderView: React.FC<CustomerOrderViewProps> = ({
  defaultName = "",
  defaultEmail = "",
  currentUserUid = "",
  isStudioAdmin = false,
  onOrderAssetsCreated,
  onOpenAssetsInTimeline,
}) => {
  const [orders, setOrders] = useState<CustomerOrder[]>(() => readCachedOrders());
  const [orderStats, setOrderStats] = useState<StudioOrderStats>(() =>
    readCachedOrderStats(readCachedOrders().length)
  );
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [ordersLoadError, setOrdersLoadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("orderId")?.trim() || "";
  });
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookingUpOrder, setLookingUpOrder] = useState(false);

  const [customerName, setCustomerName] = useState(defaultName);
  const [customerEmail, setCustomerEmail] = useState(defaultEmail);
  const [taskTitle, setTaskTitle] = useState("");
  const [editType, setEditType] = useState("Full Video Edit");
  const [deliveryFormat, setDeliveryFormat] = useState("4K MP4 (H.264)");
  const [instructions, setInstructions] = useState("");
  const [queuedFiles, setQueuedFiles] = useState<File[]>([]);
  const [filePreviews, setFilePreviews] = useState<Record<string, string>>({});
  const [isDragging, setIsDragging] = useState(false);

  const [submitProgress, setSubmitProgress] = useState<number | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [queueActionError, setQueueActionError] = useState<string | null>(null);
  const [latestOrder, setLatestOrder] = useState<CustomerOrder | null>(() => {
    if (typeof window === "undefined") return null;
    const cached = readCachedOrders();
    const urlId = new URLSearchParams(window.location.search)
      .get("orderId")
      ?.trim()
      .toUpperCase();
    const storedId =
      urlId ||
      window.localStorage.getItem(LOCAL_LATEST_ORDER_ID_KEY)?.trim().toUpperCase() ||
      "";
    if (!storedId) return null;
    return cached.find((o) => o.orderId.toUpperCase() === storedId) ?? null;
  });
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);
  const [copiedBriefOrderId, setCopiedBriefOrderId] = useState<string | null>(null);
  const [recentLocalFiles, setRecentLocalFiles] = useState<Record<string, File[]>>({});
  const [channelPopupOrder, setChannelPopupOrder] = useState<CustomerOrder | null>(null);
  const [channelShareFeedback, setChannelShareFeedback] = useState<string | null>(null);
  const [channelRedirectBanner, setChannelRedirectBanner] = useState<{
    orderId: string;
    phase: "awaiting_choice" | "instagram" | "telegram" | "shared" | "copied";
    detail?: string;
  } | null>(null);
  const [deletingOrderIds, setDeletingOrderIds] = useState<Record<string, boolean>>({});
  const [adminStatusFilter, setAdminStatusFilter] = useState<"All" | OrderStatus>("All");

  const fileInputRef = useRef<HTMLInputElement>(null);
  const receiptSectionRef = useRef<HTMLDivElement>(null);
  const autoDeleteTimersRef = useRef<Map<string, number>>(new Map());
  const deletedOrderIdsRef = useRef<Set<string>>(new Set());
  const prevFirestoreIdsRef = useRef<Set<string>>(new Set());
  const serverStatsRef = useRef<StudioOrderStats | null>(null);
  const firestoreStatsRef = useRef<StudioOrderStats | null>(null);
  const prevDefaultNameRef = useRef(defaultName);
  const prevDefaultEmailRef = useRef(defaultEmail);

  useEffect(() => {
    return () => {
      for (const timer of autoDeleteTimersRef.current.values()) {
        window.clearTimeout(timer);
      }
      autoDeleteTimersRef.current.clear();
    };
  }, []);

  useEffect(() => {
    if (defaultName && (!customerName || prevDefaultNameRef.current !== defaultName)) {
      setCustomerName(defaultName);
    }
    prevDefaultNameRef.current = defaultName;
  }, [defaultName, customerName]);

  useEffect(() => {
    if (defaultEmail && (!customerEmail || prevDefaultEmailRef.current !== defaultEmail)) {
      setCustomerEmail(defaultEmail);
    }
    prevDefaultEmailRef.current = defaultEmail;
  }, [defaultEmail, customerEmail]);

  const removeOrderLocally = useCallback((orderId: string) => {
    const key = orderId.trim().toUpperCase();
    deletedOrderIdsRef.current.add(key);
    setOrders((prev) => {
      const next = prev.filter((o) => o.orderId.toUpperCase() !== key);
      persistCachedOrders(next);
      return next;
    });
    setLatestOrder((prev) => {
      if (!prev || prev.orderId.toUpperCase() !== key) return prev;
      try {
        window.localStorage.removeItem(LOCAL_LATEST_ORDER_ID_KEY);
        const url = new URL(window.location.href);
        if (url.searchParams.get("orderId")?.toUpperCase() === key) {
          url.searchParams.delete("orderId");
          window.history.replaceState({}, "", `${url.pathname}${url.search}`);
        }
      } catch {
        // Ignore storage/history limits
      }
      return null;
    });
    setRecentLocalFiles((prev) => {
      if (!prev[orderId]) return prev;
      const copy = { ...prev };
      delete copy[orderId];
      return copy;
    });
    setDeletingOrderIds((prev) => {
      if (!prev[key]) return prev;
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  }, []);

  const performAutoDeleteOrder = useCallback(
    async (orderId: string) => {
      const key = orderId.trim().toUpperCase();
      deletedOrderIdsRef.current.add(key);
      try {
        await deleteOrderFromFirestore(orderId);
      } catch (fsErr) {
        console.warn("Firestore order auto-delete notice:", fsErr);
      }
      try {
        await fetch(apiUrl(`/api/orders/${encodeURIComponent(orderId)}`), {
          method: "DELETE",
        });
      } catch {
        // Ignore if upload server is offline
      }
      removeOrderLocally(orderId);
    },
    [removeOrderLocally]
  );

  const scheduleAutoDeleteCompletedOrder = useCallback(
    (orderId: string) => {
      const key = orderId.trim().toUpperCase();
      if (deletedOrderIdsRef.current.has(key)) return;
      if (autoDeleteTimersRef.current.has(key)) return;
      setDeletingOrderIds((prev) => ({ ...prev, [key]: true }));
      const timer = window.setTimeout(() => {
        autoDeleteTimersRef.current.delete(key);
        void performAutoDeleteOrder(orderId);
      }, 3000);
      autoDeleteTimersRef.current.set(key, timer);
    },
    [performAutoDeleteOrder]
  );

  const cancelScheduledAutoDelete = useCallback((orderId: string) => {
    const key = orderId.trim().toUpperCase();
    const existing = autoDeleteTimersRef.current.get(key);
    if (existing !== undefined) {
      window.clearTimeout(existing);
      autoDeleteTimersRef.current.delete(key);
    }
    setDeletingOrderIds((prev) => {
      if (!prev[key]) return prev;
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  }, []);

  const mergeOrderStats = useCallback(
    (
      incoming?: Partial<StudioOrderStats> | null,
      source: "server" | "firestore" | "local" = "local"
    ) => {
      if (!incoming) return;
      const incomingTotal =
        typeof incoming.totalOrders === "number" && Number.isFinite(incoming.totalOrders)
          ? Math.max(0, Math.floor(incoming.totalOrders))
          : 0;
      const incomingCompleted =
        typeof incoming.completedOrders === "number" &&
        Number.isFinite(incoming.completedOrders)
          ? Math.max(0, Math.floor(incoming.completedOrders))
          : 0;
      const sanitized: StudioOrderStats = {
        totalOrders: Math.max(incomingTotal, incomingCompleted),
        completedOrders: incomingCompleted,
      };

      if (source === "server") {
        serverStatsRef.current = sanitized;
      } else if (source === "firestore") {
        firestoreStatsRef.current = sanitized;
      }

      setOrderStats((prev) => {
        const hasAuthoritative =
          serverStatsRef.current !== null || firestoreStatsRef.current !== null;
        const serverStats = serverStatsRef.current;
        const firestoreStats = firestoreStatsRef.current;

        const nextTotal = hasAuthoritative
          ? Math.max(
              source === "local" ? prev.totalOrders : 0,
              serverStats?.totalOrders ?? 0,
              firestoreStats?.totalOrders ?? 0,
              sanitized.totalOrders
            )
          : Math.max(prev.totalOrders, sanitized.totalOrders);

        const nextCompleted = hasAuthoritative
          ? source === "local"
            ? sanitized.completedOrders
            : Math.max(
                serverStats?.completedOrders ?? 0,
                firestoreStats?.completedOrders ?? 0
              )
          : Math.max(prev.completedOrders, sanitized.completedOrders);

        const next: StudioOrderStats = {
          totalOrders: Math.max(nextTotal, nextCompleted),
          completedOrders: nextCompleted,
        };
        persistCachedOrderStats(next);
        return next;
      });
    },
    []
  );

  const fetchOrdersList = useCallback(async () => {
    setLoadingOrders(true);
    setOrdersLoadError(null);
    let primaryError: unknown = null;
    let combinedServerOrders: CustomerOrder[] = [];

    const readEndpoint = async (
      endpoint: string,
      isFallback = false
    ): Promise<CustomerOrder[]> => {
      const res = await fetch(endpoint);
      if (!res.ok) {
        throw new Error(`Server returned status ${res.status}`);
      }
      const data = (await res.json()) as {
        orders?: CustomerOrder[];
        orderStats?: StudioOrderStats;
      };
      const parsedOrders = Array.isArray(data.orders)
        ? data.orders
            .map(normalizeOrder)
            .filter((o) => !deletedOrderIdsRef.current.has(o.orderId.toUpperCase()))
        : [];
      if (data.orderStats) {
        if (!isFallback) {
          mergeOrderStats(data.orderStats, "server");
        } else if (primaryError) {
          const explicitCompleted = parsedOrders.filter(
            (o) => o.status === "Completed"
          ).length;
          mergeOrderStats(
            {
              totalOrders: data.orderStats.totalOrders,
              completedOrders:
                parsedOrders.length === 0 ? explicitCompleted : data.orderStats.completedOrders,
            },
            "server"
          );
        }
      }
      return parsedOrders;
    };

    try {
      combinedServerOrders = await readEndpoint(apiUrl("/api/orders"), false);
    } catch (err) {
      primaryError = err;
    }

    const fallbackOrigin = getFallbackBackendOrigin();
    if (fallbackOrigin) {
      try {
        const fallbackOrders = await readEndpoint(`${fallbackOrigin}/api/orders`, true);
        if (fallbackOrders.length > 0) {
          combinedServerOrders = mergeOrderLists(
            combinedServerOrders,
            fallbackOrders
          );
        }
      } catch {
        // Fallback shared container may be unavailable
      }
    }

    if (combinedServerOrders.length > 0 || !primaryError) {
      setOrders((prev) => {
        const filteredPrev = prev.filter(
          (o) => !deletedOrderIdsRef.current.has(o.orderId.toUpperCase())
        );
        const merged = mergeOrderLists(combinedServerOrders, filteredPrev);
        persistCachedOrders(merged);
        return merged;
      });
      setLatestOrder((prev) => {
        const urlId = new URLSearchParams(window.location.search)
          .get("orderId")
          ?.trim()
          .toUpperCase();
        const storedId =
          urlId ||
          prev?.orderId ||
          window.localStorage.getItem(LOCAL_LATEST_ORDER_ID_KEY) ||
          "";
        if (!storedId || deletedOrderIdsRef.current.has(storedId.toUpperCase())) {
          return prev && deletedOrderIdsRef.current.has(prev.orderId.toUpperCase())
            ? null
            : prev;
        }
        const freshMatch = combinedServerOrders.find(
          (o) => o.orderId.toUpperCase() === storedId.toUpperCase()
        );
        return freshMatch ?? prev;
      });
    } else if (primaryError && !getApiBaseOrigin()) {
      setOrdersLoadError(
        primaryError instanceof Error
          ? `Could not refresh live queue from studio server (${primaryError.message}).`
          : "Could not refresh live queue from studio server."
      );
    }

    setLoadingOrders(false);
  }, [mergeOrderStats]);

  useEffect(() => {
    fetchOrdersList();
  }, [fetchOrdersList]);

  useEffect(() => {
    if (!currentUserUid) return;
    const unsubscribeStats = subscribeToOrderStatsInFirestore(
      currentUserUid,
      (stats) => {
        mergeOrderStats(stats, "firestore");
      }
    );
    return () => unsubscribeStats();
  }, [currentUserUid, mergeOrderStats]);

  useEffect(() => {
    if (!currentUserUid) return;
    const unsubscribe = subscribeToOrdersInFirestore(
      { isAdmin: isStudioAdmin, ownerUid: currentUserUid },
      (firestoreOrders) => {
        const currentIds = new Set(
          firestoreOrders.map((o) => o.orderId.toUpperCase())
        );
        for (const ord of firestoreOrders) {
          if (ord.status !== "Completed") {
            deletedOrderIdsRef.current.delete(ord.orderId.toUpperCase());
          }
        }
        for (const prevId of prevFirestoreIdsRef.current) {
          if (!currentIds.has(prevId)) {
            deletedOrderIdsRef.current.add(prevId);
          }
        }
        prevFirestoreIdsRef.current = currentIds;

        setOrders((prev) => {
          const filteredPrev = prev.filter(
            (o) => !deletedOrderIdsRef.current.has(o.orderId.toUpperCase())
          );
          const merged = mergeOrderLists(firestoreOrders, filteredPrev);
          persistCachedOrders(merged);
          return merged;
        });
        setLatestOrder((prev) => {
          if (prev && deletedOrderIdsRef.current.has(prev.orderId.toUpperCase())) {
            return null;
          }
          const urlId = new URLSearchParams(window.location.search)
            .get("orderId")
            ?.trim()
            .toUpperCase();
          const storedId =
            urlId ||
            prev?.orderId ||
            window.localStorage.getItem(LOCAL_LATEST_ORDER_ID_KEY) ||
            "";
          if (!storedId || deletedOrderIdsRef.current.has(storedId.toUpperCase())) {
            return null;
          }
          const match = firestoreOrders.find(
            (o) => o.orderId.toUpperCase() === storedId.toUpperCase()
          );
          return match ? mergeSingleOrder(prev ?? match, match) : prev;
        });
        if (isStudioAdmin) {
          for (const ord of firestoreOrders) {
            if (ord.status === "Completed") {
              scheduleAutoDeleteCompletedOrder(ord.orderId);
            }
          }
        }
        setLoadingOrders(false);
      },
      (err) => {
        console.warn("Firestore orders subscription warning:", err.message);
      }
    );
    return () => {
      unsubscribe();
      prevFirestoreIdsRef.current.clear();
    };
  }, [currentUserUid, isStudioAdmin, scheduleAutoDeleteCompletedOrder]);

  useEffect(() => {
    const nextPreviews: Record<string, string> = {};
    for (const file of queuedFiles) {
      if (!isVideoFile(file) && !isAudioFile(file)) {
        const key = `${file.name}-${file.size}-${file.lastModified}`;
        nextPreviews[key] = URL.createObjectURL(file);
      }
    }
    setFilePreviews(nextPreviews);
    return () => {
      Object.values(nextPreviews).forEach((url) => URL.revokeObjectURL(url));
    };
  }, [queuedFiles]);

  const appendFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const rawFiles = Array.from(fileList);
    const oversized = rawFiles.find((f) => f.size > MAX_FILE_BYTES);
    if (oversized) {
      setSubmitError(
        `"${oversized.name}" exceeds the 512 MB per-file attachment limit.`
      );
      return;
    }

    const validIncoming = rawFiles.filter(isSupportedMediaFile);
    if (validIncoming.length === 0) {
      setSubmitError(
        "Please attach supported video, audio, or photo files (MP4, MOV, WebM, MKV, WAV, MP3, PNG, JPEG, WebP)."
      );
      return;
    }

    if (queuedFiles.length + validIncoming.length > MAX_FILES_PER_ORDER) {
      setSubmitError(
        `Up to ${MAX_FILES_PER_ORDER} files can be attached per order. Extra files were trimmed.`
      );
    } else {
      setSubmitError(null);
    }

    setQueuedFiles((prev) => {
      const seen = new Set(prev.map((f) => `${f.name}-${f.size}-${f.lastModified}`));
      const deduped = [...prev];
      for (const f of validIncoming) {
        const sig = `${f.name}-${f.size}-${f.lastModified}`;
        if (!seen.has(sig)) {
          deduped.push(f);
          seen.add(sig);
        }
      }
      return deduped.slice(0, MAX_FILES_PER_ORDER);
    });
  };

  const handleCopyOrderId = async (orderId: string) => {
    await copyToClipboard(orderId);
    setCopiedOrderId(orderId);
    setTimeout(() => setCopiedOrderId((curr) => (curr === orderId ? null : curr)), 2000);
  };

  const selectOrderReceipt = useCallback((order: CustomerOrder) => {
    const normalized = normalizeOrder(order);
    setLatestOrder(normalized);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(LOCAL_LATEST_ORDER_ID_KEY, normalized.orderId);
        const url = new URL(window.location.href);
        url.searchParams.set("orderId", normalized.orderId);
        window.history.replaceState({}, "", `${url.pathname}${url.search}`);
      } catch {
        // Ignore history or storage limits
      }
    }
  }, []);

  const handleLookupOrderId = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = searchQuery.trim().toUpperCase();
    if (!trimmed) {
      setLookupError(null);
      return;
    }
    setLookupError(null);

    const localMatch = orders.find((o) => o.orderId.toUpperCase() === trimmed);
    if (localMatch) {
      selectOrderReceipt(localMatch);
      return;
    }

    setLookingUpOrder(true);
    try {
      if (isStudioAdmin || currentUserUid) {
        try {
          const firestoreMatch = await getOrderByIdFromFirestore(trimmed);
          if (firestoreMatch) {
            const normalized = normalizeOrder(firestoreMatch);
            setOrders((prev) => {
              const next = mergeOrderLists([normalized], prev);
              persistCachedOrders(next, normalized.orderId);
              return next;
            });
            selectOrderReceipt(normalized);
            return;
          }
        } catch (fsErr) {
          console.warn("Firestore order lookup notice:", fsErr);
        }
      }

      const fetchSingleOrder = async (
        endpoint: string
      ): Promise<CustomerOrder | null> => {
        try {
          const res = await fetch(endpoint);
          if (!res.ok) return null;
          const data = (await res.json()) as { order?: CustomerOrder };
          return data.order ? normalizeOrder(data.order) : null;
        } catch {
          return null;
        }
      };

      let found = await fetchSingleOrder(
        apiUrl(`/api/orders/${encodeURIComponent(trimmed)}`)
      );
      if (!found) {
        const fallbackOrigin = getFallbackBackendOrigin();
        if (fallbackOrigin) {
          found = await fetchSingleOrder(
            `${fallbackOrigin}/api/orders/${encodeURIComponent(trimmed)}`
          );
        }
      }

      if (!found) {
        setLookupError(`Order ID "${trimmed}" was not found in studio records.`);
        return;
      }

      setOrders((prev) => {
        const next = mergeOrderLists([found], prev);
        persistCachedOrders(next, found.orderId);
        return next;
      });
      selectOrderReceipt(found);
    } catch {
      setLookupError(`Order ID "${trimmed}" was not found in studio records.`);
    } finally {
      setLookingUpOrder(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setQueueActionError(null);

    const trimmedName = customerName.trim();
    const trimmedEmail = customerEmail.trim();
    const trimmedTitle = taskTitle.trim();
    const trimmedInstructions = instructions.trim();

    if (!trimmedName || !trimmedEmail || !trimmedTitle || !trimmedInstructions) {
      setSubmitError(
        "Please complete customer name, email, task title, and editing brief."
      );
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setSubmitError("Please enter a valid customer email address.");
      return;
    }

    const submittedFiles = [...queuedFiles];
    const preGeneratedOrderId = generateClientOrderId();

    const finalizeCreatedOrder = async (
      created: CustomerOrder,
      serverStats?: StudioOrderStats,
      options?: { skipFirestoreSave?: boolean }
    ) => {
      const sanitizedCreated: CustomerOrder = {
        ...created,
        status: "Queued",
        dispatchNote: `Order ${created.orderId} confirmed. Choose Instagram or Telegram to send your Order ID, video file, and full query.`,
      };

      deletedOrderIdsRef.current.delete(sanitizedCreated.orderId.toUpperCase());
      cancelScheduledAutoDelete(sanitizedCreated.orderId);

      if (!options?.skipFirestoreSave) {
        try {
          await saveOrderToFirestore(sanitizedCreated);
        } catch (fsErr) {
          console.warn("Could not sync created order to Firestore:", fsErr);
        }
      }

      if (serverStats) {
        mergeOrderStats(serverStats, "server");
      } else {
        mergeOrderStats(
          {
            totalOrders: Math.max(orderStats.totalOrders, orders.length) + 1,
            completedOrders: orderStats.completedOrders,
          },
          "local"
        );
      }
      if (currentUserUid) {
        void recordNewOrderInFirestoreStats(
          Math.max(orderStats.totalOrders, orders.length) + 1
        )
          .then((stats) => {
            if (stats) mergeOrderStats(stats, "firestore");
          })
          .catch((fsErr) => {
            console.warn("Could not record new order in Firestore stats:", fsErr);
          });
      }
      if (submittedFiles.length > 0) {
        setRecentLocalFiles((prev) => ({
          ...prev,
          [sanitizedCreated.orderId]: submittedFiles,
        }));
      }
      setOrders((prev) => {
        const next = mergeOrderLists([sanitizedCreated], prev);
        persistCachedOrders(next, sanitizedCreated.orderId);
        return next;
      });
      selectOrderReceipt(sanitizedCreated);
      if (sanitizedCreated.attachments.length > 0) {
        onOrderAssetsCreated(sanitizedCreated.attachments);
      }
      setTaskTitle("");
      setInstructions("");
      setQueuedFiles([]);
      setSearchQuery("");
      setLookupError(null);

      setChannelShareFeedback(null);
      setChannelPopupOrder(sanitizedCreated);
      setChannelRedirectBanner({
        orderId: sanitizedCreated.orderId,
        phase: "awaiting_choice",
        detail: `Order ${sanitizedCreated.orderId} generated! Choose Instagram or Telegram in the popup to forward your Order ID, video file, and full query.`,
      });
      if (typeof window !== "undefined") {
        window.requestAnimationFrame(() => {
          receiptSectionRef.current?.scrollIntoView({
            behavior: "smooth",
            block: "nearest",
          });
        });
      }
    };

    const completeWithOfflineOrder = async () => {
      const localOrder = createLocalFallbackOrder({
        orderId: preGeneratedOrderId,
        customerName: trimmedName,
        customerEmail: trimmedEmail,
        taskTitle: trimmedTitle,
        editType,
        deliveryFormat,
        instructions: trimmedInstructions,
        files: submittedFiles,
      });
      try {
        await saveOrderToFirestore(localOrder);
      } catch (fsErr) {
        console.warn("Could not save order to Firestore:", fsErr);
        setSubmitProgress(null);
        setSubmitError(
          "Could not reach the studio server or database to save your order. Please check your connection and try again."
        );
        return;
      }
      setSubmitProgress(null);
      await finalizeCreatedOrder(localOrder, undefined, {
        skipFirestoreSave: true,
      });
    };

    const totalBytes = submittedFiles.reduce((acc, f) => acc + f.size, 0);
    const CHUNK_THRESHOLD_BYTES = 8 * 1024 * 1024;
    const CHUNK_SIZE_BYTES = 4 * 1024 * 1024;

    const submitOrderWithFormData = (preUploadedAssetIds?: string[]) => {
      const formData = new FormData();
      formData.append("orderId", preGeneratedOrderId);
      formData.append("customerName", trimmedName);
      formData.append("customerEmail", trimmedEmail);
      formData.append("taskTitle", trimmedTitle);
      formData.append("editType", editType);
      formData.append("deliveryFormat", deliveryFormat);
      formData.append("instructions", trimmedInstructions);
      if (preUploadedAssetIds && preUploadedAssetIds.length > 0) {
        formData.append("preUploadedAssetIds", JSON.stringify(preUploadedAssetIds));
      } else {
        for (const file of submittedFiles) {
          formData.append("files", file);
        }
      }

      const xhr = new XMLHttpRequest();
      xhr.open("POST", apiUrl("/api/orders"));
      xhr.timeout = 180_000;

      xhr.upload.onprogress = (evt) => {
        if (!preUploadedAssetIds && evt.lengthComputable && evt.total > 0) {
          setSubmitProgress(Math.round((evt.loaded / evt.total) * 100));
        }
      };

      xhr.onload = () => {
        setSubmitProgress(null);
        let parsed: {
          order?: CustomerOrder;
          orderStats?: StudioOrderStats;
          error?: string;
        } | null = null;
        try {
          parsed = JSON.parse(xhr.responseText) as {
            order?: CustomerOrder;
            orderStats?: StudioOrderStats;
            error?: string;
          };
        } catch {
          parsed = null;
        }

        if (xhr.status >= 200 && xhr.status < 300 && parsed?.order) {
          void finalizeCreatedOrder(normalizeOrder(parsed.order), parsed.orderStats);
        } else if (
          !parsed?.error &&
          (xhr.status === 0 ||
            xhr.status === 404 ||
            xhr.status === 413 ||
            xhr.status >= 500 ||
            Boolean(getApiBaseOrigin()))
        ) {
          setSubmitProgress(99);
          void completeWithOfflineOrder();
        } else {
          setSubmitError(
            parsed?.error ||
              `Unable to submit task (HTTP ${xhr.status || "error"}). Please try again.`
          );
        }
      };

      xhr.ontimeout = () => {
        setSubmitProgress(99);
        void completeWithOfflineOrder();
      };

      xhr.onerror = () => {
        setSubmitProgress(99);
        void completeWithOfflineOrder();
      };

      xhr.send(formData);
    };

    setSubmitProgress(0);
    if (totalBytes > CHUNK_THRESHOLD_BYTES && submittedFiles.length > 0) {
      void (async () => {
        try {
          const uploadedAssetIds: string[] = [];
          let uploadedBytes = 0;
          for (const file of submittedFiles) {
            const uploadId = `${preGeneratedOrderId}-${crypto.randomUUID().slice(0, 8)}`;
            const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE_BYTES));
            let completedAssetId: string | null = null;
            for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
              const start = chunkIndex * CHUNK_SIZE_BYTES;
              const end = Math.min(file.size, start + CHUNK_SIZE_BYTES);
              const blobChunk = file.slice(start, end);
              const q = new URLSearchParams({
                uploadId,
                chunkIndex: String(chunkIndex),
                totalChunks: String(totalChunks),
                fileName: file.name,
                mimeType: file.type || "application/octet-stream",
              });
              const res = await fetch(apiUrl(`/api/uploads/chunk?${q.toString()}`), {
                method: "POST",
                headers: { "Content-Type": "application/octet-stream" },
                body: blobChunk,
              });
              if (!res.ok) {
                throw new Error(`Chunk upload HTTP ${res.status}`);
              }
              const payload = (await res.json()) as {
                completed?: boolean;
                asset?: StudioAsset;
              };
              if (payload.asset?.id) {
                completedAssetId = payload.asset.id;
              }
              uploadedBytes += end - start;
              setSubmitProgress(
                Math.min(98, Math.round((uploadedBytes / Math.max(1, totalBytes)) * 98))
              );
            }
            if (completedAssetId) {
              uploadedAssetIds.push(completedAssetId);
            }
          }
          setSubmitProgress(99);
          submitOrderWithFormData(uploadedAssetIds);
        } catch {
          setSubmitProgress(99);
          void completeWithOfflineOrder();
        }
      })();
      return;
    }

    submitOrderWithFormData();
  };

  const handleStatusChange = async (orderId: string, status: OrderStatus) => {
    if (!isStudioAdmin) return;
    setQueueActionError(null);
    const previousOrder = orders.find((o) => o.orderId === orderId);
    const transitioningToCompleted =
      previousOrder?.status !== "Completed" && status === "Completed";
    const revertingFromCompleted =
      previousOrder?.status === "Completed" && status !== "Completed";
    if (status === "Completed") {
      scheduleAutoDeleteCompletedOrder(orderId);
      if (transitioningToCompleted) {
        mergeOrderStats(
          {
            totalOrders: Math.max(orderStats.totalOrders, orders.length),
            completedOrders: orderStats.completedOrders + 1,
          },
          "local"
        );
      }
    } else {
      cancelScheduledAutoDelete(orderId);
      if (revertingFromCompleted) {
        mergeOrderStats(
          {
            totalOrders: Math.max(orderStats.totalOrders, orders.length),
            completedOrders: Math.max(0, orderStats.completedOrders - 1),
          },
          "local"
        );
      }
    }

    setOrders((prev) => {
      const next = prev.map((o) => (o.orderId === orderId ? { ...o, status } : o));
      persistCachedOrders(next);
      return next;
    });
    setLatestOrder((prev) =>
      prev && prev.orderId === orderId ? { ...prev, status } : prev
    );

    let firestoreUpdated = false;
    try {
      await updateOrderStatusInFirestore(orderId, status);
      firestoreUpdated = true;
      if (transitioningToCompleted) {
        const stats = await recordCompletedOrderInFirestoreStats(
          Math.max(orderStats.totalOrders, orders.length)
        );
        if (stats) mergeOrderStats(stats, "firestore");
      }
    } catch (fsErr) {
      console.warn("Could not update Firestore order status:", fsErr);
    }

    try {
      const res = await fetch(
        apiUrl(`/api/orders/${encodeURIComponent(orderId)}`),
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        }
      );
      if (!res.ok) {
        if (firestoreUpdated) return;
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `Failed to update status (${res.status})`);
      }
      const data = (await res.json()) as {
        order?: CustomerOrder;
        orderStats?: StudioOrderStats;
      };
      if (data.orderStats) {
        mergeOrderStats(data.orderStats, "server");
      }
      if (data.order) {
        const updated = normalizeOrder(data.order);
        setOrders((prev) => {
          const next = prev.map((o) =>
            o.orderId === updated.orderId ? mergeSingleOrder(o, updated) : o
          );
          persistCachedOrders(next);
          return next;
        });
      }
    } catch (err) {
      if (firestoreUpdated || getApiBaseOrigin()) {
        return;
      }
      if (previousOrder) {
        cancelScheduledAutoDelete(orderId);
        setOrders((prev) =>
          prev.map((o) => (o.orderId === orderId ? previousOrder : o))
        );
        setLatestOrder((prev) =>
          prev && prev.orderId === orderId ? previousOrder : prev
        );
      }
      setQueueActionError(
        err instanceof Error ? err.message : "Could not update order status."
      );
    }
  };

  const handleDownloadAllOrderFiles = (order: CustomerOrder) => {
    const downloadable = order.attachments.filter((a) => Boolean(a.url));
    downloadable.forEach((att, idx) => {
      window.setTimeout(() => {
        downloadStudioMedia(att.url, att.name);
      }, idx * 250);
    });
  };

  const handleCopyFullOrderBrief = async (order: CustomerOrder) => {
    const { message } = buildSocialOrderPayload(order);
    await copyToClipboard(message);
    setCopiedBriefOrderId(order.orderId);
    setChannelRedirectBanner({
      orderId: order.orderId,
      phase: "copied",
      detail: `Order ${order.orderId}, video link(s), and full query copied to clipboard.`,
    });
    setTimeout(
      () =>
        setCopiedBriefOrderId((curr) => (curr === order.orderId ? null : curr)),
      2200
    );
  };

  const handleSelectChannelRedirect = (
    order: CustomerOrder,
    channel: "instagram" | "telegram",
    closePopup = true,
    customDetail?: string
  ) => {
    const { message } = buildSocialOrderPayload(order);
    void copyToClipboard(message);

    const nextStatus: EmailDispatchStatus =
      channel === "telegram" ? "telegram_redirect" : "instagram_redirect";
    const dispatchedAt = new Date().toISOString();
    const detail =
      customDetail ||
      (channel === "telegram"
        ? `Redirected to Telegram (@tech_rudra_07) with Order ${order.orderId}, video link(s), and full query pre-filled.`
        : `Redirected to Instagram (@rudra_podder_) and copied Order ${order.orderId}, video link(s), and full query to clipboard — paste & send in chat!`);

    const updatedOrder: CustomerOrder = normalizeOrder({
      ...order,
      forwardTarget: channel === "telegram" ? TELEGRAM_DM_BASE_URL : INSTAGRAM_DM_URL,
      emailDispatchStatus: nextStatus,
      dispatchNote: detail,
      lastDispatchedAt: dispatchedAt,
    });

    setOrders((prev) => {
      const next = prev.map((o) =>
        o.orderId === updatedOrder.orderId ? updatedOrder : o
      );
      persistCachedOrders(next, updatedOrder.orderId);
      return next;
    });
    setLatestOrder((prev) =>
      prev && prev.orderId === updatedOrder.orderId ? updatedOrder : prev
    );
    if (closePopup) {
      setChannelPopupOrder(null);
    }
    setChannelRedirectBanner({
      orderId: updatedOrder.orderId,
      phase: channel,
      detail,
    });

    if (currentUserUid) {
      void updateOrderStatusInFirestore(order.orderId, updatedOrder.status, {
        emailDispatchStatus: nextStatus,
        dispatchNote: detail,
      }).catch(() => null);
    }

    void fetch(apiUrl(`/api/orders/${encodeURIComponent(order.orderId)}/resend`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channel }),
    }).catch(() => null);
  };

  const handleChannelOptionClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    order: CustomerOrder,
    channel: "instagram" | "telegram"
  ) => {
    const localFiles = recentLocalFiles[order.orderId] || [];
    const { title, message } = buildSocialOrderPayload(order);
    void copyToClipboard(message);

    const canNativeShareFiles =
      localFiles.length > 0 &&
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function" &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files: localFiles });

    if (canNativeShareFiles) {
      e.preventDefault();
      setChannelShareFeedback(null);
      void navigator
        .share({
          files: localFiles,
          title,
          text: message,
        })
        .then(() => {
          const successMsg =
            channel === "telegram"
              ? `Shared video file(s), Order ${order.orderId}, and full query! If you still need the chat link, tap Direct Telegram Chat below.`
              : `Shared video file(s) to Instagram! Order ${order.orderId} & full query are copied to your clipboard — tap Direct Instagram DM below to paste if Instagram didn't attach the text.`;
          setChannelShareFeedback(successMsg);
          handleSelectChannelRedirect(order, channel, false, successMsg);
        })
        .catch((err) => {
          if (err instanceof Error && err.name === "AbortError") {
            return;
          }
          setChannelShareFeedback(
            `Device share sheet was blocked by this preview frame. Tap "Direct ${channel === "telegram" ? "Telegram" : "Instagram"} Link" below (Order ID, query & video link are copied and ready).`
          );
        });
      return;
    }

    handleSelectChannelRedirect(order, channel, true);
  };

  const handleNativeShareOrderFiles = async (order: CustomerOrder) => {
    const localFiles = recentLocalFiles[order.orderId] || [];
    if (
      localFiles.length === 0 ||
      typeof navigator === "undefined" ||
      typeof navigator.share !== "function" ||
      typeof navigator.canShare !== "function" ||
      !navigator.canShare({ files: localFiles })
    ) {
      return;
    }

    const { title, message } = buildSocialOrderPayload(order);
    void copyToClipboard(message);
    try {
      await navigator.share({
        files: localFiles,
        title,
        text: message,
      });
      setChannelPopupOrder(null);
      setChannelRedirectBanner({
        orderId: order.orderId,
        phase: "shared",
        detail: `Shared video file(s), Order ${order.orderId}, and full query using your device share sheet.`,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        return;
      }
      setChannelShareFeedback(
        "Device file sharing is unavailable inside this embedded preview frame. Use the direct chat link below or open the app in a full mobile browser tab."
      );
    }
  };

  const filteredOrders = orders.filter((o) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.trim().toLowerCase();
    return (
      o.orderId.toLowerCase().includes(q) ||
      o.customerName.toLowerCase().includes(q) ||
      o.taskTitle.toLowerCase().includes(q) ||
      o.customerEmail.toLowerCase().includes(q)
    );
  });

  const studioBackdrop = staticUrl(
    "/src/assets/images/hero_color_suite_1795585783818.jpg"
  );

  const queuedCount = orders.filter((o) => o.status === "Queued").length;
  const inProgressCount = orders.filter((o) => o.status === "In Progress").length;
  const pendingCount = queuedCount + inProgressCount;
  const explicitCompletedInList = orders.filter(
    (o) => o.status === "Completed"
  ).length;
  const completedOrdersCount = Math.max(
    orderStats.completedOrders,
    explicitCompletedInList
  );
  const totalOrdersCount = Math.max(
    orderStats.totalOrders,
    orders.length,
    completedOrdersCount + pendingCount
  );

  return (
    <main className="relative isolate overflow-x-clip min-h-[calc(100vh-3.5rem)] bg-[#e9eff6] dark:bg-[#05070a] text-slate-900 dark:text-[#f5f5f7] transition-colors duration-200">
      {/* Diffused studio backdrop for dual-theme iOS liquid glass refraction */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#e9eff6] dark:bg-[#05070a] transition-colors duration-200"
      >
        <img
          src={studioBackdrop}
          alt=""
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover scale-105 opacity-20 dark:opacity-32 blur-md brightness-125 dark:brightness-100 saturate-[0.95] dark:saturate-[1.35] transition-opacity duration-200"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#f5f8fc]/82 via-[#e9f0f7]/72 to-[#dde6f2]/92 dark:from-[#05070a]/72 dark:via-[#05070a]/55 dark:to-[#05070a]/94" />
      </div>

      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        {/* Page Header */}
        <LiquidGlassSurface as="section" innerClassName="p-6 sm:p-8">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div>
              <p className="text-xs font-medium text-primary mb-1.5">
                RUDRA EDITS · Order Desk
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-[#f5f5f7]">
                Submit Editing Task &amp; Order Dispatch
              </h1>
              <p className="text-sm text-slate-600 dark:text-[#a1a1aa] mt-1.5 max-w-2xl">
                Attach raw videos or photos, receive a unique Order ID immediately, and redirect straight to{" "}
                <span className="font-mono text-slate-900 dark:text-[#f5f5f7]">Instagram</span> or{" "}
                <span className="font-mono text-slate-900 dark:text-[#f5f5f7]">Telegram</span> with your Order ID, video file, and full query.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-2 gap-6 sm:gap-10 shrink-0">
              <div>
                <p className="text-xs text-slate-600 dark:text-[#a1a1aa]">Send Channels</p>
                <p className="font-mono text-xs sm:text-sm font-semibold mt-0.5 text-slate-900 dark:text-[#f5f5f7]">
                  @rudra_podder_ · @tech_rudra_07
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-600 dark:text-[#a1a1aa]">Total Orders</p>
                <p className="font-mono text-lg font-semibold tabular-nums mt-0.5 text-slate-900 dark:text-[#f5f5f7]">
                  {totalOrdersCount}
                </p>
                <p className="font-mono text-[11px] text-slate-500 dark:text-[#8e8e93] tabular-nums">
                  {pendingCount} active · {completedOrdersCount} completed
                </p>
              </div>
            </div>
          </div>
        </LiquidGlassSurface>

        {/* Admin Single-Place Consumer Order Details & Uploaded Media Downloads */}
        {isStudioAdmin && (
          <LiquidGlassSurface as="section" innerClassName="p-6 sm:p-8 space-y-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-900/[0.08] dark:border-white/[0.08] pb-5">
              <div>
                <p className="text-xs font-medium text-primary">
                  Admin Studio Console · Single Place
                </p>
                <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-[#f5f5f7] mt-0.5">
                  All Consumer Orders &amp; Uploaded Media Downloads
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-[#a1a1aa] mt-1">
                  Inspect full editing queries, preview and download consumer videos, photos, and audio, or update order status. Completing an order keeps the order count and auto-deletes only the order details after 3 seconds.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(["All", "Queued", "In Progress", "Completed"] as const).map((tab) => {
                  const count =
                    tab === "All"
                      ? totalOrdersCount
                      : tab === "Completed"
                        ? completedOrdersCount
                        : tab === "Queued"
                          ? queuedCount
                          : inProgressCount;
                  const active = adminStatusFilter === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setAdminStatusFilter(tab)}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? "bg-slate-900 text-white dark:bg-white dark:text-slate-950"
                          : "bg-slate-900/[0.05] hover:bg-slate-900/[0.09] dark:bg-white/[0.07] dark:hover:bg-white/[0.12] text-slate-700 dark:text-[#e5e5ea]"
                      }`}
                    >
                      {tab === "Queued" && (
                        <span className="h-2 w-2 rounded-full bg-red-500" />
                      )}
                      {tab === "In Progress" && (
                        <span className="h-2 w-2 rounded-full bg-orange-500" />
                      )}
                      {tab === "Completed" && (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      )}
                      <span>{tab}</span>
                      <span className="font-mono text-[11px] opacity-75">({count})</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {(() => {
              const adminOrders = filteredOrders.filter((o) =>
                adminStatusFilter === "All" ? true : o.status === adminStatusFilter
              );
              if (loadingOrders && adminOrders.length === 0) {
                return (
                  <p className="text-sm text-slate-600 dark:text-[#a1a1aa] py-8 text-center">
                    Loading consumer orders...
                  </p>
                );
              }
              if (adminOrders.length === 0) {
                return (
                  <div className="rounded-2xl border border-dashed border-slate-900/[0.14] dark:border-white/[0.12] bg-slate-900/[0.025] dark:bg-white/[0.02] p-8 text-center">
                    <p className="text-sm font-medium text-slate-900 dark:text-[#f5f5f7]">
                      {adminStatusFilter === "Completed" && completedOrdersCount > 0
                        ? `${completedOrdersCount} completed ${completedOrdersCount === 1 ? "order" : "orders"} recorded`
                        : "No consumer orders in this view"}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-[#a1a1aa] mt-1">
                      {adminStatusFilter === "Completed" && completedOrdersCount > 0
                        ? "Completed order details auto-delete after 3 seconds while preserving your order counts."
                        : "Incoming consumer tasks and their uploaded videos or photos will appear here automatically."}
                    </p>
                  </div>
                );
              }

              return (
                <div className="grid grid-cols-1 gap-5">
                  {adminOrders.map((order) => {
                    const statusStyle = getOrderStatusStyle(order.status);
                    const downloadableFiles = order.attachments.filter((a) =>
                      Boolean(a.url)
                    );
                    const isAutoDeleting =
                      Boolean(deletingOrderIds[order.orderId.toUpperCase()]) ||
                      order.status === "Completed";

                    return (
                      <article
                        key={`admin-${order.orderId}`}
                        className="rounded-2xl bg-slate-900/[0.035] dark:bg-white/[0.045] p-5 space-y-4 shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.08)]"
                      >
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2.5">
                              <span className="font-mono text-base font-bold tabular-nums text-primary">
                                {order.orderId}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopyOrderId(order.orderId)}
                                className="inline-flex items-center gap-1 rounded-lg bg-white/75 hover:bg-white dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-[#e5e5ea] cursor-pointer"
                              >
                                {copiedOrderId === order.orderId ? (
                                  <>
                                    <Check className="h-3 w-3 text-emerald-500" />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" />
                                    <span>Copy</span>
                                  </>
                                )}
                              </button>
                              <OrderStatusBadge status={order.status} />
                              {isAutoDeleting && (
                                <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
                                  Auto-deleting completed order...
                                </span>
                              )}
                            </div>
                            <h3 className="text-base font-semibold text-slate-900 dark:text-[#f5f5f7]">
                              {order.taskTitle}
                            </h3>
                            <p className="text-xs text-slate-600 dark:text-[#a1a1aa]">
                              <strong className="text-slate-900 dark:text-[#f5f5f7]">
                                {order.customerName}
                              </strong>{" "}
                              · {order.customerEmail} · {order.editType} · {order.deliveryFormat} ·{" "}
                              {new Date(order.createdAt).toLocaleString()}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {downloadableFiles.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleDownloadAllOrderFiles(order)}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors cursor-pointer"
                              >
                                <Download className="h-3.5 w-3.5" />
                                <span>Download All ({downloadableFiles.length})</span>
                              </button>
                            )}
                            <select
                              value={order.status}
                              onChange={(e) =>
                                handleStatusChange(
                                  order.orderId,
                                  e.target.value as OrderStatus
                                )
                              }
                              aria-label={`Admin status for ${order.orderId}`}
                              className={`rounded-xl px-3 py-1.5 text-xs font-semibold [color-scheme:light] dark:[color-scheme:dark] focus:outline-none cursor-pointer ${statusStyle.select}`}
                            >
                              <option value="Queued" className="bg-white text-red-700 dark:bg-[#121318] dark:text-red-300">
                                Queued (Red)
                              </option>
                              <option value="In Progress" className="bg-white text-orange-700 dark:bg-[#121318] dark:text-orange-300">
                                Under Process (Orange)
                              </option>
                              <option value="Completed" className="bg-white text-emerald-700 dark:bg-[#121318] dark:text-emerald-300">
                                Completed ✓ (Green · Auto-Delete)
                              </option>
                            </select>
                          </div>
                        </div>

                        <div className="rounded-xl bg-white/70 dark:bg-black/25 p-3.5 text-xs sm:text-sm text-slate-800 dark:text-[#e5e5ea] whitespace-pre-wrap leading-relaxed">
                          {order.instructions}
                        </div>

                        {order.attachments.length > 0 ? (
                          <div className="space-y-2">
                            <p className="text-xs font-medium text-slate-700 dark:text-[#d4d4d8]">
                              Consumer Uploaded Files ({order.attachments.length})
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                              {order.attachments.map((att) => {
                                const resolvedUrl = att.url ? mediaUrl(att.url) : "";
                                return (
                                  <div
                                    key={`admin-att-${order.orderId}-${att.id}`}
                                    className="rounded-xl bg-white/85 dark:bg-white/[0.06] p-3 space-y-2.5 shadow-[inset_0_0.5px_0_rgba(255,255,255,0.95)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.08)]"
                                  >
                                    {resolvedUrl ? (
                                      att.type === "video" ? (
                                        <video
                                          controls
                                          preload="metadata"
                                          playsInline
                                          src={resolvedUrl}
                                          className="w-full h-40 rounded-lg bg-black object-contain"
                                        />
                                      ) : att.type === "audio" ? (
                                        <div className="rounded-lg bg-slate-900/[0.06] dark:bg-black/40 p-3">
                                          <audio
                                            controls
                                            preload="metadata"
                                            src={resolvedUrl}
                                            className="w-full"
                                          />
                                        </div>
                                      ) : (
                                        <img
                                          src={resolvedUrl}
                                          alt={att.name}
                                          className="w-full h-40 rounded-lg object-cover bg-slate-900/10"
                                        />
                                      )
                                    ) : (
                                      <div className="flex h-24 items-center justify-center rounded-lg border border-dashed border-slate-900/[0.15] dark:border-white/[0.12] px-3 text-center text-[11px] text-slate-600 dark:text-[#a1a1aa]">
                                        Submitted via customer mail / local device (no direct server file URL)
                                      </div>
                                    )}

                                    <div className="flex items-center justify-between gap-2">
                                      <div className="min-w-0 flex-1">
                                        <p className="text-xs font-medium text-slate-900 dark:text-[#f5f5f7] truncate">
                                          {att.name}
                                        </p>
                                        <p className="font-mono text-[10px] text-slate-500 dark:text-[#a1a1aa] uppercase">
                                          {att.type}
                                          {att.sizeBytes > 0 ? ` · ${formatBytes(att.sizeBytes)}` : ""}
                                        </p>
                                      </div>

                                      {resolvedUrl && (
                                        <div className="flex items-center gap-1.5 shrink-0">
                                          <button
                                            type="button"
                                            onClick={() => downloadStudioMedia(att.url, att.name)}
                                            className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-[11px] font-semibold text-primary-foreground hover:bg-primary/90 transition-colors cursor-pointer"
                                          >
                                            <Download className="h-3 w-3" />
                                            <span>Download</span>
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => onOpenAssetsInTimeline([att])}
                                            className="inline-flex items-center gap-1 rounded-lg bg-slate-900/[0.06] hover:bg-slate-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-2 py-1.5 text-[11px] font-medium text-slate-900 dark:text-[#f5f5f7] cursor-pointer"
                                            title="Open in Timeline"
                                          >
                                            <Plus className="h-3 w-3" />
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ) : (
                          <p className="text-xs text-slate-500 dark:text-[#8e8e93]">
                            No media files attached to this order.
                          </p>
                        )}
                      </article>
                    );
                  })}
                </div>
              );
            })()}
          </LiquidGlassSurface>
        )}

        {/* Main Split: Intake Form + Confirmation / Queue */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: Dual-Theme Liquid Glass Task Submission Form */}
          <LiquidGlassSurface
            as="section"
            className="lg:col-span-6"
            innerClassName="p-6 sm:p-8"
          >
            <form onSubmit={handleSubmit} noValidate className="space-y-5">
              <div className="flex items-center justify-between border-b border-slate-900/[0.08] dark:border-white/[0.08] pb-4">
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-[#f5f5f7]">
                    New Customer Task
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-[#a1a1aa] mt-0.5">
                    Generates a tracked Order ID and opens Instagram &amp; Telegram send options
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-[#e5e5ea]">
                    Customer Name
                  </label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Aarav Mehta"
                    className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] px-3.5 py-2.5 text-sm text-slate-900 dark:text-[#f5f5f7] placeholder:text-slate-500 dark:placeholder:text-[#8e8e93] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.08)] focus:outline-none focus:ring-2 focus:ring-primary/50"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-[#e5e5ea]">
                    Customer Email
                  </label>
                  <input
                    type="email"
                    required
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="client@example.com"
                    className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] px-3.5 py-2.5 text-sm text-slate-900 dark:text-[#f5f5f7] placeholder:text-slate-500 dark:placeholder:text-[#8e8e93] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.08)] focus:outline-none focus:ring-2 focus:ring-primary/50"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-[#e5e5ea]">
                  Task Title
                </label>
                <input
                  type="text"
                  required
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="60s Car Launch Reel — Color Grade & Sound Mix"
                  className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] px-3.5 py-2.5 text-sm text-slate-900 dark:text-[#f5f5f7] placeholder:text-slate-500 dark:placeholder:text-[#8e8e93] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.08)] focus:outline-none focus:ring-2 focus:ring-primary/50"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-[#e5e5ea]">
                    Editing Scope
                  </label>
                  <select
                    value={editType}
                    onChange={(e) => setEditType(e.target.value)}
                    className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] px-3.5 py-2.5 text-sm text-slate-900 dark:text-[#f5f5f7] [color-scheme:light] dark:[color-scheme:dark] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.08)] focus:outline-none focus:ring-2 focus:ring-primary/50"
                  >
                    <option value="Full Video Edit" className="bg-white text-slate-900 dark:bg-[#121318] dark:text-[#f5f5f7]">Full Video Edit</option>
                    <option value="Color Grading (DaVinci)" className="bg-white text-slate-900 dark:bg-[#121318] dark:text-[#f5f5f7]">Color Grading (DaVinci)</option>
                    <option value="VFX & Motion (After Effects)" className="bg-white text-slate-900 dark:bg-[#121318] dark:text-[#f5f5f7]">VFX &amp; Motion (After Effects)</option>
                    <option value="Photo Retouching" className="bg-white text-slate-900 dark:bg-[#121318] dark:text-[#f5f5f7]">Photo Retouching</option>
                    <option value="Reels & Shorts Cut" className="bg-white text-slate-900 dark:bg-[#121318] dark:text-[#f5f5f7]">Reels &amp; Shorts Cut</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-[#e5e5ea]">
                    Delivery Format
                  </label>
                  <select
                    value={deliveryFormat}
                    onChange={(e) => setDeliveryFormat(e.target.value)}
                    className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] px-3.5 py-2.5 text-sm text-slate-900 dark:text-[#f5f5f7] [color-scheme:light] dark:[color-scheme:dark] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.08)] focus:outline-none focus:ring-2 focus:ring-primary/50"
                  >
                    <option value="4K MP4 (H.264)" className="bg-white text-slate-900 dark:bg-[#121318] dark:text-[#f5f5f7]">4K MP4 (H.264)</option>
                    <option value="ProRes 422 HQ" className="bg-white text-slate-900 dark:bg-[#121318] dark:text-[#f5f5f7]">ProRes 422 HQ</option>
                    <option value="1080p Vertical 9:16" className="bg-white text-slate-900 dark:bg-[#121318] dark:text-[#f5f5f7]">1080p Vertical 9:16</option>
                    <option value="High-Res JPEG / PNG" className="bg-white text-slate-900 dark:bg-[#121318] dark:text-[#f5f5f7]">High-Res JPEG / PNG</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-[#e5e5ea]">
                  Editing Brief &amp; Notes
                </label>
                <textarea
                  rows={4}
                  required
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="Describe cut pacing, music cues, LUT preferences, or specific photo retouching instructions..."
                  className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] p-3.5 text-sm text-slate-900 dark:text-[#f5f5f7] placeholder:text-slate-500 dark:placeholder:text-[#8e8e93] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.08)] focus:outline-none focus:ring-2 focus:ring-primary/50 resize-none"
                />
              </div>

              {/* Video, Audio & Photo Upload Box */}
              <div className="space-y-2">
                <label className="text-xs font-medium text-slate-700 dark:text-[#e5e5ea]">
                  Attach Videos, Audio, or Photos (up to 12 files)
                </label>
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    appendFiles(e.dataTransfer.files);
                  }}
                  className={`rounded-[18px] border border-dashed p-5 transition-colors ${
                    isDragging
                      ? "border-primary bg-primary/10"
                      : "border-slate-900/[0.15] bg-slate-900/[0.03] hover:border-slate-900/[0.26] dark:border-white/[0.14] dark:bg-white/[0.03] dark:hover:border-white/[0.24]"
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="video/*,image/*,audio/*,.mov,.mkv,.r3d,.braw,.heic,.dng"
                    className="hidden"
                    onChange={(e) => {
                      appendFiles(e.target.files);
                      e.target.value = "";
                    }}
                  />

                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="h-9 w-9 rounded-xl bg-white/80 dark:bg-white/[0.07] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.95),0_2px_6px_rgba(15,23,42,0.06)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] flex items-center justify-center shrink-0">
                        <Upload className="h-4 w-4 text-primary" />
                      </div>
                      <div>
                        <p className="text-xs font-medium text-slate-900 dark:text-[#f5f5f7]">
                          Drop MP4, MOV, WebM, WAV, PNG, or JPEG files
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-[#a1a1aa]">
                          Stored in Cloud Vault and attached to your Order ID
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3.5 py-2 rounded-xl bg-white/80 hover:bg-white dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-xs font-medium text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.95),0_2px_6px_rgba(15,23,42,0.06)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Choose Media
                    </button>
                  </div>

                  {queuedFiles.length > 0 && (
                    <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {queuedFiles.map((file, idx) => {
                        const key = `${file.name}-${file.size}-${file.lastModified}`;
                        const previewUrl = filePreviews[key];
                        const isVideo = isVideoFile(file);
                        const isAudio = isAudioFile(file);
                        return (
                          <div
                            key={`${key}-${idx}`}
                            className="flex items-center gap-2.5 rounded-xl bg-white/75 dark:bg-white/[0.06] p-2 shadow-[inset_0_0.5px_0_rgba(255,255,255,0.95),0_2px_6px_rgba(15,23,42,0.06)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.08)]"
                          >
                            <div className="h-10 w-14 rounded-lg overflow-hidden bg-slate-900 dark:bg-black/50 shrink-0 flex items-center justify-center">
                              {isVideo ? (
                                <Film className="h-4 w-4 text-primary" />
                              ) : isAudio ? (
                                <Music className="h-4 w-4 text-primary" />
                              ) : previewUrl ? (
                                <img
                                  src={previewUrl}
                                  alt={file.name}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <ImageIcon className="h-4 w-4 text-primary" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-medium text-slate-900 dark:text-[#f5f5f7] truncate">
                                {file.name}
                              </p>
                              <p className="font-mono text-[10px] text-slate-600 dark:text-[#a1a1aa] tabular-nums">
                                {formatBytes(file.size)}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setQueuedFiles((prev) => prev.filter((_, i) => i !== idx))
                              }
                              aria-label={`Remove ${file.name}`}
                              className="p-1 text-slate-500 dark:text-[#8e8e93] hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {submitProgress !== null && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs font-mono text-slate-600 dark:text-[#a1a1aa] tabular-nums">
                    <span>
                      {submitProgress >= 100
                        ? "Saving order & generating Order ID..."
                        : "Uploading media & preparing order..."}
                    </span>
                    <span>{submitProgress}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-900/[0.08] dark:bg-white/[0.08]">
                    <div
                      className="h-full bg-primary transition-all duration-150"
                      style={{ width: `${submitProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {submitError && (
                <p
                  role="alert"
                  className="rounded-xl bg-red-500/10 dark:bg-red-500/15 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300"
                >
                  {submitError}
                </p>
              )}

              <button
                type="submit"
                disabled={submitProgress !== null}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground shadow-[0_6px_18px_-4px_rgba(225,29,72,0.5)] hover:bg-primary/90 transition-colors cursor-pointer disabled:opacity-60"
              >
                <Send className="h-4 w-4" />
                <span>
                  {submitProgress !== null
                    ? "Submitting Task..."
                    : "Submit Task & Generate Order ID"}
                </span>
              </button>
            </form>
          </LiquidGlassSurface>

          {/* Right: Order Confirmation Receipt + Tracked Queue */}
          <div ref={receiptSectionRef} className="lg:col-span-6 space-y-6">
            {latestOrder && (
              <LiquidGlassSurface
                radiusClass="rounded-[24px]"
                innerClassName="p-6 sm:p-7 space-y-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-primary">
                      Task Logged · Order Confirmed
                    </p>
                    <div className="flex items-center gap-3 mt-1">
                      <span className="font-mono text-2xl sm:text-3xl font-bold tracking-tight tabular-nums text-slate-900 dark:text-[#f5f5f7]">
                        {latestOrder.orderId}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyOrderId(latestOrder.orderId)}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900/[0.06] hover:bg-slate-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-2.5 py-1 text-xs font-medium text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] cursor-pointer"
                      >
                        {copiedOrderId === latestOrder.orderId ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copy ID</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <span className="font-mono text-xs text-slate-600 dark:text-[#a1a1aa]">
                    {formatDispatchLabel(latestOrder.emailDispatchStatus)}
                  </span>
                </div>

                {channelRedirectBanner &&
                  channelRedirectBanner.orderId === latestOrder.orderId && (
                    <div
                      role="status"
                      className={`rounded-xl px-3.5 py-2.5 text-xs font-medium flex items-center gap-2 ${
                        channelRedirectBanner.phase === "instagram" ||
                        channelRedirectBanner.phase === "telegram" ||
                        channelRedirectBanner.phase === "shared"
                          ? "bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                          : "bg-primary/10 dark:bg-primary/15 text-primary"
                      }`}
                    >
                      {channelRedirectBanner.phase === "instagram" ||
                      channelRedirectBanner.phase === "telegram" ||
                      channelRedirectBanner.phase === "shared" ? (
                        <Check className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <Send className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span>
                        {channelRedirectBanner.detail ||
                          `Order ${latestOrder.orderId} confirmed — choose Instagram or Telegram below.`}
                      </span>
                    </div>
                  )}

                <p className="text-xs sm:text-sm text-slate-600 dark:text-[#a1a1aa] leading-relaxed">
                  Your task <strong className="text-slate-900 dark:text-[#f5f5f7]">{latestOrder.taskTitle}</strong> ({latestOrder.editType} · {latestOrder.deliveryFormat}) is saved under Order ID{" "}
                  <span className="font-mono text-slate-900 dark:text-[#f5f5f7]">{latestOrder.orderId}</span>.
                </p>

                <div className="rounded-xl bg-slate-900/[0.04] dark:bg-white/[0.045] p-3.5 space-y-2 shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.08)]">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-[#a1a1aa]">
                    <span>
                      <strong className="text-slate-900 dark:text-[#f5f5f7]">{latestOrder.customerName}</strong> ({latestOrder.customerEmail})
                    </span>
                    <OrderStatusBadge status={latestOrder.status} compact />
                  </div>
                  <p className="text-xs sm:text-sm text-slate-800 dark:text-[#e5e5ea] whitespace-pre-wrap leading-relaxed">
                    {latestOrder.instructions}
                  </p>
                  {latestOrder.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {latestOrder.attachments.map((att) =>
                        att.url ? (
                          <div
                            key={att.id}
                            className="inline-flex items-center gap-1 rounded-lg bg-white/80 dark:bg-white/[0.07] px-2.5 py-1 text-[11px] font-mono text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.95)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.08)]"
                          >
                            <a
                              href={mediaUrl(att.url)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="max-w-[150px] truncate hover:underline"
                            >
                              {att.name}
                            </a>
                            {isStudioAdmin && (
                              <button
                                type="button"
                                onClick={() => downloadStudioMedia(att.url, att.name)}
                                className="ml-1 inline-flex items-center text-primary hover:text-primary/80 cursor-pointer"
                                title={`Download ${att.name}`}
                              >
                                <Download className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        ) : (
                          <span
                            key={att.id}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-white/60 dark:bg-white/[0.05] px-2.5 py-1 text-[11px] font-mono text-slate-600 dark:text-[#a1a1aa]"
                          >
                            <span className="max-w-[180px] truncate">{att.name}</span>
                          </span>
                        )
                      )}
                    </div>
                  )}
                </div>

                {latestOrder.dispatchNote &&
                  !latestOrder.dispatchNote.toLowerCase().includes("smtp") &&
                  !latestOrder.dispatchNote.toLowerCase().includes("resend secrets") && (
                    <p className="text-xs text-slate-600 dark:text-[#a1a1aa] rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.05] px-3.5 py-2.5 shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.08)]">
                      {latestOrder.dispatchNote}
                      {latestOrder.lastDispatchedAt && (
                        <span className="block font-mono text-[11px] mt-1 tabular-nums text-slate-500 dark:text-[#8e8e93]">
                          Sent: {new Date(latestOrder.lastDispatchedAt).toLocaleString()}
                        </span>
                      )}
                    </p>
                  )}

                {(() => {
                  const { instagramUrl, telegramUrl } =
                    buildSocialOrderPayload(latestOrder);
                  const playableAttachments = latestOrder.attachments.filter((a) =>
                    Boolean(a.url)
                  );
                  const localFiles = recentLocalFiles[latestOrder.orderId] || [];
                  const canShareLocalFiles =
                    localFiles.length > 0 &&
                    typeof navigator !== "undefined" &&
                    typeof navigator.share === "function" &&
                    typeof navigator.canShare === "function" &&
                    navigator.canShare({ files: localFiles });

                  return (
                    <div className="flex flex-wrap gap-2.5">
                      <a
                        href={instagramUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) =>
                          handleChannelOptionClick(e, latestOrder, "instagram")
                        }
                        className="inline-flex items-center gap-2 rounded-xl bg-slate-900/[0.055] hover:bg-slate-900/[0.1] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-3.5 py-2.5 text-xs font-medium text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.88),inset_0_0_0_0.5px_rgba(15,23,42,0.08)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.12),inset_0_0_0_0.5px_rgba(255,255,255,0.08)] transition-colors"
                      >
                        <Instagram className="h-3.5 w-3.5 text-[#be185d] dark:text-rose-300" />
                        <span>Instagram · @rudra_podder_</span>
                        <ArrowUpRight className="h-3.5 w-3.5 text-slate-400 dark:text-[#8e8e93]" />
                      </a>

                      <a
                        href={telegramUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) =>
                          handleChannelOptionClick(e, latestOrder, "telegram")
                        }
                        className="inline-flex items-center gap-2 rounded-xl bg-slate-900/[0.055] hover:bg-slate-900/[0.1] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-3.5 py-2.5 text-xs font-medium text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.88),inset_0_0_0_0.5px_rgba(15,23,42,0.08)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.12),inset_0_0_0_0.5px_rgba(255,255,255,0.08)] transition-colors"
                      >
                        <svg
                          viewBox="0 0 24 24"
                          aria-hidden="true"
                          className="h-3.5 w-3.5 fill-current text-[#0369a1] dark:text-sky-300 shrink-0"
                        >
                          <path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z" />
                        </svg>
                        <span>Telegram · @tech_rudra_07</span>
                        <ArrowUpRight className="h-3.5 w-3.5 text-slate-400 dark:text-[#8e8e93]" />
                      </a>

                      <button
                        type="button"
                        onClick={() => {
                          setChannelShareFeedback(null);
                          setChannelPopupOrder(latestOrder);
                        }}
                        className="inline-flex items-center gap-2 rounded-xl bg-slate-900/[0.06] hover:bg-slate-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-4 py-2.5 text-xs font-medium text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] transition-colors cursor-pointer"
                      >
                        <Share2 className="h-3.5 w-3.5" />
                        <span>Open Send Popup</span>
                      </button>

                      {canShareLocalFiles && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleNativeShareOrderFiles(latestOrder)
                          }
                          className="inline-flex items-center gap-2 rounded-xl bg-slate-900/[0.06] hover:bg-slate-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-4 py-2.5 text-xs font-medium text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] transition-colors cursor-pointer"
                        >
                          <Paperclip className="h-3.5 w-3.5" />
                          <span>Share Video File</span>
                        </button>
                      )}

                      {playableAttachments.length > 0 && (
                        <button
                          type="button"
                          onClick={() => onOpenAssetsInTimeline(playableAttachments)}
                          className="inline-flex items-center gap-2 rounded-xl bg-slate-900/[0.06] hover:bg-slate-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-4 py-2.5 text-xs font-medium text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] transition-colors cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Load Media to Timeline</span>
                        </button>
                      )}
                    </div>
                  );
                })()}
              </LiquidGlassSurface>
            )}

            {/* Customer Orders Lookup & Dispatch List */}
            <LiquidGlassSurface
              as="section"
              radiusClass="rounded-[24px]"
              innerClassName="p-6 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-[#f5f5f7]">
                    Customer Order Queue
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-[#a1a1aa]">
                    Track submitted tasks by Order ID or send via Instagram (@rudra_podder_) / Telegram (@tech_rudra_07)
                  </p>
                </div>
                <form
                  onSubmit={handleLookupOrderId}
                  className="flex items-center gap-1.5 w-full sm:w-auto"
                >
                  <div className="relative flex-1 sm:w-52">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500 dark:text-[#8e8e93]" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        if (lookupError) setLookupError(null);
                      }}
                      placeholder="Find or verify Order ID..."
                      className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-[#f5f5f7] placeholder:text-slate-500 dark:placeholder:text-[#8e8e93] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.08)] focus:outline-none focus:ring-1 focus:ring-primary/60"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={lookingUpOrder}
                    className="rounded-xl bg-slate-900/[0.06] hover:bg-slate-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-3 py-1.5 text-xs font-medium text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    {lookingUpOrder ? "Finding..." : "Lookup"}
                  </button>
                </form>
              </div>

              {lookupError && (
                <p className="rounded-xl bg-red-500/10 dark:bg-red-500/15 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                  {lookupError}
                </p>
              )}

              {ordersLoadError && (
                <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.05] px-3 py-2 text-xs text-slate-600 dark:text-[#a1a1aa]">
                  <span>{ordersLoadError}</span>
                  <button
                    type="button"
                    onClick={fetchOrdersList}
                    className="font-medium text-primary hover:underline shrink-0 cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              )}

              {queueActionError && (
                <p className="rounded-xl bg-red-500/10 dark:bg-red-500/15 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                  {queueActionError}
                </p>
              )}

              {loadingOrders ? (
                <p className="text-xs text-slate-600 dark:text-[#a1a1aa] py-8 text-center">
                  Loading orders...
                </p>
              ) : filteredOrders.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-900/[0.14] dark:border-white/[0.12] bg-slate-900/[0.025] dark:bg-white/[0.02] p-8 text-center">
                  <p className="text-sm font-medium text-slate-900 dark:text-[#f5f5f7]">
                    {searchQuery.trim()
                      ? `No submitted tasks matching "${searchQuery.trim()}"`
                      : "No customer tasks submitted yet"}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-[#a1a1aa] mt-1">
                    {searchQuery.trim()
                      ? "Check the Order ID spelling (e.g. RDR-261127-XXXX) or click Lookup to query the studio server."
                      : "Submit a task on the left with your videos or photos to generate an Order ID."}
                  </p>
                </div>
              ) : (
                <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
                  {filteredOrders.map((order) => {
                    const { instagramUrl, telegramUrl } =
                      buildSocialOrderPayload(order);
                    const isSelectedReceipt = latestOrder?.orderId === order.orderId;
                    return (
                      <div
                        key={order.orderId}
                        className={`rounded-2xl bg-slate-900/[0.04] hover:bg-slate-900/[0.07] dark:bg-white/[0.05] dark:hover:bg-white/[0.075] p-4 space-y-3 transition-colors shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.08)] ${
                          isSelectedReceipt ? "ring-1 ring-primary/65" : ""
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => selectOrderReceipt(order)}
                              className="font-mono text-sm font-bold tabular-nums text-primary hover:underline cursor-pointer"
                              title="Show order receipt card"
                            >
                              {order.orderId}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyOrderId(order.orderId)}
                              title="Copy Order ID"
                              className="p-1 rounded text-slate-500 hover:text-slate-900 dark:text-[#8e8e93] dark:hover:text-white cursor-pointer"
                            >
                              {copiedOrderId === order.orderId ? (
                                <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>

                          {isStudioAdmin ? (
                            <div className="flex items-center gap-2">
                              <OrderStatusBadge status={order.status} compact />
                              <select
                                value={order.status}
                                onChange={(e) =>
                                  handleStatusChange(
                                    order.orderId,
                                    e.target.value as OrderStatus
                                  )
                                }
                                aria-label={`Order status for ${order.orderId}`}
                                className={`rounded-lg px-2.5 py-1 text-xs font-medium [color-scheme:light] dark:[color-scheme:dark] focus:outline-none cursor-pointer ${getOrderStatusStyle(order.status).select}`}
                              >
                                <option value="Queued" className="bg-white text-red-700 dark:bg-[#121318] dark:text-red-300">Queued</option>
                                <option value="In Progress" className="bg-white text-orange-700 dark:bg-[#121318] dark:text-orange-300">In Progress</option>
                                <option value="Completed" className="bg-white text-emerald-700 dark:bg-[#121318] dark:text-emerald-300">Completed ✓</option>
                              </select>
                            </div>
                          ) : (
                            <OrderStatusBadge status={order.status} />
                          )}
                        </div>

                        <div>
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-[#f5f5f7]">
                            {order.taskTitle}
                          </h3>
                          <p className="text-xs text-slate-600 dark:text-[#a1a1aa] mt-0.5">
                            {order.customerName} · {order.customerEmail} · {order.editType}
                          </p>
                          <p className="text-xs text-slate-600 dark:text-[#a1a1aa] mt-2 line-clamp-2">
                            {order.instructions}
                          </p>
                        </div>

                        {order.attachments.length > 0 && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {order.attachments.map((att) =>
                              att.url ? (
                                <a
                                  key={att.id}
                                  href={mediaUrl(att.url)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/80 hover:bg-white dark:bg-white/[0.07] dark:hover:bg-white/[0.12] px-2.5 py-1 text-[11px] font-mono text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.95),0_2px_6px_rgba(15,23,42,0.05)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.08)] transition-colors"
                                >
                                  {att.type === "video" ? (
                                    <Film className="h-3 w-3 text-primary" />
                                  ) : att.type === "audio" ? (
                                    <Music className="h-3 w-3 text-primary" />
                                  ) : (
                                    <ImageIcon className="h-3 w-3 text-primary" />
                                  )}
                                  <span className="max-w-[140px] truncate">{att.name}</span>
                                </a>
                              ) : (
                                <span
                                  key={att.id}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/65 dark:bg-white/[0.05] px-2.5 py-1 text-[11px] font-mono text-slate-600 dark:text-[#a1a1aa]"
                                >
                                  {att.type === "video" ? (
                                    <Film className="h-3 w-3 text-primary" />
                                  ) : att.type === "audio" ? (
                                    <Music className="h-3 w-3 text-primary" />
                                  ) : (
                                    <ImageIcon className="h-3 w-3 text-primary" />
                                  )}
                                  <span className="max-w-[140px] truncate">{att.name}</span>
                                </span>
                              )
                            )}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-900/[0.08] dark:border-white/[0.08]">
                          <div className="flex flex-wrap items-center gap-3">
                            <span className="font-mono text-[11px] text-slate-600 dark:text-[#a1a1aa]">
                              {formatDispatchLabel(order.emailDispatchStatus)}
                            </span>
                            <a
                              href={instagramUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) =>
                                handleChannelOptionClick(e, order, "instagram")
                              }
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[#E1306C] hover:underline"
                            >
                              <Instagram className="h-3 w-3" />
                              <span>Instagram</span>
                            </a>
                            <a
                              href={telegramUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) =>
                                handleChannelOptionClick(e, order, "telegram")
                              }
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[#229ED9] hover:underline"
                            >
                              <Send className="h-3 w-3" />
                              <span>Telegram</span>
                            </a>
                          </div>

                          {order.attachments.some((a) => Boolean(a.url)) && (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenAssetsInTimeline(
                                  order.attachments.filter((a) => Boolean(a.url))
                                )
                              }
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-900 dark:text-[#f5f5f7] hover:text-primary cursor-pointer"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              <span>Open in Timeline</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </LiquidGlassSurface>
          </div>
        </div>
      </div>

      {/* iOS Liquid Glass Order Dispatch Sheet (Instagram · Telegram) */}
      {channelPopupOrder && (() => {
        const { instagramUrl, telegramUrl } =
          buildSocialOrderPayload(channelPopupOrder);
        const localFiles = recentLocalFiles[channelPopupOrder.orderId] || [];
        const canShareLocalFiles =
          localFiles.length > 0 &&
          typeof navigator !== "undefined" &&
          typeof navigator.share === "function" &&
          typeof navigator.canShare === "function" &&
          navigator.canShare({ files: localFiles });

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="order-channel-popup-title"
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/35 dark:bg-black/65 backdrop-blur-md p-2 sm:p-5"
            onClick={() => setChannelPopupOrder(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-[460px] max-h-[92dvh] overflow-y-auto [transform:translate3d(0,0,0)] rounded-[28px] bg-white/[0.82] dark:bg-[rgba(22,23,28,0.78)] backdrop-blur-[48px] backdrop-saturate-[190%] text-slate-900 dark:text-[#f5f5f7] shadow-[0_32px_80px_-20px_rgba(15,23,42,0.28),0_4px_18px_-4px_rgba(15,23,42,0.12),inset_0_1px_0_rgba(255,255,255,0.96),inset_0_0_0_0.5px_rgba(15,23,42,0.1)] dark:shadow-[0_36px_90px_-18px_rgba(0,0,0,0.84),0_6px_20px_-4px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.18),inset_0_0_0_0.5px_rgba(255,255,255,0.1)]"
            >
              {/* Subtle colorless top optical refraction highlight */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-24 rounded-t-[28px] bg-gradient-to-b from-white/[0.45] to-transparent dark:from-white/[0.06] dark:to-transparent"
              />

              {/* Top Brand Header: Website Logo + Name */}
              <div className="relative flex items-center justify-between gap-3 px-5 sm:px-6 pt-4 pb-3.5 border-b border-slate-900/[0.08] dark:border-white/[0.08]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src={staticUrl("/assets/aistudio/IMG-20260708-WA0000_78ffaa86.jpg")}
                    alt="RUDRA EDITS"
                    referrerPolicy="no-referrer"
                    className="h-7 w-7 rounded-full object-cover shrink-0 ring-1 ring-slate-900/10 dark:ring-white/15"
                  />
                  <span className="font-display text-[15px] font-semibold tracking-tight text-slate-950 dark:text-[#f5f5f7] truncate">
                    RUDRA EDITS
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setChannelPopupOrder(null)}
                  aria-label="Close channel popup"
                  className="flex h-9 w-9 min-h-[40px] min-w-[40px] items-center justify-center rounded-full bg-slate-900/[0.06] hover:bg-slate-900/[0.11] dark:bg-white/[0.09] dark:hover:bg-white/[0.16] text-slate-600 hover:text-slate-950 dark:text-[#a1a1aa] dark:hover:text-white shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.14)] transition-colors cursor-pointer shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="relative px-5 sm:px-6 py-5 space-y-4">
                {/* Concise Sheet Title */}
                <div className="space-y-1">
                  <h2
                    id="order-channel-popup-title"
                    className="font-display text-xl font-semibold tracking-tight text-balance text-slate-950 dark:text-[#f5f5f7]"
                  >
                    Send Order Brief
                  </h2>
                  <p className="text-[13px] text-slate-600 dark:text-[#a1a1aa] leading-snug">
                    Select Instagram or Telegram to forward your Order ID, query, and attached media.
                  </p>
                </div>

                {/* Grouped Inset Summary Rows */}
                <div className="rounded-2xl bg-slate-900/[0.035] dark:bg-white/[0.045] border border-slate-900/[0.07] dark:border-white/[0.08] divide-y divide-slate-900/[0.07] dark:divide-white/[0.08] text-xs">
                  <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                    <div className="min-w-0">
                      <p className="text-[11px] text-slate-500 dark:text-[#8e8e93]">
                        Order ID
                      </p>
                      <p className="font-mono text-[13px] font-semibold tabular-nums text-slate-950 dark:text-[#f5f5f7] mt-0.5">
                        {channelPopupOrder.orderId}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyOrderId(channelPopupOrder.orderId)}
                      className="inline-flex items-center gap-1.5 min-h-[34px] rounded-lg bg-white/80 hover:bg-white dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-2.5 py-1.5 text-[11px] font-medium text-slate-800 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.9),0_1px_2px_rgba(15,23,42,0.06)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] transition-colors cursor-pointer shrink-0"
                    >
                      {copiedOrderId === channelPopupOrder.orderId ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copy ID</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="px-3.5 py-2.5 flex items-baseline justify-between gap-3">
                    <span className="text-[11px] text-slate-500 dark:text-[#8e8e93] shrink-0">
                      Task
                    </span>
                    <span className="font-medium text-slate-900 dark:text-[#f5f5f7] truncate text-right">
                      {channelPopupOrder.taskTitle}
                    </span>
                  </div>

                  <div className="px-3.5 py-2.5 space-y-1">
                    <p className="text-[11px] text-slate-500 dark:text-[#8e8e93]">
                      Full Editing Query
                    </p>
                    <p className="text-[13px] text-slate-800 dark:text-[#e5e5ea] whitespace-pre-wrap max-h-20 overflow-y-auto leading-relaxed">
                      {channelPopupOrder.instructions}
                    </p>
                  </div>

                  <div className="px-3.5 py-2.5 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-slate-500 dark:text-[#8e8e93]">
                        Video / Media Files
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-[#8e8e93]">
                        {channelPopupOrder.attachments.length}
                      </span>
                    </div>
                    {channelPopupOrder.attachments.length > 0 ? (
                      <ul className="space-y-1 max-h-20 overflow-y-auto">
                        {channelPopupOrder.attachments.map((att) => (
                          <li
                            key={att.id}
                            className="flex items-center justify-between gap-2 font-mono text-[11px] text-slate-800 dark:text-[#f5f5f7]"
                          >
                            <span className="flex items-center gap-1.5 min-w-0 truncate">
                              {att.type === "video" ? (
                                <Film className="h-3 w-3 text-slate-500 dark:text-[#a1a1aa] shrink-0" />
                              ) : att.type === "audio" ? (
                                <Music className="h-3 w-3 text-slate-500 dark:text-[#a1a1aa] shrink-0" />
                              ) : (
                                <ImageIcon className="h-3 w-3 text-slate-500 dark:text-[#a1a1aa] shrink-0" />
                              )}
                              <span className="truncate">{att.name}</span>
                            </span>
                            <span className="text-slate-500 dark:text-[#8e8e93] tabular-nums shrink-0">
                              {att.sizeBytes > 0 ? formatBytes(att.sizeBytes) : att.type.toUpperCase()}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[11px] text-slate-500 dark:text-[#8e8e93]">
                        No media attached — your Order ID and query will still carry over.
                      </p>
                    )}
                  </div>
                </div>

                {/* Professional Non-AI Grouped iOS Liquid Glass Action Rows */}
                <div className="rounded-2xl overflow-hidden bg-white/[0.65] dark:bg-white/[0.06] border border-slate-900/[0.08] dark:border-white/[0.1] divide-y divide-slate-900/[0.07] dark:divide-white/[0.08] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.95),0_8px_24px_-12px_rgba(15,23,42,0.12)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.12),0_12px_28px_-12px_rgba(0,0,0,0.45)]">
                  <a
                    href={instagramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) =>
                      handleChannelOptionClick(e, channelPopupOrder, "instagram")
                    }
                    className="group flex items-center justify-between gap-3.5 px-4 py-3.5 min-h-[64px] hover:bg-slate-900/[0.04] active:bg-slate-900/[0.07] dark:hover:bg-white/[0.07] dark:active:bg-white/[0.1] transition-colors"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-slate-900/[0.055] dark:bg-white/[0.09] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.9),inset_0_0_0_0.5px_rgba(15,23,42,0.08)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.15),inset_0_0_0_0.5px_rgba(255,255,255,0.08)] shrink-0">
                        <Instagram className="h-[19px] w-[19px] text-[#be185d] dark:text-rose-300" />
                      </div>
                      <div className="min-w-0">
                        <p className="font-display text-[15px] font-semibold text-slate-950 dark:text-[#f5f5f7] leading-tight">
                          Instagram
                        </p>
                        <p className="text-xs text-slate-600 dark:text-[#a1a1aa] truncate mt-0.5">
                          @rudra_podder_ · {canShareLocalFiles ? "Attach video & copy brief" : "Direct message"}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-400 dark:text-[#8e8e93] shrink-0 transition-transform group-hover:translate-x-0.5" />
                  </a>

                  <a
                    href={telegramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) =>
                      handleChannelOptionClick(e, channelPopupOrder, "telegram")
                    }
                    className="group flex items-center justify-between gap-3.5 px-4 py-3.5 min-h-[64px] hover:bg-slate-900/[0.04] active:bg-slate-900/[0.07] dark:hover:bg-white/[0.07] dark:active:bg-white/[0.1] transition-colors"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-slate-900/[0.055] dark:bg-white/[0.09] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.9),inset_0_0_0_0.5px_rgba(15,23,42,0.08)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.15),inset_0_0_0_0.5px_rgba(255,255,255,0.08)] shrink-0">
                        <svg
                          viewBox="0 0 24 24"
                          aria-hidden="true"
                          className="h-[19px] w-[19px] fill-current text-[#0369a1] dark:text-sky-300"
                        >
                          <path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z" />
                        </svg>
                      </div>
                      <div className="min-w-0">
                        <p className="font-display text-[15px] font-semibold text-slate-950 dark:text-[#f5f5f7] leading-tight">
                          Telegram
                        </p>
                        <p className="text-xs text-slate-600 dark:text-[#a1a1aa] truncate mt-0.5">
                          @tech_rudra_07 · {canShareLocalFiles ? "Attach video & pre-fill query" : "Pre-filled order & query"}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-400 dark:text-[#8e8e93] shrink-0 transition-transform group-hover:translate-x-0.5" />
                  </a>
                </div>

                {channelShareFeedback && (
                  <div
                    role="status"
                    className="rounded-xl bg-emerald-500/12 dark:bg-emerald-500/15 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200"
                  >
                    {channelShareFeedback}
                  </div>
                )}

                {canShareLocalFiles && (
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-[#a1a1aa]">
                    <span>Direct links:</span>
                    <a
                      href={instagramUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        handleSelectChannelRedirect(channelPopupOrder, "instagram")
                      }
                      className="inline-flex items-center gap-1 font-medium text-slate-900 dark:text-[#f5f5f7] hover:underline"
                    >
                      <span>@rudra_podder_</span>
                      <ArrowUpRight className="h-3 w-3 text-slate-400 dark:text-[#8e8e93]" />
                    </a>
                    <span aria-hidden="true">·</span>
                    <a
                      href={telegramUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        handleSelectChannelRedirect(channelPopupOrder, "telegram")
                      }
                      className="inline-flex items-center gap-1 font-medium text-slate-900 dark:text-[#f5f5f7] hover:underline"
                    >
                      <span>@tech_rudra_07</span>
                      <ArrowUpRight className="h-3 w-3 text-slate-400 dark:text-[#8e8e93]" />
                    </a>
                  </div>
                )}

                <p className="text-[11px] text-slate-500 dark:text-[#8e8e93] leading-relaxed">
                  {canShareLocalFiles
                    ? "On mobile, tapping an option opens your share sheet with the video file attached and copies your Order ID and query to the clipboard."
                    : "Telegram pre-fills your Order ID, query, and video link. Instagram copies your complete order details and video link for direct paste."}
                </p>

                {/* Bottom Action Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-900/[0.08] dark:border-white/[0.08]">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyFullOrderBrief(channelPopupOrder)
                      }
                      className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl bg-slate-900/[0.055] hover:bg-slate-900/[0.1] dark:bg-white/[0.08] dark:hover:bg-white/[0.13] px-3 py-2 text-xs font-medium text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] transition-colors cursor-pointer"
                    >
                      {copiedBriefOrderId === channelPopupOrder.orderId ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span>Copied Brief</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copy Brief</span>
                        </>
                      )}
                    </button>

                    {canShareLocalFiles && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleNativeShareOrderFiles(channelPopupOrder)
                        }
                        className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl bg-slate-900/[0.055] hover:bg-slate-900/[0.1] dark:bg-white/[0.08] dark:hover:bg-white/[0.13] px-3 py-2 text-xs font-medium text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] transition-colors cursor-pointer"
                      >
                        <Share2 className="h-3.5 w-3.5" />
                        <span>Share File</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setChannelPopupOrder(null)}
                    className="min-h-[40px] rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-white/90 px-4 py-2 text-xs font-medium text-white dark:text-slate-950 transition-colors cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </main>
  );
};
