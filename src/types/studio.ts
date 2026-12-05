export type AssetType = "video" | "image" | "audio" | "lut";

export interface StudioAsset {
  id: string;
  name: string;
  type: AssetType;
  mimeType: string;
  url: string;
  thumbnailUrl?: string;
  sizeBytes: number;
  durationSec: number;
  resolution: string;
  fps: number;
  codec: string;
  colorSpace: string;
  uploadedBy: string;
  uploadedAt: string;
  isDefault?: boolean;
}

export interface ClipColorGrade {
  exposure: number;    // -50 to 50
  contrast: number;    // 50 to 150
  saturation: number;  // 0 to 200
  temperature: number; // -40 to 40
  vignette: number;    // 0 to 100
  glow?: number;       // 0 to 100 (Pro Editor Glow / Halation)
  clarity?: number;    // 0 to 100 (Quality Enhancement / Crispness)
  presetName?: string; // Applied video editing preset name
}

export interface TimelineClip {
  id: string;
  assetId: string;
  trackId: string;
  label: string;
  type: AssetType | "title";
  startSec: number;
  durationSec: number;
  trimOffsetSec: number;
  opacity: number;
  scale: number;
  overlayText?: string;
  fadeInSec: number;
  fadeOutSec: number;
  colorGrade: ClipColorGrade;
  updatedBy: string;
}

export interface TimelineTrack {
  id: string;
  name: string;
  kind: "video" | "title" | "audio";
  muted: boolean;
  locked: boolean;
}

export interface ReviewComment {
  id: string;
  timecodeSec: number;
  authorId: string;
  authorName: string;
  authorRole: string;
  authorColor: string;
  text: string;
  createdAt: string;
  resolved: boolean;
}

export interface Collaborator {
  id: string;
  name: string;
  role: string;
  color: string;
  playheadSec: number;
  activeTrackId?: string;
  isPlaying: boolean;
  lastSeen: number;
}

export interface ProjectSettings {
  title: string;
  resolution: "3840x2160" | "1920x1080" | "2560x1440" | "1280x720";
  fps: 24 | 30 | 60;
  durationSec: number;
  masterLut: "Rec.709 Neutral" | "Kodak 2383 Print" | "Obsidian Teal" | "Bleach Bypass";
}

export interface ProjectRoomState {
  roomId: string;
  settings: ProjectSettings;
  tracks: TimelineTrack[];
  clips: TimelineClip[];
  comments: ReviewComment[];
  assets: StudioAsset[];
  collaborators: Collaborator[];
}

export type WSClientMessage =
  | {
      type: "room:join";
      roomId: string;
      user: { id: string; name: string; role: string; color: string };
    }
  | {
      type: "presence:update";
      roomId: string;
      userId: string;
      playheadSec: number;
      activeTrackId?: string;
      isPlaying: boolean;
      name?: string;
      role?: string;
    }
  | {
      type: "clip:add";
      roomId: string;
      clip: TimelineClip;
    }
  | {
      type: "clip:update";
      roomId: string;
      clipId: string;
      patch: Partial<TimelineClip>;
    }
  | {
      type: "clip:delete";
      roomId: string;
      clipId: string;
    }
  | {
      type: "track:update";
      roomId: string;
      trackId: string;
      patch: Partial<TimelineTrack>;
    }
  | {
      type: "comment:add";
      roomId: string;
      comment: ReviewComment;
    }
  | {
      type: "comment:toggle";
      roomId: string;
      commentId: string;
    }
  | {
      type: "comment:delete";
      roomId: string;
      commentId: string;
    }
  | {
      type: "project:settings";
      roomId: string;
      patch: Partial<ProjectSettings>;
    };

export type WSServerMessage =
  | { type: "room:state"; state: ProjectRoomState }
  | { type: "presence:list"; collaborators: Collaborator[] }
  | { type: "clip:added"; clip: TimelineClip }
  | { type: "clip:updated"; clipId: string; patch: Partial<TimelineClip> }
  | { type: "clip:deleted"; clipId: string }
  | { type: "track:updated"; trackId: string; patch: Partial<TimelineTrack> }
  | { type: "comment:added"; comment: ReviewComment }
  | { type: "comment:toggled"; commentId: string; resolved: boolean }
  | { type: "comment:deleted"; commentId: string }
  | { type: "asset:created"; asset: StudioAsset }
  | { type: "asset:deleted"; assetId: string }
  | { type: "project:settings_updated"; patch: Partial<ProjectSettings> }
  | { type: "error"; message: string };

export type OrderStatus = "Queued" | "In Progress" | "Completed";

export type EmailDispatchStatus =
  | "instagram_redirect"
  | "telegram_redirect"
  | "smtp_sent"
  | "resend_sent"
  | "webhook_sent"
  | "customer_gmail_sent"
  | "queued_for_mail_client";

export interface CustomerOrder {
  orderId: string;
  customerName: string;
  customerEmail: string;
  taskTitle: string;
  editType: string;
  instructions: string;
  deliveryFormat: string;
  forwardTarget: string;
  emailDispatchStatus: EmailDispatchStatus;
  dispatchNote?: string;
  lastDispatchedAt?: string;
  status: OrderStatus;
  attachments: StudioAsset[];
  createdAt: string;
}

export type CustomLinkTarget = "overview" | "editor" | "vault" | "orders" | "support";

export interface CustomLink {
  slug: string;
  label: string;
  target: CustomLinkTarget;
  roomId?: string;
  clicks: number;
  createdAt: string;
  isDefault?: boolean;
}

export interface CustomDomain {
  domain: string;
  protocol: "https" | "http";
  isPrimary?: boolean;
  addedAt: string;
}

