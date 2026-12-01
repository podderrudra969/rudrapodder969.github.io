import fs from "node:fs";
import path from "node:path";
import nodemailer from "nodemailer";
import type { CustomerOrder, EmailDispatchStatus } from "../src/types/studio.ts";

export const SUPPORT_FORWARD_EMAIL = "podderrudra969@gmail.com";

export interface DispatchResult {
  status: EmailDispatchStatus;
  dispatchedAt?: string;
  note: string;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isAllowedWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "169.254.169.254" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function buildOrderEmailContent(order: CustomerOrder, baseUrl: string) {
  const attachments = Array.isArray(order.attachments) ? order.attachments : [];
  const assetTextLines = attachments
    .map((a, idx) => {
      const streamUrl = a.url.startsWith("http") ? a.url : `${baseUrl}${a.url}`;
      const joinChar = streamUrl.includes("?") ? "&" : "?";
      const downloadUrl = `${streamUrl}${joinChar}download=1&filename=${encodeURIComponent(
        a.name
      )}`;
      return `${idx + 1}. ${a.name} (${a.type.toUpperCase()}, ${a.resolution})\n   Stream: ${streamUrl}\n   Direct Download: ${downloadUrl}`;
    })
    .join("\n");

  const text = [
    `New RUDRA EDITS Customer Order`,
    `====================================`,
    `Forward To: ${SUPPORT_FORWARD_EMAIL}`,
    `Order ID: ${order.orderId}`,
    `Customer Name: ${order.customerName}`,
    `Customer Email: ${order.customerEmail}`,
    `Project Title: ${order.taskTitle}`,
    `Editing Scope: ${order.editType}`,
    `Delivery Format: ${order.deliveryFormat}`,
    `Submitted At: ${order.createdAt}`,
    ``,
    `Full Editing Query & Instructions:`,
    order.instructions,
    ``,
    `Uploaded Videos / Photos (${attachments.length}):`,
    assetTextLines || "No files attached.",
  ].join("\n");

  const assetHtmlRows =
    attachments.length > 0
      ? attachments
          .map((a) => {
            const streamUrl = a.url.startsWith("http") ? a.url : `${baseUrl}${a.url}`;
            const joinChar = streamUrl.includes("?") ? "&" : "?";
            const downloadUrl = `${streamUrl}${joinChar}download=1&filename=${encodeURIComponent(
              a.name
            )}`;
            return `<li style="margin-bottom:8px;"><strong>${escapeHtml(a.name)}</strong> (${escapeHtml(a.type)} · ${escapeHtml(a.resolution)})<br/><a href="${escapeHtml(downloadUrl)}">Download File</a> · <a href="${escapeHtml(streamUrl)}">Stream Preview</a></li>`;
          })
          .join("")
      : "<li>No media files attached.</li>";

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 640px; margin: 0 auto; color: #18181b; background: #ffffff; border: 1px solid #e4e4e7; border-radius: 12px; padding: 24px;">
      <p style="margin: 0 0 6px; font-size: 12px; font-weight: 600; color: #e11d48; letter-spacing: 0.04em;">RUDRA EDITS · NEW CUSTOMER ORDER</p>
      <h1 style="margin: 0 0 16px; font-size: 22px; color: #09090b;">${escapeHtml(order.taskTitle)}</h1>
      <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 14px;">
        <tr><td style="padding: 8px 0; border-bottom: 1px solid #e4e4e7; color: #71717a;">Order ID</td><td style="padding: 8px 0; border-bottom: 1px solid #e4e4e7; font-family: monospace; font-weight: 700;">${escapeHtml(order.orderId)}</td></tr>
        <tr><td style="padding: 8px 0; border-bottom: 1px solid #e4e4e7; color: #71717a;">Customer</td><td style="padding: 8px 0; border-bottom: 1px solid #e4e4e7;">${escapeHtml(order.customerName)} (${escapeHtml(order.customerEmail)})</td></tr>
        <tr><td style="padding: 8px 0; border-bottom: 1px solid #e4e4e7; color: #71717a;">Scope</td><td style="padding: 8px 0; border-bottom: 1px solid #e4e4e7;">${escapeHtml(order.editType)}</td></tr>
        <tr><td style="padding: 8px 0; border-bottom: 1px solid #e4e4e7; color: #71717a;">Delivery Format</td><td style="padding: 8px 0; border-bottom: 1px solid #e4e4e7;">${escapeHtml(order.deliveryFormat)}</td></tr>
      </table>
      <div style="background: #f4f4f5; border-radius: 8px; padding: 14px; margin-bottom: 20px;">
        <p style="margin: 0 0 6px; font-size: 12px; font-weight: 600; color: #52525b;">Full Editing Query &amp; Instructions</p>
        <p style="margin: 0; font-size: 14px; line-height: 1.5; white-space: pre-wrap;">${escapeHtml(order.instructions)}</p>
      </div>
      <p style="margin: 0 0 8px; font-size: 13px; font-weight: 600;">Attached Media (${attachments.length})</p>
      <ul style="margin: 0; padding-left: 18px; font-size: 13px; line-height: 1.5;">${assetHtmlRows}</ul>
    </div>
  `;

  return {
    subject: `[Order ${order.orderId}] ${order.taskTitle} — ${order.customerName}`,
    text,
    html,
  };
}

function collectDiskAttachments(
  order: CustomerOrder,
  resolvedUploadDir: string,
  maxTotalBytes = 20 * 1024 * 1024
): { filename: string; path: string; size: number }[] {
  const collected: { filename: string; path: string; size: number }[] = [];
  const orderAttachments = Array.isArray(order.attachments) ? order.attachments : [];
  let runningBytes = 0;

  for (const asset of orderAttachments) {
    if (!asset.url.includes("file=")) continue;
    try {
      const parsed = new URL(asset.url, "http://localhost");
      const safeName = path.basename(parsed.searchParams.get("file") || "");
      if (!safeName) continue;
      const fullPath = path.resolve(resolvedUploadDir, safeName);
      if (
        fullPath.startsWith(resolvedUploadDir + path.sep) &&
        fs.existsSync(fullPath)
      ) {
        const size = fs.statSync(fullPath).size;
        if (size > 0 && runningBytes + size <= maxTotalBytes) {
          runningBytes += size;
          collected.push({
            filename: asset.name,
            path: fullPath,
            size,
          });
        }
      }
    } catch {
      // Skip malformed attachment path
    }
  }
  return collected;
}

export async function forwardCustomerOrderEmail(
  order: CustomerOrder,
  baseUrl: string,
  uploadDir: string
): Promise<DispatchResult> {
  const { subject, text, html } = buildOrderEmailContent(order, baseUrl);
  const resolvedUploadDir = path.resolve(uploadDir);
  const diskAttachments = collectDiskAttachments(order, resolvedUploadDir);

  // 1. Prefer Resend HTTPS API if RESEND_API_KEY is configured
  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    try {
      const resendAttachments = diskAttachments.map((att) => ({
        filename: att.filename,
        content: fs.readFileSync(att.path).toString("base64"),
      }));

      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify({
          from: process.env.SMTP_FROM?.trim() || "RUDRA EDITS <onboarding@resend.dev>",
          to: [SUPPORT_FORWARD_EMAIL],
          reply_to: order.customerEmail,
          subject,
          text,
          html,
          ...(resendAttachments.length > 0 ? { attachments: resendAttachments } : {}),
        }),
      });
      if (res.ok) {
        return {
          status: "resend_sent",
          dispatchedAt: new Date().toISOString(),
          note: `Automatically emailed Order ${order.orderId} to ${SUPPORT_FORWARD_EMAIL} via Resend API.`,
        };
      }
      console.error("Resend API error:", res.status, await res.text());
    } catch (err) {
      console.error("Resend dispatch failed:", err);
    }
  }

  // 2. Fallback to Nodemailer SMTP if SMTP_USER + SMTP_PASS are configured (defaults to Gmail SMTP for @gmail.com)
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  const smtpHost =
    process.env.SMTP_HOST?.trim() ||
    (smtpUser && smtpUser.toLowerCase().endsWith("@gmail.com")
      ? "smtp.gmail.com"
      : "");
  if (smtpHost && smtpUser && smtpPass) {
    try {
      const port = Number(process.env.SMTP_PORT || 465);
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port,
        secure: port === 465,
        auth: { user: smtpUser, pass: smtpPass },
        connectionTimeout: 6000,
        greetingTimeout: 6000,
        socketTimeout: 12000,
      });

      await transporter.sendMail({
        from: process.env.SMTP_FROM?.trim() || smtpUser,
        to: SUPPORT_FORWARD_EMAIL,
        replyTo: order.customerEmail,
        subject,
        text,
        html,
        attachments: diskAttachments.map((att) => ({
          filename: att.filename,
          path: att.path,
        })),
      });

      return {
        status: "smtp_sent",
        dispatchedAt: new Date().toISOString(),
        note: `Automatically emailed Order ${order.orderId} to ${SUPPORT_FORWARD_EMAIL} via SMTP.`,
      };
    } catch (err) {
      console.error("SMTP dispatch failed:", err);
    }
  }

  // 3. Optional HTTPS Webhook relay (e.g. Google Apps Script / Cloud Function)
  const webhookUrl = process.env.ORDER_WEBHOOK_URL?.trim();
  if (webhookUrl && isAllowedWebhookUrl(webhookUrl)) {
    try {
      const orderAttachments = Array.isArray(order.attachments) ? order.attachments : [];
      const hookRes = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(6000),
        body: JSON.stringify({
          to: SUPPORT_FORWARD_EMAIL,
          subject,
          order: {
            ...order,
            attachments: orderAttachments.map((a) => ({
              ...a,
              fullUrl: `${baseUrl}${a.url}`,
            })),
          },
        }),
      });
      if (hookRes.ok) {
        return {
          status: "webhook_sent",
          dispatchedAt: new Date().toISOString(),
          note: `Automatically forwarded Order ${order.orderId} to ${SUPPORT_FORWARD_EMAIL} via order webhook.`,
        };
      }
    } catch (err) {
      console.error("Webhook dispatch failed:", err);
    }
  }

  return {
    status: "queued_for_mail_client",
    note: `Order ${order.orderId} ready to forward to ${SUPPORT_FORWARD_EMAIL}. Add SMTP_USER + SMTP_PASS (Gmail App Password) or RESEND_API_KEY in Secrets for automatic background emailing.`,
  };
}
