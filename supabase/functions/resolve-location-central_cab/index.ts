import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

interface ResolvedLocation {
  lat: number;
  lng: number;
  canonical_name?: string;
  district?: string;
  province?: string;
  source: string;
  raw_input?: string;
}

// Bounding box for Sri Lanka (including territorial waters and coastal points)
function isSriLankaCoords(lat: number, lng: number): boolean {
  return lat >= 5.8 && lat <= 9.9 && lng >= 79.5 && lng <= 82.2;
}

function isValidLatLng(lat: number, lng: number): boolean {
  return !isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

// Expand shortened URLs by following HTTP redirects
async function expandShortUrl(shortUrl: string): Promise<{ finalUrl: string; redirectChain: string[] }> {
  let currentUrl = shortUrl;
  const redirectChain: string[] = [currentUrl];

  for (let hop = 0; hop < 6; hop++) {
    try {
      const res = await fetch(currentUrl, {
        method: "GET",
        redirect: "manual",
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        },
        signal: AbortSignal.timeout(5000),
      });

      const location = res.headers.get("location");
      if (location) {
        currentUrl = new URL(location, currentUrl).toString();
        redirectChain.push(currentUrl);
      } else {
        break;
      }
    } catch {
      break;
    }
  }

  return { finalUrl: currentUrl, redirectChain };
}

// Extract GPS coordinates and potential place names from URL strings
function parseCoordinatesFromUrlOrText(str: string): { coords: { lat: number; lng: number } | null; placeName?: string } {
  if (!str) return { coords: null };
  const trimmed = str.trim();

  // 1. Raw coordinate string: e.g. "7.7328, 81.6783" or "7.7328 81.6783"
  const rawMatch = trimmed.match(/([+-]?\d{1,2}\.\d+)[,\s]+([+-]?\d{1,3}\.\d+)/);
  if (rawMatch && !trimmed.includes("http://") && !trimmed.includes("https://")) {
    const lat = parseFloat(rawMatch[1]);
    const lng = parseFloat(rawMatch[2]);
    if (isValidLatLng(lat, lng) && isSriLankaCoords(lat, lng)) {
      return { coords: { lat, lng } };
    }
  }

  // 2. Data parameters: !3d<lat>!4d<lng>
  const d3 = trimmed.match(/!3d([+-]?\d+\.?\d*)!4d([+-]?\d+\.?\d*)/i);
  if (d3) {
    const lat = parseFloat(d3[1]);
    const lng = parseFloat(d3[2]);
    if (isValidLatLng(lat, lng) && isSriLankaCoords(lat, lng)) {
      return { coords: { lat, lng } };
    }
  }

  // 3. Path @<lat>,<lng>
  const atMatch = trimmed.match(/@([+-]?\d+\.?\d*)[,%2C\s]+([+-]?\d+\.?\d*)/i);
  if (atMatch) {
    const lat = parseFloat(atMatch[1]);
    const lng = parseFloat(atMatch[2]);
    if (isValidLatLng(lat, lng) && isSriLankaCoords(lat, lng)) {
      return { coords: { lat, lng } };
    }
  }

  // 4. Query params: q, query, ll, loc, daddr, saddr, coordinate (Apple Maps)
  const qMatch = trimmed.match(/[?&](?:q|query|ll|loc|daddr|saddr|coordinate)=([+-]?\d+\.?\d*)[,%2C\s]+([+-]?\d+\.?\d*)/i);
  if (qMatch) {
    const lat = parseFloat(qMatch[1]);
    const lng = parseFloat(qMatch[2]);
    if (isValidLatLng(lat, lng) && isSriLankaCoords(lat, lng)) {
      return { coords: { lat, lng } };
    }
  }

  // 4b. Apple Maps ?address= or ?q= place text (non-coordinate)
  try {
    if (trimmed.includes("http://") || trimmed.includes("https://")) {
      const parsedUrl = new URL(trimmed);
      const addrParam = parsedUrl.searchParams.get("address") || parsedUrl.searchParams.get("name");
      if (addrParam && addrParam.trim().length >= 2) {
        return { coords: null, placeName: addrParam.trim() };
      }
    }
  } catch {
    // ignore URL parse error
  }

  // 5. Place name in URL: /maps/place/<name>
  const placeMatch = trimmed.match(/\/maps\/place\/([^/@?]+)/i);
  if (placeMatch) {
    const placeName = decodeURIComponent(placeMatch[1].replace(/\+/g, " "));
    return { coords: null, placeName };
  }

  return { coords: null };
}

// Ask Gemini AI to normalize a Sri Lankan place name, district and coordinates
async function resolveViaGemini(inputQuery: string): Promise<ResolvedLocation | null> {
  const openRouterApiKey = Deno.env.get("OPENROUTER_API_KEY_CENTRAL_CAB") || Deno.env.get("OPENROUTER_API_KEY") || "";
  const openRouterModel = Deno.env.get("OPENROUTER_MODEL_CENTRAL_CAB") || "google/gemini-3.1-flash-lite";
  const aiGenerateUrl =
    Deno.env.get("AI_GENERATE_URL") || "https://ykzefldgpynswokdijur.supabase.co/functions/v1/ai-generate";
  const botApiKey = Deno.env.get("BOT_API_KEY") || "";

  const prompt = `You are a Sri Lanka Geography & Location Normalizer.
Given an input query representing a place, town, village, or landmark in Sri Lanka (which may be misspelled, colloquial, or in Tamil/Sinhala Romanized transliteration):
1. Identify the canonical English name of the place in Sri Lanka.
2. Identify the correct administrative District (one of the 25 districts of Sri Lanka: Colombo, Gampaha, Kalutara, Kandy, Matale, Nuwara Eliya, Galle, Matara, Hambantota, Jaffna, Kilinochchi, Mannar, Vavuniya, Mullaitivu, Batticaloa, Ampara, Trincomalee, Kurunegala, Puttalam, Anuradhapura, Polonnaruwa, Badulla, Monaragala, Ratnapura, Kegalle).
3. Identify the Province in Sri Lanka.
4. Provide the approximate latitude and longitude coordinates in decimal degrees for that location in Sri Lanka. (Coordinates MUST be inside Sri Lanka: latitude between 5.8 and 9.9, longitude between 79.5 and 82.2).

Input location query: "${inputQuery}"

Return STRICTLY a raw JSON object with NO markdown formatting, NO backticks, and NO extra text:
{
  "canonical_name": "string",
  "district": "string",
  "province": "string",
  "lat": number,
  "lng": number
}`;

  try {
    let rawText = "";
    if (openRouterApiKey) {
      try {
        const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${openRouterApiKey}`,
            "HTTP-Referer": "https://centralcabs.buildstart.io",
            "X-Title": "Central Cabs Location Resolver",
          },
          body: JSON.stringify({
            model: openRouterModel,
            messages: [{ role: "user", content: prompt }],
            max_tokens: 1000,
          }),
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) {
          const data = await res.json();
          rawText = data?.choices?.[0]?.message?.content || "";
        } else {
          console.warn("[resolveViaGemini] OpenRouter HTTP error:", res.status, await res.text());
        }
      } catch (orErr) {
        console.warn("[resolveViaGemini] OpenRouter notice:", orErr);
      }
    }

    if (!rawText && botApiKey) {
      const res = await fetch(aiGenerateUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${botApiKey}`,
        },
        body: JSON.stringify({
          model: "google/gemini-2.5-flash",
          messages: [
            {
              role: "user",
              content: prompt,
            },
          ],
          maxTokens: 1000,
        }),
      });

      if (!res.ok) {
        console.warn("[resolveViaGemini] HTTP error:", res.status, await res.text());
        return null;
      }

      const data = await res.json();
      rawText = data?.text || data?.choices?.[0]?.message?.content || "";
    }
    if (!rawText) return null;

    // Extract JSON object
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;

    const parsed = JSON.parse(jsonMatch[0]);
    if (parsed && typeof parsed.lat === "number" && typeof parsed.lng === "number") {
      const lat = parseFloat(parsed.lat);
      const lng = parseFloat(parsed.lng);
      if (isValidLatLng(lat, lng) && isSriLankaCoords(lat, lng)) {
        return {
          lat,
          lng,
          canonical_name: parsed.canonical_name || inputQuery,
          district: parsed.district || "",
          province: parsed.province || "",
          source: "gemini_ai_normalizer",
          raw_input: inputQuery,
        };
      }
    }
  } catch (err) {
    console.warn("[resolveViaGemini] Error:", err);
  }

  return null;
}

// Query OpenStreetMap Nominatim for Sri Lanka
async function queryNominatim(q: string): Promise<{ lat: number; lng: number } | null> {
  try {
    const query = q.toLowerCase().includes("sri lanka") ? q : `${q}, Sri Lanka`;
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&countrycodes=lk&limit=1`,
      {
        headers: { "User-Agent": "CentralCabLocationNormalizer/1.0" },
        signal: AbortSignal.timeout(4000),
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    if (Array.isArray(data) && data.length > 0 && data[0].lat && data[0].lon) {
      const lat = parseFloat(data[0].lat);
      const lng = parseFloat(data[0].lon);
      if (isValidLatLng(lat, lng) && isSriLankaCoords(lat, lng)) {
        return { lat, lng };
      }
    }
  } catch {
    // Timeout or network notice
  }
  return null;
}

// Single Location Resolver Pipeline
async function resolveLocation(input: string): Promise<ResolvedLocation | null> {
  if (!input || !input.trim()) return null;
  const raw = input.trim();

  // 1. Check if input contains Google Maps / Apple Maps URLs
  if (
    raw.includes("maps.app.goo.gl") ||
    raw.includes("goo.gl/maps") ||
    raw.includes("google.com/maps") ||
    raw.includes("maps.google") ||
    raw.includes("apple.com/maps") ||
    raw.includes("http://") ||
    raw.includes("https://")
  ) {
    const urlMatch = raw.match(/https?:\/\/[^\s]+/i);
    const targetUrl = urlMatch ? urlMatch[0] : raw;

    // Follow redirects
    const { finalUrl, redirectChain } = await expandShortUrl(targetUrl);

    // Look for coordinates in final URL and intermediate hops (reverse order)
    for (const u of [...redirectChain].reverse()) {
      const { coords, placeName } = parseCoordinatesFromUrlOrText(u);
      if (coords) {
        return {
          lat: coords.lat,
          lng: coords.lng,
          canonical_name: placeName || "Google Maps Pin",
          source: "google_maps_url",
          raw_input: raw,
        };
      }
      if (placeName) {
        // Resolve place name from the URL via Nominatim or Gemini
        const osm = await queryNominatim(placeName);
        if (osm) {
          return {
            lat: osm.lat,
            lng: osm.lng,
            canonical_name: placeName,
            source: "maps_url_place_osm",
            raw_input: raw,
          };
        }
        const gem = await resolveViaGemini(placeName);
        if (gem) return gem;
      }
    }
  }

  // 2. Direct coordinate check
  const direct = parseCoordinatesFromUrlOrText(raw);
  if (direct.coords) {
    return {
      lat: direct.coords.lat,
      lng: direct.coords.lng,
      canonical_name: `Coordinates (${direct.coords.lat}, ${direct.coords.lng})`,
      source: "direct_coordinates",
      raw_input: raw,
    };
  }

  // 3. Direct Nominatim check for standard Sri Lankan places
  const cleanText = raw.replace(/[^\w\s,.-]/gi, " ").trim();
  const osmDirect = await queryNominatim(cleanText);
  if (osmDirect) {
    return {
      lat: osmDirect.lat,
      lng: osmDirect.lng,
      canonical_name: cleanText,
      source: "osm_nominatim_direct",
      raw_input: raw,
    };
  }

  // 4. Gemini AI Location Normalizer (handles typos, transliterations, district resolution dynamically)
  const geminiResolved = await resolveViaGemini(raw);
  if (geminiResolved) {
    // Try to refine coordinates with Nominatim using Gemini's canonical name and district
    const refinedQuery = `${geminiResolved.canonical_name}, ${geminiResolved.district}, Sri Lanka`;
    const osmRefined = await queryNominatim(refinedQuery);
    if (osmRefined) {
      return {
        lat: osmRefined.lat,
        lng: osmRefined.lng,
        canonical_name: geminiResolved.canonical_name,
        district: geminiResolved.district,
        province: geminiResolved.province,
        source: "gemini_normalized_osm",
        raw_input: raw,
      };
    }

    // Use Gemini's coordinates directly if Nominatim doesn't have the micro-locality
    return geminiResolved;
  }

  return null;
}

// Fetch OSRM Road Driving Distance
async function fetchOsrmRoute(
  c1: { lat: number; lng: number },
  c2: { lat: number; lng: number }
): Promise<{ distance_km: number; duration_mins: number } | null> {
  try {
    const res = await fetch(
      `https://router.project-osrm.org/route/v1/driving/${c1.lng},${c1.lat};${c2.lng},${c2.lat}?overview=false`,
      { signal: AbortSignal.timeout(6000) }
    );
    if (!res.ok) return null;
    const data = await res.json();
    if (data.code === "Ok" && data.routes?.[0]?.distance) {
      const meters = Number(data.routes[0].distance);
      const seconds = Number(data.routes[0].duration || 0);
      return {
        distance_km: Math.max(0.5, Math.round((meters / 1000) * 10) / 10),
        duration_mins: Math.round(seconds / 60),
      };
    }
  } catch (err) {
    console.warn("[fetchOsrmRoute] OSRM error:", err);
  }
  return null;
}

// Haversine fallback with Sri Lankan 1.3x road curvature factor
function haversineCurvatureKm(c1: { lat: number; lng: number }, c2: { lat: number; lng: number }): number {
  const R = 6371;
  const dLat = ((c2.lat - c1.lat) * Math.PI) / 180;
  const dLng = ((c2.lng - c1.lng) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((c1.lat * Math.PI) / 180) *
      Math.cos((c2.lat * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const straightLine = R * c;
  return Math.max(0.5, Math.round(straightLine * 1.3 * 10) / 10);
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const body = await req.json();
    const query = (body?.query || "").trim();
    const fromQuery = (body?.from || "").trim();
    const toQuery = (body?.to || "").trim();
    const rawWaypoints = Array.isArray(body?.waypoints) ? body.waypoints : null;
    const includeReturnLeg = Boolean(body?.include_return_leg);

    // Mode C: Multi-Stop Waypoints calculation ({ waypoints: [...], include_return_leg?: boolean })
    if (rawWaypoints && rawWaypoints.length >= 2) {
      const cleanedWaypoints = rawWaypoints
        .map((w: any) => {
          if (typeof w === "string") return { text: w.trim(), coords: null };
          if (w && typeof w === "object") {
            const c = w.coords && typeof w.coords.lat === "number" && typeof w.coords.lng === "number"
              ? { lat: Number(w.coords.lat), lng: Number(w.coords.lng) }
              : null;
            return { text: String(w.text || w.address || "").trim(), coords: c };
          }
          return { text: "", coords: null };
        })
        .filter((w: { text: string; coords: { lat: number; lng: number } | null }) => w.text.length > 0 || w.coords !== null)
        .slice(0, 12);

      if (cleanedWaypoints.length < 2) {
        return new Response(
          JSON.stringify({ ok: false, error: "At least 2 valid waypoints are required" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      console.log(
        `[resolve-location] Resolving multi-stop route (${cleanedWaypoints.length} points, return=${includeReturnLeg})`
      );

      const resolvedPoints: (ResolvedLocation | null)[] = await Promise.all(
        cleanedWaypoints.map(async (wp: { text: string; coords: { lat: number; lng: number } | null }) => {
          if (wp.coords && isValidLatLng(wp.coords.lat, wp.coords.lng) && isSriLankaCoords(wp.coords.lat, wp.coords.lng)) {
            return {
              lat: wp.coords.lat,
              lng: wp.coords.lng,
              canonical_name: wp.text || `GPS (${wp.coords.lat.toFixed(4)}, ${wp.coords.lng.toFixed(4)})`,
              source: "provided_coords",
              raw_input: wp.text,
            };
          }
          return await resolveLocation(wp.text);
        })
      );

      const failedIndices = resolvedPoints
        .map((p, idx) => (p ? -1 : idx))
        .filter((idx) => idx >= 0);

      if (failedIndices.length > 0) {
        const failedNames = failedIndices.map((idx) => cleanedWaypoints[idx]?.text || `Stop ${idx}`);
        return new Response(
          JSON.stringify({
            ok: false,
            error: `Could not resolve location(s) in Sri Lanka: ${failedNames.join(", ")}`,
            failed_indices: failedIndices,
            waypoints: resolvedPoints,
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const validPoints = resolvedPoints as ResolvedLocation[];
      const legPairs: { fromIdx: number; toIdx: number; isReturn: boolean }[] = [];
      for (let i = 0; i < validPoints.length - 1; i++) {
        legPairs.push({ fromIdx: i, toIdx: i + 1, isReturn: false });
      }
      if (includeReturnLeg && validPoints.length >= 2) {
        legPairs.push({ fromIdx: validPoints.length - 1, toIdx: 0, isReturn: true });
      }

      const legResults = await Promise.all(
        legPairs.map(async (pair) => {
          const pFrom = validPoints[pair.fromIdx];
          const pTo = validPoints[pair.toIdx];
          const osrm = await fetchOsrmRoute(pFrom, pTo);
          const distanceKm = osrm ? osrm.distance_km : haversineCurvatureKm(pFrom, pTo);
          const durationMins = osrm ? osrm.duration_mins : Math.round(distanceKm * 2.2);
          return {
            from: cleanedWaypoints[pair.fromIdx]?.text || pFrom.canonical_name || `Point ${pair.fromIdx}`,
            to: cleanedWaypoints[pair.toIdx]?.text || pTo.canonical_name || `Point ${pair.toIdx}`,
            from_canonical: pFrom.canonical_name || cleanedWaypoints[pair.fromIdx]?.text,
            to_canonical: pTo.canonical_name || cleanedWaypoints[pair.toIdx]?.text,
            distance_km: distanceKm,
            duration_mins: durationMins,
            is_return_leg: pair.isReturn,
            source: osrm ? "osrm_road_routing" : "haversine_1.3x_factor",
          };
        })
      );

      const oneWayLegs = legResults.filter((l) => !l.is_return_leg);
      const returnLeg = legResults.find((l) => l.is_return_leg) || null;
      const oneWayDistanceKm = Math.round(oneWayLegs.reduce((sum, l) => sum + l.distance_km, 0) * 10) / 10;
      const totalDistanceKm = Math.round(legResults.reduce((sum, l) => sum + l.distance_km, 0) * 10) / 10;
      const totalDurationMins = legResults.reduce((sum, l) => sum + l.duration_mins, 0);

      return new Response(
        JSON.stringify({
          ok: true,
          waypoints: validPoints,
          legs: legResults,
          one_way_distance_km: oneWayDistanceKm,
          return_leg: returnLeg,
          total_distance_km: totalDistanceKm,
          distance_km: totalDistanceKm,
          duration_mins: totalDurationMins,
          include_return_leg: includeReturnLeg,
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Mode A: Pairwise route calculation ({ from, to })
    if (fromQuery && toQuery) {
      console.log(`[resolve-location] Resolving route: '${fromQuery}' -> '${toQuery}'`);
      const [fromRes, toRes] = await Promise.all([resolveLocation(fromQuery), resolveLocation(toQuery)]);

      if (!fromRes || !toRes) {
        return new Response(
          JSON.stringify({
            ok: false,
            error: "Could not resolve one or both locations in Sri Lanka",
            from: fromRes,
            to: toRes,
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Calculate driving distance via OSRM
      const osrm = await fetchOsrmRoute(fromRes, toRes);
      let distanceKm = osrm ? osrm.distance_km : haversineCurvatureKm(fromRes, toRes);
      let durationMins = osrm ? osrm.duration_mins : Math.round(distanceKm * 2.2);
      let source = osrm ? "osrm_road_routing" : "haversine_1.3x_factor";

      return new Response(
        JSON.stringify({
          ok: true,
          from: fromRes,
          to: toRes,
          distance_km: distanceKm,
          duration_mins: durationMins,
          source: `${fromRes.source} + ${toRes.source} -> ${source}`,
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Mode B: Single location query ({ query })
    if (query) {
      console.log(`[resolve-location] Resolving single location: '${query}'`);
      const res = await resolveLocation(query);
      if (!res) {
        return new Response(
          JSON.stringify({ ok: false, error: `Could not resolve location '${query}' in Sri Lanka` }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response(JSON.stringify({ ok: true, location: res }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ ok: false, error: "Missing 'query' or 'from' and 'to' parameters" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("[resolve-location] Unhandled error:", err);
    return new Response(JSON.stringify({ ok: false, error: (err as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
