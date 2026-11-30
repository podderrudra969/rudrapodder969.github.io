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
  setDoc,
  updateDoc,
  where,
  serverTimestamp,
  type Timestamp,
} from "firebase/firestore";
import firebaseConfig from "../../firebase-applet-config.json";

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const AUTHORIZED_APP_URL =
  "https://ais-pre-lmqf25f4p4pqh6zcxnst3y-982800240732.asia-southeast1.run.app";

setPersistence(auth, browserLocalPersistence).catch(() => {
  // Ignore persistence fallback restrictions in private browsing modes
});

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

