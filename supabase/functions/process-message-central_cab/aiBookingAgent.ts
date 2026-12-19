// ============================================================================
// Ceylon Central Cabs & Delivery - AI Support, Booking & Cancellation Agent
// Strictly Sinhala conversational agent with deterministic DB actions
// (No fare/distance calculation; orders saved as pending for dashboard dispatch)
// ============================================================================

const ALLOWED_TRANSPORT_VEHICLES = [
  "Motorbike",
  "Three-wheeler",
  "Car",
  "Van",
  "Lorry",
  "Bus",
] as const;

const ALLOWED_DELIVERY_VEHICLES = [
  "Motorbike",
  "Three-wheeler",
] as const;

const FAQ_CATEGORY_LABELS: Record<string, string> = {
  hire: "Hire (Cabs)",
  rent_a_car: "Rent a Car",
  driver_hire: "Driver Hire",
  ask_a_question: "General / Ask a Question",
};

interface Coords {
  lat: number;
  lng: number;
}

interface ConversationMessage {
  message: string;
  direction: string;
  created_at: string;
}

interface ActiveOrderSummary {
  order_code: string;
  service_type: string;
  vehicle_type: string;
  pickup_address: string;
  dropoff_address: string;
  status: string;
}

interface ProductRecord {
  id: string;
  name: string;
  description: string | null;
  price: number | null;
  delivery_price: number | null;
  product_type: string | null;
  variations: unknown;
  images: string[] | null;
  video_url: string | null;
}

interface BookingPayload {
  service_type?: string;
  customer_name?: string;
  customer_phone?: string;
  vehicle_type?: string;
  pickup_address?: string;
  pickup_coords?: unknown;
  dropoff_address?: string;
  dropoff_coords?: unknown;
  trip_type?: string;
  delivery_items?: string | null;
}

/**
 * Generate a random 4-digit Order Code using Web Crypto (e.g. #ORD4821)
 */
function generateOrderCode(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  const num = 1000 + (arr[0] % 9000);
  return `#ORD${num}`;
}

/**
 * Validate and normalize coordinates object
 */
function sanitizeCoords(raw: unknown): Coords | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const lat = Number(obj.lat);
  const lng = Number(obj.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

/**
 * Extract GPS coordinates from WAHA raw payload or Google Maps URL in message text
 */
function extractGpsCoords(messageText: string, rawPayload: any): Coords | null {
  const candidates = [
    { lat: rawPayload?.location?.latitude, lng: rawPayload?.location?.longitude },
    { lat: rawPayload?.payload?.location?.latitude, lng: rawPayload?.payload?.location?.longitude },
    { lat: rawPayload?.payload?._data?.lat, lng: rawPayload?.payload?._data?.lng },
    { lat: rawPayload?._data?.lat, lng: rawPayload?._data?.lng },
  ];

  for (const c of candidates) {
    const parsed = sanitizeCoords(c);
    if (parsed) return parsed;
  }

  if (messageText) {
    const match = messageText.match(/(-?\d{1,2}\.\d+)[,\s]+(-?\d{1,3}\.\d+)/);
    if (match) {
      const parsed = sanitizeCoords({ lat: match[1], lng: match[2] });
      if (parsed) return parsed;
    }
  }

  return null;
}

/**
 * Format active products from the Products tab into a vehicle catalog for the AI prompt
 */
export function formatVehicleCatalog(products: ProductRecord[]): string {
  return products
    .map((p) => {
      let line = `- ${p.name}`;
      if (p.price != null && Number(p.price) > 0) {
        line += ` | Listed rate: LKR ${Number(p.price)}`;
      }
      if (p.delivery_price != null && Number(p.delivery_price) > 0) {
        line += ` | Delivery fee: LKR ${Number(p.delivery_price)}`;
      }
      if (p.description && p.description.trim()) {
        line += ` | Details: ${p.description.trim()}`;
      }
      if (Array.isArray(p.variations) && p.variations.length > 0) {
        const varLines = p.variations
          .map((v: any) => {
            if (!v || typeof v !== "object") return "";
            const opts = Array.isArray(v.options)
              ? v.options
                  .map((o: any) => {
                    if (typeof o !== "object" || !o) return String(o || "");
                    const optPrice = Number(o.price);
                    let optStr =
                      Number.isFinite(optPrice) && optPrice > 0
                        ? `${o.label}: LKR ${optPrice}`
                        : `${o.label}`;
                    if (Array.isArray(o.subVariants) && o.subVariants.length > 0) {
                      const subLines = o.subVariants
                        .map((sv: any) => {
                          if (!sv || typeof sv !== "object") return "";
                          const reqTag = sv.required ? " (REQUIRED)" : " (optional)";
                          const subOpts = Array.isArray(sv.options)
                            ? sv.options
                                .map((so: any) => {
                                  if (typeof so !== "object" || !so) return String(so || "");
                                  const soPrice = Number(so.price);
                                  return Number.isFinite(soPrice) && soPrice > 0
                                    ? `${so.label}: +LKR ${soPrice}`
                                    : `${so.label}`;
                                })
                                .filter(Boolean)
                                .join(", ")
                            : "";
                          return `[${sv.name}${reqTag}: ${subOpts}]`;
                        })
                        .filter(Boolean)
                        .join(" ");
                      if (subLines) optStr += ` ${subLines}`;
                    }
                    return optStr;
                  })
                  .filter(Boolean)
                  .join(", ")
              : "";
            return opts ? `${v.name}: ${opts}` : "";
          })
          .filter(Boolean)
          .join("; ");
        if (varLines) {
          line += ` | Options: ${varLines}`;
        }
      }
      if (Array.isArray(p.images) && p.images.length > 0) {
        const validImgs = p.images.filter((u) => typeof u === "string" && u.trim());
        if (validImgs.length > 0) {
          line += ` | Images: ${validImgs.join(", ")}`;
        }
      }
      if (p.video_url && p.video_url.trim()) {
        line += ` | Video: ${p.video_url.trim()}`;
      }
      return line;
    })
    .join("\n");
}

function getVariationLabels(product: ProductRecord): string[] {
  const labels: string[] = [];
  if (!Array.isArray(product.variations)) return labels;
  for (const v of product.variations as any[]) {
    if (!v || !Array.isArray(v.options)) continue;
    for (const o of v.options) {
      const lbl = typeof o === "object" && o ? String(o.label || "").trim() : String(o || "").trim();
      if (lbl) labels.push(lbl);
    }
  }
  return labels;
}

/**
 * Normalize vehicle type against active Products tab catalog (or fallback allow-list if empty)
 */
export function normalizeVehicleType(
  raw: string,
  serviceType: "transport" | "delivery",
  products: ProductRecord[] = []
): string | null {
  const trimmed = (raw || "").trim();
  const lower = trimmed.toLowerCase();
  if (!lower) return null;

  const activeProducts = products.filter((p) => p && typeof p.name === "string" && p.name.trim());
  if (activeProducts.length > 0) {
    // 1. Exact case-insensitive match on product name
    for (const p of activeProducts) {
      const pName = p.name.trim();
      if (lower === pName.toLowerCase()) {
        return clampString(pName, 120);
      }
    }

    // 2. Match product name contained in raw (longest name first to avoid partial collisions)
    const sortedByLength = [...activeProducts].sort(
      (a, b) => b.name.trim().length - a.name.trim().length
    );
    for (const p of sortedByLength) {
      const pName = p.name.trim();
      if (lower.includes(pName.toLowerCase())) {
        const matchedVar = getVariationLabels(p).find((lbl) => lower.includes(lbl.toLowerCase()));
        return clampString(matchedVar ? `${pName} (${matchedVar})` : pName, 120);
      }
    }

    // 3. Match by variation option label directly
    for (const p of sortedByLength) {
      const pName = p.name.trim();
      const matchedVar = getVariationLabels(p).find((lbl) => lower.includes(lbl.toLowerCase()));
      if (matchedVar) {
        return clampString(`${pName} (${matchedVar})`, 120);
      }
    }

    // 4. Common vehicle synonym fallback matched against active products
    const synonymGroups: string[][] = [
      ["bike", "moto", "motorbike", "motorcycle"],
      ["three", "tuk", "3-wheel", "3 wheel", "wheel", "auto"],
      ["car", "sedan", "hatchback", "alto", "wagon", "prius"],
      ["van", "kdh", "hiace"],
      ["lorry", "truck"],
      ["bus", "coach"],
    ];
    for (const group of synonymGroups) {
      if (group.some((kw) => lower.includes(kw))) {
        const matchedProduct = sortedByLength.find((p) => {
          const pLower = p.name.toLowerCase();
          return group.some((kw) => pLower.includes(kw));
        });
        if (matchedProduct) {
          return clampString(matchedProduct.name.trim(), 120);
        }
      }
    }

    return null;
  }

  // Fallback when no active products are configured in the Products tab
  let canonical: string | null = null;
  if (lower.includes("bike") || lower.includes("moto")) canonical = "Motorbike";
  else if (lower.includes("three") || lower.includes("tuk") || lower.includes("wheel") || lower.includes("3")) canonical = "Three-wheeler";
  else if (lower.includes("car")) canonical = "Car";
  else if (lower.includes("van")) canonical = "Van";
  else if (lower.includes("lorry") || lower.includes("truck")) canonical = "Lorry";
  else if (lower.includes("bus")) canonical = "Bus";

  if (!canonical) return null;
  if (serviceType === "delivery") {
    return (ALLOWED_DELIVERY_VEHICLES as readonly string[]).includes(canonical) ? canonical : null;
  }
  return (ALLOWED_TRANSPORT_VEHICLES as readonly string[]).includes(canonical) ? canonical : null;
}

function clampString(val: unknown, maxLen: number): string {
  if (typeof val !== "string") return "";
  return val.trim().slice(0, maxLen);
}

/**
 * Find the customer's latest active order (handles 94/0/LID phone formats safely)
 */
async function findLatestActiveOrder(
  supabase: any,
  userId: string,
  phoneNumber: string
): Promise<ActiveOrderSummary | null> {
  const cleanPhone = String(phoneNumber || "").replace(/\D/g, "");
  let altPhone = cleanPhone;
  if (cleanPhone.startsWith("94") && cleanPhone.length === 11) {
    altPhone = "0" + cleanPhone.slice(2);
  } else if (cleanPhone.startsWith("0") && cleanPhone.length === 10) {
    altPhone = "94" + cleanPhone.slice(1);
  }

  // Allow-list characters before building PostgREST filter to prevent filter injection
  const safeRawPhone = String(phoneNumber || "").replace(/[^0-9a-zA-Z@._-]/g, "");
  const orConditions: string[] = [];
  if (safeRawPhone) {
    orConditions.push(`whatsapp_phone.eq.${safeRawPhone}`);
  }
  if (cleanPhone) {
    orConditions.push(
      `whatsapp_phone.eq.${cleanPhone}`,
      `customer_phone.eq.${cleanPhone}`,
      `customer_phone.eq.${altPhone}`
    );
  }

  if (orConditions.length > 0) {
    const { data: activeOrders, error } = await supabase
      .schema("central_cab")
      .from("orders")
      .select("order_code, service_type, vehicle_type, pickup_address, dropoff_address, status")
      .eq("user_id", userId)
      .or(orConditions.join(","))
      .in("status", ["pending", "confirmed", "assigned", "driver_assigned"])
      .order("created_at", { ascending: false })
      .limit(1);

    if (error) {
      console.error("[aiBookingAgent] Active order lookup error:", error);
    }
    if (activeOrders && activeOrders.length > 0) {
      return activeOrders[0];
    }
  }

  // Fallback: ilike on whatsapp_phone for LID or formatted numbers
  if (cleanPhone.length >= 8) {
    const { data: fallbackOrders } = await supabase
      .schema("central_cab")
      .from("orders")
      .select("order_code, service_type, vehicle_type, pickup_address, dropoff_address, status")
      .eq("user_id", userId)
      .ilike("whatsapp_phone", `%${cleanPhone}%`)
      .in("status", ["pending", "confirmed", "assigned", "driver_assigned"])
      .order("created_at", { ascending: false })
      .limit(1);

    if (fallbackOrders && fallbackOrders.length > 0) {
      return fallbackOrders[0];
    }
  }

  return null;
}

/**
 * Call configured AI transport (AI_GENERATE_URL + BOT_API_KEY or LOVABLE_API_KEY)
 */
async function callAiModel(messages: Array<{ role: string; content: string }>): Promise<string> {
  const aiGenerateUrl = Deno.env.get("AI_GENERATE_URL");
  const botApiKey = Deno.env.get("BOT_API_KEY");
  const lovableApiKey = Deno.env.get("LOVABLE_API_KEY");
  const MODEL = "google/gemini-3-flash-preview";
  const MAX_TOKENS = 700;

  let aiResponse: Response;
  if (aiGenerateUrl && botApiKey) {
    aiResponse = await fetch(aiGenerateUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-bot-key": botApiKey },
      body: JSON.stringify({
        messages,
        model: MODEL,
        maxTokens: MAX_TOKENS,
      }),
    });
  } else if (lovableApiKey) {
    aiResponse = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${lovableApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        messages,
        max_tokens: MAX_TOKENS,
      }),
    });
  } else {
    throw new Error("Neither LOVABLE_API_KEY nor AI_GENERATE_URL/BOT_API_KEY configured");
  }

  if (!aiResponse.ok) {
    const errText = await aiResponse.text().catch(() => "");
    console.error("[aiBookingAgent] AI request failed:", aiResponse.status, errText);
    throw new Error(`AI request failed with status ${aiResponse.status}`);
  }

  const aiData = await aiResponse.json();
  return (
    aiData.text ||
    aiData.choices?.[0]?.message?.content ||
    "සමාවෙන්න, දැන් ඔබගේ පණිවිඩය සැකසීමට නොහැකි විය. කරුණාකර නැවත උත්සාහ කරන්න."
  );
}

/**
 * Main AI Customer Chat Handler (Support + Transport/Delivery Booking + Cancellation)
 */
export async function handleCustomerAiChat(
  supabase: any,
  userId: string,
  phoneNumber: string,
  messageText: string,
  messageType: string,
  rawPayload: any,
  conversationHistory: ConversationMessage[],
  configuredWelcomeText = ""
): Promise<{ replyText: string; imageUrls: string[]; videoUrl: string | null }> {
  // 1. Fetch active FAQs, active vehicles (Products tab), and customer's latest active order in parallel
  const [faqsRes, productsRes, activeOrder] = await Promise.all([
    supabase
      .schema("central_cab")
      .from("faqs")
      .select("question, answer, category")
      .eq("is_active", true)
      .eq("user_id", userId),
    supabase
      .schema("central_cab")
      .from("products")
      .select("id, name, description, price, delivery_price, product_type, variations, images, video_url")
      .eq("is_active", true)
      .eq("user_id", userId)
      .order("created_at", { ascending: true }),
    findLatestActiveOrder(supabase, userId, phoneNumber),
  ]);

  if (productsRes.error) {
    console.error("[aiBookingAgent] Error fetching products/vehicles:", productsRes.error);
  }

  const faqs = faqsRes.data || [];
  const products: ProductRecord[] = productsRes.data || [];
  const availableVehicleNames = products
    .map((p) => (p.name || "").trim())
    .filter(Boolean);
  const vehicleCatalog = formatVehicleCatalog(products);

  // Strict allow-lists of media URLs from this user's active products to prevent arbitrary URL injection
  const allowedImageUrls = new Set<string>();
  const allowedVideoUrls = new Set<string>();
  for (const p of products) {
    if (Array.isArray(p.images)) {
      for (const img of p.images) {
        if (typeof img === "string" && img.trim()) allowedImageUrls.add(img.trim());
      }
    }
    if (typeof p.video_url === "string" && p.video_url.trim()) {
      allowedVideoUrls.add(p.video_url.trim());
    }
  }

  const transportVehicleListText =
    availableVehicleNames.length > 0
      ? availableVehicleNames.join(", ")
      : ALLOWED_TRANSPORT_VEHICLES.join(", ");
  const deliveryVehicleListText =
    availableVehicleNames.length > 0
      ? availableVehicleNames.join(", ")
      : ALLOWED_DELIVERY_VEHICLES.join(", ");
  const faqContext = faqs
    .map((f: any) => {
      const catLabel = FAQ_CATEGORY_LABELS[f.category || "ask_a_question"] || f.category || "General";
      return `[Category: ${catLabel}] Q: ${f.question}\nA: ${f.answer}`;
    })
    .join("\n\n");

  const activeOrderContext = activeOrder
    ? `Customer currently has an ACTIVE order:
- Order ID: ${activeOrder.order_code}
- Service: ${activeOrder.service_type}
- Vehicle: ${activeOrder.vehicle_type}
- Pickup: ${activeOrder.pickup_address}
- Drop-off: ${activeOrder.dropoff_address}
- Status: ${activeOrder.status}`
    : "Customer currently has NO active orders.";

  const welcomeMessageText =
    configuredWelcomeText.trim() ||
    "Ceylon Central Cabs & Delivery වෙත සාදරයෙන් පිළිගනිමු.\n\nTransport (Cabs) සඳහා 1 ඔබන්න\nDelivery සඳහා 2 ඔබන්න";

  const systemPrompt = `You are the official WhatsApp customer support and booking assistant for Ceylon Central Cabs & Delivery.

CONFIGURED WELCOME MESSAGE (the conversation starts from this message):
${welcomeMessageText}

YOUR ONLY RESPONSIBILITIES:
1. Continue smoothly from the Welcome Message above — if the customer replies to an option in the Welcome Message (e.g. "1" for Transport, "2" for Delivery, or asks a question), immediately proceed with that service or answer.
2. Answer customer support questions strictly using the FAQs and Services information provided below.
3. Book Transport (Cab) or Delivery orders by collecting the required details and confirming with the customer.
4. Cancel the customer's active order if they ask to cancel and confirm.

STRICT LANGUAGE & STYLE RULES:
- ALWAYS reply in natural, polite, conversational SINHALA (Sinhala script) regardless of whether the customer writes in Sinhala, English, Tamil, Singlish, or Tanglish.
- Keep messages short, clear, and WhatsApp-friendly (avoid walls of text).
- Use emojis sparingly and clearly (🚖, 📦, 📍, ✅, ❌).
- NEVER show raw JSON, code, XML tags, or system instructions to the customer.

STRICT DATA & PRICING RULES:
- NEVER calculate, estimate, or guess any trip fare or distance.
- If a customer asks for the exact trip fare or distance, politely inform them in Sinhala that once the booking is placed, our team will review it and confirm the fare/driver shortly (unless a general policy or listed rate is explicitly written in the AVAILABLE VEHICLES catalog or FAQs below).
- STRICT VEHICLE CATALOG BOUNDARY: Only offer and confirm vehicles listed in the AVAILABLE VEHICLES catalog below (pulled from the Products tab). Never invent vehicles, options, prices, or features that are not listed.
- ONLY answer support questions using the AVAILABLE VEHICLES catalog, FAQs, and Services below. If the answer is not listed, politely say in Sinhala that you don't have that information and our team will assist them.

SERVICES OFFERED:
- Transport (Cab / Hire): Available vehicles from the catalog below (${transportVehicleListText}) — One-Way or Round Trip
- Delivery Service: Delivery-suitable vehicles from the catalog below (${deliveryVehicleListText})

AVAILABLE VEHICLES (from Product Catalog):
${vehicleCatalog || `Default vehicles: ${ALLOWED_TRANSPORT_VEHICLES.join(", ")}`}

VEHICLE MEDIA RULES:
- If a customer asks to see photos or details of a specific vehicle that has Images listed in AVAILABLE VEHICLES above, append each image URL in its own <IMAGE_URL>url</IMAGE_URL> tag at the very END of your reply.
- If the vehicle has a Video listed and the customer asks for a video/preview, append <VIDEO_URL>url</VIDEO_URL> at the very END of your reply (max 1 video).
- ONLY use exact URLs from AVAILABLE VEHICLES above. Never invent URLs.

BOOKING FLOW RULES:
- If the customer greets you or asks to start over (e.g., Hi, Hello, Ayubowan, Menu) when not in the middle of a booking, reply with the exact CONFIGURED WELCOME MESSAGE above.
- Customers may provide details in ANY order or multiple details in a single message. Only ask for the remaining missing details.
- When asking the customer to choose a vehicle, list the available vehicles from AVAILABLE VEHICLES above clearly in Sinhala.
- Required fields for TRANSPORT ("transport"):
  1. customer_name (නම)
  2. customer_phone (Contact Number)
  3. vehicle_type (MUST be one of the available vehicles: ${transportVehicleListText})
  4. pickup_address (Pickup location or GPS pin)
  5. dropoff_address (Drop-off location or GPS pin)
  6. trip_type ("one_way" or "round_trip")
- Required fields for DELIVERY ("delivery"):
  1. customer_name (නම)
  2. customer_phone (Contact Number)
  3. vehicle_type (MUST be one of the available vehicles: ${deliveryVehicleListText})
  4. pickup_address (Pickup location or GPS pin)
  5. dropoff_address (Drop-off location or GPS pin)
  6. delivery_items (භාණ්ඩ විස්තරය)
- Once ALL required fields are collected, show a clean summary (DO NOT include any fare or distance) and ask the customer to confirm (Yes/No).
- ONLY AFTER the customer clearly confirms the summary, reply with a friendly confirmation message in Sinhala (saying our team will review and assign a driver shortly) AND append the invisible tag at the very END of your reply:
<BOOKING_JSON>{"service_type":"transport or delivery","customer_name":"...","customer_phone":"...","vehicle_type":"...","pickup_address":"...","pickup_coords":{"lat":0,"lng":0} or null,"dropoff_address":"...","dropoff_coords":{"lat":0,"lng":0} or null,"trip_type":"one_way or round_trip","delivery_items":"... or null"}</BOOKING_JSON>
- Only include pickup_coords / dropoff_coords if GPS coordinates were provided in the conversation; otherwise set them to null.
- NEVER output <BOOKING_JSON> before the customer confirms!

CANCELLATION FLOW RULES:
- Current Active Order Status:
${activeOrderContext}
- If the customer asks to cancel their booking:
  - If they have NO active order, politely tell them in Sinhala that they don't have any active order to cancel.
  - If they DO have an active order, ask them to confirm cancelling Order ID ${activeOrder?.order_code || ""} (Yes/No).
  - ONLY AFTER they confirm, reply confirming cancellation in Sinhala AND append at the very END of your reply:
<CANCEL_ORDER_JSON>{"order_code":"${activeOrder?.order_code || ""}"}</CANCEL_ORDER_JSON>

FREQUENTLY ASKED QUESTIONS:
${faqContext || "No FAQs configured."}`;

  const messages: Array<{ role: string; content: string }> = [
    { role: "system", content: systemPrompt },
  ];

  // Append recent conversation history
  for (const msg of conversationHistory) {
    if (!msg.message) continue;
    messages.push({
      role: msg.direction === "inbound" ? "user" : "assistant",
      content: msg.message,
    });
  }

  // Format current incoming message (including GPS location pin if present)
  const gpsCoords = extractGpsCoords(messageText, rawPayload);
  const trimmedText = (messageText || "").trim();
  let userTurnContent = trimmedText;

  if (gpsCoords) {
    const gpsNote = `[Customer shared GPS location: lat=${gpsCoords.lat}, lng=${gpsCoords.lng} | Map: https://www.google.com/maps?q=${gpsCoords.lat},${gpsCoords.lng}]`;
    userTurnContent = trimmedText ? `${trimmedText}\n${gpsNote}` : gpsNote;
  } else if (!trimmedText) {
    userTurnContent = `[Customer sent a ${messageType || "media"} message without text. Politely ask in Sinhala how you can help them.]`;
  }

  messages.push({ role: "user", content: userTurnContent });

  // 2. Call AI model
  const rawAiReply = await callAiModel(messages);

  // 3. Extract allow-listed vehicle media tags & strip invisible action tags from customer-facing reply
  const rawImageUrls = Array.from(rawAiReply.matchAll(/<IMAGE_URL>([\s\S]*?)<\/IMAGE_URL>/g))
    .map((m) => m[1].trim())
    .filter((u) => allowedImageUrls.has(u));
  const imageUrls = Array.from(new Set(rawImageUrls)).slice(0, 4);

  const videoMatch = rawAiReply.match(/<VIDEO_URL>([\s\S]*?)<\/VIDEO_URL>/);
  const rawVideoUrl = videoMatch ? videoMatch[1].trim() : null;
  const videoUrl = rawVideoUrl && allowedVideoUrls.has(rawVideoUrl) ? rawVideoUrl : null;

  let visibleReply = rawAiReply
    .replace(/<BOOKING_JSON>[\s\S]*?<\/BOOKING_JSON>/g, "")
    .replace(/<CANCEL_ORDER_JSON>[\s\S]*?<\/CANCEL_ORDER_JSON>/g, "")
    .replace(/<IMAGE_URL>[\s\S]*?<\/IMAGE_URL>/g, "")
    .replace(/<VIDEO_URL>[\s\S]*?<\/VIDEO_URL>/g, "")
    .replace(/<(?:BOOKING_JSON|CANCEL_ORDER_JSON|IMAGE_URL|VIDEO_URL)>[\s\S]*/g, "")
    .trim();

  // 4. Execute <BOOKING_JSON> if present
  const bookingMatch = rawAiReply.match(/<BOOKING_JSON>([\s\S]*?)<\/BOOKING_JSON>/);
  if (bookingMatch) {
    try {
      const parsed: BookingPayload = JSON.parse(bookingMatch[1].trim());
      const serviceType = parsed.service_type === "delivery" ? "delivery" : "transport";
      const customerName = clampString(parsed.customer_name, 120);
      const customerPhone = clampString(parsed.customer_phone, 30);
      const vehicleType = normalizeVehicleType(String(parsed.vehicle_type || ""), serviceType, products);
      const pickupAddress = clampString(parsed.pickup_address, 500);
      const dropoffAddress = clampString(parsed.dropoff_address, 500);
      const pickupCoords = sanitizeCoords(parsed.pickup_coords);
      const dropoffCoords = sanitizeCoords(parsed.dropoff_coords);
      const tripType = serviceType === "transport"
        ? (parsed.trip_type === "round_trip" ? "round_trip" : "one_way")
        : "one_way";
      const deliveryItems = serviceType === "delivery"
        ? clampString(parsed.delivery_items, 500) || null
        : null;

      if (customerName && customerPhone && vehicleType && pickupAddress && dropoffAddress) {
        const orderCode = generateOrderCode();
        const { error: insertError } = await supabase
          .schema("central_cab")
          .from("orders")
          .insert({
            order_code: orderCode,
            user_id: userId,
            service_type: serviceType,
            customer_name: customerName,
            customer_phone: customerPhone,
            whatsapp_phone: phoneNumber,
            vehicle_type: vehicleType,
            pickup_address: pickupAddress,
            pickup_coords: pickupCoords,
            dropoff_address: dropoffAddress,
            dropoff_coords: dropoffCoords,
            trip_type: tripType,
            delivery_items: deliveryItems,
            distance_km: 0,
            base_price: 0,
            per_km_rate: 0,
            coverage_km: 0,
            discount_percentage: 0,
            total_fare: 0,
            total_amount: 0,
            order_items: [],
            status: "pending",
          });

        if (insertError) {
          console.error("[aiBookingAgent] Failed to insert order:", insertError);
          visibleReply = "සමාවෙන්න, ඔබගේ Booking එක සුරැකීමේදී තාක්ෂණික දෝෂයක් ඇති විය. කරුණාකර නැවත උත්සාහ කරන්න.";
        } else {
          console.log(`[aiBookingAgent] Saved pending order ${orderCode} for user ${userId}`);
          if (!visibleReply.includes(orderCode)) {
            visibleReply = `${visibleReply}\n\n🆔 *Order ID:* ${orderCode}`;
          }
        }
      } else {
        console.warn("[aiBookingAgent] Incomplete BOOKING_JSON fields; skipping DB insert", {
          serviceType,
          hasName: !!customerName,
          hasPhone: !!customerPhone,
          vehicleType,
          hasPickup: !!pickupAddress,
          hasDropoff: !!dropoffAddress,
        });
      }
    } catch (err) {
      console.error("[aiBookingAgent] Failed to parse BOOKING_JSON:", err);
    }
  }

  // 5. Execute <CANCEL_ORDER_JSON> if present (strictly verified against activeOrder)
  const cancelMatch = rawAiReply.match(/<CANCEL_ORDER_JSON>([\s\S]*?)<\/CANCEL_ORDER_JSON>/);
  if (cancelMatch && activeOrder) {
    try {
      const parsedCancel = JSON.parse(cancelMatch[1].trim());
      const requestedCode = clampString(parsedCancel?.order_code, 32);

      // Only allow cancelling the verified active order owned by this customer
      if (requestedCode && requestedCode === activeOrder.order_code) {
        const { error: cancelError } = await supabase
          .schema("central_cab")
          .from("orders")
          .update({ status: "cancelled" })
          .eq("user_id", userId)
          .eq("order_code", activeOrder.order_code);

        if (cancelError) {
          console.error("[aiBookingAgent] Failed to cancel order:", cancelError);
          visibleReply = "සමාවෙන්න, Order එක Cancel කිරීමේදී දෝෂයක් ඇති විය. කරුණාකර නැවත උත්සාහ කරන්න.";
        } else {
          console.log(`[aiBookingAgent] Cancelled order ${activeOrder.order_code} for user ${userId}`);
        }
      } else {
        console.warn("[aiBookingAgent] Cancel code mismatch; ignoring cancel request", {
          requestedCode,
          expectedCode: activeOrder.order_code,
        });
      }
    } catch (err) {
      console.error("[aiBookingAgent] Failed to parse CANCEL_ORDER_JSON:", err);
    }
  }

  if (!visibleReply) {
    visibleReply = "ආයුබෝවන්! Ceylon Central Cabs & Delivery වෙත සාදරයෙන් පිළිගනිමු. ඔබට කෙසේ උදව් කළ හැකිද?";
  }

  return { replyText: visibleReply, imageUrls, videoUrl };
}
