import { getApiBaseOrigin } from "./api";
import { formatBytes } from "./timecode";
import type { CustomerOrder } from "../types/studio";

export const GMAIL_DIRECT_ATTACHMENT_LIMIT_BYTES = 18 * 1024 * 1024;

export class WorkspaceAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkspaceAuthError";
  }
}

export interface DriveSharedFileResult {
  fileName: string;
  fileSize: number;
  fileId: string;
  webViewLink: string;
  webContentLink: string;
}

export interface CustomerGmailSendResult {
  messageId: string;
  directlyAttachedFiles: string[];
  driveSharedFiles: DriveSharedFileResult[];
  updatedAttachmentUrls: string[];
}

function wrapBase6476(b64: string): string {
  const chunks: string[] = [];
  for (let i = 0; i < b64.length; i += 76) {
    chunks.push(b64.slice(i, i + 76));
  }
  return chunks.join("\r\n");
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read file data for email attachment."));
    reader.onload = () => {
      const res = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = res.indexOf(",");
      if (commaIdx < 0) {
        reject(new Error("Unexpected binary encoding output while preparing attachment."));
        return;
      }
      resolve(res.slice(commaIdx + 1));
    };
    reader.readAsDataURL(blob);
  });
}

async function textToBase64Lines(text: string): Promise<string> {
  const utf8Blob = new Blob([text], { type: "text/plain; charset=utf-8" });
  const b64 = await blobToBase64(utf8Blob);
  return wrapBase6476(b64);
}

async function encodeRfc2047Subject(subject: string): Promise<string> {
  const utf8Blob = new Blob([subject], { type: "text/plain; charset=utf-8" });
  const b64 = await blobToBase64(utf8Blob);
  return `=?UTF-8?B?${b64}?=`;
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function sanitizeFilename(name: string): string {
  return name.replace(/["\\\r\n]/g, "_").trim() || "media-file";
}

function isDriveOrServerUrl(url: string | undefined): boolean {
  return Boolean(url && !url.startsWith("blob:") && !url.startsWith("data:"));
}

async function uploadFileToDriveAndShare(
  accessToken: string,
  file: File,
  recipientEmail: string,
  onProgress?: (pct: number) => void
): Promise<DriveSharedFileResult> {
  const mimeType = file.type || "application/octet-stream";

  const initRes = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,webViewLink,webContentLink",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": mimeType,
        "X-Upload-Content-Length": String(file.size),
      },
      body: JSON.stringify({
        name: sanitizeFilename(file.name),
        mimeType,
      }),
    }
  );

  if (initRes.status === 401 || initRes.status === 403) {
    throw new WorkspaceAuthError(
      "Google Drive permission is missing or expired. Please authorize Gmail & Google Drive and try again."
    );
  }
  if (!initRes.ok) {
    const errText = await initRes.text().catch(() => "");
    throw new Error(`Could not start Google Drive upload (${initRes.status}): ${errText}`);
  }

  const uploadUrl = initRes.headers.get("Location");
  if (!uploadUrl) {
    throw new Error("Google Drive did not return an upload URL.");
  }

  const uploadedMeta = await new Promise<{
    id: string;
    name?: string;
    webViewLink?: string;
    webContentLink?: string;
  }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", uploadUrl);
    xhr.setRequestHeader("Content-Type", mimeType);
    xhr.upload.onprogress = (evt) => {
      if (onProgress && evt.lengthComputable && evt.total > 0) {
        onProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };
    xhr.onload = () => {
      if (xhr.status === 401 || xhr.status === 403) {
        reject(
          new WorkspaceAuthError(
            "Google Drive authorization expired during upload. Please authorize again."
          )
        );
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(
            JSON.parse(xhr.responseText) as {
              id: string;
              name?: string;
              webViewLink?: string;
              webContentLink?: string;
            }
          );
        } catch {
          reject(new Error("Unexpected Google Drive upload response."));
        }
      } else {
        reject(new Error(`Google Drive upload failed (HTTP ${xhr.status}).`));
      }
    };
    xhr.onerror = () => reject(new Error("Network error while uploading video to Google Drive."));
    xhr.send(file);
  });

  if (!uploadedMeta?.id) {
    throw new Error("Google Drive upload succeeded but returned no file ID.");
  }

  const permRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      uploadedMeta.id
    )}/permissions?sendNotificationEmail=false`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        role: "reader",
        type: "user",
        emailAddress: recipientEmail,
      }),
    }
  );

  if (!permRes.ok) {
    // Fallback: if direct user-permission failed, still fall back cleanly without breaking email
    console.warn("Could not grant direct Drive reader permission:", await permRes.text().catch(() => ""));
  }

  const webViewLink =
    uploadedMeta.webViewLink ||
    `https://drive.google.com/file/d/${uploadedMeta.id}/view?usp=sharing`;
  const webContentLink =
    uploadedMeta.webContentLink ||
    `https://drive.google.com/uc?export=download&id=${uploadedMeta.id}`;

  return {
    fileName: file.name,
    fileSize: file.size,
    fileId: uploadedMeta.id,
    webViewLink,
    webContentLink,
  };
}

export async function sendOrderViaCustomerGmail(params: {
  accessToken: string;
  order: CustomerOrder;
  files: File[];
  recipientEmail: string;
  onStageChange?: (stage: string) => void;
}): Promise<CustomerGmailSendResult> {
  const { accessToken, order, files, recipientEmail, onStageChange } = params;
  const origin =
    getApiBaseOrigin() ||
    (typeof window !== "undefined" ? window.location.origin : "");

  // Partition files: directly attach as MIME parts up to 18 MB cumulative raw bytes;
  // upload any remaining larger videos to the customer's Google Drive and share with recipient.
  const directFiles: File[] = [];
  const driveFiles: File[] = [];
  let runningDirectBytes = 0;

  for (const file of files) {
    if (runningDirectBytes + file.size <= GMAIL_DIRECT_ATTACHMENT_LIMIT_BYTES) {
      directFiles.push(file);
      runningDirectBytes += file.size;
    } else {
      driveFiles.push(file);
    }
  }

  const driveSharedResults: DriveSharedFileResult[] = [];
  for (let i = 0; i < driveFiles.length; i += 1) {
    const file = driveFiles[i];
    onStageChange?.(
      `Uploading ${file.name} (${formatBytes(file.size)}) to Google Drive for ${recipientEmail}...`
    );
    const shared = await uploadFileToDriveAndShare(
      accessToken,
      file,
      recipientEmail,
      (pct) => {
        onStageChange?.(
          `Uploading ${file.name} to Google Drive (${pct}%)...`
        );
      }
    );
    driveSharedResults.push(shared);
  }

  const driveByName = new Map<string, DriveSharedFileResult>();
  for (const d of driveSharedResults) {
    driveByName.set(d.fileName, d);
  }

  const attachments = Array.isArray(order.attachments) ? order.attachments : [];
  const updatedAttachmentUrls = attachments.map((att) => {
    const driveMatch = driveByName.get(att.name);
    if (driveMatch) {
      return driveMatch.webViewLink.slice(0, 500);
    }
    if (!isDriveOrServerUrl(att.url)) return "";
    if (att.url.startsWith("/") && origin) {
      return `${origin}${att.url}`.slice(0, 500);
    }
    return att.url.slice(0, 500);
  });

  const mediaSummaryLines: string[] = [];
  if (files.length > 0) {
    files.forEach((file, idx) => {
      const sizeLabel = formatBytes(file.size);
      const driveMatch = driveByName.get(file.name);
      if (driveMatch) {
        mediaSummaryLines.push(
          `${idx + 1}. ${file.name} (${sizeLabel})\n   Shared via Google Drive: ${driveMatch.webViewLink}\n   Direct Download: ${driveMatch.webContentLink}`
        );
      } else {
        mediaSummaryLines.push(
          `${idx + 1}. ${file.name} (${sizeLabel}) — Attached directly to this email.`
        );
      }
    });
  } else if (attachments.length > 0) {
    attachments.forEach((att, idx) => {
      const sizeLabel = att.sizeBytes > 0 ? `, ${formatBytes(att.sizeBytes)}` : "";
      if (isDriveOrServerUrl(att.url)) {
        const fullUrl = att.url.startsWith("http") ? att.url : `${origin}${att.url}`;
        const joiner = fullUrl.includes("?") ? "&" : "?";
        const downloadUrl = `${fullUrl}${joiner}download=1&filename=${encodeURIComponent(att.name)}`;
        mediaSummaryLines.push(
          `${idx + 1}. ${att.name} (${att.type.toUpperCase()}${sizeLabel})\n   View/Stream: ${fullUrl}\n   Direct Download: ${downloadUrl}`
        );
      } else {
        mediaSummaryLines.push(
          `${idx + 1}. ${att.name} (${att.type.toUpperCase()}${sizeLabel})`
        );
      }
    });
  } else {
    mediaSummaryLines.push("No media files attached.");
  }

  const subject = `[Order ${order.orderId}] ${order.taskTitle} — ${order.customerName}`;
  const bodyText = [
    `RUDRA EDITS — Customer Editing Order`,
    `Forward To: ${recipientEmail}`,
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
    `Video / Media Files (${Math.max(files.length, attachments.length)}):`,
    ...mediaSummaryLines,
  ].join("\n");

  onStageChange?.(
    directFiles.length > 0
      ? `Packaging ${directFiles.length} file(s) & sending via your Gmail...`
      : `Sending order via your Gmail to ${recipientEmail}...`
  );

  const boundary = `----rudra_edits_${crypto.randomUUID().replace(/-/g, "")}`;
  const encodedSubject = await encodeRfc2047Subject(subject);
  const encodedBody = await textToBase64Lines(bodyText);

  const mimeSegments: string[] = [
    `To: ${sanitizeHeaderValue(recipientEmail)}\r\n` +
      (order.customerEmail
        ? `Reply-To: ${sanitizeHeaderValue(order.customerEmail)}\r\n`
        : "") +
      `Subject: ${encodedSubject}\r\n` +
      `MIME-Version: 1.0\r\n` +
      `Content-Type: multipart/mixed; boundary="${boundary}"\r\n\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: text/plain; charset="UTF-8"\r\n` +
      `Content-Transfer-Encoding: base64\r\n\r\n` +
      `${encodedBody}\r\n`,
  ];

  for (const file of directFiles) {
    const safeName = sanitizeFilename(file.name);
    const mimeType = sanitizeHeaderValue(file.type || "application/octet-stream");
    const fileB64 = wrapBase6476(await blobToBase64(file));
    mimeSegments.push(
      `--${boundary}\r\n` +
        `Content-Type: ${mimeType}; name="${safeName}"\r\n` +
        `Content-Disposition: attachment; filename="${safeName}"\r\n` +
        `Content-Transfer-Encoding: base64\r\n\r\n` +
        `${fileB64}\r\n`
    );
  }

  mimeSegments.push(`--${boundary}--\r\n`);

  const rawMimeBlob = new Blob(mimeSegments, { type: "message/rfc822" });
  const rawBase64 = await blobToBase64(rawMimeBlob);
  const rawBase64Url = rawBase64
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

  const sendRes = await fetch(
    "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ raw: rawBase64Url }),
    }
  );

  if (sendRes.status === 401 || sendRes.status === 403) {
    throw new WorkspaceAuthError(
      "Gmail send permission is missing or expired. Please approve Gmail access and try again."
    );
  }

  if (!sendRes.ok) {
    const errBody = await sendRes.json().catch(() => ({})) as {
      error?: { message?: string };
    };
    throw new Error(
      errBody?.error?.message || `Gmail send failed (HTTP ${sendRes.status}).`
    );
  }

  const sentJson = (await sendRes.json()) as { id?: string };

  return {
    messageId: sentJson.id || "sent",
    directlyAttachedFiles: directFiles.map((f) => f.name),
    driveSharedFiles: driveSharedResults,
    updatedAttachmentUrls,
  };
}
