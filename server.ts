import express from "express";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { WebSocketServer, WebSocket } from "ws";
import multer from "multer";
import { createServer as createViteServer } from "vite";
import JSZip from "jszip";
import type {
  Collaborator,
  CustomDomain,
  CustomLink,
  CustomLinkTarget,
  CustomerOrder,
  OrderStatus,
  ProjectRoomState,
  StudioAsset,
  WSClientMessage,
  WSServerMessage,
} from "./src/types/studio.ts";

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.cwd(), "data");
const UPLOAD_DIR = path.resolve(process.cwd(), "storage/uploads");
const STATE_FILE = path.join(DATA_DIR, "studio-state.json");

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

interface PersistedOrderStats {
  totalOrders: number;
  completedOrders: number;
}

interface PersistedDatabase {
  assets: StudioAsset[];
  rooms: Record<string, Omit<ProjectRoomState, "assets" | "collaborators">>;
  orders: CustomerOrder[];
  orderStats: PersistedOrderStats;
  customLinks: CustomLink[];
  customDomains: CustomDomain[];
}

const DEFAULT_ASSETS: StudioAsset[] = [
  {
    id: "asset-edit-055207",
    name: "VID_20261022_055207_555.mp4",
    type: "video",
    mimeType: "video/mp4",
    url: "/assets/aistudio/VID_20261022_055207_555_8918da77.mp4",
    sizeBytes: 18_292_323,
    durationSec: 17.77,
    resolution: "1080x1080",
    fps: 60,
    codec: "H.264 / MP4",
    colorSpace: "Rec.709",
    uploadedBy: "Rudra Lead",
    uploadedAt: "2026-11-27T04:54:00.000Z",
    isDefault: true,
  },
  {
    id: "asset-edit-055135",
    name: "VID_20261022_055135_917.mp4",
    type: "video",
    mimeType: "video/mp4",
    url: "/assets/aistudio/VID_20261022_055135_917_0a248171.mp4",
    sizeBytes: 8_806_839,
    durationSec: 23.36,
    resolution: "1024x1280",
    fps: 30,
    codec: "H.264 / MP4",
    colorSpace: "Rec.709",
    uploadedBy: "Rudra Lead",
    uploadedAt: "2026-11-27T04:54:10.000Z",
    isDefault: true,
  },
  {
    id: "asset-vogueworld-hollywood",
    name: "VogueWorld Hollywood Edit (720p).mp4",
    type: "video",
    mimeType: "video/mp4",
    url: "/assets/aistudio/____thv________gracieabrams____dojacat____VogueWorld-_Hollywood__________________________________4e610bb7.mp4",
    sizeBytes: 11_153_850,
    durationSec: 17.16,
    resolution: "1280x720",
    fps: 30,
    codec: "H.264 / MP4",
    colorSpace: "Rec.709",
    uploadedBy: "Rudra Lead",
    uploadedAt: "2026-11-27T04:54:20.000Z",
    isDefault: true,
  },
  {
    id: "asset-navia-montagem-white",
    name: "4K Live Wallpaper - Navia Montagem Shirt White (Anime Dance Loop).webm",
    type: "video",
    mimeType: "video/webm",
    url: "/assets/aistudio/4k_Live_Wallpaper_-_Navia_Montagem_Shirt_White_4K_Live_Wallpaper___Anime_Girls_Dance_Loop_Background__PC_Free_Download_2a8462a1.webm",
    sizeBytes: 12_910_848,
    durationSec: 19.91,
    resolution: "1920x1080",
    fps: 60,
    codec: "AV1 / WebM",
    colorSpace: "Rec.709",
    uploadedBy: "Rudra Lead",
    uploadedAt: "2026-11-27T04:48:00.000Z",
    isDefault: true,
  },
  {
    id: "asset-tycee-montagem-blue",
    name: "Tycee - Montagem Shirt Blue (Genshin Girls Compilation 4K).webm",
    type: "video",
    mimeType: "video/webm",
    url: "/assets/aistudio/Tycee_-_Montagem_Shirt_Blue_____Genshin_Girls_Compilation___10_10_Live_Wallpaper_47bd3401.webm",
    sizeBytes: 22_657_336,
    durationSec: 19.87,
    resolution: "3840x2160",
    fps: 30,
    codec: "AV1 / WebM",
    colorSpace: "Rec.709",
    uploadedBy: "Rudra Lead",
    uploadedAt: "2026-11-27T04:49:00.000Z",
    isDefault: true,
  },
];

function createDefaultRoom(roomId: string): Omit<ProjectRoomState, "assets" | "collaborators"> {
  return {
    roomId,
    settings: {
      title: roomId === "obsidian-cut" ? "Obsidian Horizon — Director's Cut" : `Session: ${roomId}`,
      resolution: "3840x2160",
      fps: 30,
      durationSec: 40,
      masterLut: "Rec.709 Neutral",
    },
    tracks: [
      { id: "track-t1", name: "T1 · Titles", kind: "title", muted: false, locked: false },
      { id: "track-v2", name: "V2 · Overlays", kind: "video", muted: false, locked: false },
      { id: "track-v1", name: "V1 · Picture", kind: "video", muted: false, locked: false },
      { id: "track-a1", name: "A1 · Mixdown", kind: "audio", muted: false, locked: false },
    ],
    clips: [
      {
        id: "clip-1",
        assetId: "asset-navia-montagem-white",
        trackId: "track-v1",
        label: "Navia Montagem White",
        type: "video",
        startSec: 0,
        durationSec: 19.91,
        trimOffsetSec: 0,
        opacity: 100,
        scale: 100,
        fadeInSec: 0.3,
        fadeOutSec: 0.3,
        colorGrade: { exposure: 0, contrast: 100, saturation: 100, temperature: 0, vignette: 0 },
        updatedBy: "Rudra Lead",
      },
      {
        id: "clip-2",
        assetId: "asset-tycee-montagem-blue",
        trackId: "track-v1",
        label: "Tycee Montagem Blue 4K",
        type: "video",
        startSec: 19.91,
        durationSec: 19.87,
        trimOffsetSec: 0,
        opacity: 100,
        scale: 100,
        fadeInSec: 0.3,
        fadeOutSec: 0.3,
        colorGrade: { exposure: 0, contrast: 100, saturation: 100, temperature: 0, vignette: 0 },
        updatedBy: "Rudra Lead",
      },
      {
        id: "clip-title-1",
        assetId: "title-node",
        trackId: "track-t1",
        label: "Main Title Card",
        type: "title",
        startSec: 1,
        durationSec: 4.5,
        trimOffsetSec: 0,
        opacity: 100,
        scale: 100,
        overlayText: "RUDRA EDITS",
        fadeInSec: 0.4,
        fadeOutSec: 0.4,
        colorGrade: { exposure: 0, contrast: 100, saturation: 100, temperature: 0, vignette: 0 },
        updatedBy: "Rudra Lead",
      },
    ],
    comments: [
      {
        id: "cmt-1",
        timecodeSec: 3.5,
        authorId: "seed-colorist",
        authorName: "Kenji Sato",
        authorRole: "Senior Colorist",
        authorColor: "#f59e0b",
        text: "Hold tungsten highlights on wet asphalt; pull midtone warmth down 4% before cut.",
        createdAt: "2026-11-24T20:40:00.000Z",
        resolved: false,
      },
      {
        id: "cmt-2",
        timecodeSec: 11.2,
        authorId: "seed-director",
        authorName: "Elena Vance",
        authorRole: "Director",
        authorColor: "#0ea5e9",
        text: "Aerial mist reveal hits the beat nicely here. Keep 24fps cadence.",
        createdAt: "2026-11-24T21:05:00.000Z",
        resolved: true,
      },
    ],
  };
}

const DEFAULT_CUSTOM_LINKS: CustomLink[] = [
  {
    slug: "rudra-edits",
    label: "RUDRA EDITS — Official Studio Home",
    target: "overview",
    clicks: 0,
    createdAt: "2026-11-24T20:00:00.000Z",
    isDefault: true,
  },
  {
    slug: "book-edit",
    label: "Submit Editing Task & Upload Media",
    target: "orders",
    clicks: 0,
    createdAt: "2026-11-24T20:00:00.000Z",
    isDefault: true,
  },
  {
    slug: "obsidian-cut",
    label: "Obsidian Horizon Collaborative Room",
    target: "editor",
    roomId: "obsidian-cut",
    clicks: 0,
    createdAt: "2026-11-24T20:00:00.000Z",
    isDefault: true,
  },
];

const DEFAULT_CUSTOM_DOMAINS: CustomDomain[] = [
  {
    domain: "rudraedits.infinityfree.io",
    protocol: "https",
    isPrimary: true,
    addedAt: "2026-11-24T22:50:00.000Z",
  },
];

function loadDatabase(): PersistedDatabase {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const raw = fs.readFileSync(STATE_FILE, "utf8");
      const parsed = JSON.parse(raw) as PersistedDatabase;
      if (parsed && Array.isArray(parsed.assets) && parsed.rooms) {
        const parsedOrders = Array.isArray(parsed.orders)
          ? parsed.orders.map((o) => ({
              ...o,
              status:
                o.status === "Queued" ||
                o.status === "In Progress" ||
                o.status === "Completed"
                  ? o.status
                  : ("Queued" as OrderStatus),
            }))
          : [];
        const rawStats = parsed.orderStats;
        const pendingOrders = parsedOrders.filter((o) => o.status !== "Completed").length;
        const completedInList = parsedOrders.filter((o) => o.status === "Completed").length;
        const storedCompleted =
          typeof rawStats?.completedOrders === "number" &&
          Number.isFinite(rawStats.completedOrders)
            ? Math.max(0, Math.floor(rawStats.completedOrders))
            : 0;
        const completedOrders = Math.max(completedInList, storedCompleted);
        const totalOrders = Math.max(
          parsedOrders.length,
          completedOrders + pendingOrders,
          typeof rawStats?.totalOrders === "number" && Number.isFinite(rawStats.totalOrders)
            ? Math.max(0, Math.floor(rawStats.totalOrders))
            : 0
        );
        return {
          ...parsed,
          orders: parsedOrders,
          orderStats: { totalOrders, completedOrders },
          customLinks:
            Array.isArray(parsed.customLinks) && parsed.customLinks.length > 0
              ? parsed.customLinks
              : [...DEFAULT_CUSTOM_LINKS],
          customDomains:
            Array.isArray(parsed.customDomains) && parsed.customDomains.length > 0
              ? parsed.customDomains
              : [...DEFAULT_CUSTOM_DOMAINS],
        };
      }
    }
  } catch (err) {
    console.error("Failed to read studio-state.json, initializing fresh database:", err);
  }
  const initial: PersistedDatabase = {
    assets: [...DEFAULT_ASSETS],
    rooms: {
      "obsidian-cut": createDefaultRoom("obsidian-cut"),
    },
    orders: [],
    orderStats: { totalOrders: 0, completedOrders: 0 },
    customLinks: [...DEFAULT_CUSTOM_LINKS],
    customDomains: [...DEFAULT_CUSTOM_DOMAINS],
  };
  fs.writeFileSync(STATE_FILE, JSON.stringify(initial, null, 2));
  return initial;
}

const db: PersistedDatabase = loadDatabase();

function saveDatabase() {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(db, null, 2));
  } catch (err) {
    console.error("Failed to persist studio state:", err);
  }
}

function getNormalizedOrderStats(minTotalFloor = 0): PersistedOrderStats {
  const pendingOrders = db.orders.filter((o) => o.status !== "Completed").length;
  const completedInList = db.orders.filter((o) => o.status === "Completed").length;
  const storedCompleted =
    typeof db.orderStats?.completedOrders === "number" &&
    Number.isFinite(db.orderStats.completedOrders)
      ? Math.max(0, Math.floor(db.orderStats.completedOrders))
      : 0;
  const completedOrders = Math.max(completedInList, storedCompleted);
  const totalOrders = Math.max(
    minTotalFloor,
    db.orders.length,
    completedOrders + pendingOrders,
    typeof db.orderStats?.totalOrders === "number" &&
      Number.isFinite(db.orderStats.totalOrders)
      ? Math.max(0, Math.floor(db.orderStats.totalOrders))
      : 0
  );
  db.orderStats = { totalOrders, completedOrders };
  return db.orderStats;
}

function getOrCreateRoom(roomId: string) {
  const safeId = roomId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || "obsidian-cut";
  if (!db.rooms[safeId]) {
    db.rooms[safeId] = createDefaultRoom(safeId);
    saveDatabase();
  }
  return db.rooms[safeId];
}

// Active WebSocket sessions per room
interface RoomConnection {
  ws: WebSocket;
  userId: string;
  roomId: string;
}

const roomCollaborators = new Map<string, Map<string, Collaborator>>();
const connections = new Set<RoomConnection>();

function getCollaboratorsList(roomId: string): Collaborator[] {
  const map = roomCollaborators.get(roomId);
  return map ? Array.from(map.values()) : [];
}

function broadcastToRoom(roomId: string, msg: WSServerMessage, excludeWs?: WebSocket) {
  const payload = JSON.stringify(msg);
  for (const conn of connections) {
    if (conn.roomId === roomId && conn.ws !== excludeWs && conn.ws.readyState === WebSocket.OPEN) {
      conn.ws.send(payload);
    }
  }
}

function broadcastAllRooms(msg: WSServerMessage) {
  const payload = JSON.stringify(msg);
  for (const conn of connections) {
    if (conn.ws.readyState === WebSocket.OPEN) {
      conn.ws.send(payload);
    }
  }
}

// Multer storage for real high-resolution uploads
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOAD_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const id = crypto.randomUUID();
    cb(null, `${id}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 512 * 1024 * 1024, files: 12 }, // 512MB max per upload, up to 12 files
});

function withUploadErrorHandling(
  middleware: express.RequestHandler
): express.RequestHandler {
  return (req, res, next) => {
    middleware(req, res, (err: unknown) => {
      if (!err) {
        next();
        return;
      }
      if (err instanceof multer.MulterError) {
        if (err.code === "LIMIT_FILE_SIZE") {
          res.status(413).json({
            error: "One or more attachments exceed the 512 MB per-file upload limit.",
          });
          return;
        }
        if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE") {
          res.status(400).json({
            error: "You can attach up to 12 media files per order submission.",
          });
          return;
        }
        res.status(400).json({ error: err.message || "Invalid file upload payload." });
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : "Failed to process uploaded attachments.",
      });
    });
  };
}

function inferAssetType(mime: string, originalName: string): StudioAsset["type"] {
  const m = mime.toLowerCase();
  if (m.startsWith("video/")) return "video";
  if (m.startsWith("audio/")) return "audio";
  if (m.startsWith("image/")) return "image";
  const ext = path.extname(originalName).toLowerCase();
  if ([".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v", ".r3d", ".braw"].includes(ext)) {
    return "video";
  }
  if ([".wav", ".mp3", ".aac", ".flac", ".m4a", ".ogg"].includes(ext)) {
    return "audio";
  }
  return "image";
}

async function startServer() {
  const app = express();
  app.set("trust proxy", true);
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      try {
        const parsed = new URL(origin);
        const host = parsed.hostname.toLowerCase();
        const isRegisteredDomain =
          db.customDomains.some((d) => d.domain === host) ||
          host.endsWith(".github.io") ||
          host.endsWith(".vercel.app") ||
          host.endsWith(".web.app") ||
          host.endsWith(".firebaseapp.com") ||
          host.endsWith(".pages.dev") ||
          host.endsWith(".netlify.app") ||
          host.endsWith(".tmp.now") ||
          host.endsWith(".run.app");
        const appUrlHost =
          process.env.APP_URL && process.env.APP_URL !== "MY_APP_URL"
            ? new URL(process.env.APP_URL).hostname.toLowerCase()
            : "";
        const reqHost = (req.get("host") || "").split(":")[0].toLowerCase();
        if (isRegisteredDomain || (appUrlHost && host === appUrlHost) || host === reqHost) {
          res.setHeader("Access-Control-Allow-Origin", origin);
          res.setHeader("Vary", "Origin");
          res.setHeader("Access-Control-Allow-Credentials", "true");
          res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
          res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization,Range");
          res.setHeader(
            "Access-Control-Expose-Headers",
            "Content-Range,Accept-Ranges,Content-Length"
          );
        }
      } catch {
        // Ignore malformed Origin headers
      }
    }
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });
  app.use(express.json({ limit: "10mb" }));

  // Health endpoint
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, rooms: Object.keys(db.rooms).length, assets: db.assets.length });
  });

  // List all Cloud Vault assets
  app.get("/api/assets", (_req, res) => {
    res.json({ assets: db.assets });
  });

  // Upload new high-res asset to Cloud Vault
  app.post("/api/assets", withUploadErrorHandling(upload.single("file")), (req, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: "No file uploaded" });
      return;
    }

    const mime = file.mimetype || "application/octet-stream";
    let assetType: StudioAsset["type"] = "image";
    if (mime.startsWith("video/")) assetType = "video";
    else if (mime.startsWith("audio/")) assetType = "audio";
    else if (mime.startsWith("image/")) assetType = "image";

    const id = `asset-${crypto.randomUUID().slice(0, 8)}`;
    const resolution =
      typeof req.body?.resolution === "string" && req.body.resolution
        ? req.body.resolution
        : assetType === "audio"
          ? "48kHz / 24-bit"
          : "3840x2160";
    const durationSec = Number(req.body?.durationSec) > 0 ? Number(req.body.durationSec) : 8;
    const fps = Number(req.body?.fps) > 0 ? Number(req.body.fps) : 24;
    const uploadedBy =
      typeof req.body?.uploadedBy === "string" && req.body.uploadedBy.trim()
        ? req.body.uploadedBy.trim().slice(0, 40)
        : "Studio Member";

    const codecMap: Record<StudioAsset["type"], string> = {
      video: mime.includes("webm") ? "VP9 / Opus" : "H.264 / MP4",
      audio: "PCM / AAC Stereo",
      image: mime.includes("png") ? "PNG Lossless" : "JPEG High-Bitrate",
      lut: "3D Cube LUT",
    };

    const asset: StudioAsset = {
      id,
      name: file.originalname.slice(0, 120),
      type: assetType,
      mimeType: mime,
      url: `/api/assets/${id}/stream?file=${encodeURIComponent(file.filename)}`,
      thumbnailUrl: assetType === "image" ? `/api/assets/${id}/stream?file=${encodeURIComponent(file.filename)}` : undefined,
      sizeBytes: file.size,
      durationSec: Number(durationSec.toFixed(2)),
      resolution,
      fps,
      codec: codecMap[assetType],
      colorSpace: assetType === "audio" ? "Stereo 2.0" : "Rec.709",
      uploadedBy,
      uploadedAt: new Date().toISOString(),
      isDefault: false,
    };

    db.assets.unshift(asset);
    saveDatabase();

    broadcastAllRooms({ type: "asset:created", asset });
    res.status(201).json({ asset });
  });

  // Byte-range HTTP streaming for high-res cloud media playback
  app.get("/api/assets/:id/stream", (req, res) => {
    const asset = db.assets.find((a) => a.id === req.params.id);
    const queryFile = typeof req.query.file === "string" ? path.basename(req.query.file) : "";
    let filename = queryFile;
    if (!filename && asset && asset.url.includes("file=")) {
      const parsed = new URL(asset.url, "http://localhost");
      filename = path.basename(parsed.searchParams.get("file") || "");
    }
    if (!filename) {
      res.status(404).json({ error: "Asset file not found" });
      return;
    }

    const filePath = path.join(UPLOAD_DIR, filename);
    if (!filePath.startsWith(UPLOAD_DIR) || !fs.existsSync(filePath)) {
      res.status(404).json({ error: "File missing from cloud storage" });
      return;
    }

    const stat = fs.statSync(filePath);
    const total = stat.size;
    const contentType = asset?.mimeType || "application/octet-stream";
    const wantsDownload = req.query.download === "1" || req.query.download === "true";
    const requestedName =
      typeof req.query.filename === "string" && req.query.filename.trim()
        ? req.query.filename.trim()
        : asset?.name || filename;
    const safeAsciiName =
      requestedName.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 140) || "vault-asset";
    const dispositionHeader = wantsDownload
      ? {
          "Content-Disposition": `attachment; filename="${safeAsciiName}"; filename*=UTF-8''${encodeURIComponent(requestedName)}`,
        }
      : {};
    const range = req.headers.range;

    if (range) {
      const parts = range.replace(/bytes=/, "").split("-");
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : total - 1;
      if (Number.isNaN(start) || start >= total || end >= total) {
        res.status(416).setHeader("Content-Range", `bytes */${total}`).end();
        return;
      }
      const chunkSize = end - start + 1;
      res.writeHead(206, {
        "Content-Range": `bytes ${start}-${end}/${total}`,
        "Accept-Ranges": "bytes",
        "Content-Length": chunkSize,
        "Content-Type": contentType,
        ...dispositionHeader,
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
    } else {
      res.writeHead(200, {
        "Content-Length": total,
        "Content-Type": contentType,
        "Accept-Ranges": "bytes",
        ...dispositionHeader,
      });
      fs.createReadStream(filePath).pipe(res);
    }
  });

  // Delete uploaded asset
  app.delete("/api/assets/:id", (req, res) => {
    const idx = db.assets.findIndex((a) => a.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: "Asset not found" });
      return;
    }
    const target = db.assets[idx];
    if (target.isDefault) {
      res.status(400).json({ error: "Built-in studio reference assets cannot be removed" });
      return;
    }
    if (target.url.includes("file=")) {
      const parsed = new URL(target.url, "http://localhost");
      const fname = path.basename(parsed.searchParams.get("file") || "");
      const diskPath = path.join(UPLOAD_DIR, fname);
      if (diskPath.startsWith(UPLOAD_DIR) && fs.existsSync(diskPath)) {
        fs.unlinkSync(diskPath);
      }
    }
    db.assets.splice(idx, 1);
    saveDatabase();
    broadcastAllRooms({ type: "asset:deleted", assetId: target.id });
    res.json({ deleted: true, assetId: target.id });
  });

  // Get room state via REST
  app.get("/api/rooms/:roomId", (req, res) => {
    const room = getOrCreateRoom(req.params.roomId);
    res.json({
      ...room,
      assets: db.assets,
      collaborators: getCollaboratorsList(room.roomId),
    });
  });

  // Helper: Generate unique Order ID (e.g. RDR-261124-4F9A)
  function generateOrderId(): string {
    const now = new Date();
    const yy = String(now.getUTCFullYear()).slice(-2);
    const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(now.getUTCDate()).padStart(2, "0");
    for (let attempt = 0; attempt < 24; attempt++) {
      const suffix = crypto.randomBytes(2).toString("hex").toUpperCase();
      const candidate = `RDR-${yy}${mm}${dd}-${suffix}`;
      if (!db.orders.some((o) => o.orderId.toUpperCase() === candidate)) {
        return candidate;
      }
    }
    const fallbackSuffix = crypto.randomBytes(3).toString("hex").toUpperCase();
    return `RDR-${yy}${mm}${dd}-${fallbackSuffix}`;
  }

  function findOrderById(rawOrderId: string): CustomerOrder | undefined {
    const normalized = rawOrderId.trim().toUpperCase();
    if (!normalized) return undefined;
    return db.orders.find((o) => o.orderId.trim().toUpperCase() === normalized);
  }

  // List customer orders + persistent order counts
  app.get("/api/orders", (_req, res) => {
    const orderStats = getNormalizedOrderStats();
    res.json({ orders: db.orders, orderStats });
  });

  // Lookup a single order by Order ID (case-insensitive)
  app.get("/api/orders/:orderId", (req, res) => {
    const order = findOrderById(req.params.orderId);
    if (!order) {
      res.status(404).json({
        error: `Order ID "${req.params.orderId.trim().toUpperCase()}" was not found.`,
      });
      return;
    }
    res.json({ order });
  });

  // Chunked media upload endpoint (supports large videos >32MB across Cloud Run proxies)
  const chunkTempDir = path.join(UPLOAD_DIR, "_chunks");
  fs.mkdirSync(chunkTempDir, { recursive: true });

  app.post("/api/uploads/chunk", express.raw({ type: "application/octet-stream", limit: "12mb" }), (req, res) => {
    try {
      const uploadId =
        typeof req.query.uploadId === "string"
          ? req.query.uploadId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64)
          : "";
      const chunkIndex = Number(req.query.chunkIndex);
      const totalChunks = Number(req.query.totalChunks);
      const rawName =
        typeof req.query.fileName === "string" && req.query.fileName.trim()
          ? req.query.fileName.trim().slice(0, 140)
          : "upload.mp4";
      const mimeType =
        typeof req.query.mimeType === "string" && req.query.mimeType.trim()
          ? req.query.mimeType.trim().slice(0, 120)
          : "application/octet-stream";

      if (
        !uploadId ||
        !Number.isInteger(chunkIndex) ||
        !Number.isInteger(totalChunks) ||
        chunkIndex < 0 ||
        totalChunks <= 0 ||
        chunkIndex >= totalChunks ||
        totalChunks > 256 ||
        !Buffer.isBuffer(req.body)
      ) {
        res.status(400).json({ error: "Invalid chunk upload metadata." });
        return;
      }

      const partDir = path.join(chunkTempDir, uploadId);
      fs.mkdirSync(partDir, { recursive: true });
      fs.writeFileSync(path.join(partDir, `${String(chunkIndex).padStart(5, "0")}.part`), req.body);

      if (chunkIndex < totalChunks - 1) {
        res.status(200).json({ received: true, chunkIndex, totalChunks });
        return;
      }

      const ext = path.extname(rawName).toLowerCase();
      const storedFilename = `${crypto.randomUUID()}${ext}`;
      const finalPath = path.join(UPLOAD_DIR, storedFilename);
      const writeFd = fs.openSync(finalPath, "w");
      let totalSize = 0;
      try {
        for (let i = 0; i < totalChunks; i++) {
          const partPath = path.join(partDir, `${String(i).padStart(5, "0")}.part`);
          if (!fs.existsSync(partPath)) {
            throw new Error(`Missing upload chunk ${i + 1} of ${totalChunks}`);
          }
          const chunkBuf = fs.readFileSync(partPath);
          fs.writeSync(writeFd, chunkBuf);
          totalSize += chunkBuf.length;
        }
      } finally {
        fs.closeSync(writeFd);
        fs.rmSync(partDir, { recursive: true, force: true });
      }

      const assetType = inferAssetType(mimeType, rawName);
      const id = `asset-${crypto.randomUUID().slice(0, 8)}`;
      const asset: StudioAsset = {
        id,
        name: rawName,
        type: assetType,
        mimeType,
        url: `/api/assets/${id}/stream?file=${encodeURIComponent(storedFilename)}`,
        thumbnailUrl:
          assetType === "image"
            ? `/api/assets/${id}/stream?file=${encodeURIComponent(storedFilename)}`
            : undefined,
        sizeBytes: totalSize,
        durationSec: assetType === "video" ? 10 : 6,
        resolution: assetType === "audio" ? "48kHz / 24-bit" : "Original Master",
        fps: 24,
        codec:
          assetType === "video"
            ? "Uploaded Video"
            : assetType === "audio"
              ? "Uploaded Audio"
              : "Uploaded Photo",
        colorSpace: assetType === "audio" ? "Stereo 2.0" : "Rec.709",
        uploadedBy: "Customer Upload",
        uploadedAt: new Date().toISOString(),
        isDefault: false,
      };
      db.assets.unshift(asset);
      saveDatabase();
      broadcastAllRooms({ type: "asset:created", asset });

      res.status(201).json({ completed: true, asset });
    } catch (err) {
      console.error("Chunk upload error:", err);
      res.status(500).json({
        error: err instanceof Error ? err.message : "Failed to assemble chunked upload.",
      });
    }
  });

  // Submit customer editing task with videos/photos -> generates Order ID
  app.post("/api/orders", withUploadErrorHandling(upload.array("files", 12)), async (req, res) => {
    try {
      const customerName =
        typeof req.body?.customerName === "string" ? req.body.customerName.trim() : "";
      const customerEmail =
        typeof req.body?.customerEmail === "string" ? req.body.customerEmail.trim() : "";
      const taskTitle =
        typeof req.body?.taskTitle === "string" ? req.body.taskTitle.trim() : "";
      const instructions =
        typeof req.body?.instructions === "string" ? req.body.instructions.trim() : "";
      const editType =
        typeof req.body?.editType === "string" && req.body.editType.trim()
          ? req.body.editType.trim()
          : "Full Video Edit";
      const deliveryFormat =
        typeof req.body?.deliveryFormat === "string" && req.body.deliveryFormat.trim()
          ? req.body.deliveryFormat.trim()
          : "4K MP4 (H.264)";

      if (!customerName || !customerEmail || !taskTitle || !instructions) {
        res.status(400).json({
          error: "Customer name, email, task title, and instructions are required.",
        });
        return;
      }

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
        res.status(400).json({
          error: "Please provide a valid customer email address.",
        });
        return;
      }

      const requestedOrderId =
        typeof req.body?.orderId === "string"
          ? req.body.orderId.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 32)
          : "";
      const orderId =
        requestedOrderId &&
        /^RDR-\d{6}-[A-Z0-9]{4,8}$/.test(requestedOrderId) &&
        !findOrderById(requestedOrderId)
          ? requestedOrderId
          : generateOrderId();
      const files = Array.isArray(req.files) ? req.files : [];
      const attachments: StudioAsset[] = [];

      const rawPreUploadedIds = req.body?.preUploadedAssetIds;
      if (typeof rawPreUploadedIds === "string" && rawPreUploadedIds.trim()) {
        try {
          const idList = JSON.parse(rawPreUploadedIds) as unknown;
          if (Array.isArray(idList)) {
            for (const rawId of idList.slice(0, 12)) {
              if (typeof rawId !== "string") continue;
              const existingAsset = db.assets.find((a) => a.id === rawId && !a.isDefault);
              if (existingAsset) {
                existingAsset.name = existingAsset.name.startsWith(`[${orderId}]`)
                  ? existingAsset.name
                  : `[${orderId}] ${existingAsset.name.slice(0, 96)}`;
                existingAsset.uploadedBy = `${customerName} (${orderId})`;
                attachments.push(existingAsset);
              }
            }
          }
        } catch {
          // Ignore malformed preUploadedAssetIds JSON
        }
      }

      for (const file of files) {
        const mime = file.mimetype || "application/octet-stream";
        const assetType = inferAssetType(mime, file.originalname);

        const id = `asset-${crypto.randomUUID().slice(0, 8)}`;
        const asset: StudioAsset = {
          id,
          name: `[${orderId}] ${file.originalname.slice(0, 96)}`,
          type: assetType,
          mimeType: mime,
          url: `/api/assets/${id}/stream?file=${encodeURIComponent(file.filename)}`,
          thumbnailUrl:
            assetType === "image"
              ? `/api/assets/${id}/stream?file=${encodeURIComponent(file.filename)}`
              : undefined,
          sizeBytes: file.size,
          durationSec: assetType === "video" ? 10 : 6,
          resolution: assetType === "audio" ? "48kHz / 24-bit" : "Original Master",
          fps: 24,
          codec:
            assetType === "video"
              ? "Uploaded Video"
              : assetType === "audio"
                ? "Uploaded Audio"
                : "Uploaded Photo",
          colorSpace: assetType === "audio" ? "Stereo 2.0" : "Rec.709",
          uploadedBy: `${customerName} (${orderId})`,
          uploadedAt: new Date().toISOString(),
          isDefault: false,
        };
        attachments.push(asset);
        db.assets.unshift(asset);
        broadcastAllRooms({ type: "asset:created", asset });
      }

      const order: CustomerOrder = {
        orderId,
        customerName: customerName.slice(0, 80),
        customerEmail: customerEmail.slice(0, 120),
        taskTitle: taskTitle.slice(0, 140),
        editType: editType.slice(0, 80),
        instructions: instructions.slice(0, 4000),
        deliveryFormat: deliveryFormat.slice(0, 80),
        forwardTarget: "https://ig.me/m/rudra_podder_",
        emailDispatchStatus: "queued_for_mail_client",
        dispatchNote: `Order ${orderId} created. Choose Instagram (@rudra_podder_) or Telegram (@tech_rudra_07) to send your Order ID, video file, and full query.`,
        status: "Queued",
        attachments,
        createdAt: new Date().toISOString(),
      };

      db.orders.unshift(order);
      getNormalizedOrderStats((db.orderStats?.totalOrders ?? 0) + 1);
      saveDatabase();

      res.status(201).json({ order, orderStats: db.orderStats });
    } catch (err) {
      console.error("Order submission error:", err);
      res.status(500).json({
        error: err instanceof Error ? err.message : "Failed to save submitted order.",
      });
    }
  });

  // Update order social channel metadata
  app.post("/api/orders/:orderId/resend", (req, res) => {
    const order = findOrderById(req.params.orderId);
    if (!order) {
      res.status(404).json({ error: "Order not found" });
      return;
    }

    const channel = req.body?.channel === "telegram" ? "telegram" : "instagram";
    order.forwardTarget =
      channel === "telegram"
        ? "https://t.me/tech_rudra_07"
        : "https://ig.me/m/rudra_podder_";
    order.emailDispatchStatus =
      channel === "telegram" ? "telegram_redirect" : "instagram_redirect";
    order.dispatchNote =
      channel === "telegram"
        ? `Order ${order.orderId} prepared for Telegram (@tech_rudra_07).`
        : `Order ${order.orderId} prepared for Instagram (@rudra_podder_).`;
    order.lastDispatchedAt = new Date().toISOString();
    saveDatabase();

    res.json({ order });
  });

  // Update order status
  app.patch("/api/orders/:orderId", (req, res) => {
    const order = findOrderById(req.params.orderId);
    if (!order) {
      res.status(404).json({ error: "Order not found" });
      return;
    }
    const nextStatus = req.body?.status as OrderStatus | undefined;
    if (nextStatus !== "Queued" && nextStatus !== "In Progress" && nextStatus !== "Completed") {
      res.status(400).json({ error: "Invalid order status." });
      return;
    }
    const prevStatus = order.status;
    order.status = nextStatus;
    const currentCompleted =
      typeof db.orderStats?.completedOrders === "number" &&
      Number.isFinite(db.orderStats.completedOrders)
        ? Math.max(0, Math.floor(db.orderStats.completedOrders))
        : 0;
    if (prevStatus !== "Completed" && nextStatus === "Completed") {
      db.orderStats = {
        totalOrders: db.orderStats?.totalOrders ?? db.orders.length,
        completedOrders: currentCompleted + 1,
      };
    } else if (prevStatus === "Completed" && nextStatus !== "Completed") {
      db.orderStats = {
        totalOrders: db.orderStats?.totalOrders ?? db.orders.length,
        completedOrders: Math.max(0, currentCompleted - 1),
      };
    }
    getNormalizedOrderStats();
    saveDatabase();
    res.json({ order, orderStats: db.orderStats });
  });

  // Delete completed/cancelled order details and uploaded media files while retaining the order count
  app.delete("/api/orders/:orderId", (req, res) => {
    const normalized = req.params.orderId.trim().toUpperCase();
    const idx = db.orders.findIndex(
      (o) => o.orderId.trim().toUpperCase() === normalized
    );
    if (idx === -1) {
      res.status(404).json({ error: "Order not found" });
      return;
    }

    const [removed] = db.orders.splice(idx, 1);
    const removedAssetIds = new Set(
      (removed.attachments || []).map((att) => att.id)
    );

    for (let i = db.assets.length - 1; i >= 0; i--) {
      const asset = db.assets[i];
      if (!asset.isDefault && removedAssetIds.has(asset.id)) {
        if (asset.url.includes("file=")) {
          try {
            const parsed = new URL(asset.url, "http://localhost");
            const fname = path.basename(parsed.searchParams.get("file") || "");
            const diskPath = path.join(UPLOAD_DIR, fname);
            if (diskPath.startsWith(UPLOAD_DIR) && fs.existsSync(diskPath)) {
              fs.unlinkSync(diskPath);
            }
          } catch {
            // Ignore malformed file paths
          }
        }
        db.assets.splice(i, 1);
        broadcastAllRooms({ type: "asset:deleted", assetId: asset.id });
      }
    }

    getNormalizedOrderStats(Math.max(db.orderStats?.totalOrders ?? 0, db.orders.length + 1));

    saveDatabase();
    res.json({ deleted: true, orderId: removed.orderId, orderStats: db.orderStats });
  });

  // Custom Branded Links & Vanity Redirects
  const RESERVED_SLUGS = new Set([
    "api",
    "assets",
    "src",
    "ws",
    "s",
    "health",
    "editor",
    "timeline",
    "vault",
    "orders",
    "order",
    "submit",
    "reviews",
    "review",
    "support",
    "links",
  ]);

  function normalizeSlug(raw: unknown): string {
    if (typeof raw !== "string") return "";
    return raw
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48);
  }

  function resolveBaseOrigin(req: express.Request): string {
    if (process.env.APP_URL && process.env.APP_URL !== "MY_APP_URL") {
      return process.env.APP_URL.replace(/\/$/, "");
    }
    return `${req.protocol}://${req.get("host")}`;
  }

  function resolvePrimaryCustomDomainUrl(): string | null {
    const envCustom = process.env.CUSTOM_DOMAIN?.trim();
    if (envCustom && envCustom.startsWith("http")) {
      return envCustom.replace(/\/$/, "");
    }
    const primary =
      db.customDomains.find((d) => d.isPrimary) || db.customDomains[0];
    return primary ? `${primary.protocol}://${primary.domain}` : null;
  }

  function normalizeDomainInput(raw: unknown): string {
    if (typeof raw !== "string") return "";
    let cleaned = raw.trim().toLowerCase();
    cleaned = cleaned.replace(/^https?:\/\//, "");
    cleaned = cleaned.split("/")[0]?.split("?")[0]?.split("#")[0] || "";
    cleaned = cleaned.split(":")[0] || "";
    return cleaned.replace(/\.+$/, "").slice(0, 253);
  }

  const DOMAIN_REGEX =
    /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

  app.get("/api/domains", (req, res) => {
    res.json({
      domains: db.customDomains,
      primaryCustomDomainUrl: resolvePrimaryCustomDomainUrl(),
      serviceOrigin: resolveBaseOrigin(req),
    });
  });

  app.post("/api/domains", (req, res) => {
    const domain = normalizeDomainInput(req.body?.domain);
    const protocol = req.body?.protocol === "http" ? "http" : "https";
    const makePrimary = Boolean(req.body?.isPrimary);

    if (!DOMAIN_REGEX.test(domain)) {
      res.status(400).json({
        error: "Enter a valid domain hostname (for example: rudraedits.infinityfree.io).",
      });
      return;
    }

    if (db.customDomains.some((d) => d.domain === domain)) {
      res.status(409).json({
        error: `${domain} is already connected.`,
      });
      return;
    }

    if (makePrimary) {
      for (const existing of db.customDomains) {
        existing.isPrimary = false;
      }
    }

    const entry: CustomDomain = {
      domain,
      protocol,
      isPrimary: makePrimary || db.customDomains.length === 0,
      addedAt: new Date().toISOString(),
    };

    db.customDomains.unshift(entry);
    saveDatabase();
    res.status(201).json({ domain: entry, domains: db.customDomains });
  });

  app.patch("/api/domains/:domain/primary", (req, res) => {
    const targetDomain = normalizeDomainInput(req.params.domain);
    const match = db.customDomains.find((d) => d.domain === targetDomain);
    if (!match) {
      res.status(404).json({ error: "Domain not found." });
      return;
    }
    for (const d of db.customDomains) {
      d.isPrimary = d.domain === targetDomain;
    }
    saveDatabase();
    res.json({ domains: db.customDomains });
  });

  app.delete("/api/domains/:domain", (req, res) => {
    const targetDomain = normalizeDomainInput(req.params.domain);
    const idx = db.customDomains.findIndex((d) => d.domain === targetDomain);
    if (idx === -1) {
      res.status(404).json({ error: "Domain not found." });
      return;
    }
    const wasPrimary = db.customDomains[idx].isPrimary;
    db.customDomains.splice(idx, 1);
    if (wasPrimary && db.customDomains.length > 0) {
      db.customDomains[0].isPrimary = true;
    }
    saveDatabase();
    res.json({ ok: true, domains: db.customDomains });
  });

  app.get("/api/links", (req, res) => {
    res.json({
      links: db.customLinks,
      publicBaseUrl: resolveBaseOrigin(req),
      primaryCustomDomainUrl: resolvePrimaryCustomDomainUrl(),
    });
  });

  function addDirectoryToZip(zip: JSZip, rootDir: string, currentDir: string) {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      const relPath = path.relative(rootDir, fullPath).replace(/\\/g, "/");
      if (entry.isDirectory()) {
        addDirectoryToZip(zip, rootDir, fullPath);
      } else if (entry.isFile()) {
        zip.file(relPath, fs.readFileSync(fullPath));
      }
    }
  }

  app.get("/api/export/infinityfree-site.zip", async (req, res) => {
    const distDir = path.resolve(process.cwd(), "dist");
    if (!fs.existsSync(path.join(distDir, "index.html"))) {
      res.status(503).json({
        error: "Static build not found yet. Run npm run build first.",
      });
      return;
    }

    const detectedOrigin = resolveBaseOrigin(req);
    const publicBackendOrigin = detectedOrigin.includes("ais-dev-")
      ? detectedOrigin.replace("ais-dev-", "ais-pre-")
      : detectedOrigin;

    const zip = new JSZip();
    addDirectoryToZip(zip, distDir, distDir);

    const htaccess = `RewriteEngine On
RewriteBase /

# Forward custom short links (/s/slug) to RUDRA EDITS server
RewriteRule ^s/(.+)$ ${publicBackendOrigin}/s/$1 [R=302,L]

# Serve existing static files directly
RewriteCond %{REQUEST_FILENAME} -f [OR]
RewriteCond %{REQUEST_FILENAME} -d
RewriteRule ^ - [L]

# SPA fallback for /editor, /vault, /orders, /support, /links, /rudra-edits
RewriteRule ^ /index.html [L]
`;

    const robotsTxt = `User-agent: *
Allow: /
Sitemap: https://rudraedits.infinityfree.io/
`;

    const readmeTxt = `RUDRA EDITS — InfinityFree Upload Package (rudraedits.infinityfree.io)
=======================================================================

1. Extract ALL files and folders inside this ZIP archive.
2. Open InfinityFree -> File Manager (or FTP) -> open the "htdocs" folder
   for rudraedits.infinityfree.io.
3. Delete any default placeholder files (like index2.html) inside htdocs/.
4. Upload all extracted contents (index.html, .htaccess, robots.txt, assets/, src/)
   directly into htdocs/ so index.html is at htdocs/index.html.
5. In InfinityFree -> Free SSL Certificates, activate SSL for rudraedits.infinityfree.io.
6. In Firebase Console -> Authentication -> Settings -> Authorized domains,
   add "rudraedits.infinityfree.io" if you use Google Sign-In on that domain.
7. In AI Studio, click Share -> Public so API & WebSocket sync at
   ${publicBackendOrigin}
   stays accessible to all visitors.
`;

    zip.file(".htaccess", htaccess);
    zip.file("robots.txt", robotsTxt);
    zip.file("UPLOAD-INSTRUCTIONS.txt", readmeTxt);

    const buffer = await zip.generateAsync({
      type: "nodebuffer",
      compression: "DEFLATE",
      compressionOptions: { level: 6 },
    });

    res.setHeader("Content-Type", "application/zip");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="rudraedits-infinityfree-site.zip"'
    );
    res.setHeader("Content-Length", String(buffer.length));
    res.send(buffer);
  });

  function buildSelfContainedHtml(distDir: string): string | null {
    const indexPath = path.join(distDir, "index.html");
    if (!fs.existsSync(indexPath)) return null;
    let html = fs.readFileSync(indexPath, "utf8");

    // Collect inline base64 data URLs for static studio images so single-file
    // GitHub Pages uploads render all imagery without requiring subfolders.
    const inlineAssets: Record<string, string> = {};
    const imageRelPaths = [
      "assets/aistudio/IMG-20260708-WA0000_78ffaa86.jpg",
      "src/assets/images/hero_color_suite_1795585783818.jpg",
    ];
    for (const rel of imageRelPaths) {
      const abs = path.join(distDir, rel);
      if (fs.existsSync(abs)) {
        const b64 = fs.readFileSync(abs).toString("base64");
        inlineAssets[rel] = `data:image/jpeg;base64,${b64}`;
      }
    }

    const cssMatch = html.match(
      /<link\s+rel="stylesheet"[^>]*href="(\/assets\/[^"]+\.css)"[^>]*>/i
    );
    if (cssMatch) {
      const cssAbs = path.join(distDir, cssMatch[1].replace(/^\/+/, ""));
      if (fs.existsSync(cssAbs)) {
        const cssText = fs.readFileSync(cssAbs, "utf8").replace(/<\/style>/gi, "<\\/style>");
        html = html.replace(cssMatch[0], () => `<style>\n${cssText}\n</style>`);
      }
    }

    const jsMatch = html.match(
      /<script\s+type="module"[^>]*src="(\/assets\/[^"]+\.js)"[^>]*><\/script>/i
    );
    if (jsMatch) {
      const jsAbs = path.join(distDir, jsMatch[1].replace(/^\/+/, ""));
      if (fs.existsSync(jsAbs)) {
        const jsText = fs.readFileSync(jsAbs, "utf8").replace(/<\/script/gi, "<\\/script");
        const inlineAssetsScript = `<script>window.__RUDRA_INLINE_ASSETS__=${JSON.stringify(inlineAssets)};</script>`;
        html = html.replace(jsMatch[0], "");
        html = html.replace(
          "</body>",
          () => `${inlineAssetsScript}\n<script type="module">\n${jsText}\n</script>\n</body>`
        );
      }
    }

    return html;
  }

  app.get("/api/export/github-index.html", (_req, res) => {
    const distDir = path.resolve(process.cwd(), "dist");
    const singleHtml = buildSelfContainedHtml(distDir);
    if (!singleHtml) {
      res.status(503).json({
        error: "Static build not found yet. Run npm run build first.",
      });
      return;
    }
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Disposition", 'attachment; filename="index.html"');
    res.setHeader("Content-Length", String(Buffer.byteLength(singleHtml, "utf8")));
    res.send(Buffer.from(singleHtml, "utf8"));
  });

  app.get("/api/export/github-pages-site.zip", async (_req, res) => {
    const distDir = path.resolve(process.cwd(), "dist");
    const singleHtml = buildSelfContainedHtml(distDir);
    if (!singleHtml) {
      res.status(503).json({
        error: "Static build not found yet. Run npm run build first.",
      });
      return;
    }

    const zip = new JSZip();
    addDirectoryToZip(zip, distDir, distDir);

    // Put self-contained index.html and 404.html so even uploading just index.html
    // via GitHub's web file picker works with zero 404s or blank white screens.
    zip.file("index.html", singleHtml);
    zip.file("404.html", singleHtml);
    zip.file(".nojekyll", "");
    zip.file(
      "GITHUB-PAGES-README.txt",
      `RUDRA EDITS — GitHub Pages Self-Contained Package
=================================================

1. Extract this ZIP.
2. Upload index.html and 404.html to the root of your GitHub repository
   (rudraedits07/rudraedits.github.io) — index.html already includes all
   JavaScript, CSS, and studio images so it works even without folders.
3. In GitHub: Settings -> Pages -> Source: Deploy from a branch -> main / (root).
`
    );

    const buffer = await zip.generateAsync({
      type: "nodebuffer",
      compression: "DEFLATE",
      compressionOptions: { level: 6 },
    });

    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="rudraedits-github-pages.zip"'
    );
    res.setHeader("Content-Length", String(buffer.length));
    res.send(buffer);
  });

  app.post("/api/links", (req, res) => {
    const slug = normalizeSlug(req.body?.slug);
    const targetRaw = req.body?.target;
    const validTargets: CustomLinkTarget[] = ["overview", "editor", "vault", "orders", "support"];
    if (!validTargets.includes(targetRaw)) {
      res.status(400).json({ error: "Invalid destination target." });
      return;
    }
    const target = targetRaw as CustomLinkTarget;

    if (
      slug.length < 2 ||
      !/^[a-z0-9][a-z0-9-]{0,46}[a-z0-9]$/.test(slug) ||
      RESERVED_SLUGS.has(slug)
    ) {
      res.status(400).json({
        error: "Use 2-48 lowercase letters, numbers, or hyphens (avoid reserved system paths).",
      });
      return;
    }

    if (db.customLinks.some((l) => l.slug === slug)) {
      res.status(409).json({
        error: `Custom link /s/${slug} already exists. Choose a different slug.`,
      });
      return;
    }

    const label =
      typeof req.body?.label === "string" && req.body.label.trim()
        ? req.body.label.trim().slice(0, 100)
        : `RUDRA EDITS — ${slug}`;

    const roomId =
      target === "editor" && typeof req.body?.roomId === "string"
        ? req.body.roomId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || "obsidian-cut"
        : undefined;

    const newLink: CustomLink = {
      slug,
      label,
      target,
      roomId,
      clicks: 0,
      createdAt: new Date().toISOString(),
      isDefault: false,
    };

    db.customLinks.unshift(newLink);
    saveDatabase();
    res.status(201).json({ link: newLink });
  });

  app.delete("/api/links/:slug", (req, res) => {
    const slug = normalizeSlug(req.params.slug);
    const idx = db.customLinks.findIndex((l) => l.slug === slug);
    if (idx === -1) {
      res.status(404).json({ error: "Custom link not found." });
      return;
    }
    if (db.customLinks[idx].isDefault) {
      res.status(400).json({ error: "Default studio links cannot be deleted." });
      return;
    }
    db.customLinks.splice(idx, 1);
    saveDatabase();
    res.json({ ok: true });
  });

  app.get("/s/:slug", (req, res) => {
    const slug = normalizeSlug(req.params.slug);
    const link = db.customLinks.find((l) => l.slug === slug);
    if (!link) {
      res.redirect(302, "/");
      return;
    }

    link.clicks += 1;
    saveDatabase();

    let destination = "/";
    if (link.target === "editor") {
      const safeRoom = encodeURIComponent(
        (link.roomId || "obsidian-cut").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) ||
          "obsidian-cut"
      );
      destination = `/editor?room=${safeRoom}`;
    } else if (link.target === "vault") {
      destination = "/vault";
    } else if (link.target === "orders") {
      destination = "/orders";
    } else if (link.target === "support") {
      destination = "/support";
    }

    res.redirect(302, destination);
  });

  const server = http.createServer(app);

  // WebSocket Server for real-time multi-user collaboration
  const wss = new WebSocketServer({ server, path: "/ws" });

  wss.on("connection", (ws) => {
    let activeConn: RoomConnection | null = null;

    ws.on("message", (rawData) => {
      let msg: WSClientMessage;
      try {
        msg = JSON.parse(rawData.toString()) as WSClientMessage;
      } catch {
        return;
      }

      if (msg.type === "room:join") {
        const room = getOrCreateRoom(msg.roomId);
        const roomId = room.roomId;

        if (activeConn) {
          connections.delete(activeConn);
          roomCollaborators.get(activeConn.roomId)?.delete(activeConn.userId);
          broadcastToRoom(activeConn.roomId, {
            type: "presence:list",
            collaborators: getCollaboratorsList(activeConn.roomId),
          });
        }

        const userId = msg.user.id.slice(0, 64);
        activeConn = { ws, userId, roomId };
        connections.add(activeConn);

        if (!roomCollaborators.has(roomId)) {
          roomCollaborators.set(roomId, new Map());
        }
        roomCollaborators.get(roomId)!.set(userId, {
          id: userId,
          name: msg.user.name.slice(0, 40),
          role: msg.user.role.slice(0, 40),
          color: msg.user.color,
          playheadSec: 0,
          isPlaying: false,
          lastSeen: Date.now(),
        });

        const fullState: ProjectRoomState = {
          ...room,
          assets: db.assets,
          collaborators: getCollaboratorsList(roomId),
        };
        ws.send(JSON.stringify({ type: "room:state", state: fullState } satisfies WSServerMessage));

        broadcastToRoom(
          roomId,
          { type: "presence:list", collaborators: getCollaboratorsList(roomId) },
          ws
        );
        return;
      }

      const roomId = "roomId" in msg ? msg.roomId : activeConn?.roomId;
      if (!roomId) return;
      const room = getOrCreateRoom(roomId);

      switch (msg.type) {
        case "presence:update": {
          const map = roomCollaborators.get(room.roomId);
          const existing = map?.get(msg.userId);
          if (existing && map) {
            map.set(msg.userId, {
              ...existing,
              playheadSec: msg.playheadSec,
              activeTrackId: msg.activeTrackId,
              isPlaying: msg.isPlaying,
              name: msg.name ? msg.name.slice(0, 40) : existing.name,
              role: msg.role ? msg.role.slice(0, 40) : existing.role,
              lastSeen: Date.now(),
            });
            broadcastToRoom(
              room.roomId,
              { type: "presence:list", collaborators: getCollaboratorsList(room.roomId) },
              ws
            );
          }
          break;
        }

        case "clip:add": {
          // Idempotent create check
          if (!room.clips.some((c) => c.id === msg.clip.id)) {
            room.clips.push(msg.clip);
            const clipEnd = msg.clip.startSec + msg.clip.durationSec;
            if (clipEnd > room.settings.durationSec) {
              room.settings.durationSec = Math.ceil(clipEnd + 4);
            }
            saveDatabase();
            broadcastToRoom(room.roomId, { type: "clip:added", clip: msg.clip }, ws);
          }
          break;
        }

        case "clip:update": {
          const idx = room.clips.findIndex((c) => c.id === msg.clipId);
          if (idx !== -1) {
            room.clips[idx] = { ...room.clips[idx], ...msg.patch };
            const clipEnd = room.clips[idx].startSec + room.clips[idx].durationSec;
            if (clipEnd > room.settings.durationSec) {
              room.settings.durationSec = Math.ceil(clipEnd + 4);
            }
            saveDatabase();
            broadcastToRoom(
              room.roomId,
              { type: "clip:updated", clipId: msg.clipId, patch: msg.patch },
              ws
            );
          }
          break;
        }

        case "clip:delete": {
          const prevLen = room.clips.length;
          room.clips = room.clips.filter((c) => c.id !== msg.clipId);
          if (room.clips.length !== prevLen) {
            saveDatabase();
            broadcastToRoom(room.roomId, { type: "clip:deleted", clipId: msg.clipId }, ws);
          }
          break;
        }

        case "track:update": {
          const idx = room.tracks.findIndex((t) => t.id === msg.trackId);
          if (idx !== -1) {
            room.tracks[idx] = { ...room.tracks[idx], ...msg.patch };
            saveDatabase();
            broadcastToRoom(
              room.roomId,
              { type: "track:updated", trackId: msg.trackId, patch: msg.patch },
              ws
            );
          }
          break;
        }

        case "comment:add": {
          if (!room.comments.some((c) => c.id === msg.comment.id)) {
            room.comments.unshift(msg.comment);
            saveDatabase();
            broadcastToRoom(room.roomId, { type: "comment:added", comment: msg.comment }, ws);
          }
          break;
        }

        case "comment:toggle": {
          const target = room.comments.find((c) => c.id === msg.commentId);
          if (target) {
            target.resolved = !target.resolved;
            saveDatabase();
            broadcastToRoom(
              room.roomId,
              { type: "comment:toggled", commentId: target.id, resolved: target.resolved },
              ws
            );
          }
          break;
        }

        case "comment:delete": {
          const prevLen = room.comments.length;
          room.comments = room.comments.filter((c) => c.id !== msg.commentId);
          if (room.comments.length !== prevLen) {
            saveDatabase();
            broadcastToRoom(
              room.roomId,
              { type: "comment:deleted", commentId: msg.commentId },
              ws
            );
          }
          break;
        }

        case "project:settings": {
          room.settings = { ...room.settings, ...msg.patch };
          saveDatabase();
          broadcastToRoom(
            room.roomId,
            { type: "project:settings_updated", patch: msg.patch },
            ws
          );
          break;
        }
      }
    });

    ws.on("close", () => {
      if (activeConn) {
        connections.delete(activeConn);
        roomCollaborators.get(activeConn.roomId)?.delete(activeConn.userId);
        broadcastToRoom(activeConn.roomId, {
          type: "presence:list",
          collaborators: getCollaboratorsList(activeConn.roomId),
        });
      }
    });
  });

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API endpoint not found." });
  });

  // Mount Vite middleware in development or serve built dist/ in production
  const KNOWN_SPA_PATHS = new Set([
    "/",
    "/index.html",
    "/overview",
    "/home",
    "/rudra-edits",
    "/editor",
    "/timeline",
    "/live",
    "/vault",
    "/orders",
    "/order",
    "/submit",
    "/reviews",
    "/review",
    "/support",
  ]);

  if (process.env.NODE_ENV === "production") {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith(".html")) {
            res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
          }
        },
      })
    );
    app.use(express.static(path.resolve(process.cwd(), "public")));
    app.get("*", (req, res) => {
      const normalized = req.path.toLowerCase().replace(/\/+$/, "") || "/";
      const status = KNOWN_SPA_PATHS.has(normalized) ? 200 : 404;
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      res.status(status).sendFile(path.join(distDir, "index.html"));
    });
  } else {
    app.use((req, res, next) => {
      if (
        req.path === "/" ||
        req.path.endsWith(".html") ||
        req.path.startsWith("/src/") ||
        req.path.startsWith("/components/") ||
        req.path.startsWith("/lib/")
      ) {
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      }
      next();
    });
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`RUDRA EDITS server listening on http://localhost:${PORT}`);
  });
}

startServer();
