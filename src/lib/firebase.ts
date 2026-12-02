import { initializeApp } from "firebase/app";
import {
  browserLocalPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  setPersistence,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from "firebase/auth";
import {
  getFirestore,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  limit,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  serverTimestamp,
  type Timestamp,
} from "firebase/firestore";
import firebaseConfig from "../../firebase-applet-config.json";
import { getApiBaseOrigin } from "./api";
import type {
  AssetType,
  CustomerOrder,
  EmailDispatchStatus,
  OrderStatus,
  StudioAsset,
} from "../types/studio";

const app = initializeApp(firebaseConfig);
const firestoreDatabaseId =
  "firestoreDatabaseId" in firebaseConfig &&
  typeof (firebaseConfig as { firestoreDatabaseId?: unknown }).firestoreDatabaseId === "string"
    ? (firebaseConfig as { firestoreDatabaseId: string }).firestoreDatabaseId
    : "ai-studio-rudrastudio-bd2ef4b5-1260-4b41-80b0-2493e885d457";
export const db = getFirestore(app, firestoreDatabaseId);
export const auth = getAuth(app);
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const AUTHORIZED_APP_URL =
  "https://ais-pre-lmqf25f4p4pqh6zcxnst3y-982800240732.asia-southeast1.run.app";

setPersistence(auth, browserLocalPersistence).catch(() => {
  // Ignore persistence fallback restrictions in private browsing modes
});

// Primary login uses basic identity scopes so any customer can sign in immediately.
const googleProvider = new GoogleAuthProvider();
googleProvider.addScope("email");
googleProvider.addScope("profile");
googleProvider.setCustomParameters({ prompt: "select_account" });

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes("the client is offline")
    ) {
      console.error("Please check your Firebase configuration.");
    }
  }
}
testConnection();

export type StudioRole =
  | "Lead Editor"
  | "Senior Colorist"
  | "VFX Supervisor"
  | "Director"
  | "Sound Designer"
  | "Client";

export interface StudioUserProfile {
  uid: string;
  displayName: string;
  studioRole: StudioRole;
  photoURL?: string;
  email?: string;
}

export interface ClassifiedAuthError {
  code: string;
  isUnauthorizedDomain: boolean;
  isPopupClosed: boolean;
  isPopupBlocked: boolean;
  message: string;
}

export function classifyFirebaseAuthError(err: unknown): ClassifiedAuthError {
  const rawCode =
    err && typeof err === "object" && "code" in err
      ? String((err as { code?: unknown }).code || "")
      : "";
  const rawMessage =
    err instanceof Error ? err.message : String(err || "Sign-in failed.");
  const lower = `${rawCode} ${rawMessage}`.toLowerCase();

  const isUnauthorizedDomain = lower.includes("auth/unauthorized-domain");
  const isPopupClosed =
    lower.includes("auth/popup-closed-by-user") ||
    lower.includes("auth/cancelled-popup-request");
  const isPopupBlocked =
    lower.includes("auth/popup-blocked") ||
    lower.includes("auth/operation-not-supported-in-this-environment");
  const isPermissionDenied = lower.includes("missing or insufficient permissions");

  let message = rawMessage;
  if (isUnauthorizedDomain) {
    message = "This domain is not authorized for Google Sign-In yet.";
  } else if (isPopupClosed) {
    message = "Sign-in window was closed. Please try again to continue.";
  } else if (isPopupBlocked) {
    message = "Sign-in popup was blocked by the browser. Please allow popups and try again.";
  } else if (isPermissionDenied) {
    message = "Google account signed in, but studio profile permission was denied. Please try again in a moment.";
  }

  return {
    code: rawCode,
    isUnauthorizedDomain,
    isPopupClosed,
    isPopupBlocked,
    message,
  };
}

function isStandaloneWindow(): boolean {
  try {
    return typeof window !== "undefined" && window.self === window.top;
  } catch {
    return false;
  }
}

export async function consumePendingGoogleRedirect(): Promise<User | null> {
  try {
    const result = await getRedirectResult(auth);
    return result?.user ?? null;
  } catch (err) {
    console.warn("Google redirect sign-in did not complete:", err);
    return null;
  }
}

export async function signInWithGoogle(): Promise<User | null> {
  try {
    const cred = await signInWithPopup(auth, googleProvider);
    return cred.user;
  } catch (err) {
    const info = classifyFirebaseAuthError(err);
    if (info.isPopupBlocked && isStandaloneWindow()) {
      await signInWithRedirect(auth, googleProvider);
      return null;
    }
    throw err;
  }
}

export const STUDIO_ADMIN_EMAILS = new Set([
  "sungjinhu1977@gmail.com",
  "podderrudra969@gmail.com",
]);

export function isStudioAdminEmail(email?: string | null): boolean {
  return Boolean(email && STUDIO_ADMIN_EMAILS.has(email.trim().toLowerCase()));
}

export async function signOutStudio(): Promise<void> {
  await signOut(auth);
}

export async function loadOrCreateUserProfile(
  user: User
): Promise<StudioUserProfile> {
  const publicPath = `users/${user.uid}`;
  const privatePath = `users/${user.uid}/private/info`;
  const publicRef = doc(db, "users", user.uid);
  const privateRef = doc(db, "users", user.uid, "private", "info");

  const isAdminUser = isStudioAdminEmail(user.email);
  const defaultRole: StudioRole = isAdminUser ? "Lead Editor" : "Client";

  let existingPublic: Record<string, unknown> | null = null;
  try {
    const snap = await getDoc(publicRef);
    if (snap.exists()) {
      existingPublic = snap.data();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, publicPath);
  }

  const safeName = (
    user.displayName ||
    user.email?.split("@")[0] ||
    "Client"
  ).slice(0, 60);

  if (!existingPublic) {
    const publicPayload: Record<string, unknown> = {
      uid: user.uid,
      displayName: safeName,
      studioRole: defaultRole,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (user.photoURL) {
      publicPayload.photoURL = user.photoURL.slice(0, 500);
    }

    try {
      await setDoc(publicRef, publicPayload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, publicPath);
    }

    if (user.email) {
      try {
        await setDoc(privateRef, {
          uid: user.uid,
          email: user.email.slice(0, 160),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, privatePath);
      }
    }

    return {
      uid: user.uid,
      displayName: safeName,
      studioRole: defaultRole,
      photoURL: user.photoURL || undefined,
      email: user.email || undefined,
    };
  }

  const resolvedRole: StudioRole = isAdminUser
    ? (existingPublic.studioRole as StudioRole) || "Lead Editor"
    : "Client";

  if (!isAdminUser && existingPublic.studioRole !== "Client") {
    try {
      await updateDoc(publicRef, {
        studioRole: "Client",
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      console.warn("Could not normalize consumer role to Client:", error);
    }
  }

  return {
    uid: user.uid,
    displayName:
      typeof existingPublic.displayName === "string"
        ? existingPublic.displayName
        : safeName,
    studioRole: resolvedRole,
    photoURL:
      typeof existingPublic.photoURL === "string"
        ? existingPublic.photoURL
        : user.photoURL || undefined,
    email: user.email || undefined,
  };
}

export async function updateUserProfileInFirestore(
  uid: string,
  displayName: string,
  studioRole: StudioRole,
  photoURL?: string
): Promise<void> {
  const publicPath = `users/${uid}`;
  const publicRef = doc(db, "users", uid);
  const enforcedRole: StudioRole = isStudioAdminEmail(auth.currentUser?.email)
    ? studioRole
    : "Client";
  const patch: Record<string, unknown> = {
    displayName: displayName.trim().slice(0, 60) || "Client",
    studioRole: enforcedRole,
    updatedAt: serverTimestamp(),
  };
  if (photoURL) {
    patch.photoURL = photoURL.slice(0, 500);
  }
  try {
    await updateDoc(publicRef, patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, publicPath);
  }
}

export const REVIEW_PROJECT_TYPES = [
  "Commercial Cut",
  "4K Color Grade",
  "Music Video",
  "Reels / Shorts",
  "Sound & VFX",
  "Full Edit",
] as const;

export type ReviewProjectType = (typeof REVIEW_PROJECT_TYPES)[number];

export interface CustomerReview {
  id: string;
  authorUid: string;
  customerName: string;
  quote: string;
  projectType: ReviewProjectType;
  rating: number;
  isPublished: boolean;
  createdAtMs: number;
}

function toTimestampMs(value: unknown): number {
  if (value && typeof value === "object" && "toMillis" in value) {
    const ts = value as Timestamp;
    return ts.toMillis();
  }
  return Date.now();
}

export function subscribeToCustomerReviews(
  onData: (reviews: CustomerReview[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = "reviews";
  const q = query(
    collection(db, path),
    where("isPublished", "==", true),
    limit(100)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const list: CustomerReview[] = snapshot.docs.map((snap) => {
        const data = snap.data();
        const rawProject = String(data.projectType || "Full Edit");
        const projectType: ReviewProjectType = (
          REVIEW_PROJECT_TYPES as readonly string[]
        ).includes(rawProject)
          ? (rawProject as ReviewProjectType)
          : "Full Edit";

        const rawRating = Number(data.rating);
        const rating = Number.isInteger(rawRating)
          ? Math.min(5, Math.max(1, rawRating))
          : 5;

        return {
          id: typeof data.id === "string" ? data.id : snap.id,
          authorUid: typeof data.authorUid === "string" ? data.authorUid : "",
          customerName:
            typeof data.customerName === "string"
              ? data.customerName.slice(0, 60)
              : "Client",
          quote:
            typeof data.quote === "string" ? data.quote.slice(0, 600) : "",
          projectType,
          rating,
          isPublished: data.isPublished !== false,
          createdAtMs: toTimestampMs(data.createdAt),
        };
      });

      list.sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (structuredErr) {
        if (onError) {
          onError(
            structuredErr instanceof Error
              ? structuredErr
              : new Error(String(structuredErr))
          );
        }
      }
    }
  );
}

export interface CreateCustomerReviewInput {
  customerName: string;
  quote: string;
  projectType: ReviewProjectType;
  rating: number;
}

export async function createCustomerReview(
  input: CreateCustomerReviewInput
): Promise<CustomerReview> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error("Please sign in with Google before publishing your review.");
  }

  const customerName = input.customerName.trim().slice(0, 60);
  const quote = input.quote.trim().slice(0, 600);
  if (customerName.length < 1) {
    throw new Error("Please enter your name.");
  }
  if (quote.length < 4) {
    throw new Error("Please write a review quote (at least 4 characters).");
  }

  const projectType: ReviewProjectType = (
    REVIEW_PROJECT_TYPES as readonly string[]
  ).includes(input.projectType)
    ? input.projectType
    : "Full Edit";
  const rating = Math.min(5, Math.max(1, Math.round(Number(input.rating) || 5)));

  const randomSuffix =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9]/g, "").slice(0, 10)
      : Math.random().toString(36).slice(2, 12);
  const id = `rev_${Date.now().toString(36)}_${randomSuffix}`;
  const path = `reviews/${id}`;

  const payload = {
    id,
    authorUid: currentUser.uid.slice(0, 128),
    customerName,
    quote,
    projectType,
    rating,
    isPublished: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, "reviews", id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return {
    id,
    authorUid: currentUser.uid,
    customerName,
    quote,
    projectType,
    rating,
    isPublished: true,
    createdAtMs: Date.now(),
  };
}

export async function deleteCustomerReview(reviewId: string): Promise<void> {
  const safeId = reviewId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 128);
  if (!safeId) return;
  const path = `reviews/${safeId}`;
  try {
    await deleteDoc(doc(db, "reviews", safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

const VALID_DISPATCH_STATUSES = new Set<EmailDispatchStatus>([
  "instagram_redirect",
  "telegram_redirect",
  "smtp_sent",
  "resend_sent",
  "webhook_sent",
  "customer_gmail_sent",
  "queued_for_mail_client",
]);

const VALID_ORDER_STATUSES = new Set<OrderStatus>([
  "Queued",
  "In Progress",
  "Completed",
]);

function formatCompactBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

function parseCompactBytesLabel(label: string | undefined): number {
  if (!label) return 0;
  const match = label.trim().match(/^([\d.]+)\s*(B|KB|MB|GB)$/i);
  if (!match) return 0;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return 0;
  const unit = match[2].toUpperCase();
  const mult =
    unit === "GB"
      ? 1024 * 1024 * 1024
      : unit === "MB"
        ? 1024 * 1024
        : unit === "KB"
          ? 1024
          : 1;
  return Math.round(value * mult);
}

function parseAttachmentSummary(
  summary: string,
  url: string,
  idx: number,
  uploadedBy: string,
  createdAtIso: string
): StudioAsset {
  const parts = summary.split(" · ");
  const name = (parts[0] || `attachment-${idx + 1}`).trim();
  const rawType = (parts[1] || "video").trim().toLowerCase();
  const sizeBytes = parseCompactBytesLabel(parts[2]);
  const type: AssetType =
    rawType === "audio" || rawType === "image" || rawType === "lut"
      ? rawType
      : "video";
  return {
    id: `fs-att-${idx + 1}-${name.replace(/[^a-zA-Z0-9]/g, "").slice(0, 12) || "file"}`,
    name,
    type,
    mimeType:
      type === "audio"
        ? "audio/mpeg"
        : type === "image"
          ? "image/jpeg"
          : "video/mp4",
    url: url || "",
    sizeBytes,
    durationSec: type === "image" ? 6 : 8,
    resolution: type === "audio" ? "48kHz / 24-bit" : "1920x1080",
    fps: 30,
    codec: type === "audio" ? "PCM / AAC" : type === "image" ? "JPEG / PNG" : "H.264 / MP4",
    colorSpace: type === "audio" ? "Stereo 2.0" : "Rec.709",
    uploadedBy,
    uploadedAt: createdAtIso,
    isDefault: false,
  };
}

function mapSnapshotToOrder(docId: string, data: Record<string, unknown>): CustomerOrder {
  const createdMs = toTimestampMs(data.createdAt);
  const createdAtIso = new Date(createdMs).toISOString();
  const customerName =
    typeof data.customerName === "string" ? data.customerName : "Client";
  const rawDispatch = String(data.emailDispatchStatus || "queued_for_mail_client");
  const emailDispatchStatus: EmailDispatchStatus = VALID_DISPATCH_STATUSES.has(
    rawDispatch as EmailDispatchStatus
  )
    ? (rawDispatch as EmailDispatchStatus)
    : "queued_for_mail_client";

  const rawStatus = String(data.status || "Queued");
  const status: OrderStatus = VALID_ORDER_STATUSES.has(rawStatus as OrderStatus)
    ? (rawStatus as OrderStatus)
    : "Queued";

  const summaries = Array.isArray(data.attachmentSummaries)
    ? data.attachmentSummaries.filter((item): item is string => typeof item === "string")
    : [];
  const urls = Array.isArray(data.attachmentUrls)
    ? data.attachmentUrls.filter((item): item is string => typeof item === "string")
    : [];

  const attachments: StudioAsset[] = summaries.map((summary, idx) =>
    parseAttachmentSummary(summary, urls[idx] || "", idx, customerName, createdAtIso)
  );

  return {
    orderId: typeof data.orderId === "string" ? data.orderId : docId,
    customerName,
    customerEmail:
      typeof data.customerEmail === "string" ? data.customerEmail : "",
    taskTitle:
      typeof data.taskTitle === "string" ? data.taskTitle : "Editing Task",
    editType:
      typeof data.editType === "string" ? data.editType : "Full Video Edit",
    deliveryFormat:
      typeof data.deliveryFormat === "string"
        ? data.deliveryFormat
        : "4K MP4 (H.264)",
    instructions:
      typeof data.instructions === "string" ? data.instructions : "",
    forwardTarget:
      typeof data.forwardTarget === "string"
        ? data.forwardTarget
        : "podderrudra969@gmail.com",
    emailDispatchStatus,
    dispatchNote:
      typeof data.dispatchNote === "string" ? data.dispatchNote : undefined,
    status,
    attachments,
    createdAt: createdAtIso,
  };
}

const ORDER_COLLECTION_BY_ID = new Map<string, "orders" | "order_intakes">();

function buildFirestoreOrderPayload(order: CustomerOrder, ownerUid: string) {
  const safeId = order.orderId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 128);
  const rawAttachments = Array.isArray(order.attachments)
    ? order.attachments.slice(0, 12)
    : [];
  const attachmentSummaries = rawAttachments.map((att) =>
    `${att.name} · ${att.type.toUpperCase()} · ${formatCompactBytes(att.sizeBytes)}`.slice(
      0,
      240
    )
  );
  const attachmentUrls = rawAttachments.map((att) => {
    if (!att.url || att.url.startsWith("blob:") || att.url.startsWith("data:")) {
      return "";
    }
    if (att.url.startsWith("/")) {
      const configuredBase = getApiBaseOrigin();
      const browserOrigin =
        typeof window !== "undefined" &&
        !window.location.hostname.includes("localhost") &&
        !window.location.hostname.includes("127.0.0.1")
          ? window.location.origin
          : "";
      const base = configuredBase || browserOrigin;
      if (base) {
        return `${base}${att.url}`.slice(0, 500);
      }
    }
    return att.url.slice(0, 500);
  });

  const emailDispatchStatus: EmailDispatchStatus = VALID_DISPATCH_STATUSES.has(
    order.emailDispatchStatus
  )
    ? order.emailDispatchStatus
    : "queued_for_mail_client";

  const payload: Record<string, unknown> = {
    orderId: safeId,
    ownerUid: ownerUid.slice(0, 128),
    customerName: (order.customerName.trim() || "Client").slice(0, 60),
    customerEmail: (
      order.customerEmail.trim() ||
      auth.currentUser?.email ||
      "client@rudra-edits.local"
    ).slice(0, 160),
    taskTitle: (order.taskTitle.trim() || "Editing Task").slice(0, 140),
    editType: (order.editType.trim() || "Full Video Edit").slice(0, 80),
    deliveryFormat: (order.deliveryFormat.trim() || "4K MP4 (H.264)").slice(
      0,
      80
    ),
    instructions: (order.instructions.trim() || "-").slice(0, 4000),
    forwardTarget: (
      order.forwardTarget.trim() || "https://ig.me/m/rudra_podder_"
    ).slice(0, 160),
    emailDispatchStatus,
    status: "Queued",
    attachmentSummaries,
    attachmentUrls,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (order.dispatchNote && order.dispatchNote.trim()) {
    payload.dispatchNote = order.dispatchNote.trim().slice(0, 500);
  }

  return { safeId, payload };
}

export async function saveOrderToFirestore(order: CustomerOrder): Promise<void> {
  const currentUser = auth.currentUser;
  const targetCollection = currentUser ? "orders" : "order_intakes";
  const ownerUid = currentUser ? currentUser.uid : "guest";
  const { safeId, payload } = buildFirestoreOrderPayload(order, ownerUid);
  if (!safeId) return;

  const path = `${targetCollection}/${safeId}`;
  try {
    await setDoc(doc(db, targetCollection, safeId), payload);
    ORDER_COLLECTION_BY_ID.set(safeId.toUpperCase(), targetCollection);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeToOrdersInFirestore(
  options: { isAdmin: boolean; ownerUid: string },
  onData: (orders: CustomerOrder[]) => void,
  onError?: (err: Error) => void
): () => void {
  if (!options.ownerUid) {
    onData([]);
    return () => {};
  }

  let primaryOrders: CustomerOrder[] = [];
  let guestIntakes: CustomerOrder[] = [];
  let hasPrimarySnap = false;
  let hasIntakesSnap = !options.isAdmin;

  const emitMerged = () => {
    if (!hasPrimarySnap || !hasIntakesSnap) return;
    const map = new Map<string, CustomerOrder>();
    for (const o of guestIntakes) {
      map.set(o.orderId.toUpperCase(), o);
    }
    for (const o of primaryOrders) {
      map.set(o.orderId.toUpperCase(), o);
    }
    const merged = Array.from(map.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    onData(merged);
  };

  const path = "orders";
  const q = options.isAdmin
    ? query(collection(db, path), limit(100))
    : query(
        collection(db, path),
        where("ownerUid", "==", options.ownerUid),
        limit(100)
      );

  const unsubPrimary = onSnapshot(
    q,
    (snapshot) => {
      hasPrimarySnap = true;
      primaryOrders = snapshot.docs.map((snap) => {
        const mapped = mapSnapshotToOrder(snap.id, snap.data() as Record<string, unknown>);
        ORDER_COLLECTION_BY_ID.set(mapped.orderId.toUpperCase(), "orders");
        return mapped;
      });
      emitMerged();
    },
    (error) => {
      hasPrimarySnap = true;
      emitMerged();
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (structuredErr) {
        if (onError) {
          onError(
            structuredErr instanceof Error
              ? structuredErr
              : new Error(String(structuredErr))
          );
        }
      }
    }
  );

  if (!options.isAdmin) {
    return unsubPrimary;
  }

  const unsubIntakes = onSnapshot(
    query(collection(db, "order_intakes"), limit(100)),
    (snapshot) => {
      hasIntakesSnap = true;
      guestIntakes = snapshot.docs.map((snap) => {
        const mapped = mapSnapshotToOrder(snap.id, snap.data() as Record<string, unknown>);
        if (!ORDER_COLLECTION_BY_ID.has(mapped.orderId.toUpperCase())) {
          ORDER_COLLECTION_BY_ID.set(mapped.orderId.toUpperCase(), "order_intakes");
        }
        return mapped;
      });
      emitMerged();
    },
    (error) => {
      hasIntakesSnap = true;
      emitMerged();
      try {
        handleFirestoreError(error, OperationType.LIST, "order_intakes");
      } catch (structuredErr) {
        if (onError) {
          onError(
            structuredErr instanceof Error
              ? structuredErr
              : new Error(String(structuredErr))
          );
        }
      }
    }
  );

  return () => {
    unsubPrimary();
    unsubIntakes();
  };
}

export async function getOrderByIdFromFirestore(
  orderId: string
): Promise<CustomerOrder | null> {
  const safeId = orderId.trim().toUpperCase().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 128);
  if (!safeId) return null;
  try {
    const snap = await getDoc(doc(db, "orders", safeId));
    if (snap.exists()) {
      ORDER_COLLECTION_BY_ID.set(safeId.toUpperCase(), "orders");
      return mapSnapshotToOrder(snap.id, snap.data() as Record<string, unknown>);
    }
  } catch (err) {
    if (!isStudioAdminEmail(auth.currentUser?.email)) {
      handleFirestoreError(err, OperationType.GET, `orders/${safeId}`);
    }
  }

  if (isStudioAdminEmail(auth.currentUser?.email)) {
    try {
      const intakeSnap = await getDoc(doc(db, "order_intakes", safeId));
      if (intakeSnap.exists()) {
        ORDER_COLLECTION_BY_ID.set(safeId.toUpperCase(), "order_intakes");
        return mapSnapshotToOrder(
          intakeSnap.id,
          intakeSnap.data() as Record<string, unknown>
        );
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `order_intakes/${safeId}`);
    }
  }

  return null;
}

export async function updateOrderStatusInFirestore(
  orderId: string,
  status: OrderStatus,
  dispatchPatch?: { emailDispatchStatus?: EmailDispatchStatus; dispatchNote?: string }
): Promise<void> {
  const safeId = orderId.trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 128);
  if (!safeId || !auth.currentUser) return;
  const patch: Record<string, unknown> = {
    status: VALID_ORDER_STATUSES.has(status) ? status : "Queued",
    updatedAt: serverTimestamp(),
  };
  if (
    dispatchPatch?.emailDispatchStatus &&
    VALID_DISPATCH_STATUSES.has(dispatchPatch.emailDispatchStatus)
  ) {
    patch.emailDispatchStatus = dispatchPatch.emailDispatchStatus;
  }
  if (dispatchPatch?.dispatchNote !== undefined) {
    patch.dispatchNote = dispatchPatch.dispatchNote.trim().slice(0, 500);
  }

  let targetCollection = ORDER_COLLECTION_BY_ID.get(safeId.toUpperCase());
  if (!targetCollection) {
    try {
      const orderSnap = await getDoc(doc(db, "orders", safeId));
      if (orderSnap.exists()) {
        targetCollection = "orders";
      } else if (isStudioAdminEmail(auth.currentUser.email)) {
        const intakeSnap = await getDoc(doc(db, "order_intakes", safeId));
        if (intakeSnap.exists()) {
          targetCollection = "order_intakes";
        }
      }
    } catch {
      targetCollection = "orders";
    }
  }
  if (!targetCollection) return;

  const path = `${targetCollection}/${safeId}`;
  try {
    await updateDoc(doc(db, targetCollection, safeId), patch);
    ORDER_COLLECTION_BY_ID.set(safeId.toUpperCase(), targetCollection);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteOrderFromFirestore(orderId: string): Promise<void> {
  const safeId = orderId.trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 128);
  if (!safeId || !isStudioAdminEmail(auth.currentUser?.email)) return;

  const knownCollection = ORDER_COLLECTION_BY_ID.get(safeId.toUpperCase());
  const collectionsToDelete: Array<"orders" | "order_intakes"> = knownCollection
    ? [knownCollection]
    : ["orders", "order_intakes"];

  for (const col of collectionsToDelete) {
    try {
      await deleteDoc(doc(db, col, safeId));
    } catch (error) {
      if (knownCollection) {
        handleFirestoreError(error, OperationType.DELETE, `${col}/${safeId}`);
      }
    }
  }
}

export interface StudioOrderStats {
  totalOrders: number;
  completedOrders: number;
}

export function subscribeToOrderStatsInFirestore(
  userUid: string,
  onData: (stats: StudioOrderStats) => void
): () => void {
  if (!userUid) return () => {};
  const path = "stats/orders";
  const statsRef = doc(db, "stats", "orders");
  return onSnapshot(
    statsRef,
    (snap) => {
      if (!snap.exists()) {
        onData({ totalOrders: 0, completedOrders: 0 });
        return;
      }
      const data = snap.data();
      onData({
        totalOrders:
          typeof data.totalOrders === "number" && Number.isFinite(data.totalOrders)
            ? Math.max(0, Math.floor(data.totalOrders))
            : 0,
        completedOrders:
          typeof data.completedOrders === "number" &&
          Number.isFinite(data.completedOrders)
            ? Math.max(0, Math.floor(data.completedOrders))
            : 0,
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (err) {
        console.warn("Firestore order stats subscription notice:", err);
      }
    }
  );
}

export async function recordNewOrderInFirestoreStats(
  minFloor = 1
): Promise<StudioOrderStats | null> {
  if (!auth.currentUser) return null;
  const path = "stats/orders";
  const statsRef = doc(db, "stats", "orders");
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(statsRef);
      if (!snap.exists()) {
        const initial: StudioOrderStats = {
          totalOrders: Math.min(100, Math.max(1, Math.floor(minFloor))),
          completedOrders: 0,
        };
        tx.set(statsRef, {
          ...initial,
          updatedAt: serverTimestamp(),
        });
        return initial;
      }
      const data = snap.data();
      const prevTotal =
        typeof data.totalOrders === "number" && Number.isFinite(data.totalOrders)
          ? Math.max(0, Math.floor(data.totalOrders))
          : 0;
      const prevCompleted =
        typeof data.completedOrders === "number" &&
        Number.isFinite(data.completedOrders)
          ? Math.max(0, Math.floor(data.completedOrders))
          : 0;
      const next: StudioOrderStats = {
        totalOrders: prevTotal + 1,
        completedOrders: prevCompleted,
      };
      tx.update(statsRef, {
        totalOrders: next.totalOrders,
        completedOrders: next.completedOrders,
        updatedAt: serverTimestamp(),
      });
      return next;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function recordCompletedOrderInFirestoreStats(
  minTotalFloor = 1
): Promise<StudioOrderStats | null> {
  if (!auth.currentUser) return null;
  const path = "stats/orders";
  const statsRef = doc(db, "stats", "orders");
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(statsRef);
      if (!snap.exists()) {
        const initial: StudioOrderStats = {
          totalOrders: Math.min(100, Math.max(1, Math.floor(minTotalFloor))),
          completedOrders: 1,
        };
        tx.set(statsRef, {
          ...initial,
          updatedAt: serverTimestamp(),
        });
        return initial;
      }
      const data = snap.data();
      const prevTotal =
        typeof data.totalOrders === "number" && Number.isFinite(data.totalOrders)
          ? Math.max(0, Math.floor(data.totalOrders))
          : 0;
      const prevCompleted =
        typeof data.completedOrders === "number" &&
        Number.isFinite(data.completedOrders)
          ? Math.max(0, Math.floor(data.completedOrders))
          : 0;
      const next: StudioOrderStats = {
        totalOrders: Math.max(prevTotal, prevCompleted + 1),
        completedOrders: prevCompleted + 1,
      };
      tx.update(statsRef, {
        totalOrders: next.totalOrders,
        completedOrders: next.completedOrders,
        updatedAt: serverTimestamp(),
      });
      return next;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}


