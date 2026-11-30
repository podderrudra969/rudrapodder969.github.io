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
  getOrderByIdFromFirestore,
  saveOrderToFirestore,
  subscribeToOrdersInFirestore,
  updateOrderStatusInFirestore,
} from "../lib/firebase";
import { formatBytes } from "../lib/timecode";
import { LiquidGlassSurface } from "@/components/ui/liquid-glass-surface";
import {
  Check,
  Copy,
  Film,
  Image as ImageIcon,
  Mail,
  Music,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Upload,
} from "lucide-react";

const FORWARD_EMAIL = "podderrudra969@gmail.com";
const MAX_FILES_PER_ORDER = 12;
const MAX_FILE_BYTES = 512 * 1024 * 1024;
const LOCAL_ORDERS_KEY = "rudra_recent_orders_v1";
const LOCAL_LATEST_ORDER_ID_KEY = "rudra_latest_order_id_v1";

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
    case "resend_sent":
      return `Auto-emailed to ${FORWARD_EMAIL} (Resend)`;
    case "smtp_sent":
      return `Auto-emailed to ${FORWARD_EMAIL} (SMTP)`;
    case "webhook_sent":
      return `Forwarded to ${FORWARD_EMAIL} (Webhook)`;
    default:
      return `Ready to forward to ${FORWARD_EMAIL}`;
  }
}

interface CustomerOrderViewProps {
  defaultName?: string;
  defaultEmail?: string;
  currentUserUid?: string;
  isStudioAdmin?: boolean;
  onOrderAssetsCreated: (assets: StudioAsset[]) => void;
  onOpenAssetsInTimeline: (assets: StudioAsset[]) => void;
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
              return `${idx + 1}. ${a.name} (${a.type.toUpperCase()}${sizeLabel})\n   File Status: Selected on customer device — attach in Gmail if not already uploaded.`;
            }
            const fullUrl = a.url.startsWith("http") ? a.url : `${origin}${a.url}`;
            return `${idx + 1}. ${a.name} (${a.type.toUpperCase()}${sizeLabel})\n   Uploaded File Link: ${fullUrl}`;
          })
          .join("\n")
      : "No media files attached.";

  const subject = `[Order ${order.orderId}] ${order.taskTitle} — ${order.customerName}`;
  const body = [
    `RUDRA EDITS — Customer Editing Order`,
    `Order ID: ${order.orderId}`,
    `Customer Name: ${order.customerName}`,
    `Customer Email: ${order.customerEmail}`,
    `Editing Scope: ${order.editType}`,
    `Delivery Format: ${order.deliveryFormat}`,
    ``,
    `Editing Query / Instructions:`,
    order.instructions,
    ``,
    `Uploaded Files (${attachments.length}):`,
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
  customerName: string;
  customerEmail: string;
  taskTitle: string;
  editType: string;
  deliveryFormat: string;
  instructions: string;
  files: File[];
}): CustomerOrder {
  const now = new Date();
  const yy = String(now.getUTCFullYear()).slice(-2);
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(now.getUTCDate()).padStart(2, "0");
  const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 4).toUpperCase();
  const orderId = `RDR-${yy}${mm}${dd}-${suffix}`;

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
    dispatchNote: `Order ${orderId} synced to Studio Cloud Database. If you attached raw media files while the upload server is offline, tap Forward via Gmail or Open Mail App below to send them to ${FORWARD_EMAIL}.`,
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
  const [resendingOrderId, setResendingOrderId] = useState<string | null>(null);
  const [recentLocalFiles, setRecentLocalFiles] = useState<Record<string, File[]>>({});
  const [gmailRedirectBanner, setGmailRedirectBanner] = useState<{
    orderId: string;
    phase: "redirecting" | "opened";
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const receiptSectionRef = useRef<HTMLDivElement>(null);
  const hiddenMailtoLinkRef = useRef<HTMLAnchorElement>(null);
  const redirectTimerRef = useRef<number | null>(null);
  const prevDefaultNameRef = useRef(defaultName);
  const prevDefaultEmailRef = useRef(defaultEmail);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current !== null) {
        window.clearTimeout(redirectTimerRef.current);
      }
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

  const fetchOrdersList = useCallback(async () => {
    setLoadingOrders(true);
    setOrdersLoadError(null);
    try {
      const res = await fetch(apiUrl("/api/orders"));
      if (!res.ok) {
        throw new Error(`Server returned status ${res.status}`);
      }
      const data = (await res.json()) as { orders?: CustomerOrder[] };
      const serverOrders = Array.isArray(data.orders)
        ? data.orders.map(normalizeOrder)
        : [];
      setOrders((prev) => {
        const merged = mergeOrderLists(serverOrders, prev);
        if (merged.length > 0) {
          persistCachedOrders(merged);
        }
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
        if (!storedId) return prev;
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
    const unsubscribe = subscribeToOrdersInFirestore(
      { isAdmin: isStudioAdmin, ownerUid: currentUserUid },
      (firestoreOrders) => {
        setOrders((prev) => {
          const merged = mergeOrderLists(firestoreOrders, prev);
          if (merged.length > 0) {
            persistCachedOrders(merged);
          }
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
          if (!storedId) return prev;
          const match = firestoreOrders.find(
            (o) => o.orderId.toUpperCase() === storedId.toUpperCase()
          );
          return match ? mergeSingleOrder(prev ?? match, match) : prev;
        });
        setLoadingOrders(false);
      },
      (err) => {
        console.warn("Firestore orders subscription warning:", err.message);
      }
    );
    return () => unsubscribe();
  }, [currentUserUid, isStudioAdmin]);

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

    const triggerGmailAppRedirect = (order: CustomerOrder) => {
      const { mailtoUrl } = buildMailPayload(order);
      const link = hiddenMailtoLinkRef.current;
      if (link) {
        link.setAttribute("href", mailtoUrl);
        link.click();
      } else if (typeof window !== "undefined") {
        window.location.assign(mailtoUrl);
      }
      setGmailRedirectBanner({ orderId: order.orderId, phase: "opened" });
    };

    const finalizeCreatedOrder = async (created: CustomerOrder) => {
      try {
        await saveOrderToFirestore(created);
      } catch (fsErr) {
        console.warn("Could not sync order to Firestore:", fsErr);
      }
      if (submittedFiles.length > 0) {
        setRecentLocalFiles((prev) => ({
          ...prev,
          [created.orderId]: submittedFiles,
        }));
      }
      setOrders((prev) => {
        const next = mergeOrderLists([created], prev);
        persistCachedOrders(next, created.orderId);
        return next;
      });
      selectOrderReceipt(created);
      if (created.attachments.length > 0) {
        onOrderAssetsCreated(created.attachments);
      }
      setTaskTitle("");
      setInstructions("");
      setQueuedFiles([]);
      setSearchQuery("");
      setLookupError(null);

      setGmailRedirectBanner({ orderId: created.orderId, phase: "redirecting" });
      if (typeof window !== "undefined") {
        window.requestAnimationFrame(() => {
          receiptSectionRef.current?.scrollIntoView({
            behavior: "smooth",
            block: "nearest",
          });
        });
        if (redirectTimerRef.current !== null) {
          window.clearTimeout(redirectTimerRef.current);
        }
        redirectTimerRef.current = window.setTimeout(() => {
          redirectTimerRef.current = null;
          triggerGmailAppRedirect(created);
        }, 850);
      }
    };

    const completeWithOfflineOrder = () => {
      const localOrder = createLocalFallbackOrder({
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
      let parsed: { order?: CustomerOrder; error?: string } | null = null;
      try {
        parsed = JSON.parse(xhr.responseText) as {
          order?: CustomerOrder;
          error?: string;
        };
      } catch {
        parsed = null;
      }

      if (xhr.status >= 200 && xhr.status < 300 && parsed?.order) {
        void finalizeCreatedOrder(normalizeOrder(parsed.order));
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
      const data = (await res.json()) as { order?: CustomerOrder };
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

  const handleResendServerEmail = async (orderId: string) => {
    setResendingOrderId(orderId);
    setQueueActionError(null);
    try {
      const res = await fetch(
        apiUrl(`/api/orders/${encodeURIComponent(orderId)}/resend`),
        {
          method: "POST",
        }
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `Resend failed (${res.status})`);
      }
      const data = (await res.json()) as { order?: CustomerOrder };
      if (data.order) {
        const updated = normalizeOrder(data.order);
        setOrders((prev) => {
          const next = prev.map((o) =>
            o.orderId === updated.orderId ? updated : o
          );
          persistCachedOrders(next);
          return next;
        });
        setLatestOrder((prev) =>
          prev && prev.orderId === updated.orderId ? updated : prev
        );
      }
    } catch (err) {
      setQueueActionError(
        getApiBaseOrigin()
          ? `Studio upload server is currently offline—use Forward via Gmail or Open Mail App to send this brief to ${FORWARD_EMAIL}.`
          : err instanceof Error
            ? err.message
            : "Unable to dispatch email for this order."
      );
    } finally {
      setResendingOrderId(null);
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
                <p className="text-xs text-slate-600 dark:text-[#a1a1aa]">Logged Orders</p>
                <p className="font-mono text-lg font-semibold tabular-nums mt-0.5 text-slate-900 dark:text-[#f5f5f7]">
                  {orders.length}
                </p>
              </div>
            </div>
          </div>
        </LiquidGlassSurface>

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
              className="hidden"
              aria-hidden="true"
              tabIndex={-1}
            />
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
                      className="rounded-xl bg-primary/10 dark:bg-primary/15 px-3.5 py-2.5 text-xs font-medium text-primary flex items-center gap-2"
                    >
                      <Mail className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {gmailRedirectBanner.phase === "redirecting"
                          ? `Order ${latestOrder.orderId} ready — opening Gmail app with your editing query, files & Order ID...`
                          : `Gmail app opened for Order ${latestOrder.orderId}. If prompted or attaching extra files, tap Send below to confirm.`}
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
                    <span className="font-mono text-[11px] uppercase tracking-wider text-primary">
                      {latestOrder.status}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-800 dark:text-[#e5e5ea] whitespace-pre-wrap leading-relaxed">
                    {latestOrder.instructions}
                  </p>
                  {latestOrder.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {latestOrder.attachments.map((att) =>
                        att.url ? (
                          <a
                            key={att.id}
                            href={mediaUrl(att.url)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg bg-white/80 hover:bg-white dark:bg-white/[0.07] dark:hover:bg-white/[0.12] px-2.5 py-1 text-[11px] font-mono text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.95)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.08)] transition-colors"
                          >
                            <span className="max-w-[160px] truncate">{att.name}</span>
                          </a>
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

                {latestOrder.dispatchNote && (
                  <p className="text-xs text-slate-600 dark:text-[#a1a1aa] rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.05] px-3.5 py-2.5 shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.08)]">
                    {latestOrder.dispatchNote}
                    {latestOrder.lastDispatchedAt && (
                      <span className="block font-mono text-[11px] mt-1 tabular-nums text-slate-500 dark:text-[#8e8e93]">
                        Last dispatched: {new Date(latestOrder.lastDispatchedAt).toLocaleString()}
                      </span>
                    )}
                  </p>
                )}

                {(() => {
                  const { subject, body, gmailUrl, mailtoUrl } = buildMailPayload(latestOrder);
                  const isResending = resendingOrderId === latestOrder.orderId;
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
                      {canShareFilesToGmail && (
                        <button
                          type="button"
                          onClick={handleShareFilesToGmail}
                          className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground shadow-[0_4px_14px_-4px_rgba(225,29,72,0.5)] hover:bg-primary/90 transition-colors cursor-pointer"
                        >
                          <Mail className="h-3.5 w-3.5" />
                          <span>Send Files + Brief to Gmail App</span>
                        </button>
                      )}
                      <a
                        href={mailtoUrl}
                        className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors ${
                          canShareFilesToGmail
                            ? "bg-slate-900/[0.06] hover:bg-slate-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)]"
                            : "bg-primary text-primary-foreground shadow-[0_4px_14px_-4px_rgba(225,29,72,0.5)] hover:bg-primary/90"
                        }`}
                      >
                        <Mail className="h-3.5 w-3.5" />
                        <span>Open Gmail App</span>
                      </a>
                      <a
                        href={gmailUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 rounded-xl bg-slate-900/[0.06] hover:bg-slate-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-4 py-2.5 text-xs font-medium text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] transition-colors"
                      >
                        <span>Gmail Web</span>
                      </a>
                      <button
                        type="button"
                        disabled={isResending}
                        onClick={() => handleResendServerEmail(latestOrder.orderId)}
                        className="inline-flex items-center gap-2 rounded-xl bg-slate-900/[0.06] hover:bg-slate-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-4 py-2.5 text-xs font-medium text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] transition-colors cursor-pointer disabled:opacity-60"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${isResending ? "animate-spin" : ""}`} />
                        <span>{isResending ? "Dispatching..." : "Resend via Server"}</span>
                      </button>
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
                            <select
                              value={order.status}
                              onChange={(e) =>
                                handleStatusChange(
                                  order.orderId,
                                  e.target.value as OrderStatus
                                )
                              }
                              aria-label={`Order status for ${order.orderId}`}
                              className="rounded-lg bg-white/80 dark:bg-white/[0.08] px-2.5 py-1 text-xs font-medium text-slate-900 dark:text-[#f5f5f7] [color-scheme:light] dark:[color-scheme:dark] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.95),0_2px_6px_rgba(15,23,42,0.06)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.09)] focus:outline-none"
                            >
                              <option value="Queued" className="bg-white text-slate-900 dark:bg-[#121318] dark:text-[#f5f5f7]">Queued</option>
                              <option value="In Progress" className="bg-white text-slate-900 dark:bg-[#121318] dark:text-[#f5f5f7]">In Progress</option>
                              <option value="Completed" className="bg-white text-slate-900 dark:bg-[#121318] dark:text-[#f5f5f7]">Completed</option>
                            </select>
                          ) : (
                            <span className="rounded-lg bg-white/75 dark:bg-white/[0.07] px-2.5 py-1 text-xs font-medium text-slate-800 dark:text-[#e5e5ea] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.95)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.08)]">
                              {order.status}
                            </span>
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
                              disabled={resendingOrderId === order.orderId}
                              onClick={() => handleResendServerEmail(order.orderId)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer disabled:opacity-60"
                            >
                              <RefreshCw
                                className={`h-3 w-3 ${
                                  resendingOrderId === order.orderId ? "animate-spin" : ""
                                }`}
                              />
                              <span>
                                {resendingOrderId === order.orderId
                                  ? "Sending..."
                                  : "Resend via Server"}
                              </span>
                            </button>
                            <a
                              href={gmailUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-950 dark:text-[#a1a1aa] dark:hover:text-white hover:underline"
                            >
                              <Mail className="h-3 w-3" />
                              <span>Gmail</span>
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
    </main>
  );
};
