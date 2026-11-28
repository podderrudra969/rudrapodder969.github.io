import { initializeApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  serverTimestamp,
} from "firebase/firestore";
import firebaseConfig from "../../firebase-applet-config.json";

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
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

export async function signInWithGoogle(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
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

  let existingPublic: Record<string, unknown> | null = null;
  try {
    const snap = await getDoc(publicRef);
    if (snap.exists()) {
      existingPublic = snap.data();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, publicPath);
  }

  const safeName = (user.displayName || user.email?.split("@")[0] || "Studio Member").slice(0, 60);

  if (!existingPublic) {
    const publicPayload: Record<string, unknown> = {
      uid: user.uid,
      displayName: safeName,
      studioRole: "Lead Editor",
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
      studioRole: "Lead Editor",
      photoURL: user.photoURL || undefined,
      email: user.email || undefined,
    };
  }

  return {
    uid: user.uid,
    displayName:
      typeof existingPublic.displayName === "string"
        ? existingPublic.displayName
        : safeName,
    studioRole:
      (existingPublic.studioRole as StudioRole) || "Lead Editor",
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
  const patch: Record<string, unknown> = {
    displayName: displayName.trim().slice(0, 60) || "Studio Member",
    studioRole,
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
