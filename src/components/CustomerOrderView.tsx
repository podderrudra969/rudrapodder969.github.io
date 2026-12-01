import React, { useCallback, useEffect, useRef, useState } from "react";
import type {
  CustomerOrder,
  EmailDispatchStatus,
  OrderStatus,
  StudioAsset,
} from "../types/studio";
import { apiUrl, getApiBaseOrigin, mediaUrl, staticUrl } from "../lib/api";
import { copyToClipboard } from "../lib/clipboard";
import {
  clearWorkspaceAccessToken,
  classifyFirebaseAuthError,
  deleteOrderFromFirestore,
  getOrderByIdFromFirestore,
  getWorkspaceAccessToken,
  recordCompletedOrderInFirestoreStats,
  recordNewOrderInFirestoreStats,
  requestWorkspaceAccessToken,
  saveOrderToFirestore,
  subscribeToOrdersInFirestore,
  subscribeToOrderStatsInFirestore,
  updateOrderCustomerDispatchInFirestore,
  updateOrderStatusInFirestore,
  type StudioOrderStats,
} from "../lib/firebase";
import {
  GMAIL_DIRECT_ATTACHMENT_LIMIT_BYTES,
  sendOrderViaCustomerGmail,
  WorkspaceAuthError,
} from "../lib/gmailForwarder";
import { downloadStudioMedia } from "../lib/download";
import { formatBytes } from "../lib/timecode";
import { LiquidGlassSurface } from "@/components/ui/liquid-glass-surface";
import {
  Check,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Mail,
  Music,
  Paperclip,
  Plus,
  Search,
  Send,
  Trash2,
  Upload,
  X,
} from "lucide-react";

const FORWARD_EMAIL = "podderrudra969@gmail.com";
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
  return {
    ...raw,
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
    case "customer_gmail_sent":
      return `Sent via your Gmail to ${FORWARD_EMAIL}`;
    case "resend_sent":
    case "smtp_sent":
    case "webhook_sent":
      return `Forwarded to ${FORWARD_EMAIL}`;
    default:
      return `Ready to send via Gmail to ${FORWARD_EMAIL}`;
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

function buildMailPayload(order: CustomerOrder) {
  const origin = getApiBaseOrigin() || window.location.origin;
  const attachments = Array.isArray(order.attachments) ? order.attachments : [];
  const mediaLines =
    attachments.length > 0
      ? attachments
          .map((a, idx) => {
            const sizeLabel = a.sizeBytes > 0 ? `, ${formatBytes(a.sizeBytes)}` : "";
            if (!a.url || a.url.startsWith("blob:") || a.url.startsWith("data:")) {
              return `${idx + 1}. ${a.name} (${a.type.toUpperCase()}${sizeLabel})\n   Video/Media File: Attached via Mail/Share sheet (or attach from device before tapping Send).`;
            }
            const fullUrl = a.url.startsWith("http") ? a.url : `${origin}${a.url}`;
            const downloadJoin = fullUrl.includes("?") ? "&" : "?";
            const downloadLink = `${fullUrl}${downloadJoin}download=1&filename=${encodeURIComponent(
              a.name
            )}`;
            return `${idx + 1}. ${a.name} (${a.type.toUpperCase()}${sizeLabel})\n   Stream Video/File: ${fullUrl}\n   Direct Download: ${downloadLink}`;
          })
          .join("\n")
      : "No media files attached.";

  const subject = `[Order ${order.orderId}] ${order.taskTitle} — ${order.customerName}`;
  const body = [
    `RUDRA EDITS — Customer Editing Order`,
    `Forward To: ${FORWARD_EMAIL}`,
    `Order ID: ${order.orderId}`,
    `Task Title: ${order.taskTitle}`,
    `Customer Name: ${order.customerName}`,
    `Customer Email: ${order.customerEmail}`,
    `Editing Scope: ${order.editType}`,
    `Delivery Format: ${order.deliveryFormat}`,
    ``,
    `Full Editing Query / Instructions:`,
    order.instructions,
    ``,
    `Video / Media Files (${attachments.length}):`,
    mediaLines,
  ].join("\n");

  const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
    FORWARD_EMAIL
  )}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  const mailtoUrl = `mailto:${FORWARD_EMAIL}?subject=${encodeURIComponent(
    subject
  )}&body=${encodeURIComponent(body)}`;

  return { subject, body, gmailUrl, mailtoUrl };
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
    forwardTarget: FORWARD_EMAIL,
    emailDispatchStatus: "queued_for_mail_client",
    dispatchNote: `Order ${orderId} saved. Confirm below to send your Order ID, full editing query, and attached file(s) directly from your Gmail to ${FORWARD_EMAIL}.`,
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
  const [recentLocalFiles, setRecentLocalFiles] = useState<Record<string, File[]>>({});
  const [gmailConfirmState, setGmailConfirmState] = useState<{
    order: CustomerOrder;
    files: File[];
  } | null>(null);
  const [gmailSendingStage, setGmailSendingStage] = useState<string | null>(null);
  const [gmailSendError, setGmailSendError] = useState<string | null>(null);
  const [gmailRedirectBanner, setGmailRedirectBanner] = useState<{
    orderId: string;
    phase: "awaiting_confirmation" | "sent_gmail" | "opened" | "shared" | "needs_file_tap";
    detail?: string;
  } | null>(null);
  const [deletingOrderIds, setDeletingOrderIds] = useState<Record<string, boolean>>({});
  const [adminStatusFilter, setAdminStatusFilter] = useState<"All" | OrderStatus>("All");

  const fileInputRef = useRef<HTMLInputElement>(null);
  const receiptSectionRef = useRef<HTMLDivElement>(null);
  const hiddenMailtoLinkRef = useRef<HTMLAnchorElement>(null);
  const autoDeleteTimersRef = useRef<Map<string, number>>(new Map());
  const deletedOrderIdsRef = useRef<Set<string>>(new Set());
  const prevFirestoreIdsRef = useRef<Set<string>>(new Set());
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

  const mergeOrderStats = useCallback((incoming?: Partial<StudioOrderStats> | null) => {
    if (!incoming) return;
    setOrderStats((prev) => {
      const next: StudioOrderStats = {
        totalOrders: Math.max(
          prev.totalOrders,
          typeof incoming.totalOrders === "number" && Number.isFinite(incoming.totalOrders)
            ? Math.max(0, Math.floor(incoming.totalOrders))
            : 0
        ),
        completedOrders: Math.max(
          prev.completedOrders,
          typeof incoming.completedOrders === "number" &&
            Number.isFinite(incoming.completedOrders)
            ? Math.max(0, Math.floor(incoming.completedOrders))
            : 0
        ),
      };
      persistCachedOrderStats(next);
      return next;
    });
  }, []);

  const fetchOrdersList = useCallback(async () => {
    setLoadingOrders(true);
    setOrdersLoadError(null);
    try {
      const res = await fetch(apiUrl("/api/orders"));
      if (!res.ok) {
        throw new Error(`Server returned status ${res.status}`);
      }
      const data = (await res.json()) as {
        orders?: CustomerOrder[];
        orderStats?: StudioOrderStats;
      };
      const serverOrders = Array.isArray(data.orders)
        ? data.orders
            .map(normalizeOrder)
            .filter((o) => !deletedOrderIdsRef.current.has(o.orderId.toUpperCase()))
        : [];
      if (data.orderStats) {
        mergeOrderStats(data.orderStats);
      }
      setOrders((prev) => {
        const filteredPrev = prev.filter(
          (o) => !deletedOrderIdsRef.current.has(o.orderId.toUpperCase())
        );
        const merged = mergeOrderLists(serverOrders, filteredPrev);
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
        const freshMatch = serverOrders.find(
          (o) => o.orderId.toUpperCase() === storedId.toUpperCase()
        );
        return freshMatch ?? prev;
      });
    } catch (err) {
      if (!getApiBaseOrigin()) {
        setOrdersLoadError(
          err instanceof Error
            ? `Could not refresh live queue from studio server (${err.message}).`
            : "Could not refresh live queue from studio server."
        );
      }
    } finally {
      setLoadingOrders(false);
    }
  }, []);

  useEffect(() => {
    fetchOrdersList();
  }, [fetchOrdersList]);

  useEffect(() => {
    if (!currentUserUid) return;
    const unsubscribeStats = subscribeToOrderStatsInFirestore(
      currentUserUid,
      (stats) => {
        mergeOrderStats(stats);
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
    return () => unsubscribe();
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
      if (isStudioAdmin) {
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

      const res = await fetch(apiUrl(`/api/orders/${encodeURIComponent(trimmed)}`));
      const data = (await res.json()) as { order?: CustomerOrder; error?: string };
      if (!res.ok || !data.order) {
        setLookupError(data.error || `Order ID "${trimmed}" was not found.`);
        return;
      }
      const found = normalizeOrder(data.order);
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
      serverStats?: StudioOrderStats
    ) => {
      const sanitizedCreated: CustomerOrder =
        created.emailDispatchStatus === "queued_for_mail_client"
          ? {
              ...created,
              dispatchNote: `Order ${created.orderId} saved. Confirm customer-side Gmail dispatch to send your Order ID, full query, and attached media directly to ${FORWARD_EMAIL}.`,
            }
          : created;

      try {
        await saveOrderToFirestore(sanitizedCreated);
      } catch (fsErr) {
        console.warn("Could not sync order to Firestore:", fsErr);
      }
      try {
        const updatedStats = await recordNewOrderInFirestoreStats(
          Math.max(orderStats.totalOrders + 1, orders.length + 1)
        );
        if (updatedStats) {
          mergeOrderStats(updatedStats);
        }
      } catch (statsErr) {
        console.warn("Could not update Firestore order count:", statsErr);
      }
      if (serverStats) {
        mergeOrderStats(serverStats);
      } else {
        mergeOrderStats({
          totalOrders: Math.max(orderStats.totalOrders, orders.length) + 1,
          completedOrders: orderStats.completedOrders,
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

      setGmailSendError(null);
      setGmailConfirmState({
        order: sanitizedCreated,
        files: submittedFiles,
      });
      setGmailRedirectBanner({
        orderId: sanitizedCreated.orderId,
        phase: "awaiting_confirmation",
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

    const completeWithOfflineOrder = () => {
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
      void finalizeCreatedOrder(localOrder);
    };

    const formData = new FormData();
    formData.append("orderId", preGeneratedOrderId);
    formData.append("customerName", trimmedName);
    formData.append("customerEmail", trimmedEmail);
    formData.append("taskTitle", trimmedTitle);
    formData.append("editType", editType);
    formData.append("deliveryFormat", deliveryFormat);
    formData.append("instructions", trimmedInstructions);
    for (const file of queuedFiles) {
      formData.append("files", file);
    }

    setSubmitProgress(0);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", apiUrl("/api/orders"));
    xhr.timeout = 180_000;

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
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
      } else if (!parsed?.error && (xhr.status === 0 || xhr.status === 404 || xhr.status >= 500 || Boolean(getApiBaseOrigin()))) {
        completeWithOfflineOrder();
      } else {
        setSubmitError(
          parsed?.error ||
            `Unable to submit task (HTTP ${xhr.status || "error"}). Please try again.`
        );
      }
    };

    xhr.ontimeout = () => {
      setSubmitProgress(null);
      if (getApiBaseOrigin()) {
        completeWithOfflineOrder();
      } else {
        setSubmitError(
          "Order upload timed out. Try smaller files or check your connection."
        );
      }
    };

    xhr.onerror = () => {
      setSubmitProgress(null);
      completeWithOfflineOrder();
    };

    xhr.send(formData);
  };

  const handleStatusChange = async (orderId: string, status: OrderStatus) => {
    if (!isStudioAdmin) return;
    setQueueActionError(null);
    const previousOrder = orders.find((o) => o.orderId === orderId);
    const transitioningToCompleted =
      previousOrder?.status !== "Completed" && status === "Completed";
    if (status === "Completed") {
      scheduleAutoDeleteCompletedOrder(orderId);
      if (transitioningToCompleted) {
        mergeOrderStats({
          totalOrders: Math.max(orderStats.totalOrders, orders.length),
          completedOrders: orderStats.completedOrders + 1,
        });
      }
    } else {
      cancelScheduledAutoDelete(orderId);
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
        if (stats) mergeOrderStats(stats);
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
        mergeOrderStats(data.orderStats);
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

  const openCustomerGmailConfirm = (order: CustomerOrder) => {
    setGmailSendError(null);
    setGmailSendingStage(null);
    setGmailConfirmState({
      order,
      files: recentLocalFiles[order.orderId] || [],
    });
  };

  const handleConfirmCustomerGmailSend = async () => {
    if (!gmailConfirmState || gmailSendingStage) return;
    const { order, files } = gmailConfirmState;
    setGmailSendError(null);
    setGmailSendingStage("Checking your Gmail & Google Drive permission...");

    try {
      let token = getWorkspaceAccessToken();
      if (!token) {
        token = await requestWorkspaceAccessToken();
      }

      let result;
      try {
        result = await sendOrderViaCustomerGmail({
          accessToken: token,
          order,
          files,
          recipientEmail: FORWARD_EMAIL,
          onStageChange: setGmailSendingStage,
        });
      } catch (err) {
        if (err instanceof WorkspaceAuthError) {
          clearWorkspaceAccessToken();
          setGmailSendingStage("Requesting fresh Gmail & Drive approval...");
          const freshToken = await requestWorkspaceAccessToken(true);
          result = await sendOrderViaCustomerGmail({
            accessToken: freshToken,
            order,
            files,
            recipientEmail: FORWARD_EMAIL,
            onStageChange: setGmailSendingStage,
          });
        } else {
          throw err;
        }
      }

      const attachedNames = result.directlyAttachedFiles;
      const driveNames = result.driveSharedFiles.map((d) => d.fileName);
      let dispatchNote = `Sent directly from your Gmail to ${FORWARD_EMAIL} with Order ID and full editing query.`;
      if (attachedNames.length > 0 && driveNames.length > 0) {
        dispatchNote = `Sent from your Gmail to ${FORWARD_EMAIL} with attached media (${attachedNames.join(", ")}) and Google Drive link(s) (${driveNames.join(", ")}).`;
      } else if (attachedNames.length > 0) {
        dispatchNote = `Sent from your Gmail to ${FORWARD_EMAIL} with attached file(s): ${attachedNames.join(", ")}.`;
      } else if (driveNames.length > 0) {
        dispatchNote = `Sent from your Gmail to ${FORWARD_EMAIL} with shared Google Drive video link(s): ${driveNames.join(", ")}.`;
      }

      const dispatchedAt = new Date().toISOString();
      const updatedAttachments = order.attachments.map((att, idx) => {
        const nextUrl = result.updatedAttachmentUrls[idx];
        return nextUrl ? { ...att, url: nextUrl } : att;
      });
      const updatedOrder: CustomerOrder = normalizeOrder({
        ...order,
        attachments: updatedAttachments,
        emailDispatchStatus: "customer_gmail_sent",
        dispatchNote,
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
      setGmailConfirmState(null);
      setGmailRedirectBanner({
        orderId: updatedOrder.orderId,
        phase: "sent_gmail",
        detail: dispatchNote,
      });

      try {
        await updateOrderCustomerDispatchInFirestore(updatedOrder.orderId, {
          emailDispatchStatus: "customer_gmail_sent",
          dispatchNote,
          attachmentUrls: result.updatedAttachmentUrls,
        });
      } catch (fsErr) {
        console.warn("Could not update Firestore customer dispatch receipt:", fsErr);
      }
    } catch (err) {
      const classified = classifyFirebaseAuthError(err);
      setGmailSendError(
        classified.isPopupClosed || classified.isPopupBlocked
          ? classified.message
          : err instanceof Error
            ? err.message
            : "Unable to send order via Gmail right now."
      );
    } finally {
      setGmailSendingStage(null);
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
                Attach raw videos or photos, receive a unique Order ID immediately, and forward your task straight to{" "}
                <span className="font-mono text-slate-900 dark:text-[#f5f5f7]">{FORWARD_EMAIL}</span>.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-2 gap-6 sm:gap-10 shrink-0">
              <div>
                <p className="text-xs text-slate-600 dark:text-[#a1a1aa]">Dispatch Target</p>
                <p className="font-mono text-xs sm:text-sm font-semibold mt-0.5 text-slate-900 dark:text-[#f5f5f7]">
                  {FORWARD_EMAIL}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-600 dark:text-[#a1a1aa]">Total Orders</p>
                <p className="font-mono text-lg font-semibold tabular-nums mt-0.5 text-slate-900 dark:text-[#f5f5f7]">
                  {Math.max(orderStats.totalOrders, orders.length)}
                </p>
                <p className="font-mono text-[11px] text-slate-500 dark:text-[#8e8e93] tabular-nums">
                  {orders.length} active · {orderStats.completedOrders} completed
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
                      ? orders.length
                      : orders.filter((o) => o.status === tab).length;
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
                      No consumer orders in this view
                    </p>
                    <p className="text-xs text-slate-600 dark:text-[#a1a1aa] mt-1">
                      Incoming consumer tasks and their uploaded videos or photos will appear here automatically.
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
                    Generates a tracked Order ID and forwards media to {FORWARD_EMAIL}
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
            <a
              ref={hiddenMailtoLinkRef}
              href="mailto:"
              className="sr-only"
              aria-hidden="true"
              tabIndex={-1}
            >
              Open Mail App
            </a>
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

                {gmailRedirectBanner &&
                  gmailRedirectBanner.orderId === latestOrder.orderId && (
                    <div
                      role="status"
                      className={`rounded-xl px-3.5 py-2.5 text-xs font-medium flex items-center gap-2 ${
                        gmailRedirectBanner.phase === "sent_gmail"
                          ? "bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                          : "bg-primary/10 dark:bg-primary/15 text-primary"
                      }`}
                    >
                      {gmailRedirectBanner.phase === "sent_gmail" ? (
                        <Check className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <Mail className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span>
                        {gmailRedirectBanner.phase === "sent_gmail"
                          ? gmailRedirectBanner.detail ||
                            `Order ${latestOrder.orderId}, full query, and attached file(s) sent from your Gmail to ${FORWARD_EMAIL}.`
                          : gmailRedirectBanner.phase === "awaiting_confirmation"
                            ? `Order ${latestOrder.orderId} confirmed — confirm in the dialog or click "Send Order + Video via Gmail" below to forward your Order ID, full query, and attached video from your Gmail to ${FORWARD_EMAIL}.`
                            : gmailRedirectBanner.phase === "shared"
                              ? `Mail share sheet opened for Order ${latestOrder.orderId} with your video file(s) and full editing query.`
                              : gmailRedirectBanner.phase === "needs_file_tap"
                                ? `Tap "Send Order + Video via Gmail" below to send your attached video file directly from your Gmail to ${FORWARD_EMAIL}.`
                                : `Mail app opened for Order ${latestOrder.orderId} with your Order ID and full editing query.`}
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
                  const { subject, body, gmailUrl, mailtoUrl } = buildMailPayload(latestOrder);
                  const playableAttachments = latestOrder.attachments.filter((a) =>
                    Boolean(a.url)
                  );
                  const localFiles = recentLocalFiles[latestOrder.orderId] || [];
                  const canShareFilesToGmail =
                    localFiles.length > 0 &&
                    typeof navigator !== "undefined" &&
                    typeof navigator.share === "function" &&
                    typeof navigator.canShare === "function" &&
                    navigator.canShare({ files: localFiles });

                  const handleShareFilesToGmail = async () => {
                    try {
                      await navigator.share({
                        files: localFiles,
                        title: subject,
                        text: body,
                      });
                      setGmailRedirectBanner({
                        orderId: latestOrder.orderId,
                        phase: "shared",
                      });
                    } catch (err) {
                      if (err instanceof Error && err.name === "AbortError") {
                        return;
                      }
                      hiddenMailtoLinkRef.current?.setAttribute("href", mailtoUrl);
                      hiddenMailtoLinkRef.current?.click();
                    }
                  };

                  return (
                    <div className="flex flex-wrap gap-2.5">
                      <button
                        type="button"
                        onClick={() => openCustomerGmailConfirm(latestOrder)}
                        className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground shadow-[0_4px_14px_-4px_rgba(225,29,72,0.5)] hover:bg-primary/90 transition-colors cursor-pointer"
                      >
                        <Paperclip className="h-3.5 w-3.5" />
                        <span>
                          {latestOrder.emailDispatchStatus === "customer_gmail_sent"
                            ? localFiles.length > 0
                              ? "Resend Order + Video via Gmail"
                              : "Resend Order via Gmail"
                            : localFiles.length > 0
                              ? "Send Order + Video via Gmail"
                              : "Send Order via Gmail"}
                        </span>
                      </button>

                      {canShareFilesToGmail && (
                        <button
                          type="button"
                          onClick={handleShareFilesToGmail}
                          className="inline-flex items-center gap-2 rounded-xl bg-slate-900/[0.06] hover:bg-slate-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-4 py-2.5 text-xs font-medium text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] transition-colors cursor-pointer"
                        >
                          <Mail className="h-3.5 w-3.5" />
                          <span>Share File to Mail App</span>
                        </button>
                      )}

                      <a
                        href={mailtoUrl}
                        className="inline-flex items-center gap-2 rounded-xl bg-slate-900/[0.06] hover:bg-slate-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-4 py-2.5 text-xs font-medium text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] transition-colors"
                      >
                        <Mail className="h-3.5 w-3.5" />
                        <span>Open Mail App</span>
                      </a>

                      <a
                        href={gmailUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 rounded-xl bg-slate-900/[0.06] hover:bg-slate-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-4 py-2.5 text-xs font-medium text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] transition-colors"
                      >
                        <span>Gmail Compose</span>
                      </a>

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
                    Track submitted tasks by Order ID or forward media to {FORWARD_EMAIL}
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
                    const { gmailUrl } = buildMailPayload(order);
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
                            <button
                              type="button"
                              onClick={() => openCustomerGmailConfirm(order)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer"
                            >
                              <Paperclip className="h-3 w-3" />
                              <span>
                                {(recentLocalFiles[order.orderId]?.length ?? 0) > 0
                                  ? "Send via Gmail + Video"
                                  : "Send via Gmail"}
                              </span>
                            </button>
                            <a
                              href={gmailUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-950 dark:text-[#a1a1aa] dark:hover:text-white hover:underline"
                            >
                              <Mail className="h-3 w-3" />
                              <span>Gmail Web</span>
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

      {/* Mandatory User Confirmation Dialog for Customer-Side Gmail + Drive Dispatch */}
      {gmailConfirmState && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="gmail-forward-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 dark:bg-black/65 backdrop-blur-md p-4"
          onClick={() => {
            if (!gmailSendingStage) setGmailConfirmState(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-[24px] bg-white/[0.9] dark:bg-[rgba(20,22,28,0.88)] backdrop-blur-[44px] backdrop-saturate-[180%] text-slate-900 dark:text-[#f5f5f7] p-6 sm:p-7 shadow-[0_24px_60px_-16px_rgba(15,23,42,0.22),inset_0_0.5px_0_rgba(255,255,255,0.98),inset_0_0_0_0.5px_rgba(15,23,42,0.08)] dark:shadow-[0_28px_70px_-16px_rgba(0,0,0,0.78),inset_0_0.5px_0_rgba(255,255,255,0.16),inset_0_0_0_0.5px_rgba(255,255,255,0.08)] space-y-4"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-primary/15 flex items-center justify-center shrink-0">
                  <Mail className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <h2
                    id="gmail-forward-dialog-title"
                    className="font-display text-lg font-semibold text-slate-900 dark:text-[#f5f5f7]"
                  >
                    Confirm Gmail Order Dispatch
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-[#a1a1aa]">
                    Sends directly from your Gmail to{" "}
                    <span className="font-mono text-slate-900 dark:text-[#f5f5f7]">
                      {FORWARD_EMAIL}
                    </span>
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={Boolean(gmailSendingStage)}
                onClick={() => setGmailConfirmState(null)}
                aria-label="Cancel Gmail dispatch"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-900/[0.05] hover:bg-slate-900/[0.1] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-slate-600 dark:text-[#a1a1aa] cursor-pointer disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-2xl bg-slate-900/[0.045] dark:bg-white/[0.05] p-4 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-600 dark:text-[#a1a1aa]">Order ID</span>
                <span className="font-mono font-bold text-primary">
                  {gmailConfirmState.order.orderId}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-600 dark:text-[#a1a1aa]">Recipient</span>
                <span className="font-mono font-medium text-slate-900 dark:text-[#f5f5f7]">
                  {FORWARD_EMAIL}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-600 dark:text-[#a1a1aa]">Task Title</span>
                <span className="font-medium text-slate-900 dark:text-[#f5f5f7] truncate max-w-[260px]">
                  {gmailConfirmState.order.taskTitle}
                </span>
              </div>
              <div className="pt-1 border-t border-slate-900/[0.07] dark:border-white/[0.08] space-y-1">
                <p className="text-slate-600 dark:text-[#a1a1aa] font-medium">
                  Full Editing Query
                </p>
                <p className="text-slate-800 dark:text-[#e5e5ea] whitespace-pre-wrap max-h-24 overflow-y-auto leading-relaxed">
                  {gmailConfirmState.order.instructions}
                </p>
              </div>
              <div className="pt-1 border-t border-slate-900/[0.07] dark:border-white/[0.08] space-y-1.5">
                <p className="text-slate-600 dark:text-[#a1a1aa] font-medium">
                  Attached Media ({gmailConfirmState.files.length} file
                  {gmailConfirmState.files.length === 1 ? "" : "s"})
                </p>
                {gmailConfirmState.files.length > 0 ? (
                  <>
                    <ul className="space-y-1 max-h-28 overflow-y-auto">
                      {gmailConfirmState.files.map((file, idx) => (
                        <li
                          key={`${file.name}-${file.size}-${idx}`}
                          className="flex items-center justify-between gap-2 font-mono text-[11px] text-slate-800 dark:text-[#f5f5f7]"
                        >
                          <span className="truncate">{file.name}</span>
                          <span className="text-slate-500 dark:text-[#a1a1aa] shrink-0">
                            {formatBytes(file.size)}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <p className="text-[11px] text-slate-600 dark:text-[#a1a1aa]">
                      {gmailConfirmState.files.reduce((sum, f) => sum + f.size, 0) <=
                      GMAIL_DIRECT_ATTACHMENT_LIMIT_BYTES
                        ? "Files up to 18 MB attach directly inside your Gmail message."
                        : "Larger videos (>18 MB) upload to your Google Drive, grant read access to podderrudra969@gmail.com, and link inside the email."}
                    </p>
                  </>
                ) : (
                  <p className="text-[11px] text-slate-600 dark:text-[#a1a1aa]">
                    Sends your Order ID, full editing query, and any saved media links.
                  </p>
                )}
              </div>
            </div>

            {gmailSendingStage && (
              <div
                role="status"
                className="rounded-xl bg-primary/10 dark:bg-primary/15 px-3.5 py-2.5 text-xs font-medium text-primary"
              >
                {gmailSendingStage}
              </div>
            )}

            {gmailSendError && (
              <p
                role="alert"
                className="rounded-xl bg-red-500/10 dark:bg-red-500/15 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300"
              >
                {gmailSendError}
              </p>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:flex-wrap sm:justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={Boolean(gmailSendingStage)}
                onClick={() => setGmailConfirmState(null)}
                className="rounded-xl bg-slate-900/[0.06] hover:bg-slate-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-4 py-2.5 text-xs font-medium text-slate-800 dark:text-[#e5e5ea] transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              {gmailConfirmState.files.length > 0 &&
                typeof navigator !== "undefined" &&
                typeof navigator.share === "function" &&
                typeof navigator.canShare === "function" &&
                navigator.canShare({ files: gmailConfirmState.files }) && (
                  <button
                    type="button"
                    disabled={Boolean(gmailSendingStage)}
                    onClick={() => {
                      const targetOrder = gmailConfirmState.order;
                      const targetFiles = gmailConfirmState.files;
                      const { subject, body, mailtoUrl } = buildMailPayload(targetOrder);
                      void navigator
                        .share({
                          files: targetFiles,
                          title: subject,
                          text: body,
                        })
                        .then(() => {
                          setGmailConfirmState(null);
                          setGmailRedirectBanner({
                            orderId: targetOrder.orderId,
                            phase: "shared",
                          });
                        })
                        .catch((err) => {
                          if (err instanceof Error && err.name === "AbortError") {
                            return;
                          }
                          hiddenMailtoLinkRef.current?.setAttribute("href", mailtoUrl);
                          hiddenMailtoLinkRef.current?.click();
                        });
                    }}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-100 px-4 py-2.5 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <Paperclip className="h-3.5 w-3.5" />
                    <span>Share Video to Gmail App</span>
                  </button>
                )}
              <button
                type="button"
                disabled={Boolean(gmailSendingStage)}
                onClick={handleConfirmCustomerGmailSend}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-xs font-semibold text-primary-foreground shadow-[0_6px_18px_-4px_rgba(225,29,72,0.5)] hover:bg-primary/90 transition-colors cursor-pointer disabled:opacity-60"
              >
                <Send className="h-3.5 w-3.5" />
                <span>
                  {gmailSendingStage
                    ? "Sending..."
                    : "Confirm & Send via Gmail"}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
};
