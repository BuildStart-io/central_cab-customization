import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const WAHA_BASE = (Deno.env.get("WAHA_BASE_URL") || "").replace(/\/+$/, "");
const WAHA_KEY = Deno.env.get("WAHA_API_KEY") || "";

function detectMediaType(url: string): "image" | "video" | "audio" | "document" | null {
  if (!url) return null;
  const lower = url.toLowerCase();
  if (/\.(jpg|jpeg|png|webp|gif)(\?|$)/.test(lower)) return "image";
  if (/\.(mp4|mov|avi|webm|3gp|3gpp)(\?|$)/.test(lower)) return "video";
  if (/\.(mp3|wav|ogg|oga|m4a|aac|amr|opus)(\?|$)/.test(lower)) return "audio";
  if (/\.(pdf|docx?|xlsx?|pptx?|csv|txt)(\?|$)/.test(lower)) return "document";
  return "image";
}

function toChatId(to: string): string {
  if (!to) return "";
  if (to.includes("@")) return to.trim();
  let digits = String(to).replace(/\D/g, "");
  if (!digits) return "";
  // Auto-normalize Sri Lankan local numbers: 07XXXXXXXX -> 947XXXXXXXX, 7XXXXXXXX -> 947XXXXXXXX
  if (digits.startsWith("0") && digits.length === 10) {
    digits = "94" + digits.slice(1);
  } else if (digits.length === 9 && digits.startsWith("7")) {
    digits = "94" + digits;
  }
  if (digits.length >= 15) return `${digits}@lid`;
  return `${digits}@c.us`;
}

// Security & Anti-Spam Guard: Prevent dummy/legacy test numbers from ever reaching live WAHA
const BLOCKED_TEST_NUMBERS = [
  "94770000000",
  "0770000000",
  "94771234567",
  "0771234567",
  "94770001122",
  "0770001122",
  "94770003344",
  "94770005566",
  "94770007788",
  "94770009900",
  "94779998877",
  "0779998877",
  "94779998881",
  "0779998881",
];

function isBlockedTestNumber(to: string): boolean {
  const digits = String(to || "").replace(/\D/g, "");
  return BLOCKED_TEST_NUMBERS.some((b) => digits === b || digits.endsWith(b) || b.endsWith(digits));
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(
      null,
      bytes.subarray(i, i + chunkSize) as unknown as number[]
    );
  }
  return btoa(binary);
}

function filenameFromUrl(url: string): string {
  try {
    const u = new URL(url);
    const last = u.pathname.split("/").filter(Boolean).pop() || "file";
    return last.split("?")[0];
  } catch {
    return "file";
  }
}

async function wahaFetch(path: string, body: any) {
  if (!WAHA_BASE) throw new Error("WAHA_BASE_URL not configured");
  return fetch(`${WAHA_BASE}${path}`, {
    method: "POST",
    headers: {
      "X-Api-Key": WAHA_KEY,
      "Content-Type": "application/json",
      "Accept": "application/json",
    },
    body: JSON.stringify(body),
  });
}

async function getActiveSession(preferredSession?: string): Promise<string> {
  if (preferredSession && preferredSession !== "default") {
    return preferredSession;
  }
  try {
    const res = await fetch(`${WAHA_BASE}/api/sessions`, {
      headers: { "X-Api-Key": WAHA_KEY },
    });
    if (res.ok) {
      const sessions = await res.json();
      const central = sessions.find((s: any) => (s.name === "ceylon-central-cabs" || s.name?.includes("central")) && s.status === "WORKING");
      if (central?.name) return central.name;
      const working = sessions.find((s: any) => s.status === "WORKING");
      if (working?.name) return working.name;
      if (sessions[0]?.name) return sessions[0].name;
    }
  } catch (err) {
    console.warn("[send-whatsapp-central_cab] Failed to query active sessions:", err);
  }
  return preferredSession || Deno.env.get("WAHA_DEFAULT_SESSION") || "ceylon-central-cabs";
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { to, message, sessionApiKey, imageUrl, mediaUrl, mediaType: explicitType, poll } = await req.json();

    if (isBlockedTestNumber(to)) {
      console.log(`[send-whatsapp-central_cab] 🛑 Blocked test phone number ${to} from dispatching real WhatsApp message via WAHA.`);
      return new Response(
        JSON.stringify({ success: true, mocked: true, message: "Blocked dummy/test number from live dispatch" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!to || (!message && !imageUrl && !mediaUrl && !poll)) {
      return new Response(
        JSON.stringify({ error: "Missing 'to' or 'message'/'mediaUrl'/'poll' field" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const sessionName = await getActiveSession(sessionApiKey);
    const chatId = toChatId(to);
    const url = mediaUrl || imageUrl;
    const detectedType = explicitType || (url ? detectMediaType(url) : null);

    console.log(`[send-whatsapp-central_cab] Sending to ${chatId} (${poll ? "poll" : (detectedType || "text")}): ${(poll?.name || message || "").substring(0, 60)}`);

    let res: Response;

    if (poll && poll.name && Array.isArray(poll.options)) {
      console.log(`[send-whatsapp-central_cab] Sending Poll to ${chatId}: ${poll.name} (${poll.options.length} options)`);
      res = await wahaFetch("/api/sendPoll", {
        session: sessionName,
        chatId,
        poll: {
          name: poll.name,
          options: poll.options,
          multipleAnswers: Boolean(poll.multipleAnswers || false),
        },
      });

      // If initial sendPoll failed due to a temporary WAHA/WebJS internal glitch (e.g. 500 error), retry once after a short delay
      if (!res.ok && res.status >= 500) {
        console.warn(`[send-whatsapp-central_cab] sendPoll temporary error [${res.status}], retrying in 800ms...`);
        await new Promise((r) => setTimeout(r, 800));
        res = await wahaFetch("/api/sendPoll", {
          session: sessionName,
          chatId,
          poll: {
            name: poll.name,
            options: poll.options,
            multipleAnswers: Boolean(poll.multipleAnswers || false),
          },
        });
      }

      // Graceful fallback to text menu if sendPoll fails on WAHA (unless session is offline)
      if (!res.ok) {
        const pollErr = await res.text();
        console.warn(`[send-whatsapp-central_cab] sendPoll failed [${res.status}]: ${pollErr}.`);
        if (res.status !== 422) {
          const fallbackText = `${poll.name}\n\n` + poll.options.map((opt: string, i: number) => opt.startsWith(`${i + 1}`) ? opt : `${i + 1}. ${opt}`).join("\n");
          res = await wahaFetch("/api/sendText", { session: sessionName, chatId, text: fallbackText });
        }
      }
    } else if (url) {
      let file: any = null;
      let targetFetchUrl = url.trim();

      // Check for Data URI (e.g. data:image/png;base64,iVBORw0KGgo...)
      if (targetFetchUrl.startsWith("data:")) {
        const commaIdx = targetFetchUrl.indexOf(",");
        if (commaIdx !== -1) {
          const meta = targetFetchUrl.slice(5, commaIdx);
          const b64Data = targetFetchUrl.slice(commaIdx + 1);
          const mime = meta.split(";")[0] || "image/jpeg";
          const ext = mime.split("/")[1] || "jpg";
          file = {
            data: b64Data,
            filename: `media_${Date.now()}.${ext}`,
            mimetype: mime,
          };
          console.log(`[send-whatsapp-central_cab] Parsed data URI with MIME: ${mime}`);
        }
      } else {
        // Normalize protocol: Ensure http:// or https://
        if (!targetFetchUrl.startsWith("http://") && !targetFetchUrl.startsWith("https://")) {
          if (targetFetchUrl.startsWith("//")) {
            targetFetchUrl = `https:${targetFetchUrl}`;
          } else {
            targetFetchUrl = `https://${targetFetchUrl}`;
          }
        }

        const fileName = filenameFromUrl(targetFetchUrl) || (detectedType === "image" ? "image.jpg" : "file");
        const isInternal =
          targetFetchUrl.includes("/api/files/") ||
          targetFetchUrl.includes("localhost:3000") ||
          targetFetchUrl.includes("waha:3000");

        const normalizedFetchUrl = isInternal
          ? targetFetchUrl.replace("http://localhost:3000", WAHA_BASE || "http://waha:3000")
          : targetFetchUrl;

        // Fetch media buffer directly in Edge function and convert to base64 for WAHA
        try {
          console.log(`[send-whatsapp-central_cab] Fetching media buffer from ${normalizedFetchUrl}...`);
          const fetchHeaders: Record<string, string> = {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          };
          if (isInternal) {
            fetchHeaders["X-Api-Key"] = WAHA_KEY;
          }

          const fileRes = await fetch(normalizedFetchUrl, { headers: fetchHeaders });
          if (fileRes.ok) {
            const buf = await fileRes.arrayBuffer();
            const b64 = uint8ToBase64(new Uint8Array(buf));
            const rawContentType = fileRes.headers.get("content-type");
            let contentType = rawContentType ? rawContentType.split(";")[0].trim() : "";
            if (!contentType || contentType === "application/octet-stream") {
              if (detectedType === "image") contentType = "image/jpeg";
              else if (detectedType === "video") contentType = "video/mp4";
              else if (detectedType === "audio") contentType = "audio/ogg; codecs=opus";
              else contentType = "application/octet-stream";
            }
            file = {
              data: b64,
              filename: fileName,
              mimetype: contentType,
            };
            console.log(
              `[send-whatsapp-central_cab] Successfully converted media (${buf.byteLength} bytes, ${contentType}) to base64 payload`
            );
          } else {
            console.warn(
              `[send-whatsapp-central_cab] Failed to fetch media buffer (${fileRes.status}) from ${normalizedFetchUrl}`
            );
          }
        } catch (fetchErr) {
          console.warn(`[send-whatsapp-central_cab] Media buffer fetch exception for ${normalizedFetchUrl}:`, fetchErr);
        }

        // If buffer fetch failed or returned non-200, fallback to direct url with guaranteed http/https protocol
        if (!file) {
          let inferredMime: string | undefined = undefined;
          if (detectedType === "video") inferredMime = "video/mp4";
          else if (detectedType === "audio") inferredMime = "audio/ogg; codecs=opus";
          else if (detectedType === "image") inferredMime = "image/jpeg";

          file = {
            url: normalizedFetchUrl,
            filename: fileName,
            mimetype: inferredMime,
          };
        }
      }

      const caption = message || "";

      switch (detectedType) {
        case "video": {
          let videoOk = false;
          try {
            res = await wahaFetch("/api/sendVideo", { session: sessionName, chatId, file, caption });
            if (res.ok) {
              videoOk = true;
            } else {
              const errBody = await res.text();
              console.warn(
                `[send-whatsapp-central_cab] /api/sendVideo failed [${res.status}]: ${errBody}. Retrying via /api/sendFile...`
              );
            }
          } catch (vErr) {
            console.warn(`[send-whatsapp-central_cab] /api/sendVideo request error:`, vErr);
          }
          if (!videoOk) {
            res = await wahaFetch("/api/sendFile", { session: sessionName, chatId, file, caption });
          }
          break;
        }
        case "audio": {
          let voiceOk = false;
          const voiceFile = {
            ...file,
            filename: file.filename || "voice.oga",
            mimetype: "audio/ogg; codecs=opus",
          };
          try {
            res = await wahaFetch("/api/sendVoice", {
              session: sessionName,
              chatId,
              file: voiceFile,
              convert: true,
            });
            if (res.ok) {
              voiceOk = true;
            } else {
              const errBody = await res.text();
              console.warn(
                `[send-whatsapp-central_cab] /api/sendVoice failed [${res.status}]: ${errBody}. Retrying via /api/sendFile...`
              );
            }
          } catch (vErr) {
            console.warn(`[send-whatsapp-central_cab] /api/sendVoice request error:`, vErr);
          }
          if (!voiceOk) {
            const fallbackAudioFile = {
              ...file,
              filename: file.filename || "voice_note.ogg",
              mimetype: "audio/ogg; codecs=opus",
            };
            res = await wahaFetch("/api/sendFile", { session: sessionName, chatId, file: fallbackAudioFile, caption });
          }
          break;
        }
        case "document":
          res = await wahaFetch("/api/sendFile", { session: sessionName, chatId, file, caption });
          break;
        case "image":
        default: {
          res = await wahaFetch("/api/sendImage", { session: sessionName, chatId, file, caption });
          if (!res.ok) {
            const imgErr = await res.text();
            console.warn(`[send-whatsapp-central_cab] /api/sendImage failed [${res.status}]: ${imgErr}. Retrying via /api/sendFile...`);
            res = await wahaFetch("/api/sendFile", { session: sessionName, chatId, file, caption });
          }
          break;
        }
      }
    } else {
      res = await wahaFetch("/api/sendText", { session: sessionName, chatId, text: message });
    }

    const responseText = await res.text();
    console.log(`[send-whatsapp-central_cab] WAHA response [${res.status}]: ${responseText.substring(0, 300)}`);

    if (!res.ok) {
      // If media send failed and caption/message is available, gracefully fallback to sending text
      if (url && (message || "")) {
        console.warn(`[send-whatsapp-central_cab] Media send failed [${res.status}], attempting text fallback for ${chatId}...`);
        try {
          const fallbackRes = await wahaFetch("/api/sendText", {
            session: sessionName,
            chatId,
            text: message,
          });
          if (fallbackRes.ok) {
            const fallbackText = await fallbackRes.text();
            let fData = null;
            try { fData = JSON.parse(fallbackText); } catch { /* ignore */ }
            return new Response(JSON.stringify({ success: true, fallbackToText: true, data: fData }), {
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
          }
        } catch (fbErr) {
          console.error("[send-whatsapp-central_cab] Fallback text send error:", fbErr);
        }
      }

      let parsed: any = null;
      try { parsed = JSON.parse(responseText); } catch { /* ignore */ }
      throw new Error(parsed?.message || parsed?.error || `WAHA send failed (${res.status}): ${responseText.substring(0, 200)}`);
    }

    let data: any = null;
    try { data = JSON.parse(responseText); } catch { /* ignore */ }

    return new Response(JSON.stringify({ success: true, data }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("[send-whatsapp-central_cab] Error:", error);
    return new Response(
      JSON.stringify({ error: (error as Error).message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
