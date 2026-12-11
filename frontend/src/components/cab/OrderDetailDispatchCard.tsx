import { useState, useMemo, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import {
  MapPin,
  Calendar,
  Phone,
  Send,
  Loader2,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Car,
  Bike,
  Sparkles,
  ArrowRight,
  Save,
  Check,
  RefreshCw,
  UserCheck,
  Users,
  Plus,
  Pencil,
  Trash2,
  RotateCcw,
  Search,
  MessageSquare,
  Lock,
  Unlock,
  Route,
  ArrowUp,
  ArrowDown,
  Radio,
} from "lucide-react";
import OrderBroadcastStatusModal from "./OrderBroadcastStatusModal";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { CabOrder } from "./CabOrdersList";
import { DriverGroup } from "./CabSystemSettings";
import DriverAssignConfirmModal from "./DriverAssignConfirmModal";
import CalendarDatePicker, { parseSafeDate } from "./CalendarDatePicker";
import {
  DEFAULT_PRICING,
  DEFAULT_SURCHARGES,
  isSurchargeApplicableToVehicle,
  computeConditionCharge,
  PricingConfigMap,
  VehiclePricing,
  VehicleModel,
} from "./VehiclePricingSettings";

// Parse coordinates from text or Google/Apple Maps URLs
function parseCoordinates(input: string): { lat: number; lng: number } | null {
  if (!input) return null;
  const trimmed = input.trim();
  const urlMatch = trimmed.match(/(?:[?&](?:q|ll|daddr|saddr|loc)=(?:loc:)?|@)(-?[0-9]{1,2}\.[0-9]+)[,\s]+(-?[0-9]{1,3}\.[0-9]+)/i);
  if (urlMatch) {
    const lat = parseFloat(urlMatch[1]);
    const lng = parseFloat(urlMatch[2]);
    if (!isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return { lat, lng };
    }
  }
  const parenMatch = trimmed.match(/\((-?[0-9]{1,2}\.[0-9]+)[,\s]+(-?[0-9]{1,3}\.[0-9]+)\)/);
  if (parenMatch) {
    const lat = parseFloat(parenMatch[1]);
    const lng = parseFloat(parenMatch[2]);
    if (!isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return { lat, lng };
    }
  }
  const rawMatch = trimmed.match(/(-?[0-9]{1,2}\.[0-9]{3,})[,\s]+(-?[0-9]{1,3}\.[0-9]{3,})/);
  if (rawMatch) {
    const lat = parseFloat(rawMatch[1]);
    const lng = parseFloat(rawMatch[2]);
    if (!isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return { lat, lng };
    }
  }
  return null;
}

// Geocode Sri Lankan address or city names via OpenStreetMap Nominatim with spelling error tolerance
async function geocodeAddress(query: string): Promise<{ lat: number; lng: number } | null> {
  const clean = query.replace(/https?:\/\/\S+/gi, "").replace(/[^\w\s,]/gi, "").trim();
  if (!clean || clean.length < 3) return null;

  const fetchSingle = async (q: string): Promise<{ lat: number; lng: number } | null> => {
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&countrycodes=lk&limit=1&q=${encodeURIComponent(q)}`,
        { headers: { "Accept-Language": "en" } }
      );
      if (!res.ok) return null;
      const data = await res.json();
      if (data && data.length > 0) {
        return { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon) };
      }
    } catch (e) {
      console.warn("Geocoding notice for query:", q, e);
    }
    return null;
  };

  // 1. Direct search
  const directMatch = await fetchSingle(clean);
  if (directMatch) return directMatch;

  // 2. Automated Sri Lankan Spelling & Transliteration Variants
  const words = clean.split(/[\s,]+/).filter(Boolean);
  const variants: string[] = [];

  if (words.length >= 2) {
    const w1 = words[0];
    const w2 = words[1];
    const w1Coll = w1.replace(/([bcdfghjklmnpqrstvwxyz])\1+/gi, "$1");
    const w2Coll = w2.replace(/([bcdfghjklmnpqrstvwxyz])\1+/gi, "$1");

    // Collapse double consonants (e.g. uranni -> urani)
    variants.push(`${w1Coll}, ${w2}`);
    variants.push(`${w1Coll.replace(/v/gi, "w")}, ${w2}`);
    variants.push(`${w1Coll.replace(/w/gi, "v")}, ${w2}`);
    variants.push(`${w1Coll.replace(/t(?!h)/gi, "th")}, ${w2}`);
    variants.push(`${w1Coll.replace(/th/gi, "t")}, ${w2}`);
    // Reverse word order (e.g. Batticaloa, Urani <-> Urani, Batticaloa)
    variants.push(`${w2}, ${w1}`);
    variants.push(`${w2}, ${w1Coll}`);
    variants.push(`${w2Coll}, ${w1Coll}`);
  } else if (words.length === 1) {
    const w = words[0];
    const wColl = w.replace(/([bcdfghjklmnpqrstvwxyz])\1+/gi, "$1");
    variants.push(wColl);
    variants.push(wColl.replace(/v/gi, "w"));
    variants.push(wColl.replace(/w/gi, "v"));
    variants.push(wColl.replace(/t(?!h)/gi, "th"));
    variants.push(wColl.replace(/th/gi, "t"));
  }

  for (const v of variants) {
    if (v === clean) continue;
    const vMatch = await fetchSingle(v);
    if (vMatch) return vMatch;
  }

  return null;
}

// Fetch OSRM road driving distance
async function fetchOsrmDistance(
  c1: { lat: number; lng: number },
  c2: { lat: number; lng: number }
): Promise<number | null> {
  try {
    const res = await fetch(
      `https://router.project-osrm.org/route/v1/driving/${c1.lng},${c1.lat};${c2.lng},${c2.lat}?overview=false`
    );
    if (!res.ok) return null;
    const data = await res.json();
    if (data.code === "Ok" && data.routes?.[0]?.distance) {
      const meters = Number(data.routes[0].distance);
      return Math.max(0.5, Math.round((meters / 1000) * 10) / 10);
    }
  } catch (e) {
    console.warn("OSRM routing notice:", e);
  }
  return null;
}

// Calculate road distance with 1.3x Sri Lanka winding curvature factor
function calculateRoadDistanceKm(
  c1: { lat: number; lng: number },
  c2: { lat: number; lng: number }
): number {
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
  const rawDist = R * c;
  return Math.max(0.5, Math.round(rawDist * 1.3 * 10) / 10);
}

type VehicleCategoryKey = "bike" | "threewheeler" | "car" | "van" | "lorry" | "bus" | string;

interface CategoryMeta {
  key: string;
  label: string;
  icon: string;
  settingsKey: string;
}

const BASE_CATEGORIES: CategoryMeta[] = [
  { key: "bike", label: "Bike", icon: "🏍️", settingsKey: "motorbike" },
  { key: "threewheeler", label: "Three-wheeler", icon: "🛺", settingsKey: "three_wheeler" },
  { key: "car", label: "Car", icon: "🚗", settingsKey: "car" },
  { key: "van", label: "Van", icon: "🚐", settingsKey: "van" },
  { key: "lorry", label: "Lorry", icon: "🚚", settingsKey: "lorry" },
  { key: "bus", label: "Bus", icon: "🚌", settingsKey: "bus" },
];

const SRI_LANKA_DISTRICTS = [
  "Ampara",
  "Anuradhapura",
  "Badulla",
  "Batticaloa",
  "Colombo",
  "Galle",
  "Gampaha",
  "Hambantota",
  "Jaffna",
  "Kalutara",
  "Kandy",
  "Kegalle",
  "Kilinochchi",
  "Kurunegala",
  "Mannar",
  "Matale",
  "Matara",
  "Monaragala",
  "Mullaitivu",
  "Nuwara Eliya",
  "Polonnaruwa",
  "Puttalam",
  "Ratnapura",
  "Trincomalee",
  "Vavuniya",
];

function buildDistrictVillageLocation(district: string, village: string): string {
  const d = district.trim();
  const v = village.trim();
  if (v && d) return `${d}, ${v}`;
  if (d) return d;
  return v;
}

function detectVehicleCategory(rawVehicle: string): VehicleCategoryKey {
  const v = (rawVehicle || "").toLowerCase();
  if (v.includes("bus") || v.includes("coach") || v.includes("rosa") || v.includes("coop") || v.includes("🚌")) {
    return "bus";
  }
  if (v.includes("lorry") || v.includes("truck") || v.includes("dimo") || v.includes("cargo") || v.includes("🚚")) {
    return "lorry";
  }
  if (v.includes("bike") || v.includes("motor") || v.includes("scooter") || v.includes("🏍")) {
    return "bike";
  }
  if (
    v.includes("three") ||
    v.includes("tuk") ||
    v.includes("wheeler") ||
    v.includes("trishaw") ||
    v.includes("🛺") ||
    v.includes("bajaj") ||
    v.includes("auto")
  ) {
    return "threewheeler";
  }
  if (v.includes("van") || v.includes("kdh") || v.includes("hiace") || v.includes("commuter") || v.includes("🚐")) {
    return "van";
  }
  return "car";
}

interface ConditionOptions {
  isAc?: boolean;
  isNonAc?: boolean;
  isHighwayTickets?: boolean;
  isParkingTickets?: boolean;
  isHighroof?: boolean;
  isMountainArea?: boolean;
  isCountryArea?: boolean;
  isPeakSeason?: boolean;
  isMoreDay?: boolean;
  multiDayNights?: number;
  isDAccommodation?: boolean;
  isDMeals?: boolean;
  isMultiStop?: boolean;
}

interface DispatchStopItem {
  id: string;
  text: string;
  district?: string;
  village?: string;
  direction?: "up" | "down";
}

interface DispatchRouteLeg {
  from: string;
  to: string;
  distance_km: number;
  is_return_leg?: boolean;
}

// Detect overnight nights (Days - 1) from From/To date strings (e.g., 5 days -> 4 nights)
function detectMultiDayNights(fromDateStr: string, toDateStr: string): number | null {
  const start = parseSafeDate(fromDateStr);
  const end = parseSafeDate(toDateStr);
  if (start && end) {
    const startDay = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    const endDay = new Date(end.getFullYear(), end.getMonth(), end.getDate());
    const diffNights = Math.round((endDay.getTime() - startDay.getTime()) / (1000 * 60 * 60 * 24));
    if (diffNights >= 1) return diffNights;
  }

  const combined = `${fromDateStr || ""} ${toDateStr || ""}`;
  // Match explicit "X days" (e.g. "5 days" -> 4 nights)
  const daysMatch = combined.match(/(\d+)\s*days?/i);
  if (daysMatch) {
    const days = parseInt(daysMatch[1], 10);
    if (days >= 2) return days - 1;
  }
  // Match slash-separated day lists like "December 25 / 26 / 27" -> 3 days -> 2 nights
  const slashDays = combined.match(/\b\d{1,2}\s*(?:\/\s*\d{1,2}\s*){1,}/);
  if (slashDays) {
    const count = slashDays[0].split("/").filter((s) => /^\d{1,2}$/.test(s.trim())).length;
    if (count >= 2) return count - 1;
  }
  return null;
}

// Calculate dynamic model fare using base price, coverage km, per-km rate, and progressive slabs + vehicle-scoped surcharges
function calculateModelFare(
  distanceKm: number,
  model: Partial<VehicleModel>,
  categoryConfig: VehiclePricing,
  isRoundTrip: boolean,
  conditions?: ConditionOptions,
  surchargesConfig?: any,
  settingsKey = "car"
): number {
  if (!distanceKm || Number(distanceKm) <= 0) return 0;

  const basePrice = Number(model.base_price ?? categoryConfig.base_price) || 0;
  const perKmRate = Number(model.per_km_rate ?? categoryConfig.per_km_rate) || 0;
  const coverageKm = Number(model.coverage_km ?? categoryConfig.coverage_km) || 0;
  const discountPercentage = Number(model.discount_percentage ?? categoryConfig.discount_percentage) || 0;

  const slabs =
    model.discount_slabs && model.discount_slabs.length > 0
      ? model.discount_slabs
      : categoryConfig.discount_slabs && categoryConfig.discount_slabs.length > 0
      ? categoryConfig.discount_slabs
      : [];

  const multiplier = Number(surchargesConfig?.round_trip_multiplier) || 2;
  // Multi-Stop Round Trip already sums exact return leg (Last Stop -> Pickup) into distanceKm — NEVER multiply by 2
  const effectiveDistance = isRoundTrip && !conditions?.isMultiStop ? distanceKm * multiplier : distanceKm;
  const chargeableKm = Math.max(0, effectiveDistance - coverageKm);
  const grossFare = basePrice + chargeableKm * perKmRate;

  let totalFare = grossFare;

  if (slabs.length > 0 && chargeableKm > 0) {
    const sortedSlabs = [...slabs].sort((a, b) => (Number(a.from_km) || 0) - (Number(b.from_km) || 0));
    let totalSlabKmCharge = 0;
    let coveredKm = 0;

    for (const slab of sortedSlabs) {
      const slabStart = Math.max(0, Number(slab.from_km) || 0);
      const slabEnd = slab.to_km != null && Number(slab.to_km) > slabStart ? Number(slab.to_km) : Infinity;

      const effectiveStart = Math.max(slabStart, coverageKm);
      const effectiveEnd = Math.min(slabEnd, effectiveDistance);

      if (effectiveEnd > effectiveStart) {
        const kmInSlab = effectiveEnd - effectiveStart;
        const discountPct = Math.max(0, Math.min(100, Number(slab.discount_percentage) || 0));
        const effectiveRate = perKmRate * (1 - discountPct / 100);
        totalSlabKmCharge += kmInSlab * effectiveRate;
        coveredKm += kmInSlab;
      }
    }

    const remainingKm = Math.max(0, chargeableKm - coveredKm);
    if (remainingKm > 0) {
      totalSlabKmCharge += remainingKm * perKmRate;
    }

    totalFare = basePrice + totalSlabKmCharge;
  }

  if (isRoundTrip && discountPercentage > 0) {
    const roundTripDiscount = totalFare * (discountPercentage / 100);
    totalFare = Math.max(0, totalFare - roundTripDiscount);
  }

  // Dynamic Surcharges (+) & Non-AC / Ticket / Multi-Day Driver Deductions (-) from Settings
  // Strictly scoped to the vehicles/models configured under each surcharge in Admin Settings!
  const modelId = model.id;
  if (conditions?.isAc && isSurchargeApplicableToVehicle(surchargesConfig, "ac_vehicles", settingsKey, modelId)) {
    totalFare += computeConditionCharge(
      surchargesConfig,
      "ac_by_vehicle",
      Number(surchargesConfig?.ac_extra_charge ?? 1000),
      Number(surchargesConfig?.ac_rate_per_km ?? 0),
      settingsKey,
      modelId,
      effectiveDistance
    );
  } else if (conditions?.isNonAc && isSurchargeApplicableToVehicle(surchargesConfig, "non_ac_vehicles", settingsKey, modelId)) {
    totalFare -= computeConditionCharge(
      surchargesConfig,
      "non_ac_by_vehicle",
      Number(surchargesConfig?.non_ac_discount_charge ?? 1000),
      Number(surchargesConfig?.non_ac_rate_per_km ?? 0),
      settingsKey,
      modelId,
      effectiveDistance
    );
  }
  if (conditions?.isHighwayTickets === false && isSurchargeApplicableToVehicle(surchargesConfig, "highway_tickets_vehicles", settingsKey, modelId)) {
    totalFare -= computeConditionCharge(
      surchargesConfig,
      "highway_tickets_by_vehicle",
      Number(surchargesConfig?.highway_tickets_charge ?? 0),
      Number(surchargesConfig?.highway_tickets_rate_per_km ?? 0),
      settingsKey,
      modelId,
      effectiveDistance
    );
  }
  if (conditions?.isParkingTickets === false && isSurchargeApplicableToVehicle(surchargesConfig, "parking_tickets_vehicles", settingsKey, modelId)) {
    totalFare -= computeConditionCharge(
      surchargesConfig,
      "parking_tickets_by_vehicle",
      Number(surchargesConfig?.parking_tickets_charge ?? 0),
      Number(surchargesConfig?.parking_tickets_rate_per_km ?? 0),
      settingsKey,
      modelId,
      effectiveDistance
    );
  }
  if (conditions?.isHighroof && isSurchargeApplicableToVehicle(surchargesConfig, "highroof_vehicles", settingsKey, modelId)) {
    totalFare += Number(surchargesConfig?.highroof_extra_charge ?? 1500);
  }
  if (conditions?.isMountainArea && isSurchargeApplicableToVehicle(surchargesConfig, "mountain_vehicles", settingsKey, modelId)) {
    totalFare += Number(surchargesConfig?.mountain_area_extra_charge ?? 2000);
  }
  if (conditions?.isCountryArea && isSurchargeApplicableToVehicle(surchargesConfig, "country_vehicles", settingsKey, modelId)) {
    totalFare += Number(surchargesConfig?.country_area_extra_charge ?? 1000);
  }
  if (conditions?.isPeakSeason && isSurchargeApplicableToVehicle(surchargesConfig, "peak_season_vehicles", settingsKey, modelId)) {
    totalFare += Number(surchargesConfig?.peak_season_extra_charge ?? 5000);
  }

  const accommAllowed = isSurchargeApplicableToVehicle(surchargesConfig, "driver_accommodation_vehicles", settingsKey, modelId);
  const mealsAllowed = isSurchargeApplicableToVehicle(surchargesConfig, "driver_meals_vehicles", settingsKey, modelId);
  const accommPerNight = accommAllowed ? Number(surchargesConfig?.driver_accommodation_per_day ?? 2500) : 0;
  const mealsPerNight = mealsAllowed ? Number(surchargesConfig?.driver_meals_per_day ?? 1500) : 0;
  if (conditions?.isMoreDay) {
    const nights = Math.max(1, Number(conditions.multiDayNights) || 1);
    totalFare += nights * (accommPerNight + mealsPerNight);
    // Deduct only when multi-day overnight charges were added and customer provides them
    if (conditions?.isDAccommodation) {
      totalFare -= nights * accommPerNight;
    }
    if (conditions?.isDMeals) {
      totalFare -= nights * mealsPerNight;
    }
  }

  return Math.max(basePrice, Math.round(totalFare));
}

// Build variations dynamically from Settings (cab_pricing)
function buildVariationsForCategory(
  categoryKey: string,
  settingsKey: string,
  pricingConfig: PricingConfigMap,
  distanceKm: number,
  isRoundTrip: boolean,
  conditions?: ConditionOptions
): VehicleVariation[] {
  const config = pricingConfig[settingsKey] || DEFAULT_PRICING[settingsKey] || {
    label: categoryKey,
    base_price: 500,
    per_km_rate: 150,
    coverage_km: 2,
    discount_percentage: 10,
    models: [],
  };
  const surcharges = pricingConfig._surcharges;

  // 1. Get models from config, or fallback to DEFAULT_PRICING models
  let models: VehicleModel[] =
    Array.isArray(config.models) && config.models.length > 0
      ? config.models
      : (DEFAULT_PRICING[settingsKey]?.models || []);

  // For car, if models is empty or legacy, ensure standard variations (Sedan, SUV, Hatchback)
  if (categoryKey === "car" && (!models || models.length === 0)) {
    models = DEFAULT_PRICING.car.models || [];
  }
  // For van, ensure standard models
  if (categoryKey === "van" && (!models || models.length === 0)) {
    models = DEFAULT_PRICING.van.models || [];
  }
  // For lorry, ensure standard models
  if (categoryKey === "lorry" && (!models || models.length === 0)) {
    models = DEFAULT_PRICING.lorry.models || [];
  }
  // For bus, ensure standard models
  if (categoryKey === "bus" && (!models || models.length === 0)) {
    models = DEFAULT_PRICING.bus.models || [];
  }

  // If models/variations exist, map all of them!
  if (Array.isArray(models) && models.length > 0) {
    return models.map((m) => ({
      id: m.id,
      name: `${m.name}${m.description ? ` (${m.description})` : ""}`,
      price: calculateModelFare(distanceKm, m, config, isRoundTrip, conditions, surcharges, settingsKey),
    }));
  }

  // If no variations configured in Settings (e.g. Bike and Three-wheeler have no sub-variations), return ONLY 1 clean standard variation!
  const d = Math.max(distanceKm, 0);
  const base = config.base_price;
  const rate = config.per_km_rate;

  const displayName =
    categoryKey === "bike"
      ? "Motorbike"
      : categoryKey === "threewheeler"
      ? "Three-wheeler"
      : config.label || categoryKey;

  return [
    {
      id: `${categoryKey}_std`,
      name: displayName,
      price: calculateModelFare(d, { base_price: base, per_km_rate: rate }, config, isRoundTrip, conditions, surcharges, settingsKey),
    },
  ];
}

interface OrderDetailDispatchCardProps {
  order: CabOrder;
  driverGroups: DriverGroup[];
  serviceCategoryName?: string;
  onOrderUpdated: () => void;
  onClose?: () => void;
}

interface VehicleVariation {
  id: string;
  name: string;
  price: number;
}

export default function OrderDetailDispatchCard({
  order,
  driverGroups,
  serviceCategoryName,
  onOrderUpdated,
  onClose,
}: OrderDetailDispatchCardProps) {
  const { user } = useAuth();
  const { toast } = useToast();

  const isCancelled = order.status === "cancelled";
  const isBroadcasted = Array.isArray(order.broadcasted_groups) && order.broadcasted_groups.length > 0;
  const cancelBroadcasted = Boolean(order.custom_fields?.cancel_broadcasted);

  // Auto-detect the order vehicle category (Bike, Three-wheeler, Car, Van, Lorry, Bus)
  const detectedCategory = useMemo(() => detectVehicleCategory(order.vehicle_type || ""), [order.vehicle_type]);
  const [activeVehicleCategory, setActiveVehicleCategory] = useState<VehicleCategoryKey>(detectedCategory);

  // Smart Date & Duration Parsing for single-day and multi-day bookings
  const { initialFromDate, initialToDate, isMultiDayOrder } = useMemo(() => {
    const cf = order.custom_fields || {};
    const rawTime = (order.scheduled_time || "").trim();

    // Priority 0: Exact saved dates from Manual Hire Form (never alter saved From/To dates)
    if (cf.scheduled_start_date || cf.scheduled_end_date) {
      const startRaw = String(cf.scheduled_start_date || "").trim();
      const clockRaw = String(cf.scheduled_clock_time || "").trim();
      const fromCombined =
        startRaw && clockRaw && !startRaw.includes(clockRaw) && !/\bat\s+\d{1,2}:\d{2}/i.test(startRaw)
          ? `${startRaw} at ${clockRaw}`
          : (startRaw || clockRaw);
      const toSaved = (cf.scheduled_end_date || "").trim();
      const isMulti =
        cf.is_more_day !== undefined
          ? Boolean(cf.is_more_day)
          : Boolean(cf.scheduled_start_date && toSaved && toSaved !== cf.scheduled_start_date);
      return {
        initialFromDate: fromCombined || rawTime || (order.created_at ? new Date(order.created_at).toLocaleString() : ""),
        initialToDate:
          toSaved || (order.trip_type === "round_trip" ? "Return Same/Next Day" : "Same Day"),
        isMultiDayOrder: isMulti,
      };
    }

    const rawDur = (
      cf.raw_data?.driver_date_duration ||
      cf.raw_data?.rent_duration ||
      ""
    ).trim();
    const fullTimeStr = rawTime || rawDur;

    const isDriverOrRent =
      order.service_type === "driver_hire" ||
      order.service_type === "rent_a_car" ||
      Boolean(order.service_type?.includes("driver")) ||
      Boolean(order.service_type?.includes("rent")) ||
      order.order_code?.toLowerCase().startsWith("drv") ||
      order.order_code?.toLowerCase().startsWith("rnt");

    // Case 1: e.g. "Tomorrow for 3 days" or "2026/12/16 at 8:00 PM for 3 days" or "Tomorrow - 3 days"
    const forMatch = fullTimeStr.match(/^(.*?)(?:\s+for\s+|\s*,\s*for\s+|\s+-\s+)(\d+\s*(?:days?|weeks?|months?))$/i);
    if (forMatch && forMatch[1] && forMatch[2]) {
      const fromPart = forMatch[1].trim();
      const durPart = forMatch[2].trim();
      const isMulti = !durPart.toLowerCase().startsWith("1 day");
      return {
        initialFromDate: fromPart || fullTimeStr,
        initialToDate: durPart,
        isMultiDayOrder: isMulti,
      };
    }

    // Case 2: Contains "X days/weeks/months" e.g. "3 days"
    const durOnlyMatch = fullTimeStr.match(/(\d+)\s*(days?|weeks?|months?)/i);
    if (durOnlyMatch) {
      const num = parseInt(durOnlyMatch[1], 10);
      const isMulti = num > 1;
      if (fullTimeStr.toLowerCase() === durOnlyMatch[0].toLowerCase()) {
        return {
          initialFromDate: order.created_at ? new Date(order.created_at).toLocaleString() : "Immediate",
          initialToDate: durOnlyMatch[0],
          isMultiDayOrder: isMulti,
        };
      }
      return {
        initialFromDate: fullTimeStr.replace(durOnlyMatch[0], "").trim() || fullTimeStr,
        initialToDate: durOnlyMatch[0],
        isMultiDayOrder: isMulti,
      };
    }

    if (isDriverOrRent) {
      return {
        initialFromDate: fullTimeStr || (order.created_at ? new Date(order.created_at).toLocaleString() : ""),
        initialToDate: "1 Day",
        isMultiDayOrder: false,
      };
    }

    return {
      initialFromDate: fullTimeStr || (order.created_at ? new Date(order.created_at).toLocaleString() : ""),
      initialToDate: order.trip_type === "round_trip" ? "Return Same/Next Day" : "Same Day",
      isMultiDayOrder: false,
    };
  }, [
    order.scheduled_time,
    order.service_type,
    order.order_code,
    order.trip_type,
    order.created_at,
    order.custom_fields,
  ]);

  // Multi-Stop State (hydrated from custom_fields.stops / route_legs or bot raw_data)
  const initialMultiStopData = useMemo(() => {
    const cf = order.custom_fields || {};
    const rawStops: any[] = Array.isArray(cf.stops) && cf.stops.length > 0
      ? cf.stops
      : (Array.isArray(cf.raw_data?.stops) ? cf.raw_data.stops : []);
    const rawLegs: any[] = Array.isArray(cf.route_legs) && cf.route_legs.length > 0
      ? cf.route_legs
      : (Array.isArray(cf.raw_data?.route_legs) ? cf.raw_data.route_legs : []);
    const isMulti = Boolean(cf.is_multi_stop || cf.raw_data?.is_multi_stop || rawStops.length >= 2);
    const normalizedStops: DispatchStopItem[] = rawStops.length >= 2
      ? rawStops.map((s: any, idx: number) => ({
          id: `ord-stop-${idx + 1}`,
          text: String(s?.text || s?.address || (typeof s === "string" ? s : "")).trim(),
          district: String(s?.district || ""),
          village: String(s?.village || ""),
          direction: s?.direction === "down" ? "down" : s?.direction === "up" ? "up" : undefined,
        }))
      : [
          { id: "ord-stop-1", text: order.dropoff_address || "", district: "", village: "" },
          { id: "ord-stop-2", text: "", district: "", village: "" },
        ];
    const normalizedLegs: DispatchRouteLeg[] = rawLegs.map((l: any) => ({
      from: String(l?.from || ""),
      to: String(l?.to || ""),
      distance_km: Number(l?.distance_km ?? l?.distanceKm ?? 0),
      is_return_leg: Boolean(l?.is_return_leg || l?.isReturnLeg),
    }));
    return { isMulti, normalizedStops, normalizedLegs };
  }, [order.custom_fields, order.dropoff_address]);

  // Route & Date & Distance State
  const [isMultiStop, setIsMultiStop] = useState<boolean>(initialMultiStopData.isMulti);
  const [stops, setStops] = useState<DispatchStopItem[]>(initialMultiStopData.normalizedStops);
  const [routeLegs, setRouteLegs] = useState<DispatchRouteLeg[]>(initialMultiStopData.normalizedLegs);
  const [fromLoc, setFromLoc] = useState(order.pickup_address || "");
  const [toLoc, setToLoc] = useState(order.dropoff_address || "");
  const [fromDistrict, setFromDistrict] = useState(String(order.custom_fields?.pickup_district || ""));
  const [fromVillage, setFromVillage] = useState(String(order.custom_fields?.pickup_village || ""));
  const [toDistrict, setToDistrict] = useState(String(order.custom_fields?.dropoff_district || ""));
  const [toVillage, setToVillage] = useState(String(order.custom_fields?.dropoff_village || ""));
  const [fromDate, setFromDate] = useState(initialFromDate);
  const [toDate, setToDate] = useState(initialToDate);
  const [distanceKm, setDistanceKm] = useState<number>(() => {
    const cf = order.custom_fields || {};
    if (cf.system_distance_km != null) {
      return Number(cf.system_distance_km);
    }
    const rawDist = Number(order.distance_km) || 0;
    // WhatsApp bot stores already-doubled total distance for single-drop round trips;
    // normalize to one-way base so System Calculation & Hire Information never double-multiply
    if (
      cf.created_via === "whatsapp_bot" &&
      order.trip_type === "round_trip" &&
      !initialMultiStopData.isMulti &&
      rawDist > 0
    ) {
      return Math.round((rawDist / 2) * 10) / 10;
    }
    return rawDist;
  });
  const [extraKmRateOverride, setExtraKmRateOverride] = useState<number | null>(
    order.custom_fields?.manual_extra_km == null &&
      order.custom_fields?.extra_km_rate != null &&
      order.custom_fields?.manual_creation
      ? Number(order.custom_fields.extra_km_rate)
      : null
  );

  // Dual Fare / Calculation Overrides (Client requested: System Calculation vs Manual Calculation)
  const isRentOrder = Boolean(
    order.service_type?.toLowerCase().includes("rent") ||
      order.order_code?.toUpperCase().startsWith("RNT")
  );
  const isDriverHireOrder = Boolean(
    order.service_type?.toLowerCase().includes("driver") ||
      order.order_code?.toUpperCase().startsWith("DRV") ||
      order.order_code?.toUpperCase().startsWith("DH")
  );

  const [rentDays, setRentDays] = useState<number>(() => {
    const startRaw = String(order.custom_fields?.scheduled_start_date || "").slice(0, 10);
    const endRaw = String(order.custom_fields?.scheduled_end_date || "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(startRaw) && /^\d{4}-\d{2}-\d{2}$/.test(endRaw)) {
      const s = new Date(`${startRaw}T00:00:00`);
      const e = new Date(`${endRaw}T00:00:00`);
      if (!isNaN(s.getTime()) && !isNaN(e.getTime()) && e >= s) {
        const diffDays = Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1;
        if (order.custom_fields?.rent_days != null && Number(order.custom_fields.rent_days) > 1) {
          return Number(order.custom_fields.rent_days);
        }
        return Math.max(1, diffDays);
      }
    }
    if (order.custom_fields?.rent_days != null && Number(order.custom_fields.rent_days) > 0) {
      return Number(order.custom_fields.rent_days);
    }
    const rawDur = String(order.scheduled_time || order.custom_fields?.raw_data?.duration || "");
    const m = rawDur.match(/(\d+)\s*days?/i);
    if (m) return Math.max(1, parseInt(m[1], 10));
    return 1;
  });

  const [manualDistanceKm, setManualDistanceKm] = useState<number | null>(
    order.custom_fields?.manual_distance_km != null ? Number(order.custom_fields.manual_distance_km) : null
  );
  const [manualFareOverride, setManualFareOverride] = useState<number | null>(
    order.custom_fields?.manual_fare != null ? Number(order.custom_fields.manual_fare) : null
  );
  const [manualPerDayFare, setManualPerDayFare] = useState<number | null>(null);
  const [manualDeposit, setManualDeposit] = useState<number | null>(
    order.custom_fields?.rent_deposit != null ? Number(order.custom_fields.rent_deposit) : null
  );
  const [manualExtraKmOverride, setManualExtraKmOverride] = useState<number | null>(
    order.custom_fields?.manual_extra_km != null ? Number(order.custom_fields.manual_extra_km) : null
  );
  const [discountAmount, setDiscountAmount] = useState<number | null>(
    order.custom_fields?.discount_amount != null ? Number(order.custom_fields.discount_amount) : null
  );

  const computeEffectiveFare = (baseFare: number): number => {
    const raw = manualFareOverride !== null ? Number(manualFareOverride) : (Number(baseFare) || 0);
    const disc = discountAmount !== null ? Math.max(0, Number(discountAmount) || 0) : 0;
    return Math.max(0, raw - disc);
  };

  // Send Customer quotation loading state + Multi-number modal + Default Edit Lock
  const [isSendingCustomer, setIsSendingCustomer] = useState(false);
  const [nameOnlySelectedCats, setNameOnlySelectedCats] = useState<Record<string, boolean>>({});
  const [showSendCustomerModal, setShowSendCustomerModal] = useState(false);
  const [sendCustomerMode, setSendCustomerMode] = useState<"update" | "duplicate">("update");
  const [customerSendNumbers, setCustomerSendNumbers] = useState<string[]>([order.customer_phone || ""]);
  const [pendingSendPayload, setPendingSendPayload] = useState<{ vehicleCategory: string; variationName: string; fare: number } | null>(null);
  const [isLockedForEdit, setIsLockedForEdit] = useState<boolean>(true);
  const [showUnlockDialog, setShowUnlockDialog] = useState(false);

  const handleToggleLock = () => {
    if (isLockedForEdit) {
      setIsLockedForEdit(false);
      toast({
        title: "🔓 Unlocked for Editing",
        description: `Order #${order.order_code} is now unlocked. Click Save or Lock when finished.`,
      });
    } else {
      setIsLockedForEdit(true);
      toast({
        title: "🔒 Order Locked",
        description: `Order #${order.order_code} is locked to prevent accidental edits.`,
      });
    }
  };

  // Refs to prevent initial mount / settings load from overwriting saved manual fare or saved distance!
  const hasUserEditedRouteRef = useRef(false);
  const hasUserEditedPricingRef = useRef(false);
  const initialDateSyncSkippedRef = useRef(false);

  // Initial overnight nights count (Days - 1) from custom_fields or parsed dates
  const initialNights = useMemo(() => {
    if (order.custom_fields?.multi_day_nights && Number(order.custom_fields.multi_day_nights) > 0) {
      return Number(order.custom_fields.multi_day_nights);
    }
    return detectMultiDayNights(initialFromDate, initialToDate) || 1;
  }, [order.custom_fields?.multi_day_nights, initialFromDate, initialToDate]);

  // Checkbox Attributes State (keep AC/Non-AC and Highroof/Flatroof mutually exclusive)
  const [isAc, setIsAc] = useState(Boolean(order.custom_fields?.is_ac));
  const [isNonAc, setIsNonAc] = useState(Boolean(order.custom_fields?.is_non_ac) && !Boolean(order.custom_fields?.is_ac));
  const [isHighroof, setIsHighroof] = useState(Boolean(order.custom_fields?.is_highroof));
  const [isFlatroof, setIsFlatroof] = useState(Boolean(order.custom_fields?.is_flatroof) && !Boolean(order.custom_fields?.is_highroof));
  const [isAnyVan, setIsAnyVan] = useState(Boolean(order.custom_fields?.is_any_van));
  const initialIsMoreDay =
    order.custom_fields?.is_more_day !== undefined
      ? Boolean(order.custom_fields.is_more_day)
      : isMultiDayOrder || Boolean(detectMultiDayNights(initialFromDate, initialToDate));
  const [isSingleDay, setIsSingleDay] = useState(!initialIsMoreDay);
  const [isMoreDay, setIsMoreDay] = useState(initialIsMoreDay);
  const [multiDayNights, setMultiDayNights] = useState<number>(initialNights);
  const [isMountainArea, setIsMountainArea] = useState(Boolean(order.custom_fields?.is_mountain_area));
  const [isCountryArea, setIsCountryArea] = useState(Boolean(order.custom_fields?.is_country_area));
  const [isPeakSeason, setIsPeakSeason] = useState(Boolean(order.custom_fields?.is_peak_season));
  const [isDAccommodation, setIsDAccommodation] = useState(Boolean(order.custom_fields?.is_d_accommodation));
  const [isDMeals, setIsDMeals] = useState(Boolean(order.custom_fields?.is_d_meals));
  const [isHighwayTickets, setIsHighwayTickets] = useState(
    order.custom_fields?.is_highway_tickets !== undefined ? Boolean(order.custom_fields.is_highway_tickets) : true
  );
  const [isParkingTickets, setIsParkingTickets] = useState(
    order.custom_fields?.is_parking_tickets !== undefined ? Boolean(order.custom_fields.is_parking_tickets) : true
  );
  const [specialInstructions, setSpecialInstructions] = useState(order.special_instructions || "");
  const [pax, setPax] = useState<string>(order.custom_fields?.pax ? String(order.custom_fields.pax) : "");
  const [showBroadcastMonitor, setShowBroadcastMonitor] = useState(false);

  // Auto-detect multi-day Nights (Days - 1) whenever user updates From Date / To Date
  useEffect(() => {
    if (!initialDateSyncSkippedRef.current) {
      initialDateSyncSkippedRef.current = true;
      return;
    }
    const detected = detectMultiDayNights(fromDate, toDate);
    if (detected && detected >= 1) {
      hasUserEditedPricingRef.current = true;
      setIsMoreDay(true);
      setIsSingleDay(false);
      setMultiDayNights(detected);
      if (isRentOrder) {
        setRentDays(detected + 1);
      }
    }
  }, [fromDate, toDate]);

  // Reset Form / Clear All Data (Client requested: ඩේට clear කරගන්න)
  const handleResetForm = () => {
    hasUserEditedRouteRef.current = true;
    hasUserEditedPricingRef.current = true;
    setFromLoc("");
    setToLoc("");
    setFromDistrict("");
    setFromVillage("");
    setToDistrict("");
    setToVillage("");
    setDistanceKm(0);
    setManualDistanceKm(null);
    setManualFareOverride(null);
    setManualExtraKmOverride(null);
    setExtraKmRateOverride(null);
    setIsAc(false);
    setIsNonAc(false);
    setIsHighroof(false);
    setIsFlatroof(false);
    setIsSingleDay(true);
    setIsMoreDay(false);
    setMultiDayNights(1);
    setIsMountainArea(false);
    setIsCountryArea(false);
    setIsPeakSeason(false);
    setIsDAccommodation(false);
    setIsDMeals(false);
    setCategoryPrices({});
    toast({
      title: "Form Cleared",
      description: "Dispatch details have been reset to empty state.",
    });
  };

  // Live WhatsApp Phone Groups (Client requested: load all phone groups directly)
  const [livePhoneGroups, setLivePhoneGroups] = useState<DriverGroup[] | null>(null);
  const [isLoadingPhoneGroups, setIsLoadingPhoneGroups] = useState(false);
  const [groupSearchQuery, setGroupSearchQuery] = useState("");

  // Driver Assignment & 3-Way Confirmation Modal State
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);

  // Load Dynamic Pricing Settings from database
  const [pricingConfig, setPricingConfig] = useState<PricingConfigMap>(DEFAULT_PRICING);
  const [isPricingLoaded, setIsPricingLoaded] = useState(false);

  useEffect(() => {
    async function loadPricing() {
      try {
        let query = supabase
          .schema("central_cab")
          .from("settings")
          .select("value")
          .eq("key", "cab_pricing");

        if (user?.id) {
          query = query.eq("user_id", user.id);
        }

        const { data } = await query
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        let loaded = data?.value;
        if (!loaded) {
          const { data: fallbackData } = await supabase
            .schema("central_cab")
            .from("settings")
            .select("value")
            .eq("key", "cab_pricing")
            .order("updated_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          loaded = fallbackData?.value;
        }

        if (loaded && typeof loaded === "object") {
          const merged: PricingConfigMap = { ...DEFAULT_PRICING };
          for (const k of Object.keys(loaded)) {
            if (k === "_surcharges") {
              merged._surcharges = { ...DEFAULT_SURCHARGES, ...(loaded._surcharges || {}) };
              continue;
            }
            let models =
              Array.isArray(loaded[k]?.models) && loaded[k].models.length > 0
                ? loaded[k].models
                : (DEFAULT_PRICING[k]?.models || []);

            // Auto-migrate legacy car models to modern variations
            if (k === "car") {
              const hasLegacyModels = models.some((m: any) =>
                /alto|wagon\s*r|shuttle/i.test(m?.name || "")
              );
              const hasStandardModels =
                models.some((m: any) => /sedan/i.test(m?.name || "")) ||
                models.some((m: any) => /suv/i.test(m?.name || "")) ||
                models.some((m: any) => /hatchback/i.test(m?.name || ""));
              if (hasLegacyModels || !hasStandardModels) {
                models = DEFAULT_PRICING.car.models || [];
              }
            }

            merged[k] = {
              ...(DEFAULT_PRICING[k] || {}),
              ...loaded[k],
              models,
            };
          }
          if (!merged._surcharges) {
            merged._surcharges = { ...DEFAULT_SURCHARGES };
          }
          setPricingConfig(merged);

          // For fresh incoming orders that don't have explicit admin-saved condition flags yet,
          // apply Admin Settings Auto-Apply defaults so Peak Season / AC etc. appear pre-ticked
          const cf = order.custom_fields || {};
          const hasExplicitAdminFlags = Boolean(cf.manual_creation || cf.is_peak_season !== undefined);
          if (!hasExplicitAdminFlags) {
            const sc = merged._surcharges;
            if (sc.auto_apply_ac && !cf.is_non_ac) setIsAc(true);
            if (sc.auto_apply_highroof && !cf.is_flatroof) setIsHighroof(true);
            if (sc.auto_apply_mountain) setIsMountainArea(true);
            if (sc.auto_apply_country) setIsCountryArea(true);
            if (sc.auto_apply_peak_season) setIsPeakSeason(true);
            if (sc.auto_apply_driver_accommodation) setIsDAccommodation(true);
            if (sc.auto_apply_driver_meals) setIsDMeals(true);
          }
        }
      } catch (err) {
        console.warn("Failed to load cab_pricing in OrderDetailDispatchCard:", err);
      } finally {
        setIsPricingLoaded(true);
      }
    }
    loadPricing();
  }, [user]);

  // Compute all available vehicle categories (Base + Custom from Settings)
  const allCategories = useMemo<CategoryMeta[]>(() => {
    const list: CategoryMeta[] = [...BASE_CATEGORIES];
    const baseSettingsKeys = new Set(BASE_CATEGORIES.map((c) => c.settingsKey));
    
    for (const key of Object.keys(pricingConfig)) {
      if (
        !baseSettingsKeys.has(key) &&
        !key.startsWith("delivery_") &&
        key !== "rent_a_car" &&
        key !== "driver_hire"
      ) {
        const conf = pricingConfig[key];
        list.push({
          key,
          label: conf?.label || key.replace(/_/g, " ").toUpperCase(),
          icon: conf?.icon || "🚗",
          settingsKey: key,
        });
      }
    }
    return list;
  }, [pricingConfig]);

  const activeCategoryMeta = useMemo(() => {
    return allCategories.find((c) => c.key === activeVehicleCategory) || allCategories[0];
  }, [allCategories, activeVehicleCategory]);

  const [tripTypeOverride, setTripTypeOverride] = useState<"one_way" | "round_trip" | null>(null);
  const [tripModeOverride, setTripModeOverride] = useState<"one_way" | "up_and_down" | "round_trip" | null>(
    (order.custom_fields?.trip_mode as any) || null
  );

  const isRoundTrip = useMemo(() => {
    if (tripTypeOverride) return tripTypeOverride === "round_trip";
    const t = (toDate || "").toLowerCase();
    return t.includes("return") || t.includes("round") || order.trip_type === "round_trip";
  }, [tripTypeOverride, toDate, order.trip_type]);
  const effectiveTripMode: "one_way" | "up_and_down" | "round_trip" = useMemo(() => {
    if (!isRoundTrip) return "one_way";
    if (tripModeOverride && tripModeOverride !== "one_way") return tripModeOverride;
    return "up_and_down";
  }, [isRoundTrip, tripModeOverride]);

  // Dynamic variations per category based on distance and settings
  const [categoryVariations, setCategoryVariations] = useState<Record<string, VehicleVariation[]>>({});
  const [selectedVarIds, setSelectedVarIds] = useState<Record<string, string>>({});
  const [categoryPrices, setCategoryPrices] = useState<Record<string, number>>({});

  const activeFareForExtra =
    categoryPrices[activeVehicleCategory] ||
    categoryVariations[activeVehicleCategory]?.find((v) => v.id === selectedVarIds[activeVehicleCategory])?.price ||
    order.total_fare ||
    0;

  // Extra/KM rate strictly comes from the configured vehicle/model per_km_rate in Settings
  // (Uses selected model rate when a model is explicitly selected; otherwise uses category Normal/Fallback rate)
  const calculatedExtraKmRate = useMemo(() => {
    const catMeta = allCategories.find((c) => c.key === activeVehicleCategory) || allCategories[0];
    const settingsKey = catMeta?.settingsKey || "car";
    const catConf = pricingConfig[settingsKey] || DEFAULT_PRICING[settingsKey];
    const models =
      Array.isArray(catConf?.models) && catConf.models.length > 0
        ? catConf.models
        : DEFAULT_PRICING[settingsKey]?.models || [];
    const selectedId = selectedVarIds[activeVehicleCategory];
    const matchedModel = selectedId ? models.find((m) => m.id === selectedId) : undefined;
    const configuredRate = Number(matchedModel?.per_km_rate ?? catConf?.per_km_rate);
    if (configuredRate > 0) return configuredRate;
    return Number(order.per_km_rate) || 120;
  }, [activeVehicleCategory, allCategories, pricingConfig, selectedVarIds, order.per_km_rate]);

  const effectiveExtraKmRate =
    manualExtraKmOverride !== null
      ? manualExtraKmOverride
      : extraKmRateOverride !== null
      ? extraKmRateOverride
      : calculatedExtraKmRate;

  // Recalculate variations for distance, pricing, or trip condition changes
  const updateVariationsForDistance = (km: number) => {
    const dist = Math.max(km, 0);
    const newVars: Record<string, VehicleVariation[]> = {};
    const conditionsObj: ConditionOptions = {
      isAc,
      isNonAc,
      isHighwayTickets,
      isParkingTickets,
      isHighroof,
      isMountainArea,
      isCountryArea,
      isPeakSeason,
      isMoreDay,
      multiDayNights,
      isDAccommodation,
      isDMeals,
      isMultiStop,
    };
    const computeRentPriceWithSlabs = (days: number, dailyRate: number, slabs: any[] = []): number => {
      const gross = Math.max(0, days * dailyRate);
      if (!Array.isArray(slabs) || slabs.length === 0) return gross;
      const matched = slabs.find(
        (s: any) => days >= (Number(s.from_days) || 0) && (s.to_days == null || s.to_days === "" || days <= Number(s.to_days))
      );
      if (!matched) return gross;
      const val = Math.max(0, Number(matched.discount_value) || 0);
      if (matched.discount_type === "fixed") {
        return Math.max(0, gross - val);
      }
      return Math.max(0, Math.round(gross * (1 - Math.min(100, val) / 100)));
    };

    for (const cat of allCategories) {
      if (isRentOrder) {
        const catConf: any = pricingConfig[cat.settingsKey] || DEFAULT_PRICING[cat.settingsKey] || {};
        const modelsList = Array.isArray(catConf.models) ? catConf.models : [];
        newVars[cat.key] = modelsList.map((m: any) => {
          const dailyRate = Number(m.rent_daily_rate ?? catConf.rent_daily_rate ?? 0);
          const slabs = Array.isArray(m.rent_discount_slabs) && m.rent_discount_slabs.length > 0
            ? m.rent_discount_slabs
            : (catConf.rent_discount_slabs || []);
          return {
            id: m.id || m.name,
            name: m.name,
            description: m.description || `Per Day: Rs ${dailyRate.toLocaleString("en-US")} • ${m.rent_per_day_km ?? catConf.rent_per_day_km ?? 100} KM/day`,
            price: computeRentPriceWithSlabs(rentDays, dailyRate, slabs),
          };
        });
      } else {
        newVars[cat.key] = buildVariationsForCategory(
          cat.key,
          cat.settingsKey,
          pricingConfig,
          dist,
          isRoundTrip,
          conditionsObj
        );
      }
    }
    setCategoryVariations(newVars);

    // Update active prices based on selected variations — preserving saved order.total_fare until user actively edits pricing
    // When no model is selected yet, compute using category Normal/Fallback rate instead of auto-picking list[0]
    setCategoryPrices((prev) => {
      const next = { ...prev };
      for (const cat of allCategories) {
        if (!hasUserEditedPricingRef.current && cat.key === detectedCategory && Number(order.total_fare) > 0) {
          next[cat.key] = Number(order.total_fare);
          continue;
        }
        const list = newVars[cat.key] || [];
        const selId = selectedVarIds[cat.key];
        const currentVar = selId ? list.find((v) => v.id === selId) : undefined;
        if (currentVar) {
          next[cat.key] = currentVar.price;
        } else if (isRentOrder) {
          const catConf: any = pricingConfig[cat.settingsKey] || DEFAULT_PRICING[cat.settingsKey] || {};
          const dailyRate = Number(catConf.rent_daily_rate ?? 0);
          next[cat.key] = computeRentPriceWithSlabs(rentDays, dailyRate, catConf.rent_discount_slabs || []);
        } else {
          const catConf = pricingConfig[cat.settingsKey] || DEFAULT_PRICING[cat.settingsKey] || {
            base_price: 500,
            per_km_rate: 150,
            coverage_km: 2,
            discount_percentage: 10,
          };
          next[cat.key] = calculateModelFare(
            dist,
            {},
            catConf,
            isRoundTrip,
            conditionsObj,
            pricingConfig._surcharges,
            cat.settingsKey
          );
        }
      }
      return next;
    });
  };

  useEffect(() => {
    updateVariationsForDistance(distanceKm);
  }, [
    pricingConfig,
    distanceKm,
    rentDays,
    isRentOrder,
    isRoundTrip,
    isAc,
    isNonAc,
    isHighwayTickets,
    isParkingTickets,
    isHighroof,
    isFlatroof,
    isMoreDay,
    multiDayNights,
    isMountainArea,
    isCountryArea,
    isPeakSeason,
    isDAccommodation,
    isDMeals,
    isMultiStop,
    allCategories,
  ]);

  // Restore explicitly saved model on initial load (wait for DB cab_pricing to load so custom model IDs always match!)
  const hasHydratedInitialModelRef = useRef(false);
  useEffect(() => {
    if (!isPricingLoaded || hasHydratedInitialModelRef.current) return;
    const list = categoryVariations[detectedCategory] || [];
    if (list.length === 0) return;

    const cf = order.custom_fields || {};
    const savedModelId = cf.vehicle_model_id ? String(cf.vehicle_model_id) : "";
    const savedVarName = cf.vehicle_variation_name ? String(cf.vehicle_variation_name).toLowerCase().trim() : "";
    const targetName = (order.vehicle_type || "").toLowerCase();

    // 1. Exact ID match (from Manual Hire Form or previous save)
    let match = savedModelId ? list.find((v) => v.id === savedModelId) : undefined;

    // 2. Saved variation name match or base model name match inside order.vehicle_type
    if (!match && (savedVarName || targetName.includes("("))) {
      match = list.find((v) => {
        const baseModelName = v.name.split(" (")[0].toLowerCase().trim();
        if (!baseModelName) return false;
        if (savedVarName && (savedVarName === baseModelName || savedVarName.includes(baseModelName))) {
          return true;
        }
        return targetName.includes(`(${baseModelName}`) || targetName.includes(v.name.toLowerCase());
      });
    }

    hasHydratedInitialModelRef.current = true;
    if (match) {
      setSelectedVarIds((prev) => ({ ...prev, [detectedCategory]: match!.id }));
    }
    const sysFare =
      cf.system_calculated_fare != null && Number(cf.system_calculated_fare) > 0
        ? Number(cf.system_calculated_fare)
        : cf.manual_fare == null && cf.discount_amount != null && Number(cf.discount_amount) > 0 && order.total_fare != null
          ? Number(order.total_fare) + Number(cf.discount_amount)
          : Number(order.total_fare || 0);
    if (match && match.price > 0) {
      setCategoryPrices((prev) => ({ ...prev, [detectedCategory]: match!.price }));
    } else if (sysFare > 0) {
      setCategoryPrices((prev) => ({ ...prev, [detectedCategory]: sysFare }));
    }
  }, [isPricingLoaded, categoryVariations, detectedCategory, order.custom_fields, order.vehicle_type, order.total_fare]);

  // Detected & Resolved Coordinates
  const fromCoords = useMemo(() => parseCoordinates(fromLoc), [fromLoc]);
  const toCoords = useMemo(() => parseCoordinates(toLoc), [toLoc]);

  const [fromResolved, setFromResolved] = useState<{
    coords?: { lat: number; lng: number };
    canonicalName?: string;
    district?: string;
    source?: string;
  } | null>(null);

  const [toResolved, setToResolved] = useState<{
    coords?: { lat: number; lng: number };
    canonicalName?: string;
    district?: string;
    source?: string;
  } | null>(null);

  const [isCalculatingDistance, setIsCalculatingDistance] = useState(false);
  const [calculationSource, setCalculationSource] = useState<string | null>(null);

  // Robust Auto-Calculate Distance using Gemini AI Location Normalizer + OSRM Pipeline
  const calculateDistance = async (fromText: string, toText: string, isManualTrigger = false) => {
    if (!fromText?.trim() || !toText?.trim()) return;
    if (isManualTrigger) {
      hasUserEditedRouteRef.current = true;
      hasUserEditedPricingRef.current = true;
    }
    try {
      setIsCalculatingDistance(true);
      setCalculationSource(null);

      // 1. Invoke the Gemini AI Location Normalizer + OSRM Route Edge Function
      const { data, error } = await supabase.functions.invoke("resolve-location-central_cab", {
        body: { from: fromText.trim(), to: toText.trim() },
      });

      if (!error && data?.ok && data.distance_km) {
        const km = Number(data.distance_km);
        hasUserEditedPricingRef.current = true;
        setDistanceKm(km);
        updateVariationsForDistance(km);
        setCalculationSource(`${data.source || "OSRM Live Road Route"} (${km} KM)`);

        if (data.from) {
          setFromResolved({
            coords: { lat: data.from.lat, lng: data.from.lng },
            canonicalName: data.from.canonical_name,
            district: data.from.district,
            source: data.from.source,
          });
        }
        if (data.to) {
          setToResolved({
            coords: { lat: data.to.lat, lng: data.to.lng },
            canonicalName: data.to.canonical_name,
            district: data.to.district,
            source: data.to.source,
          });
        }
        return;
      }

      // 2. Client-side fallback if edge function is unreachable
      let c1 = parseCoordinates(fromText);
      let c2 = parseCoordinates(toText);
      if (!c1) c1 = await geocodeAddress(fromText);
      if (!c2) c2 = await geocodeAddress(toText);

      if (c1 && c2) {
        const osrmKm = await fetchOsrmDistance(c1, c2);
        if (osrmKm && osrmKm > 0) {
          hasUserEditedPricingRef.current = true;
          setDistanceKm(osrmKm);
          updateVariationsForDistance(osrmKm);
          setCalculationSource(`OSRM Live Road Route (${osrmKm} KM)`);
          setFromResolved({ coords: c1 });
          setToResolved({ coords: c2 });
          return;
        }

        const havKm = calculateRoadDistanceKm(c1, c2);
        hasUserEditedPricingRef.current = true;
        setDistanceKm(havKm);
        updateVariationsForDistance(havKm);
        setCalculationSource(`Coordinates with 1.3x road factor (${havKm} KM)`);
        setFromResolved({ coords: c1 });
        setToResolved({ coords: c2 });
      }
    } catch (err) {
      console.warn("Auto distance error:", err);
    } finally {
      setIsCalculatingDistance(false);
    }
  };

  // Multi-Stop Route Distance Calculation (Chained legs + exact return leg Last Stop -> Pickup when Round Trip)
  const calculateMultiStopDistance = async (overrideIncludeReturn?: boolean) => {
    const validStops = stops.map((s) => s.text.trim()).filter(Boolean);
    if (!fromLoc.trim() || validStops.length < 2) {
      toast({
        title: "Pickup & At Least 2 Stops Required",
        description: "Please enter Pickup and at least 2 stops to calculate chained route distance.",
        variant: "destructive",
      });
      return;
    }

    hasUserEditedRouteRef.current = true;
    hasUserEditedPricingRef.current = true;

    try {
      setIsCalculatingDistance(true);
      setCalculationSource(null);
      const includeReturn = overrideIncludeReturn !== undefined ? overrideIncludeReturn : isRoundTrip;
      const waypoints = [fromLoc.trim(), ...validStops];

      const { data, error } = await supabase.functions.invoke("resolve-location-central_cab", {
        body: { waypoints, include_return_leg: includeReturn },
      });

      if (!error && data?.ok && data.total_distance_km) {
        const totalKm = Number(data.total_distance_km);
        const legs: DispatchRouteLeg[] = Array.isArray(data.legs)
          ? data.legs.map((l: any) => ({
              from: String(l.from || ""),
              to: String(l.to || ""),
              distance_km: Number(l.distance_km || 0),
              is_return_leg: Boolean(l.is_return_leg),
            }))
          : [];
        setRouteLegs(legs);
        setToLoc(validStops.join(" → "));
        setDistanceKm(totalKm);
        updateVariationsForDistance(totalKm);
        setCalculationSource(
          `Multi-Stop (${validStops.length} Stops${includeReturn ? " + Return Leg" : ""}) = ${totalKm} KM`
        );
        toast({
          title: "Multi-Stop Distance Updated",
          description: `Chained route total: ${totalKm} KM across ${legs.length} legs.`,
        });
      } else {
        toast({
          title: "Route Notice",
          description: data?.error || "Could not auto-calculate one or more stop locations.",
          variant: "destructive",
        });
      }
    } catch (err) {
      console.warn("Multi-stop distance error:", err);
      toast({
        title: "Calculation Failed",
        description: "Failed to calculate multi-stop distance. You can enter total KM manually.",
        variant: "destructive",
      });
    } finally {
      setIsCalculatingDistance(false);
    }
  };

  const handleAddDispatchStop = () => {
    if (stops.length >= 10) return;
    hasUserEditedRouteRef.current = true;
    setStops((prev) => [...prev, { id: `ord-stop-${Date.now()}-${prev.length + 1}`, text: "", district: "", village: "" }]);
  };

  const handleRemoveDispatchStop = (id: string) => {
    if (stops.length <= 2) return;
    hasUserEditedRouteRef.current = true;
    const next = stops.filter((s) => s.id !== id);
    setStops(next);
    setToLoc(next.map((s) => s.text.trim()).filter(Boolean).join(" → "));
    setRouteLegs([]);
  };

  const handleMoveDispatchStop = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= stops.length) return;
    hasUserEditedRouteRef.current = true;
    const next = [...stops];
    [next[idx], next[target]] = [next[target], next[idx]];
    setStops(next);
    setToLoc(next.map((s) => s.text.trim()).filter(Boolean).join(" → "));
    setRouteLegs([]);
  };

  const handleUpdateDispatchStop = (id: string, patch: Partial<DispatchStopItem>) => {
    hasUserEditedRouteRef.current = true;
    hasUserEditedPricingRef.current = true;
    setStops((prev) => {
      const next = prev.map((s) => (s.id === id ? { ...s, ...patch } : s));
      setToLoc(next.map((s) => s.text.trim()).filter(Boolean).join(" → "));
      return next;
    });
  };

  // Auto-recalculate Multi-Stop distance when user explicitly switches One-Way vs Round-Trip
  useEffect(() => {
    if (!isMultiStop || tripTypeOverride === null) return;
    const validStops = stops.map((s) => s.text.trim()).filter(Boolean);
    if (!fromLoc.trim() || validStops.length < 2) return;
    const hasReturnNow = routeLegs.some((l) => l.is_return_leg);
    const shouldHaveReturn = tripTypeOverride === "round_trip";
    if (routeLegs.length === 0 || hasReturnNow !== shouldHaveReturn) {
      calculateMultiStopDistance(shouldHaveReturn);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripTypeOverride, isMultiStop]);

  // Debounced auto-calculate ONLY when user edits fromLoc/toLoc on Single Drop (or when fresh bot order has 0 KM & 0 fare)
  // Prevents opening a saved manual order from overwriting its saved KM, fare, or conditions!
  useEffect(() => {
    if (isMultiStop) return;
    if (
      !hasUserEditedRouteRef.current &&
      (Number(order.distance_km) > 0 ||
        Boolean(order.custom_fields?.manual_creation) ||
        order.custom_fields?.saved_total_fare != null ||
        Number(order.total_fare) > 0)
    ) {
      return;
    }
    const timer = setTimeout(() => {
      if (fromLoc.trim() && toLoc.trim()) {
        calculateDistance(fromLoc, toLoc);
      }
    }, 700);
    return () => clearTimeout(timer);
  }, [fromLoc, toLoc, isMultiStop]);

  const handleFromChange = (val: string) => {
    hasUserEditedRouteRef.current = true;
    hasUserEditedPricingRef.current = true;
    setFromLoc(val);
  };

  const handleToChange = (val: string) => {
    hasUserEditedRouteRef.current = true;
    hasUserEditedPricingRef.current = true;
    setToLoc(val);
  };

  const handleDistanceChange = (km: number) => {
    hasUserEditedPricingRef.current = true;
    setDistanceKm(km);
    updateVariationsForDistance(km);
  };

  // Sending state per vehicle category
  const [sendingCategory, setSendingCategory] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isBroadcastingCancel, setIsBroadcastingCancel] = useState(false);

  // All available groups (either loaded live from WhatsApp phone or configured from settings)
  const totalAvailableGroups = useMemo(() => {
    return livePhoneGroups !== null ? livePhoneGroups : driverGroups;
  }, [livePhoneGroups, driverGroups]);

  // Filtered groups by search query
  const displayedGroups = useMemo(() => {
    if (!groupSearchQuery.trim()) return totalAvailableGroups;
    const q = groupSearchQuery.toLowerCase();
    return totalAvailableGroups.filter((g) => g.name.toLowerCase().includes(q));
  }, [totalAvailableGroups, groupSearchQuery]);

  // Selected driver groups for dispatch
  const [selectedGroupIds, setSelectedGroupIds] = useState<Set<string>>(
    new Set(driverGroups.map((g) => g.chat_id || g.id).filter(Boolean))
  );

  // Driver Group Presets ("All", "My Group", "Second Group", "Third Group", etc.) — supports multi-select union!
  interface DriverGroupPreset {
    id: string;
    name: string;
    groupIds: string[];
  }
  const [groupPresets, setGroupPresets] = useState<DriverGroupPreset[]>([]);
  const [activePresetId, setActivePresetId] = useState<string>("all");
  const [activePresetIds, setActivePresetIds] = useState<Set<string>>(new Set());
  const [isAddingPreset, setIsAddingPreset] = useState(false);
  const [newPresetName, setNewPresetName] = useState("");
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [editingPresetName, setEditingPresetName] = useState("");
  const [savingPresets, setSavingPresets] = useState(false);

  useEffect(() => {
    if (livePhoneGroups === null) {
      setSelectedGroupIds(new Set(driverGroups.map((g) => g.chat_id || g.id).filter(Boolean)));
      setActivePresetId("all");
      setActivePresetIds(new Set());
    }
  }, [driverGroups, livePhoneGroups]);

  // Silently pre-load all WhatsApp phone groups on mount so "All", "My Group", "Other Groups" work immediately without manual Refresh
  useEffect(() => {
    let cancelled = false;
    async function preloadAllPhoneGroups() {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const token = session?.access_token;
        if (!token) return;
        let sessionIdParam = "";
        try {
          const { data: sessRow } = await supabase
            .schema("central_cab")
            .from("user_wsender_sessions")
            .select("session_id")
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          if (sessRow?.session_id) {
            sessionIdParam = `&sessionId=${encodeURIComponent(sessRow.session_id)}`;
          }
        } catch {
          // ignore
        }
        const res = await fetch(
          `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/wsender-sessions-central_cab?action=list-groups${sessionIdParam}&_t=${Date.now()}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
              apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
              "Content-Type": "application/json",
            },
          }
        );
        if (!res.ok || cancelled) return;
        const result = await res.json();
        const rawList: any[] = Array.isArray(result?.data)
          ? result.data
          : (result?.data && typeof result.data === "object" ? Object.values(result.data) : []);
        const mapped: DriverGroup[] = rawList
          .map((g: any) => {
            const idStr = typeof g?.id === "object"
              ? (g.id?._serialized || (g.id?.user && g.id?.server ? `${g.id.user}@${g.id.server}` : "") || "")
              : String(g?.id || "");
            const nameStr = typeof g?.name === "string" && g.name.trim()
              ? g.name.trim()
              : typeof g?.subject === "string" && g.subject.trim()
                ? g.subject.trim()
                : typeof g?.groupMetadata?.subject === "string" && g.groupMetadata.subject.trim()
                  ? g.groupMetadata.subject.trim()
                  : (idStr ? `Group (${idStr.replace("@g.us", "")})` : "WhatsApp Group");
            return { id: idStr, chat_id: idStr, name: nameStr };
          })
          .filter((g) => Boolean(g.chat_id && g.name));

        if (!cancelled && mapped.length > 0) {
          setLivePhoneGroups(mapped);
          // Keep default selection scoped to order's configured category groups (e.g. Rent-a-Car 5 groups) if available
          const categoryIds = new Set(driverGroups.map((g) => g.chat_id || g.id).filter(Boolean));
          if (categoryIds.size > 0) {
            setSelectedGroupIds(categoryIds);
            setActivePresetId("custom");
          }
        }
      } catch {
        // silent fallback to driverGroups
      }
    }
    preloadAllPhoneGroups();
    return () => {
      cancelled = true;
    };
  }, []);

  // Load saved group presets from central_cab.settings
  useEffect(() => {
    async function loadGroupPresets() {
      try {
        let query = supabase
          .schema("central_cab")
          .from("settings")
          .select("value")
          .eq("key", "cab_group_presets");

        if (user?.id) {
          query = query.eq("user_id", user.id);
        }

        const { data } = await query
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (Array.isArray(data?.value)) {
          setGroupPresets(data.value);
        }
      } catch (err) {
        console.warn("Could not load cab_group_presets:", err);
      }
    }
    loadGroupPresets();
  }, [user]);

  const persistGroupPresets = async (updated: DriverGroupPreset[]) => {
    setGroupPresets(updated);
    if (!user?.id) return;
    try {
      setSavingPresets(true);
      await supabase
        .schema("central_cab")
        .from("settings")
        .upsert(
          {
            user_id: user.id,
            key: "cab_group_presets",
            value: updated,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id,key" }
        );
    } catch (err) {
      console.warn("Failed to persist group presets:", err);
    } finally {
      setSavingPresets(false);
    }
  };

  const handleSelectAllGroups = () => {
    setSelectedGroupIds(new Set(totalAvailableGroups.map((g) => g.chat_id || g.id).filter(Boolean)));
    setActivePresetId("all");
    setActivePresetIds(new Set());
  };

  const handleClearGroups = () => {
    setSelectedGroupIds(new Set());
    setActivePresetId("custom");
    setActivePresetIds(new Set());
  };

  const handleApplyPreset = (preset: DriverGroupPreset) => {
    const nextActive = new Set(activePresetIds);
    if (nextActive.has(preset.id)) {
      nextActive.delete(preset.id);
    } else {
      nextActive.add(preset.id);
    }
    setActivePresetIds(nextActive);

    if (nextActive.size === 0) {
      setSelectedGroupIds(new Set());
      setActivePresetId("custom");
      return;
    }

    const validIds = new Set(totalAvailableGroups.map((g) => g.chat_id || g.id).filter(Boolean));
    const combined = new Set<string>();
    groupPresets.forEach((p) => {
      if (nextActive.has(p.id)) {
        p.groupIds.forEach((id) => {
          if (validIds.size === 0 || validIds.has(id)) {
            combined.add(id);
          }
        });
      }
    });
    setSelectedGroupIds(combined);
    setActivePresetId(nextActive.size === 1 ? Array.from(nextActive)[0] : "multi");
  };

  const handleSaveNewPreset = async () => {
    const trimmedName = newPresetName.trim();
    if (!trimmedName) {
      toast({ title: "Preset Name Required", description: "Please enter a name like My Group or Second Group.", variant: "destructive" });
      return;
    }
    if (selectedGroupIds.size === 0) {
      toast({ title: "No Groups Selected", description: "Please tick at least one driver group before saving a preset.", variant: "destructive" });
      return;
    }
    const newPreset: DriverGroupPreset = {
      id: `preset_${Date.now()}`,
      name: trimmedName,
      groupIds: Array.from(selectedGroupIds),
    };
    const updated = [...groupPresets, newPreset];
    await persistGroupPresets(updated);
    setActivePresetId(newPreset.id);
    setNewPresetName("");
    setIsAddingPreset(false);
    toast({ title: "Group Preset Saved!", description: `"${trimmedName}" (${newPreset.groupIds.length} groups) is ready for 1-click dispatch.` });
  };

  const handleRenamePreset = async (id: string) => {
    const trimmedName = editingPresetName.trim();
    if (!trimmedName) return;
    const updated = groupPresets.map((p) => (p.id === id ? { ...p, name: trimmedName } : p));
    await persistGroupPresets(updated);
    setEditingPresetId(null);
    setEditingPresetName("");
    toast({ title: "Preset Renamed", description: `Preset updated to "${trimmedName}".` });
  };

  const handleDeletePreset = async (id: string) => {
    const updated = groupPresets.filter((p) => p.id !== id);
    await persistGroupPresets(updated);
    if (activePresetId === id) setActivePresetId("custom");
    toast({ title: "Preset Removed" });
  };

  const handleFetchAllPhoneGroups = async () => {
    setIsLoadingPhoneGroups(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) throw new Error("Not authenticated");

      let sessionIdParam = "";
      try {
        const { data: sessRow } = await supabase
          .schema("central_cab")
          .from("user_wsender_sessions")
          .select("session_id")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (sessRow?.session_id) {
          sessionIdParam = `&sessionId=${encodeURIComponent(sessRow.session_id)}`;
        }
      } catch (e) {
        console.warn("Could not query user_wsender_sessions:", e);
      }

      const res = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/wsender-sessions-central_cab?action=list-groups${sessionIdParam}&_t=${Date.now()}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
            "Content-Type": "application/json",
          },
        }
      );

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to fetch groups from WhatsApp");
      }

      const result = await res.json();
      const rawList: any[] = Array.isArray(result?.data)
        ? result.data
        : (result?.data && typeof result.data === "object" ? Object.values(result.data) : []);

      const mapped: DriverGroup[] = rawList
        .map((g: any) => {
          const idStr = typeof g?.id === "object"
            ? (g.id?._serialized || (g.id?.user && g.id?.server ? `${g.id.user}@${g.id.server}` : "") || "")
            : String(g?.id || "");
          const nameStr = typeof g?.name === "string" && g.name.trim()
            ? g.name.trim()
            : typeof g?.subject === "string" && g.subject.trim()
              ? g.subject.trim()
              : typeof g?.groupMetadata?.subject === "string" && g.groupMetadata.subject.trim()
                ? g.groupMetadata.subject.trim()
                : (idStr ? `Group (${idStr.replace("@g.us", "")})` : "WhatsApp Group");
          return {
            id: idStr,
            chat_id: idStr,
            name: nameStr,
          };
        })
        .filter((g) => Boolean(g.chat_id && g.name));

      if (mapped.length > 0) {
        setLivePhoneGroups(mapped);
        setSelectedGroupIds(new Set(mapped.map((g) => g.chat_id || g.id)));
        setActivePresetId("all");
        toast({
          title: "All WhatsApp Groups Loaded",
          description: `Successfully loaded ${mapped.length} groups directly from WhatsApp device.`,
        });
      } else {
        toast({
          title: "No Groups Found",
          description: "WhatsApp returned 0 groups for this session.",
          variant: "destructive",
        });
      }
    } catch (err: any) {
      console.error("Failed to load WhatsApp groups:", err);
      toast({
        title: "Error Loading Groups",
        description: err.message || "Could not fetch WhatsApp groups from device.",
        variant: "destructive",
      });
    } finally {
      setIsLoadingPhoneGroups(false);
    }
  };

  // Build trip conditions label (strictly AC/Non-AC & Highroof/Flatroof mutually exclusive)
  const tripAttributesLabel = useMemo(() => {
    const list: string[] = [];
    if (isAc) list.push("AC");
    else if (isNonAc) list.push("Non-AC");
    if (isAnyVan) list.push("Any Van");
    else if (isHighroof) list.push("High Roof");
    else if (isFlatroof) list.push("Flat Roof");
    return list.join(" • ") || "Standard";
  }, [isAc, isNonAc, isAnyVan, isHighroof, isFlatroof]);

  // Build customer-provided driver facilities label (D-Accomm / D-Meals deductions)
  const driverFacilitiesLabel = useMemo(() => {
    const list: string[] = [];
    if (isDAccommodation) list.push("Driver Accommodation");
    if (isDMeals) list.push("Driver Meals");
    return list.join(" • ");
  }, [isDAccommodation, isDMeals]);

  // Build customer-paid tickets label (Highway Tickets / Parking Tickets)
  const ticketsLabel = useMemo(() => {
    const list: string[] = [];
    if (isHighwayTickets) list.push("Highway Tickets");
    if (isParkingTickets) list.push("Parking Tickets");
    return list.join(" • ");
  }, [isHighwayTickets, isParkingTickets]);

  // Helper to format route block for WhatsApp messages (supports both Single Drop & Multi-Stop legs + District labels before link)
  const buildRouteMessageBlock = () => {
    const validStops = stops.map((s) => s.text.trim()).filter(Boolean);
    const fromPrefix = fromDistrict && !fromLoc.toLowerCase().includes(fromDistrict.toLowerCase())
      ? `${fromDistrict}${fromVillage.trim() ? `, ${fromVillage.trim()}` : ""} — `
      : "";
    const toPrefix = toDistrict && !toLoc.toLowerCase().includes(toDistrict.toLowerCase())
      ? `${toDistrict}${toVillage.trim() ? `, ${toVillage.trim()}` : ""} — `
      : "";

    if (isMultiStop && validStops.length >= 2) {
      if (routeLegs.length > 0) {
        const legLines = routeLegs
          .map((l, i) => {
            const stopDir = !l.is_return_leg ? stops[i]?.direction : undefined;
            const dirTag = stopDir === "up" ? " ⬆️ (Up)" : stopDir === "down" ? " ⬇️ (Down)" : "";
            return l.is_return_leg
              ? `   ↩️ Return: ${l.from} → ${l.to} (${l.distance_km} km)`
              : `   ${i + 1}. ${l.from} → ${l.to} (${l.distance_km} km)${dirTag}`;
          })
          .join("\n");
        return `📍 *From:* ${fromPrefix}${fromLoc || "N/A"}\n🗺️ *Multi-Stop Route (${validStops.length} Stops):*\n${legLines}`;
      }
      const stopLines = stops
        .filter((s) => s.text.trim().length > 0)
        .map((s, i) => {
          const dirTag = s.direction === "up" ? " ⬆️ (Up)" : s.direction === "down" ? " ⬇️ (Down)" : "";
          return `   ${i + 1}. ${s.text.trim()}${dirTag}`;
        })
        .join("\n");
      return `📍 *From:* ${fromPrefix}${fromLoc || "N/A"}\n🗺️ *Stops (${validStops.length}):*\n${stopLines}`;
    }
    if (isRoundTrip && !isRentOrder) {
      return `📍 *From:* ${fromPrefix}${fromLoc || "N/A"}\n🏁 *To:* ${toPrefix}${toLoc || "N/A"}\n↩️ *Return:* ${fromPrefix}${fromLoc || "N/A"}`;
    }
    return `📍 *From:* ${fromPrefix}${fromLoc || "N/A"}\n🏁 *To:* ${toPrefix}${toLoc || "N/A"}`;
  };

  // Helper to build multi-stop custom_fields payload for DB persistence
  const buildMultiStopCustomFields = () => {
    const validStops = stops.filter((s) => s.text.trim().length > 0);
    return {
      is_multi_stop: isMultiStop,
      stops: isMultiStop
        ? validStops.map((s) => ({ text: s.text.trim(), district: s.district || "", village: s.village || "", direction: s.direction || undefined }))
        : [],
      route_legs: isMultiStop ? routeLegs : [],
      one_way_distance_km: isMultiStop
        ? Math.round(routeLegs.filter((l) => !l.is_return_leg).reduce((sum, l) => sum + l.distance_km, 0) * 10) / 10
        : null,
      return_leg: isMultiStop ? routeLegs.find((l) => l.is_return_leg) || null : null,
    };
  };

  // Effective total tour distance shown in Hire Information & Customer Summary:
  // - If Manual Total KM is entered, use it directly (full tour KM, never doubled)
  // - Else if Up & Down (Round Trip) on Single Drop, multiply one-way distanceKm by round_trip_multiplier (e.g. 50 -> 100 KM)
  // - Multi-Stop already includes the exact return leg in distanceKm
  const roundTripMultiplier = Number((pricingConfig._surcharges || DEFAULT_SURCHARGES).round_trip_multiplier) || 2;
  const effectiveTotalDistance = useMemo(() => {
    if (manualDistanceKm !== null) return Number(manualDistanceKm);
    const baseKm = Number(distanceKm) || 0;
    if (isRoundTrip && !isMultiStop && baseKm > 0) {
      return Math.round(baseKm * roundTripMultiplier * 10) / 10;
    }
    return baseKm;
  }, [manualDistanceKm, distanceKm, isRoundTrip, isMultiStop, roundTripMultiplier]);

  // Generate Hire Information Message
  const generateHireMessage = (vehicleCategory: string, variationName: string, fare: number) => {
    const dateStr = fromDate || "Today / Immediate";
    const dateLine =
      toDate && toDate !== "Same Day" && toDate !== "1 Day"
        ? fromDate.toLowerCase().includes(toDate.toLowerCase())
          ? fromDate
          : `${dateStr} (${toDate})`
        : dateStr;

    const vLower = vehicleCategory.toLowerCase();
    let vIcon = "🚗";
    if (vLower.includes("bike") || vLower.includes("motor")) vIcon = "🏍️";
    else if (vLower.includes("three") || vLower.includes("tuk")) vIcon = "🛺";
    else if (vLower.includes("van")) vIcon = "🚐";
    else if (vLower.includes("lorry") || vLower.includes("truck") || vLower.includes("dimo")) vIcon = "🚚";
    else if (vLower.includes("bus") || vLower.includes("coach") || vLower.includes("rosa")) vIcon = "🚌";

    const effectiveDist = effectiveTotalDistance;
    const rawFare = manualFareOverride !== null ? Number(manualFareOverride) : (Number(fare) || 0);
    const appliedDiscount = discountAmount !== null ? Math.max(0, Number(discountAmount) || 0) : 0;
    const effectiveFare = computeEffectiveFare(rawFare);
    const fareLine =
      appliedDiscount > 0
        ? `💵 *Original Fare:* Rs ${rawFare.toLocaleString("en-US")}\n🏷️ *Discount:* -Rs ${appliedDiscount.toLocaleString("en-US")}\n💰 *Final Fare:* Rs ${effectiveFare.toLocaleString("en-US")}`
        : `💰 *Fare:* Rs ${Number(effectiveFare || 0).toLocaleString("en-US")}`;
    const extraKmVal =
      manualExtraKmOverride !== null
        ? manualExtraKmOverride
        : extraKmRateOverride !== null
        ? extraKmRateOverride
        : calculatedExtraKmRate;

    const facilityLine = driverFacilitiesLabel ? `\n🏨 *Facility:* ${driverFacilitiesLabel}` : "";
    const ticketsLine = ticketsLabel ? `\n🎫 *Tickets (Customer Pays):* ${ticketsLabel}` : "";
    const paxLine = pax.trim() ? `\n👥 *Pax:* ${pax.trim()}` : "";
    const notesLine = specialInstructions.trim() ? `\n📝 *Note:* ${specialInstructions.trim()}` : "";
    const routeBlock = buildRouteMessageBlock();
    const vehicleLabel = variationName ? `${vehicleCategory} (${variationName})` : vehicleCategory;

    if (isRentOrder) {
      const rentLocation = fromLoc.trim() || order.pickup_address || "N/A";
      const activeCatCfg: any = pricingConfig[activeCategoryMeta.settingsKey] || {};
      const selModelObj: any = (activeCatCfg.models || []).find((m: any) => (m.id || m.name) === selectedVarIds[activeVehicleCategory]);
      const perDayKmVal = manualDistanceKm !== null
        ? manualDistanceKm
        : Number(selModelObj?.rent_per_day_km ?? activeCatCfg.rent_per_day_km ?? 100);
      const rentExtraKmVal = manualExtraKmOverride !== null
        ? manualExtraKmOverride
        : Number(selModelObj?.rent_extra_km_rate ?? activeCatCfg.rent_extra_km_rate ?? extraKmVal ?? 0);
      const rentDepositVal = manualDeposit !== null
        ? manualDeposit
        : Number(selModelObj?.rent_deposit ?? activeCatCfg.rent_deposit ?? 0);
      const depositLine = rentDepositVal > 0 ? `\n🏦 *Deposit:* Rs ${Number(rentDepositVal).toLocaleString("en-US")}` : "";
      const dailyRateCfg = Number(selModelObj?.rent_daily_rate ?? activeCatCfg.rent_daily_rate ?? 0);
      const grossBeforeSlab = manualFareOverride === null && dailyRateCfg > 0 ? rentDays * dailyRateCfg : rawFare;
      const slabDiscountVal = manualFareOverride === null && grossBeforeSlab > rawFare ? grossBeforeSlab - rawFare : 0;
      const totalRentDiscount = slabDiscountVal + appliedDiscount;
      const perDayFareVal =
        manualPerDayFare !== null
          ? manualPerDayFare
          : manualFareOverride !== null
            ? (rentDays > 0 ? Math.round(rawFare / rentDays) : rawFare)
            : (dailyRateCfg > 0 ? dailyRateCfg : (rentDays > 0 ? Math.round(rawFare / rentDays) : rawFare));
      const discountLine = `🏷️ *Discount:* ${totalRentDiscount > 0 ? `-Rs ${totalRentDiscount.toLocaleString("en-US")}` : "Rs 0"}`;
      const rentFareBlock = `💵 *Per Day Charge:* Rs ${perDayFareVal.toLocaleString("en-US")}\n📅 *Days:* ${rentDays} ${rentDays === 1 ? "Day" : "Days"}\n${discountLine}\n💰 *Total Fare:* Rs ${Number(effectiveFare || 0).toLocaleString("en-US")}${depositLine}`;
      return `🔴🟠🟢 *Ceylon Central Cabs* 🚖
*රියදුරු රහිතව වාහනයක් අවශ්‍යයි*
🚗 *Rent a Car (Self Drive)*
━━━━━━━━━━━━━━━━━━━━
📌 *Order Code:* #${order.order_code}
📍 *Location:* ${rentLocation}
📅 *Date / Duration:* ${dateLine} (${rentDays} ${rentDays === 1 ? "Day" : "Days"})
🛣️ *Per Day KM:* ${perDayKmVal} KM
${vIcon} *Vehicle Required:* ${vehicleLabel}${paxLine}
${rentFareBlock}
➕ *Extra per KM:* Rs ${Number(rentExtraKmVal || 0).toLocaleString("en-US")}${notesLine}
👤 *Customer:* ${order.customer_name}
📞 *Hotline:* 0775996191
━━━━━━━━━━━━━━━━━━━━
💰 *Commission:* 10%
━━━━━━━━━━━━━━━━━━━━
📸 මේ සඳහා වාහනය ඉදිරිපත් කළ හැකි නම්, ඔබගේ වාහනයේ ඡායාරූපයක් Hotline අංකයට (0775996191) WhatsApp කරන්න. ${vIcon}💨`;
    }

    let serviceHeader = "🔴🟠🟢*Ceylon Central Cabs* 🚖\n*රියදුරු සහිතව වාහනයක් අවශ්‍යයි*";
    if (isDriverHireOrder) {
      serviceHeader = "🔴🟠🟢*Ceylon Central Cabs* 🚖\n👨‍✈️ *රියදුරු පමණක් අවශ්‍යයි (Driver Hire)*";
    } else if (vLower.includes("bike") || vLower.includes("motor") || vLower.includes("three") || vLower.includes("tuk")) {
      serviceHeader = `🔴🟠🟢*Ceylon Central Cabs* 🚖\n*රියදුරු සහිතව වාහනයක් අවශ්‍යයි (${vehicleCategory})*`;
    }

    const hireTripTypeLine = effectiveTripMode === "round_trip"
      ? "🗺️ *Trip Type:* Round Trip (වට සංචාරය / Tour)"
      : effectiveTripMode === "up_and_down"
        ? "🔄 *Trip Type:* Up & Down (යාමට සහ ඒමට)"
        : "➡️ *Trip Type:* One-Way (Drop / යාමට පමණි)";

    return `${serviceHeader}
━━━━━━━━━━━━━━━━━━━━
📌 *Order Code:* #${order.order_code}
${hireTripTypeLine}
${routeBlock}
📅 *Date / Time:* ${dateLine}
🛣️ *Distance:* ${effectiveDist} KM
${vIcon} *Vehicle Required:* ${vehicleLabel}${paxLine}
${fareLine}
➕ *Extra per KM:* Rs ${Number(extraKmVal || 0).toLocaleString("en-US")}
📋 *Trip Conditions:* ${tripAttributesLabel}${facilityLine}${ticketsLine}${notesLine}
👤 *Customer:* ${order.customer_name}
📞 *Hotline:* 0775996191
━━━━━━━━━━━━━━━━━━━━
💰 *Commission:* 10%
━━━━━━━━━━━━━━━━━━━━
📸 මෙම ගමන යාමට හැකිනම්, ඔබගේ වාහනයේ ඡායාරූපයක් Hotline අංකයට (0775996191) WhatsApp කරන්න. ${vIcon}💨`;
  };

  const validateRequiredDistricts = (): boolean => {
    if (!fromDistrict) {
      toast({
        title: "Pickup District Required",
        description: "Please select the Pickup District (දිස්ත්‍රික්කය) before proceeding.",
        variant: "destructive",
      });
      return false;
    }
    if (!isMultiStop && !order.service_type?.includes("rent") && !toDistrict) {
      toast({
        title: "Drop-off District Required",
        description: "Please select the Drop-off District (දිස්ත්‍රික්කය) before proceeding.",
        variant: "destructive",
      });
      return false;
    }
    return true;
  };

  // Standalone Save (saves all current booking details to DB silently without sending WhatsApp to customer)
  const [isSavingOnly, setIsSavingOnly] = useState(false);
  const handleSaveOnly = async (
    vehicleCategory: string,
    variationName: string,
    fare: number
  ) => {
    try {
      setIsSavingOnly(true);
      const effectiveDist = effectiveTotalDistance;
      const effectiveFare = computeEffectiveFare(fare);
      const extraKmVal =
        manualExtraKmOverride !== null
          ? manualExtraKmOverride
          : extraKmRateOverride !== null
          ? extraKmRateOverride
          : calculatedExtraKmRate;
      const combinedScheduledTime =
        toDate && toDate !== "Same Day" && toDate !== "1 Day"
          ? fromDate.toLowerCase().includes(toDate.toLowerCase())
            ? fromDate
            : `${fromDate} (${toDate})`
          : fromDate;
      const vehicleLabel = variationName ? `${vehicleCategory} (${variationName})` : vehicleCategory;
      const selectedModelIdForSave = selectedVarIds[activeVehicleCategory] || null;

      const { error: saveErr } = await supabase
        .schema("central_cab")
        .from("orders")
        .update({
          pickup_address: fromLoc,
          dropoff_address: toLoc,
          distance_km: effectiveDist,
          scheduled_time: combinedScheduledTime,
          trip_type: isRoundTrip ? "round_trip" : "one_way",
          total_fare: effectiveFare,
          vehicle_type: vehicleLabel,
          special_instructions: specialInstructions.trim() || null,
          custom_fields: {
            ...(order.custom_fields || {}),
            vehicle_model_id: selectedModelIdForSave,
            vehicle_variation_name: variationName || null,
            system_distance_km: Number(distanceKm) || 0,
            extra_km_rate: extraKmVal,
            manual_distance_km: manualDistanceKm,
            manual_fare: manualFareOverride,
            manual_extra_km: manualExtraKmOverride,
            discount_amount: discountAmount,
            rent_days: isRentOrder ? rentDays : undefined,
            rent_deposit: isRentOrder ? manualDeposit : undefined,
            pax: pax.trim() || null,
            saved_total_fare: effectiveFare,
            saved_distance_km: effectiveDist,
            scheduled_start_date: fromDate || null,
            scheduled_end_date: toDate && toDate !== "Same Day" && toDate !== "1 Day" ? toDate : null,
            is_ac: isAc,
            is_non_ac: isNonAc,
            is_highroof: isHighroof,
            is_flatroof: isFlatroof,
            is_any_van: isAnyVan,
            is_single_day: isSingleDay,
            is_more_day: isMoreDay,
            multi_day_nights: isMoreDay ? Math.max(1, Number(multiDayNights) || 1) : 0,
            is_mountain_area: isMountainArea,
            is_country_area: isCountryArea,
            is_peak_season: isPeakSeason,
            is_d_accommodation: isDAccommodation,
            is_d_meals: isDMeals,
            is_highway_tickets: isHighwayTickets,
            is_parking_tickets: isParkingTickets,
            pickup_district: fromDistrict || null,
            pickup_village: fromVillage.trim() || null,
            dropoff_district: toDistrict || null,
            dropoff_village: toVillage.trim() || null,
            ...buildMultiStopCustomFields(),
          },
          updated_at: new Date().toISOString(),
        })
        .eq("id", order.id);

      if (saveErr) throw saveErr;

      setIsLockedForEdit(true);
      toast({
        title: "✅ Saved Successfully!",
        description: `Order #${order.order_code} (${effectiveDist} KM • Rs ${Number(effectiveFare).toLocaleString("en-US")}) saved and locked.`,
      });
      onOrderUpdated();
    } catch (err: any) {
      toast({
        title: "Save Failed",
        description: err.message || "Could not save booking details.",
        variant: "destructive",
      });
    } finally {
      setIsSavingOnly(false);
    }
  };

  // Save ALL current booking details to DB AND send WhatsApp summary to Customer(s)
  const openSendCustomerModal = (
    vehicleCategory: string,
    variationName: string,
    fare: number
  ) => {
    if (!validateRequiredDistricts()) return;
    const defaultPhone = (order.whatsapp_phone || order.customer_phone || "").trim();
    setCustomerSendNumbers([defaultPhone]);
    setSendCustomerMode(order.custom_fields?.saved_and_sent_to_customer ? "duplicate" : "update");
    setPendingSendPayload({ vehicleCategory, variationName, fare });
    setShowSendCustomerModal(true);
  };

  const handleSendToCustomer = async (
    vehicleCategory: string,
    variationName: string,
    fare: number,
    targetPhones?: string[],
    mode: "update" | "duplicate" = "update"
  ) => {
    if (!validateRequiredDistricts()) return;
    const phonesToSend = (targetPhones && targetPhones.length > 0
      ? targetPhones
      : [(order.whatsapp_phone || order.customer_phone || "").trim()]
    )
      .map((p) => p.trim())
      .filter((p) => p.length > 0);

    if (phonesToSend.length === 0) {
      toast({
        title: "Customer Phone Missing",
        description: "Please enter at least one valid WhatsApp phone number.",
        variant: "destructive",
      });
      return;
    }

    try {
      setIsSendingCustomer(true);

      const dateStr = fromDate || "Today / Immediate";
      const dateLine =
        toDate && toDate !== "Same Day" && toDate !== "1 Day"
          ? fromDate.toLowerCase().includes(toDate.toLowerCase())
            ? fromDate
            : `${dateStr} (${toDate})`
          : dateStr;

      const vLower = vehicleCategory.toLowerCase();
      let vIcon = "🚗";
      if (vLower.includes("bike") || vLower.includes("motor")) vIcon = "🏍️";
      else if (vLower.includes("three") || vLower.includes("tuk")) vIcon = "🛺";
      else if (vLower.includes("van")) vIcon = "🚐";
      else if (vLower.includes("lorry") || vLower.includes("truck") || vLower.includes("dimo")) vIcon = "🚚";
      else if (vLower.includes("bus") || vLower.includes("coach") || vLower.includes("rosa")) vIcon = "🚌";

      const effectiveDist = effectiveTotalDistance;
      const rawFareForCust = manualFareOverride !== null ? Number(manualFareOverride) : (Number(fare) || 0);
      const appliedDiscountForCust = discountAmount !== null ? Math.max(0, Number(discountAmount) || 0) : 0;
      const effectiveFare = computeEffectiveFare(rawFareForCust);
      const extraKmVal =
        manualExtraKmOverride !== null
          ? manualExtraKmOverride
          : extraKmRateOverride !== null
          ? extraKmRateOverride
          : calculatedExtraKmRate;

      const combinedScheduledTime =
        toDate && toDate !== "Same Day" && toDate !== "1 Day"
          ? fromDate.toLowerCase().includes(toDate.toLowerCase())
            ? fromDate
            : `${fromDate} (${toDate})`
          : fromDate;

      const vehicleLabel = variationName ? `${vehicleCategory} (${variationName})` : vehicleCategory;
      const selectedModelIdForSave = selectedVarIds[activeVehicleCategory] || null;

      const updatedCustomFields = {
        ...(order.custom_fields || {}),
        vehicle_model_id: selectedModelIdForSave,
        vehicle_variation_name: variationName || null,
        system_distance_km: Number(distanceKm) || 0,
        extra_km_rate: extraKmVal,
        manual_distance_km: manualDistanceKm,
        manual_fare: manualFareOverride,
        manual_extra_km: manualExtraKmOverride,
        discount_amount: discountAmount,
        rent_days: isRentOrder ? rentDays : undefined,
        rent_deposit: isRentOrder ? manualDeposit : undefined,
        pax: pax.trim() || null,
        saved_and_sent_to_customer: true,
        customer_sent_count: phonesToSend.length,
        customer_sent_phones: phonesToSend,
        sent_to_customer_at: new Date().toISOString(),
        is_ac: isAc,
        is_non_ac: isNonAc,
        is_highroof: isHighroof,
        is_flatroof: isFlatroof,
        is_any_van: isAnyVan,
        is_single_day: isSingleDay,
        is_more_day: isMoreDay,
        multi_day_nights: isMoreDay ? Math.max(1, Number(multiDayNights) || 1) : 0,
        is_mountain_area: isMountainArea,
        is_country_area: isCountryArea,
        is_peak_season: isPeakSeason,
        is_d_accommodation: isDAccommodation,
        is_d_meals: isDMeals,
        is_highway_tickets: isHighwayTickets,
        is_parking_tickets: isParkingTickets,
        pickup_district: fromDistrict || null,
        pickup_village: fromVillage.trim() || null,
        dropoff_district: toDistrict || null,
        dropoff_village: toVillage.trim() || null,
        ...buildMultiStopCustomFields(),
      };

      let activeOrderCode = order.order_code;

      // 1. MANDATORY SAVE to database BEFORE sending to customer (either update current OR insert duplicate)
      if (mode === "duplicate") {
        const baseOrderCode = String(order.order_code || "").replace(/-\d+$/, "").trim();
        const { data: existingDupes } = await supabase
          .schema("central_cab")
          .from("orders")
          .select("order_code")
          .ilike("order_code", `${baseOrderCode}-%`);

        let maxSuffix = 0;
        for (const row of existingDupes || []) {
          const m = String(row.order_code || "").match(/-(\d+)$/);
          if (m) {
            const n = parseInt(m[1], 10);
            if (n > maxSuffix) maxSuffix = n;
          }
        }
        activeOrderCode = `${baseOrderCode}-${maxSuffix + 1}`;

        const { error: dupErr } = await supabase
          .schema("central_cab")
          .from("orders")
          .insert({
            user_id: user?.id || (order as any).user_id,
            order_code: activeOrderCode,
            service_type: order.service_type,
            booking_type: order.booking_type || "schedule",
            customer_name: order.customer_name,
            customer_phone: order.customer_phone,
            whatsapp_phone: (order as any).whatsapp_phone || order.customer_phone,
            trip_type: isRoundTrip ? "round_trip" : "one_way",
            pickup_address: fromLoc,
            dropoff_address: toLoc,
            distance_km: effectiveDist,
            scheduled_time: combinedScheduledTime,
            total_fare: effectiveFare,
            vehicle_type: vehicleLabel,
            special_instructions: specialInstructions.trim() || null,
            status: "pending",
            custom_fields: {
              ...updatedCustomFields,
              duplicated_from_order_code: order.order_code,
              assigned_driver_name: undefined,
              assigned_driver_phone: undefined,
              assigned_vehicle_number: undefined,
              assigned_driver_license_url: undefined,
            },
          });
        if (dupErr) throw dupErr;
      } else {
        const { error: saveErr } = await supabase
          .schema("central_cab")
          .from("orders")
          .update({
            pickup_address: fromLoc,
            dropoff_address: toLoc,
            distance_km: effectiveDist,
            scheduled_time: combinedScheduledTime,
            total_fare: effectiveFare,
            vehicle_type: vehicleLabel,
            special_instructions: specialInstructions.trim() || null,
            custom_fields: updatedCustomFields,
            updated_at: new Date().toISOString(),
          })
          .eq("id", order.id);

        if (saveErr) throw saveErr;
      }

      // 2. SEND WhatsApp booking summary to customer (Full Sinhala Format)
      const fromDisplaySi = [fromDistrict, fromVillage.trim()].filter(Boolean).join(", ") || fromLoc || "N/A";
      const toDisplaySi = [toDistrict, toVillage.trim()].filter(Boolean).join(", ") || toLoc || "N/A";
      const validStopsSi = stops.map((s) => s.text.trim()).filter(Boolean);
      const routeSectionSi = isRentOrder
        ? `📍 *ස්ථානය:* ${fromDisplaySi}`
        : isMultiStop && validStopsSi.length >= 2
          ? `📍 *පිටත්වීම:* ${fromDisplaySi}\n🗺️ *ගමන් නැවතුම්:*\n${stops.filter((s) => s.text.trim().length > 0).map((s, idx) => {
              const dirTag = s.direction === "up" ? " ⬆️ (Up)" : s.direction === "down" ? " ⬇️ (Down)" : "";
              return `   ${idx + 1}. ${s.text.trim()}${dirTag}`;
            }).join("\n")}${isRoundTrip ? `\n↩️ *නැවත පැමිණීම:* ${fromDisplaySi}` : ""}`
          : isRoundTrip
            ? `📍 *පිටත්වීම:* ${fromDisplaySi}\n🏁 *ගමනාන්තය:* ${toDisplaySi}\n↩️ *නැවත පැමිණීම:* ${fromDisplaySi}`
            : `📍 *පිටත්වීම:* ${fromDisplaySi}\n🏁 *ගමනාන්තය:* ${toDisplaySi}`;

      const endDateLineSi =
        !isRentOrder && toDate && toDate !== "Same Day" && toDate !== "1 Day"
          ? `\n📅 *ගමන අවසන් වන දිනය:* ${toDate}`
          : isRentOrder
            ? `\n📅 *දින ගණන:* ${rentDays} ${rentDays === 1 ? "දිනයක්" : "දින"}`
            : "";

      const paxLineSi = pax.trim() ? `\n👥 *මගීන් සංඛ්‍යාව:* ${pax.trim()}` : "";
      const notesLineSi = specialInstructions.trim() ? `\n📝 *විශේෂ සටහන:* ${specialInstructions.trim()}` : "";
      const activeCatCfgCust: any = pricingConfig[activeCategoryMeta.settingsKey] || {};
      const selModelObjCust: any = (activeCatCfgCust.models || []).find((m: any) => (m.id || m.name) === selectedVarIds[activeVehicleCategory]);
      const dailyRateCust = Number(selModelObjCust?.rent_daily_rate ?? activeCatCfgCust.rent_daily_rate ?? 0);
      const grossCustBeforeSlab = manualFareOverride === null && dailyRateCust > 0 ? rentDays * dailyRateCust : rawFareForCust;
      const slabDiscountCust = manualFareOverride === null && grossCustBeforeSlab > rawFareForCust ? grossCustBeforeSlab - rawFareForCust : 0;
      const totalRentDiscountCust = slabDiscountCust + appliedDiscountForCust;
      const perDayFareCust =
        manualPerDayFare !== null
          ? manualPerDayFare
          : manualFareOverride !== null
            ? (rentDays > 0 ? Math.round(rawFareForCust / rentDays) : rawFareForCust)
            : (dailyRateCust > 0 ? dailyRateCust : (rentDays > 0 ? Math.round(rawFareForCust / rentDays) : rawFareForCust));
      const rentDepositCust = isRentOrder
        ? (manualDeposit !== null ? manualDeposit : Number(selModelObjCust?.rent_deposit ?? activeCatCfgCust.rent_deposit ?? 0))
        : 0;
      const depositLineSi = isRentOrder && rentDepositCust > 0
        ? `\n🏦 *ආරක්ෂක තැන්පතුව (Deposit):* රු. ${Number(rentDepositCust).toLocaleString("en-US")}`
        : "";

      const fareBlockSi = isRentOrder
        ? `💵 *දිනක ගාස්තුව:* රු. ${perDayFareCust.toLocaleString("en-US")}\n🏷️ *විශේෂ වට්ටම:* රු. ${totalRentDiscountCust.toLocaleString("en-US")}\n💰 *මුළු ගාස්තුව:* රු. ${effectiveFare.toLocaleString("en-US")}/=${depositLineSi}`
        : appliedDiscountForCust > 0
          ? `💵 *මුල් ගාස්තුව:* රු. ${rawFareForCust.toLocaleString("en-US")}\n🏷️ *විශේෂ වට්ටම:* රු. ${appliedDiscountForCust.toLocaleString("en-US")}\n💰 *අවසාන ගාස්තුව:* රු. ${effectiveFare.toLocaleString("en-US")}/=`
          : `💰 *අවසාන ගාස්තුව:* රු. ${effectiveFare.toLocaleString("en-US")}/=`;

      let facilitiesSectionSi = "";
      if (!isRentOrder) {
        const vehFacItems: string[] = [];
        if (isAc) vehFacItems.push("▪️ වායුසමීකරණය (A/C)");
        else if (isNonAc) vehFacItems.push("▪️ වායුසමීකරණය රහිත (Non-A/C)");
        if (isAnyVan) vehFacItems.push("▪️ Any Van (High / Flat Roof)");
        else if (isHighroof) vehFacItems.push("▪️ උස වහලය (High Roof)");
        else if (isFlatroof) vehFacItems.push("▪️ සාමාන්‍ය වහලය (Flat Roof)");

        const drvFacItems: string[] = [];
        if (isDAccommodation) drvFacItems.push("▪️ නවාතැන් පහසුකම්");
        if (isDMeals) drvFacItems.push("▪️ ආහාරපාන");

        const custTicketItems: string[] = [];
        if (isHighwayTickets) custTicketItems.push("▪️ අධිවේගී මාර්ග ගාස්තු");
        if (isParkingTickets) custTicketItems.push("▪️ වාහන නැවැත්වීමේ ගාස්තු");

        const blocks: string[] = [];
        if (vehFacItems.length > 0) blocks.push(`${vIcon} *වාහනයේ පහසුකම්*\n${vehFacItems.join("\n")}`);
        if (drvFacItems.length > 0) blocks.push(`🏨 *රියදුරු සඳහා සැපයිය යුතු පහසුකම් (අනිවාර්ය නැත)*\n${drvFacItems.join("\n")}`);
        if (custTicketItems.length > 0) blocks.push(`🎫 *පාරිභෝගිකයා විසින් ගෙවිය යුතු අමතර ගාස්තු (අනිවාර්ය වේ)*\n${custTicketItems.join("\n")}`);
        if (blocks.length > 0) {
          facilitiesSectionSi = `\n━━━━━━━━━━━━━━━━\n📋 *පහසුකම් හා කොන්දේසි*\n━━━━━━━━━━━━━━━━\n${blocks.join("\n")}`;
        }
      }

      const tripTypeLabelSi = effectiveTripMode === "round_trip"
        ? "🗺️ *ගමන් වාරය:* Round Trip (වට සංචාරය)"
        : effectiveTripMode === "up_and_down"
          ? "🔄 *ගමන් වාරය:* යාමට සහ ඒමට (Up & Down)"
          : "➡️ *ගමන් වාරය:* යාමට පමණි (One-Way)";
      const tripTypeHeaderSi = isRentOrder
        ? "මෙය රියදුරු රහිත ගමන් වාරයකි (Rent a Car)"
        : isDriverHireOrder
          ? `මෙය රියදුරු පමණක් සහිත ගමන් වාරයකි\n${tripTypeLabelSi}`
          : `මෙය රියදුරු සහිත ගමන් වාරයකි\n${tripTypeLabelSi}`;

      const customerSummaryMsg = `🔴🟠🟢 Ceylon Central Cabs 🚖
 ලි.ප. අංකය PV245240
━━━━━━━━━━━━━━━━
${tripTypeHeaderSi}
━━━━━━━━━━━━━━━━
📌 *වෙන්කිරීමේ අංකය:* #${activeOrderCode}
${routeSectionSi}
📅 *පිටත්වන දිනය:* ${dateStr}${endDateLineSi}
🛣️ *${isRentOrder ? "දිනකට ගමන් දුර:" : "මුළු ගමන් දුර:"}* ${effectiveDist} KM
${vIcon} *වාහනය:* ${variationName ? variationName.toUpperCase() : vehicleCategory.toUpperCase()}${paxLineSi}
━━━━━━━━━━━━━━━━
*ගාස්තු විස්තර*
━━━━━━━━━━━━━━━
${fareBlockSi}
➕ *අමතර කිලෝමීටරයකට:* රු. ${Number(extraKmVal || 0).toLocaleString("en-US")}${facilitiesSectionSi}${notesLineSi}

✅ ඉහත මිල ගණන් හා කොන්දේසි සඳහා ඔබ එකඟ නම්, ඔබගේ ගමන සඳහා රියදුරෙකු වෙන් කිරීමට *OK* ලෙස පිළිතුරක් එවන්න. ස්තූතියි!

📞 *Office Hotline:* 077 599 6191`;

      for (const phone of phonesToSend) {
        const { error } = await supabase.functions.invoke("send-whatsapp-central_cab", {
          body: {
            to: phone,
            message: customerSummaryMsg,
          },
        });
        if (error) throw error;
      }

      // 2.5 If Duplicate order was created, also notify Admin WhatsApp so Admin receives the new duplicate hire
      if (mode === "duplicate") {
        try {
          let sysQuery = supabase
            .schema("central_cab")
            .from("settings")
            .select("value")
            .eq("key", "cab_system_settings");
          if (user?.id) sysQuery = sysQuery.eq("user_id", user.id);
          const { data: sysData } = await sysQuery.order("updated_at", { ascending: false }).limit(1).maybeSingle();
          const sysVal: any = sysData?.value || {};
          const adminTargets = new Set<string>();
          if (sysVal.admin_whatsapp_number) adminTargets.add(String(sysVal.admin_whatsapp_number).trim());
          if (isRentOrder && sysVal.rent_admin_number) adminTargets.add(String(sysVal.rent_admin_number).trim());
          if (!isRentOrder && !isDriverHireOrder && sysVal.hire_admin_number) adminTargets.add(String(sysVal.hire_admin_number).trim());
          if (isDriverHireOrder && sysVal.driver_hire_admin_number) adminTargets.add(String(sysVal.driver_hire_admin_number).trim());
          if (Array.isArray(sysVal.admin_whatsapp_numbers)) {
            sysVal.admin_whatsapp_numbers.forEach((n: any) => {
              if (n && String(n).trim()) adminTargets.add(String(n).trim());
            });
          }
          const dupAdminMsg = `📋 *[DUPLICATE HIRE CREATED - #${activeOrderCode}]*\n👤 *Customer:* ${order.customer_name || "Guest"} (${phonesToSend.join(", ")})\n🚗 *Vehicle:* ${vehicleLabel}\n💰 *Fare:* Rs ${Number(effectiveFare || 0).toLocaleString("en-US")}\n📍 *Route:* ${fromLoc || "N/A"}${!isRentOrder && toLoc ? ` → ${toLoc}` : ""}\n📅 *Date:* ${dateLine}`;
          for (const adm of adminTargets) {
            if (!adm) continue;
            await supabase.functions.invoke("send-whatsapp-central_cab", {
              body: { to: adm, message: dupAdminMsg },
            }).catch((e) => console.warn("Duplicate admin alert warning:", e));
          }
        } catch (dupAdminErr) {
          console.warn("Failed to notify admin for duplicate order:", dupAdminErr);
        }
      }

      // 3. LOCK order against accidental edits (requires explicit permission dialog to edit again)
      setIsLockedForEdit(true);
      setShowSendCustomerModal(false);

      toast({
        title: mode === "duplicate" ? `✅ Duplicate #${activeOrderCode} Created & Sent!` : "✅ Saved & Sent to Customer!",
        description: `Order #${activeOrderCode} saved & sent to ${phonesToSend.join(", ")}.`,
      });
      onOrderUpdated();
    } catch (err: any) {
      toast({
        title: "Failed to Save & Send to Customer",
        description: err.message || "Could not save order or send WhatsApp summary to customer.",
        variant: "destructive",
      });
    } finally {
      setIsSendingCustomer(false);
    }
  };

  // Save changes to database and notify customer of the update
  const handleSaveDetails = async () => {
    try {
      setIsSaving(true);
      const baseFare =
        categoryPrices[activeVehicleCategory] ||
        categoryVariations[activeVehicleCategory]?.find(
          (v) => v.id === selectedVarIds[activeVehicleCategory]
        )?.price ||
        order.total_fare ||
        0;

      const activeFare = computeEffectiveFare(baseFare);
      const effectiveDist = effectiveTotalDistance;
      const effectiveExtraKm = manualExtraKmOverride !== null ? Number(manualExtraKmOverride) : effectiveExtraKmRate;

      const combinedScheduledTime =
        toDate && toDate !== "Same Day" && toDate !== "1 Day"
          ? fromDate.toLowerCase().includes(toDate.toLowerCase())
            ? fromDate
            : `${fromDate} (${toDate})`
          : fromDate;

      const selectedModelIdForSave = selectedVarIds[activeVehicleCategory] || null;
      const selectedVarObj = selectedModelIdForSave
        ? (categoryVariations[activeVehicleCategory] || []).find((v) => v.id === selectedModelIdForSave)
        : undefined;

      const { error } = await supabase
        .schema("central_cab")
        .from("orders")
        .update({
          pickup_address: fromLoc,
          dropoff_address: toLoc,
          distance_km: effectiveDist,
          scheduled_time: combinedScheduledTime,
          total_fare: activeFare,
          custom_fields: {
            ...(order.custom_fields || {}),
            vehicle_model_id: selectedModelIdForSave,
            vehicle_variation_name: selectedVarObj?.name || null,
            system_distance_km: Number(distanceKm) || 0,
            extra_km_rate: effectiveExtraKm,
            manual_distance_km: manualDistanceKm,
            manual_fare: manualFareOverride,
            manual_extra_km: manualExtraKmOverride,
            discount_amount: discountAmount,
            rent_days: isRentOrder ? rentDays : undefined,
            pax: pax.trim() || null,
            is_ac: isAc,
            is_non_ac: isNonAc,
            is_highroof: isHighroof,
            is_flatroof: isFlatroof,
            is_any_van: isAnyVan,
            is_single_day: isSingleDay,
            is_more_day: isMoreDay,
            multi_day_nights: isMoreDay ? Math.max(1, Number(multiDayNights) || 1) : 0,
            is_mountain_area: isMountainArea,
            is_country_area: isCountryArea,
            is_peak_season: isPeakSeason,
            is_d_accommodation: isDAccommodation,
            is_d_meals: isDMeals,
            is_highway_tickets: isHighwayTickets,
            is_parking_tickets: isParkingTickets,
            pickup_district: fromDistrict || null,
            pickup_village: fromVillage.trim() || null,
            dropoff_district: toDistrict || null,
            dropoff_village: toVillage.trim() || null,
            ...buildMultiStopCustomFields(),
          },
          updated_at: new Date().toISOString(),
        })
        .eq("id", order.id);

      if (error) throw error;

      // Automatically notify customer of updated route & booking details
      const cleanCustomerPhone = (order.whatsapp_phone || order.customer_phone || "").trim();
      if (cleanCustomerPhone) {
        const routeBlock = buildRouteMessageBlock();
        const updateMessage = `🔴🟠🟢*Ceylon Central Cabs* 🚖\n━━━━━━━━━━━━━━━━━━━━\n🆔 *Order Code:* #${order.order_code}\n${routeBlock}\n📅 *Date / Time:* ${combinedScheduledTime || "Immediate (Now)"}\n🛣️ *Distance:* ${effectiveDist} KM\n${order.custom_fields?.assigned_driver_name ? `👨‍✈️ *Assigned Driver:* ${order.custom_fields.assigned_driver_name} (${order.custom_fields.assigned_driver_phone || ""})\n` : ""}💰 *Estimated Fare:* LKR ${Number(activeFare).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}\n➕ *Extra per KM:* Rs ${Number(effectiveExtraKm).toLocaleString("en-US")}${driverFacilitiesLabel ? `\n🏨 *Facility:* ${driverFacilitiesLabel}` : ""}\n━━━━━━━━━━━━━━━━━━━━\nYour booking details have been updated by Ceylon Central Cabs dispatch team.\nHave a safe journey!`;

        supabase.functions
          .invoke("send-whatsapp-central_cab", {
            body: {
              to: cleanCustomerPhone,
              message: updateMessage,
            },
          })
          .catch((err) => console.warn("Customer update WhatsApp notification error:", err));
      }

      toast({
        title: "Order Saved & Customer Notified!",
        description: `Order #${order.order_code} updated and notification sent to customer.`,
      });
      onOrderUpdated();
    } catch (err: any) {
      toast({
        title: "Save Failed",
        description: err.message,
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  // Dispatch / Send Hire Information to Driver Groups
  const handleSendToGroups = async (
    vehicleCategory: string,
    variationName: string,
    fare: number
  ) => {
    if (!validateRequiredDistricts()) return;
    if (isCancelled) {
      toast({
        title: "Order Cancelled",
        description: "Cannot dispatch a cancelled booking.",
        variant: "destructive",
      });
      return;
    }

    try {
      setSendingCategory(vehicleCategory);

      const effectiveFare = computeEffectiveFare(fare);
      const effectiveDist = effectiveTotalDistance;
      const effectiveExtraKm = manualExtraKmOverride !== null ? Number(manualExtraKmOverride) : effectiveExtraKmRate;
      const messageText = generateHireMessage(vehicleCategory, variationName, fare);
      const targetChatIds = Array.from(selectedGroupIds);

      if (targetChatIds.length === 0) {
        toast({
          title: "No Groups Selected",
          description: "Please configure or select at least one WhatsApp driver group in System Settings.",
          variant: "destructive",
        });
        return;
      }

      // 1. Enqueue each target driver group into central_cab.order_broadcast_queue
      const queueRows = targetChatIds.map((chatId) => {
        const grp = totalAvailableGroups.find((g) => g.chat_id === chatId || g.id === chatId);
        return {
          order_code: order.order_code,
          user_id: user?.id || order.id,
          group_chat_id: chatId,
          group_name: grp?.name || `${vehicleCategory} Group`,
          message_text: messageText,
          status: "pending",
        };
      });

      const { error: insertErr } = await supabase
        .schema("central_cab")
        .from("order_broadcast_queue")
        .insert(queueRows);

      if (insertErr) throw insertErr;

      // 2. Trigger the send-broadcast edge function in background
      supabase.functions
        .invoke("send-broadcast-central_cab", {
          body: { trigger: "admin_manual_send", orderCode: order.order_code },
        })
        .catch((e) => console.warn("Trigger send-broadcast notice:", e));

      // 2b. Send Admin Copy to configured Admin WhatsApp Numbers
      try {
        const { data: sysSetting } = await supabase
          .schema("central_cab")
          .from("settings")
          .select("value")
          .eq("key", "cab_system_settings")
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        const val = sysSetting?.value || {};
        const adminNumbers = new Set<string>();
        if (val.admin_phone) adminNumbers.add(String(val.admin_phone).trim());
        if (Array.isArray(val.admin_whatsapp_numbers)) {
          val.admin_whatsapp_numbers.forEach((n: any) => {
            if (n && String(n).trim()) adminNumbers.add(String(n).trim());
          });
        }

        const adminCopyMsg = `📋 *[ADMIN COPY - DISPATCHED]*\n${messageText}\n\n📤 *Dispatched to:* ${queueRows.length} Driver Group(s)`;
        for (const adminNum of adminNumbers) {
          if (adminNum) {
            supabase.functions
              .invoke("send-whatsapp-central_cab", {
                body: { to: adminNum, message: adminCopyMsg },
              })
              .catch((e) => console.warn("Admin copy send warning:", e));
          }
        }
      } catch (adminErr) {
        console.warn("Failed to send admin copy:", adminErr);
      }

      // 3. Update order status to assigned & record broadcast (ACCUMULATE & DEDUPLICATE across multiple group batches!)
      const dispatchVehicleLabel = variationName ? `${vehicleCategory} (${variationName})` : vehicleCategory;
      const existingGroups: any[] = Array.isArray(order.broadcasted_groups) ? order.broadcasted_groups : [];
      const mergedGroupsMap = new Map<string, { chat_id?: string; group_name: string; sent_at: string }>();

      const normalizeGroupKey = (chatIdRaw: any, nameRaw: any) => {
        const cid = String(chatIdRaw || "").trim().toLowerCase();
        if (cid) return cid.includes("@") ? cid : `${cid}@g.us`;
        return String(nameRaw || "").trim().toLowerCase();
      };

      existingGroups.forEach((g: any) => {
        const key = normalizeGroupKey(g?.chat_id || g?.group_chat_id, g?.group_name);
        if (!key) return;
        mergedGroupsMap.set(key, {
          chat_id: g?.chat_id || g?.group_chat_id || undefined,
          group_name: g?.group_name || key,
          sent_at: g?.sent_at || new Date().toISOString(),
        });
      });

      const nowIso = new Date().toISOString();
      queueRows.forEach((q) => {
        const key = normalizeGroupKey(q.group_chat_id, q.group_name);
        if (!key) return;
        mergedGroupsMap.set(key, {
          chat_id: q.group_chat_id,
          group_name: q.group_name,
          sent_at: nowIso,
        });
      });

      const accumulatedBroadcastedGroups = Array.from(mergedGroupsMap.values());
      const combinedScheduledTimeForDispatch =
        toDate && toDate !== "Same Day" && toDate !== "1 Day"
          ? fromDate.toLowerCase().includes(toDate.toLowerCase())
            ? fromDate
            : `${fromDate} (${toDate})`
          : fromDate;

      await supabase
        .schema("central_cab")
        .from("orders")
        .update({
          status: "assigned",
          total_fare: effectiveFare,
          vehicle_type: dispatchVehicleLabel,
          pickup_address: fromLoc,
          dropoff_address: toLoc,
          distance_km: effectiveDist,
          scheduled_time: combinedScheduledTimeForDispatch,
          trip_type: isRoundTrip ? "round_trip" : "one_way",
          special_instructions: specialInstructions.trim() || null,
          custom_fields: {
            ...(order.custom_fields || {}),
            vehicle_model_id: selectedVarIds[activeVehicleCategory] || null,
            vehicle_variation_name: variationName || null,
            system_distance_km: Number(distanceKm) || 0,
            extra_km_rate: effectiveExtraKm,
            manual_distance_km: manualDistanceKm,
            manual_fare: manualFareOverride,
            manual_extra_km: manualExtraKmOverride,
            discount_amount: discountAmount,
            rent_days: isRentOrder ? rentDays : undefined,
            rent_deposit: isRentOrder ? manualDeposit : undefined,
            pax: pax.trim() || null,
            saved_total_fare: effectiveFare,
            saved_distance_km: effectiveDist,
            scheduled_start_date: fromDate || null,
            scheduled_end_date: toDate && toDate !== "Same Day" && toDate !== "1 Day" ? toDate : null,
            is_ac: isAc,
            is_non_ac: isNonAc,
            is_highroof: isHighroof,
            is_flatroof: isFlatroof,
            is_any_van: isAnyVan,
            is_single_day: isSingleDay,
            is_more_day: isMoreDay,
            multi_day_nights: isMoreDay ? Math.max(1, Number(multiDayNights) || 1) : 0,
            is_mountain_area: isMountainArea,
            is_country_area: isCountryArea,
            is_peak_season: isPeakSeason,
            is_d_accommodation: isDAccommodation,
            is_d_meals: isDMeals,
            is_highway_tickets: isHighwayTickets,
            is_parking_tickets: isParkingTickets,
            pickup_district: fromDistrict || null,
            pickup_village: fromVillage.trim() || null,
            dropoff_district: toDistrict || null,
            dropoff_village: toVillage.trim() || null,
            ...buildMultiStopCustomFields(),
          },
          broadcasted_groups: accumulatedBroadcastedGroups,
          updated_at: nowIso,
        })
        .eq("id", order.id);

      toast({
        title: "🚀 Dispatched to Groups!",
        description: `Order #${order.order_code} for ${vehicleCategory} broadcasted to ${queueRows.length} driver group(s).`,
      });

      onOrderUpdated();
    } catch (err: any) {
      toast({
        title: "Dispatch Failed",
        description: err.message || "Failed to dispatch order to driver groups.",
        variant: "destructive",
      });
    } finally {
      setSendingCategory(null);
    }
  };

  // Broadcast cancellation alert to groups if previously dispatched
  const handleSendCancelToGroups = async () => {
    try {
      setIsBroadcastingCancel(true);
      const groups = order.broadcasted_groups || [];
      if (groups.length === 0) {
        toast({
          title: "No Driver Groups",
          description: "This order has no record of dispatched driver groups.",
          variant: "destructive",
        });
        return;
      }

      const cancelText = `🚫 *ඇණවුම අවලංගු කරන ලදී (Order Cancelled)*\n━━━━━━━━━━━━━━━━━━━━\n🆔 *Order Code:* #${order.order_code}\n📁 *සේවාව:* ${order.service_type || "Transport"}\n━━━━━━━━━━━━━━━━━━━━\nමෙම වෙන්කිරීම පාරිභෝගිකයා විසින් අවලංගු කර ඇති බැවින් තවදුරටත් වලංගු නොවේ.`;

      const queueRows = groups.map((g: any) => {
        const chatId = g.chat_id || g.group_chat_id || (totalAvailableGroups.find((dg) => dg.name === g.group_name)?.chat_id) || g.group_name;
        return {
          order_code: order.order_code,
          user_id: user?.id || order.id,
          group_chat_id: chatId,
          group_name: g.group_name || "Driver Group",
          message_text: cancelText,
          status: "pending",
        };
      });

      const { error: insErr } = await supabase
        .schema("central_cab")
        .from("order_broadcast_queue")
        .insert(queueRows);

      if (insErr) throw insErr;

      supabase.functions
        .invoke("send-broadcast-central_cab", {
          body: { trigger: "admin_manual_cancel_send", orderCode: order.order_code },
        })
        .catch((err) => console.warn("Trigger cancel broadcast error:", err));

      // Also alert assigned driver privately if driver was assigned
      const assignedDriverPhone = order.custom_fields?.assigned_driver_phone;
      if (assignedDriverPhone) {
        supabase.functions
          .invoke("send-whatsapp-central_cab", {
            body: {
              to: assignedDriverPhone,
              message: `🚫 *CENTRAL CAB - HIRE CANCELLED / අවලංගු කරන ලදී*\n━━━━━━━━━━━━━━━━━━━━\n🆔 *Order Code:* #${order.order_code}\n👤 *Customer:* ${order.customer_name}\n━━━━━━━━━━━━━━━━━━━━\n⚠️ This assigned hire has been cancelled by customer/admin. Please do NOT proceed to pickup.`,
            },
          })
          .catch((err) => console.warn("Driver cancel private WhatsApp error:", err));
      }

      const updatedCustom = {
        ...(order.custom_fields || {}),
        cancel_broadcasted: true,
        cancel_broadcasted_at: new Date().toISOString(),
      };

      await supabase
        .schema("central_cab")
        .from("orders")
        .update({
          custom_fields: updatedCustom,
          updated_at: new Date().toISOString(),
        })
        .eq("id", order.id);

      toast({
        title: "🚫 Cancellation Broadcasted!",
        description: `Order #${order.order_code} cancellation alert sent to ${groups.length} driver group(s).`,
      });

      onOrderUpdated();
    } catch (err: any) {
      toast({
        title: "Cancel Broadcast Failed",
        description: err.message || "Failed to broadcast cancellation.",
        variant: "destructive",
      });
    } finally {
      setIsBroadcastingCancel(false);
    }
  };

  return (
    <Card className="border-2 border-primary/20 shadow-md bg-slate-50/70 dark:bg-slate-900/60 overflow-hidden">
      <CardHeader className="bg-white dark:bg-slate-900 border-b pb-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div className="flex items-center gap-3">
            <Badge className="bg-primary hover:bg-primary/90 text-sm font-mono px-3 py-1">
              #{order.order_code}
            </Badge>
            <div>
              <CardTitle className="text-base font-bold flex items-center gap-2">
                <span>{order.customer_name}</span>
                <span className="text-xs text-muted-foreground font-normal">
                  ({order.customer_phone})
                </span>
              </CardTitle>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground mt-0.5">
                <a
                  href={`https://wa.me/${order.customer_phone.replace(/\D/g, "")}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1 text-emerald-600 hover:underline font-medium"
                >
                  <Phone className="h-3 w-3" />
                  WhatsApp Call / Chat
                </a>
                <span>•</span>
                <span>Type: <strong className="capitalize">{order.service_type || "Transport"}</strong></span>
                <span>•</span>
                <span>Vehicle: <strong>{order.vehicle_type}</strong></span>
                <span>•</span>
                <span>Target: <strong className="text-foreground">{serviceCategoryName || "Hire Drivers"}</strong> ({totalAvailableGroups.length} Groups)</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {isLockedForEdit && (
              <Button
                type="button"
                onClick={handleToggleLock}
                size="sm"
                variant="outline"
                className="gap-1.5 text-xs font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border-amber-400 hover:bg-amber-100"
                title="Click to unlock this order for editing"
              >
                <Unlock className="h-3.5 w-3.5" />
                Unlock to Edit
              </Button>
            )}
            <Button
              type="button"
              onClick={() => (isLockedForEdit ? setShowUnlockDialog(true) : handleResetForm())}
              size="sm"
              variant="outline"
              className="gap-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 border-rose-200 dark:border-rose-900"
              title="Clear all fields and reset form (ඩේට clear කරගන්න)"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Form
            </Button>
            <Button
              onClick={() => setIsAssignModalOpen(true)}
              size="sm"
              disabled={isCancelled}
              className="gap-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs"
            >
              <UserCheck className="h-3.5 w-3.5" />
              {order.status === "confirmed" ? "Edit Driver" : "Assign Driver & Confirm"}
            </Button>
            <Button
              onClick={() => (isLockedForEdit ? setShowUnlockDialog(true) : handleSaveDetails())}
              size="sm"
              variant="outline"
              disabled={isSaving}
              className="gap-1.5 text-xs font-semibold"
            >
              <Save className="h-3.5 w-3.5" />
              {isSaving ? "Saving..." : "Save Route"}
            </Button>
            {onClose && (
              <Button onClick={onClose} size="sm" variant="ghost" className="text-xs">
                Close
              </Button>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-4 sm:p-6 space-y-6">
        {/* Saved & Sent to Customer — Edit Lock Banner */}
        {isLockedForEdit && !isCancelled && (
          <div className="p-3.5 rounded-xl border-2 border-amber-400 bg-amber-50/90 dark:bg-amber-950/40 text-xs text-amber-950 dark:text-amber-200 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 shadow-xs">
            <div className="flex items-center gap-2.5">
              <Lock className="h-4 w-4 text-amber-600 shrink-0" />
              <div>
                <span className="font-bold">Saved & Sent to Customer (Edit Locked):</span>{" "}
                Booking details & fare were saved and sent to the customer. To edit any details, please unlock with confirmation first. You can still dispatch to Driver Groups or Assign a Driver below.
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleToggleLock}
              className="gap-1.5 text-xs font-bold border-amber-500 text-amber-800 dark:text-amber-200 bg-white dark:bg-slate-900 hover:bg-amber-100 shrink-0"
            >
              <Unlock className="h-3.5 w-3.5" />
              Unlock
            </Button>
          </div>
        )}
        {/* Cancelled Order Alert Banner */}
        {isCancelled && isBroadcasted && (
          <div className="p-4 rounded-xl border-2 border-red-400 bg-red-50 dark:bg-red-950/40 shadow-xs flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-sm text-red-900 dark:text-red-200 flex items-center gap-2">
                  <span>Customer Cancelled This Booking!</span>
                  <Badge variant="destructive" className="text-[10px] uppercase font-black">
                    Dispatched
                  </Badge>
                </div>
                <p className="text-xs text-red-700 dark:text-red-300 mt-0.5">
                  This hire was previously broadcasted to {order.broadcasted_groups?.length} driver group(s). Dispatching vehicles is now disabled.
                </p>
              </div>
            </div>

            {cancelBroadcasted ? (
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-100 text-red-800 border border-red-300 text-xs font-bold shrink-0">
                <CheckCircle2 className="h-4 w-4 text-red-600" />
                <span>Cancel Sent to Driver Groups ✓</span>
              </div>
            ) : (
              <Button
                variant="destructive"
                size="sm"
                onClick={handleSendCancelToGroups}
                disabled={isBroadcastingCancel}
                className="gap-1.5 text-xs font-bold bg-red-600 hover:bg-red-700 shadow-md shrink-0"
              >
                {isBroadcastingCancel ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Sending to Groups...
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Send Cancellation to Driver Groups
                  </>
                )}
              </Button>
            )}
          </div>
        )}

        {isCancelled && !isBroadcasted && (
          <div className="p-3.5 rounded-xl border border-red-200 bg-red-50/70 dark:bg-red-950/20 text-xs text-red-900 dark:text-red-300 flex items-center gap-2.5">
            <XCircle className="h-4 w-4 text-red-600 shrink-0" />
            <div>
              <span className="font-bold">Order Cancelled:</span> This booking was cancelled by the customer before dispatch. Drivers were not notified. Vehicle dispatch buttons are disabled.
            </div>
          </div>
        )}

        {/* Warning if no driver groups configured for this service */}
        {totalAvailableGroups.length === 0 && !isCancelled && (
          <div className="p-3 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
            <div>
              <span className="font-bold">No Driver Groups Configured for {serviceCategoryName || "this service"}:</span> Please add driver WhatsApp groups in <strong>Settings &gt; Driver Groups & Admin</strong> under the <strong>{serviceCategoryName || "matching"}</strong> tab before dispatching.
            </div>
          </div>
        )}

        {/* Assigned Driver / Vehicle Owner Banner */}
        {order.custom_fields?.assigned_driver_name && (
          <div className="p-3.5 rounded-xl border-2 border-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-900 dark:text-emerald-200 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 shadow-xs">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
              <div>
                <span className="font-bold text-sm">
                  {order.service_type?.includes("rent") ? "Vehicle Owner Assigned:" : "Driver Assigned & Confirmed:"}
                </span>{" "}
                <span className="font-semibold underline">
                  {order.custom_fields.assigned_driver_name}
                </span>{" "}
                ({order.custom_fields.assigned_driver_phone})
                {order.custom_fields.assigned_vehicle_number && (
                  <span className="ml-1 text-emerald-700 dark:text-emerald-300">
                    • Vehicle: <strong>{order.custom_fields.assigned_vehicle_number}</strong>
                  </span>
                )}
              </div>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="text-xs h-7 border-emerald-400 text-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900 shrink-0"
              onClick={() => setIsAssignModalOpen(true)}
            >
              Update Driver Info
            </Button>
          </div>
        )}

        {/* =========================================================================
            TOP SECTION: ROUTE, DATES, DISTANCE KM, CHECKBOXES (EXACT PDF LAYOUT)
           ========================================================================= */}
        <div
          className={`relative bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-xl border shadow-xs space-y-4 ${
            isLockedForEdit ? "ring-1 ring-amber-300/60" : ""
          }`}
        >
          {isLockedForEdit && (
            <div
              onClick={() => setShowUnlockDialog(true)}
              className="absolute inset-0 z-10 rounded-xl bg-slate-900/5 dark:bg-slate-950/20 cursor-pointer flex items-start justify-end p-2.5"
              title="Click to unlock and edit this saved order"
            >
              <Badge className="bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-bold gap-1 shadow-sm">
                <Lock className="h-3 w-3" />
                Locked — Click to Edit
              </Badge>
            </div>
          )}
          {/* Location Row */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <div className="text-xs font-black uppercase text-red-600 dark:text-red-400 tracking-wider flex items-center gap-2 flex-wrap">
                <span className="flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5" />
                  Location & Route
                </span>
                {/* Single Drop vs Multi-Stop Toggle */}
                <div className="inline-flex items-center rounded-md border bg-slate-100/80 dark:bg-slate-800 p-0.5 normal-case tracking-normal">
                  <button
                    type="button"
                    onClick={() => {
                      hasUserEditedRouteRef.current = true;
                      hasUserEditedPricingRef.current = true;
                      setIsMultiStop(false);
                      setRouteLegs([]);
                    }}
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-all ${
                      !isMultiStop
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    📍 Single Drop
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      hasUserEditedRouteRef.current = true;
                      hasUserEditedPricingRef.current = true;
                      setIsMultiStop(true);
                    }}
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-all flex items-center gap-1 ${
                      isMultiStop
                        ? "bg-indigo-600 text-white shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <Route className="h-3 w-3" />
                    Multi-Stop {isMultiStop ? `(${stops.length})` : ""}
                  </button>
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  isMultiStop
                    ? calculateMultiStopDistance()
                    : calculateDistance(fromLoc, toLoc, true)
                }
                disabled={
                  isCalculatingDistance ||
                  !fromLoc.trim() ||
                  (!isMultiStop ? !toLoc.trim() : stops.filter((s) => s.text.trim()).length < 2)
                }
                className="h-6 px-2 text-[11px] gap-1 font-semibold text-emerald-700 dark:text-emerald-300 border-emerald-300 bg-emerald-50/50 hover:bg-emerald-100"
              >
                {isCalculatingDistance ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Calculating...
                  </>
                ) : (
                  <>
                    <RefreshCw className="h-3 w-3" />
                    {isMultiStop ? "Calculate Chained Distance" : "Auto Calculate Distance"}
                  </>
                )}
              </Button>
            </div>

            {!isMultiStop ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <Label className="text-xs font-bold text-muted-foreground shrink-0 w-12">From</Label>
                    <Input
                      value={fromLoc}
                      onChange={(e) => handleFromChange(e.target.value)}
                      placeholder="Pickup location name or Google/Apple Maps link"
                      className="h-8 text-xs font-medium"
                    />
                  </div>
                  {/* District + Town/Village (ගම) Selector Underneath From */}
                  <div className="grid grid-cols-2 gap-1.5 ml-14 pt-0.5">
                    <select
                      value={fromDistrict}
                      onChange={(e) => {
                        const d = e.target.value;
                        setFromDistrict(d);
                        const hasUrlOrCoords = /https?:\/\//i.test(fromLoc) || /^\s*-?\d+\.\d+\s*,\s*-?\d+\.\d+/.test(fromLoc);
                        if (!hasUrlOrCoords) {
                          const combined = buildDistrictVillageLocation(d, fromVillage);
                          if (combined) handleFromChange(combined);
                        }
                      }}
                      className="h-7 rounded-md border border-input bg-background px-2 text-[11px] font-medium focus:outline-none focus:ring-1 focus:ring-primary"
                      title="Select Pickup District (Required)"
                    >
                      <option value="">District (දිස්ත්‍රික්කය) *</option>
                      {SRI_LANKA_DISTRICTS.map((dist) => (
                        <option key={dist} value={dist}>
                          {dist}
                        </option>
                      ))}
                    </select>
                    <Input
                      value={fromVillage}
                      onChange={(e) => {
                        const v = e.target.value;
                        setFromVillage(v);
                        const hasUrlOrCoords = /https?:\/\//i.test(fromLoc) || /^\s*-?\d+\.\d+\s*,\s*-?\d+\.\d+/.test(fromLoc);
                        if (!hasUrlOrCoords) {
                          const combined = buildDistrictVillageLocation(fromDistrict, v);
                          if (combined) handleFromChange(combined);
                        }
                      }}
                      placeholder="Town / Village (ගම - Optional)"
                      className="h-7 text-[11px]"
                    />
                  </div>
                  {fromResolved?.coords ? (
                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono ml-14 flex items-center gap-1">
                      <span>📍</span>
                      <span className="font-semibold">{fromResolved.canonicalName || "Resolved Place"}</span>
                      {fromResolved.district && <span className="opacity-80">({fromResolved.district})</span>}
                      <span className="opacity-75">
                        [{fromResolved.coords.lat.toFixed(4)}, {fromResolved.coords.lng.toFixed(4)}]
                      </span>
                    </span>
                  ) : fromCoords ? (
                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono ml-14">
                      📍 Coordinates: {fromCoords.lat.toFixed(4)}, {fromCoords.lng.toFixed(4)}
                    </span>
                  ) : (
                    fromLoc.trim() && (
                      <span className="text-[10px] text-muted-foreground font-mono ml-14">
                        {fromLoc.includes("maps.app.goo.gl") || fromLoc.includes("goo.gl/maps") ? (
                          <>🔗 Google Maps Short Link</>
                        ) : (
                          <>🗺️ Place: {fromLoc.slice(0, 35)}</>
                        )}
                      </span>
                    )
                  )}
                </div>

                {!isRentOrder && (
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <Label className="text-xs font-bold text-muted-foreground shrink-0 w-8">To</Label>
                    <Input
                      value={toLoc}
                      onChange={(e) => handleToChange(e.target.value)}
                      placeholder="Dropoff destination name or Google/Apple Maps link"
                      className="h-8 text-xs font-medium"
                    />
                  </div>
                  {/* District + Town/Village (ගම) Selector Underneath To */}
                  <div className="grid grid-cols-2 gap-1.5 ml-10 pt-0.5">
                    <select
                      value={toDistrict}
                      onChange={(e) => {
                        const d = e.target.value;
                        setToDistrict(d);
                        const hasUrlOrCoords = /https?:\/\//i.test(toLoc) || /^\s*-?\d+\.\d+\s*,\s*-?\d+\.\d+/.test(toLoc);
                        if (!hasUrlOrCoords) {
                          const combined = buildDistrictVillageLocation(d, toVillage);
                          if (combined) handleToChange(combined);
                        }
                      }}
                      className="h-7 rounded-md border border-input bg-background px-2 text-[11px] font-medium focus:outline-none focus:ring-1 focus:ring-primary"
                      title="Select Drop-off District (Required)"
                    >
                      <option value="">District (දිස්ත්‍රික්කය) *</option>
                      {SRI_LANKA_DISTRICTS.map((dist) => (
                        <option key={dist} value={dist}>
                          {dist}
                        </option>
                      ))}
                    </select>
                    <Input
                      value={toVillage}
                      onChange={(e) => {
                        const v = e.target.value;
                        setToVillage(v);
                        const hasUrlOrCoords = /https?:\/\//i.test(toLoc) || /^\s*-?\d+\.\d+\s*,\s*-?\d+\.\d+/.test(toLoc);
                        if (!hasUrlOrCoords) {
                          const combined = buildDistrictVillageLocation(toDistrict, v);
                          if (combined) handleToChange(combined);
                        }
                      }}
                      placeholder="Town / Village (ගම - Optional)"
                      className="h-7 text-[11px]"
                    />
                  </div>
                  {toResolved?.coords ? (
                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono ml-10 flex items-center gap-1">
                      <span>🏁</span>
                      <span className="font-semibold">{toResolved.canonicalName || "Resolved Place"}</span>
                      {toResolved.district && <span className="opacity-80">({toResolved.district})</span>}
                      <span className="opacity-75">
                        [{toResolved.coords.lat.toFixed(4)}, {toResolved.coords.lng.toFixed(4)}]
                      </span>
                    </span>
                  ) : toCoords ? (
                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono ml-10">
                      🏁 Coordinates: {toCoords.lat.toFixed(4)}, {toCoords.lng.toFixed(4)}
                    </span>
                  ) : (
                    toLoc.trim() && (
                      <span className="text-[10px] text-muted-foreground font-mono ml-10">
                        {toLoc.includes("maps.app.goo.gl") || toLoc.includes("goo.gl/maps") ? (
                          <>🔗 Google Maps Short Link</>
                        ) : (
                          <>🗺️ Place: {toLoc.slice(0, 35)}</>
                        )}
                      </span>
                    )
                  )}
                </div>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                {/* Pickup Point */}
                <div className="p-2.5 rounded-lg border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/40 dark:bg-emerald-950/20 space-y-1.5">
                  <Label className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                    🟢 Pickup Location (Start)
                  </Label>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                    <Input
                      value={fromLoc}
                      onChange={(e) => handleFromChange(e.target.value)}
                      placeholder="Starting location or Google/Apple Maps link"
                      className="h-8 text-xs font-medium"
                    />
                    <select
                      value={fromDistrict}
                      onChange={(e) => {
                        const d = e.target.value;
                        setFromDistrict(d);
                        const combined = buildDistrictVillageLocation(d, fromVillage);
                        if (combined) handleFromChange(combined);
                      }}
                      className="h-8 rounded-md border border-input bg-background px-2 text-[11px] font-medium focus:outline-none focus:ring-1 focus:ring-primary"
                    >
                      <option value="">District (දිස්ත්‍රික්කය)</option>
                      {SRI_LANKA_DISTRICTS.map((dist) => (
                        <option key={dist} value={dist}>
                          {dist}
                        </option>
                      ))}
                    </select>
                    <Input
                      value={fromVillage}
                      onChange={(e) => {
                        const v = e.target.value;
                        setFromVillage(v);
                        const hasUrlOrCoords = /https?:\/\//i.test(fromLoc) || /^\s*-?\d+\.\d+\s*,\s*-?\d+\.\d+/.test(fromLoc);
                        if (!hasUrlOrCoords) {
                          const combined = buildDistrictVillageLocation(fromDistrict, v);
                          if (combined) handleFromChange(combined);
                        }
                      }}
                      placeholder="Town / Village (ගම)"
                      className="h-8 text-[11px]"
                    />
                  </div>
                </div>

                {/* Ordered Multi-Stop Rows */}
                {stops.map((stop, idx) => {
                  const isFinal = idx === stops.length - 1;
                  const legForStop = routeLegs.find((l, lIdx) => !l.is_return_leg && lIdx === idx);
                  return (
                    <div
                      key={stop.id}
                      className={`p-2.5 rounded-lg border space-y-1.5 ${
                        isFinal
                          ? "border-red-200 dark:border-red-800/60 bg-red-50/40 dark:bg-red-950/20"
                          : "border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/30 dark:bg-indigo-950/20"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Label
                          className={`text-[11px] font-bold flex items-center gap-1.5 ${
                            isFinal ? "text-red-700 dark:text-red-400" : "text-indigo-700 dark:text-indigo-300"
                          }`}
                        >
                          <span>{isFinal ? `🏁 Stop ${idx + 1} (Final Drop)` : `🔵 Stop ${idx + 1}`}</span>
                          {legForStop && (
                            <Badge variant="outline" className="text-[10px] font-mono bg-background px-1.5 py-0">
                              +{legForStop.distance_km} km
                            </Badge>
                          )}
                        </Label>
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant={stop.direction === "up" ? "default" : "outline"}
                            size="sm"
                            onClick={() =>
                              handleUpdateDispatchStop(stop.id, {
                                direction: stop.direction === "up" ? undefined : "up",
                              })
                            }
                            className={`h-6 px-1.5 text-[10px] font-bold ${
                              stop.direction === "up"
                                ? "bg-sky-600 text-white hover:bg-sky-700 border-sky-600"
                                : "text-slate-600 dark:text-slate-300"
                            }`}
                            title="Mark stop as Up (Going)"
                          >
                            ⬆️ Up
                          </Button>
                          <Button
                            type="button"
                            variant={stop.direction === "down" ? "default" : "outline"}
                            size="sm"
                            onClick={() =>
                              handleUpdateDispatchStop(stop.id, {
                                direction: stop.direction === "down" ? undefined : "down",
                              })
                            }
                            className={`h-6 px-1.5 text-[10px] font-bold ${
                              stop.direction === "down"
                                ? "bg-amber-600 text-white hover:bg-amber-700 border-amber-600"
                                : "text-slate-600 dark:text-slate-300"
                            }`}
                            title="Mark stop as Down (Returning)"
                          >
                            ⬇️ Down
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => handleMoveDispatchStop(idx, -1)}
                            disabled={idx === 0}
                            className="h-6 w-6"
                            title="Move Up"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => handleMoveDispatchStop(idx, 1)}
                            disabled={idx === stops.length - 1}
                            className="h-6 w-6"
                            title="Move Down"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => handleRemoveDispatchStop(stop.id)}
                            disabled={stops.length <= 2}
                            className="h-6 w-6 text-destructive hover:text-destructive"
                            title="Remove Stop"
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                        <Input
                          value={stop.text}
                          onChange={(e) => handleUpdateDispatchStop(stop.id, { text: e.target.value })}
                          placeholder={`Stop ${idx + 1} location or Google/Apple Maps link`}
                          className="h-8 text-xs font-medium"
                        />
                        <select
                          value={stop.district || ""}
                          onChange={(e) => {
                            const d = e.target.value;
                            const combined = buildDistrictVillageLocation(d, stop.village || "");
                            handleUpdateDispatchStop(stop.id, {
                              district: d,
                              ...(combined ? { text: combined } : {}),
                            });
                          }}
                          className="h-8 rounded-md border border-input bg-background px-2 text-[11px] font-medium focus:outline-none focus:ring-1 focus:ring-primary"
                        >
                          <option value="">District (දිස්ත්‍රික්කය)</option>
                          {SRI_LANKA_DISTRICTS.map((dist) => (
                            <option key={dist} value={dist}>
                              {dist}
                            </option>
                          ))}
                        </select>
                        <Input
                          value={stop.village || ""}
                          onChange={(e) => {
                            const v = e.target.value;
                            const combined = buildDistrictVillageLocation(stop.district || "", v);
                            handleUpdateDispatchStop(stop.id, {
                              village: v,
                              ...(combined ? { text: combined } : {}),
                            });
                          }}
                          placeholder="Town / Village (ගම)"
                          className="h-8 text-[11px]"
                        />
                      </div>
                    </div>
                  );
                })}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleAddDispatchStop}
                    disabled={stops.length >= 10}
                    className="h-7 text-xs gap-1 border-dashed border-indigo-400 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Stop ({stops.length}/10)</span>
                  </Button>
                  <span className="text-[11px] text-muted-foreground">
                    {isRoundTrip
                      ? "Round Trip adds exact Return Leg (Final Stop → Pickup), NOT ×2"
                      : "Chained leg-by-leg distance sum"}
                  </span>
                </div>

                {/* Visual Multi-Stop Leg Breakdown */}
                {routeLegs.length > 0 && (
                  <div className="p-2.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-slate-50/80 dark:bg-slate-950/50 space-y-1">
                    <div className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 flex items-center justify-between">
                      <span>🗺️ Multi-Stop Leg Breakdown</span>
                      <span className="font-mono">Total: {distanceKm} KM</span>
                    </div>
                    <div className="space-y-0.5 text-[11px]">
                      {routeLegs.map((leg, i) => (
                        <div key={i} className="flex items-center justify-between gap-2 text-muted-foreground">
                          <span className="truncate">
                            {leg.is_return_leg ? "↩️ Return: " : `${i + 1}. `}
                            <span className="text-foreground font-medium">{leg.from}</span> →{" "}
                            <span className="text-foreground font-medium">{leg.to}</span>
                          </span>
                          <span className="font-mono font-semibold text-foreground shrink-0">{leg.distance_km} km</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Date Row */}
          <div>
            <div className="text-xs font-black uppercase text-red-600 dark:text-red-400 tracking-wider mb-1.5 flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5" />
              Date
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <Label className="text-xs font-bold text-muted-foreground shrink-0 w-10">From</Label>
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 flex-1 min-w-0">
                  <CalendarDatePicker
                    value={fromDate}
                    onChange={(d) => setFromDate(d)}
                    placeholder="Calendar"
                    className="w-full sm:w-32 shrink-0"
                  />
                  <Input
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                    placeholder="e.g. 2026-12-01 09:00 AM"
                    className="h-8 text-xs font-medium flex-1 min-w-[140px]"
                  />
                </div>
              </div>
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <Label className="text-xs font-bold text-muted-foreground shrink-0 w-10 sm:w-8">To</Label>
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 flex-1 min-w-0">
                  <CalendarDatePicker
                    value={toDate}
                    onChange={(d) => setToDate(d)}
                    placeholder="Calendar"
                    minDate={parseSafeDate(fromDate)}
                    className="w-full sm:w-32 shrink-0"
                  />
                  <Input
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    placeholder="e.g. Same Day / Return Date"
                    className="h-8 text-xs font-medium flex-1 min-w-[140px]"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Dual Calculation Card — Full Dark Container + High-Contrast White/Black Value Boxes */}
          <div className="rounded-xl border-2 border-slate-700 bg-slate-900 text-white p-3.5 sm:p-4 space-y-3 shadow-md">
            {/* Row 1: System Auto Calculation (Pure Reference — Never Overwritten by Manual Edits) */}
            {isRentOrder ? (
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-700 border-dashed">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-xs font-black uppercase tracking-wider text-sky-300 flex items-center gap-1.5">
                    🚗 Rent a Car Calculation:
                  </span>
                  <div className="flex items-center gap-1.5 bg-white text-black border border-slate-300 rounded-lg px-2 py-0.5 shadow-xs">
                    <span className="text-[11px] font-bold text-slate-600">Days:</span>
                    <Input
                      type="number"
                      min="1"
                      value={rentDays}
                      onChange={(e) => {
                        hasUserEditedPricingRef.current = true;
                        const d = Math.max(1, Number(e.target.value) || 1);
                        setRentDays(d);
                        if (manualPerDayFare !== null) {
                          setManualFareOverride(Math.round(manualPerDayFare * d));
                        }
                      }}
                      className="w-14 h-6 text-xs font-black font-mono text-center border-0 p-0 focus-visible:ring-0"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 bg-white text-black border border-slate-300 rounded-lg px-2.5 py-1 shadow-xs">
                    <span className="text-[11px] font-bold text-slate-600">Per Day:</span>
                    <span className="text-xs font-black font-mono text-black">
                      Rs {Math.round(Number(manualFareOverride !== null ? manualFareOverride : (categoryPrices[activeVehicleCategory] || activeFareForExtra || 0)) / Math.max(1, rentDays)).toLocaleString("en-US")}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 bg-white text-black border border-slate-300 rounded-lg px-2.5 py-1 shadow-xs">
                    <span className="text-[11px] font-bold text-slate-600">Deposit:</span>
                    <span className="text-xs font-black font-mono text-black">
                      Rs {(() => {
                        const cfg: any = pricingConfig[activeCategoryMeta.settingsKey] || {};
                        const mdl: any = (cfg.models || []).find((m: any) => (m.id || m.name) === selectedVarIds[activeVehicleCategory]);
                        return Number(manualDeposit !== null ? manualDeposit : (mdl?.rent_deposit ?? cfg.rent_deposit ?? 0)).toLocaleString("en-US");
                      })()}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 bg-amber-400 text-black border-2 border-amber-500 rounded-lg px-2.5 py-1 shadow-xs">
                    <span className="text-[11px] font-black text-black">💵 Total:</span>
                    <span className="text-sm font-black font-mono text-black">
                      Rs {Number(categoryPrices[activeVehicleCategory] || activeFareForExtra || 0).toLocaleString("en-US")}
                    </span>
                  </div>
                </div>
                <Badge variant="outline" className="text-xs font-bold text-amber-300 bg-amber-950/60 border-amber-500 px-3 py-1">
                  🚗 Rent a Car (Days × Daily Rate)
                </Badge>
              </div>
            ) : (
            <>
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 pb-3 border-b border-slate-700 border-dashed">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-xs font-black uppercase tracking-wider text-sky-300 flex items-center gap-1.5">
                  🖥️ System Calculation:
                </span>
                <div className="flex items-center gap-1.5 bg-white text-black border border-slate-300 rounded-lg px-2.5 py-1 shadow-xs">
                  <span className="text-[11px] font-bold text-slate-600">Dist:</span>
                  <span className="text-sm font-black font-mono text-black">
                    {distanceKm} Km (Total:{" "}
                    {isRoundTrip && !isMultiStop
                      ? Math.round(distanceKm * roundTripMultiplier * 10) / 10
                      : distanceKm}{" "}
                    Km)
                  </span>
                </div>
                <div className="flex items-center gap-1.5 bg-amber-400 text-black border-2 border-amber-500 rounded-lg px-2.5 py-1 shadow-xs">
                  <span className="text-[11px] font-black text-black">💵 Fare:</span>
                  <span className="text-sm font-black font-mono text-black">
                    Rs {Number(categoryPrices[activeVehicleCategory] || activeFareForExtra || 0).toLocaleString("en-US")}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 bg-white text-black border border-slate-300 rounded-lg px-2.5 py-1 shadow-xs">
                  <span className="text-[11px] font-bold text-slate-600">Extra/KM:</span>
                  <span className="text-sm font-black font-mono text-black">Rs {calculatedExtraKmRate}</span>
                </div>

                {isCalculatingDistance ? (
                  <div className="flex items-center gap-1 text-xs text-sky-300 font-medium animate-pulse">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Calculating...</span>
                  </div>
                ) : calculationSource ? (
                  <Badge variant="outline" className="text-[11px] font-semibold text-emerald-200 bg-emerald-950/70 border-emerald-600">
                    ✨ {calculationSource}
                  </Badge>
                ) : fromCoords && toCoords ? (
                  <Badge variant="outline" className="text-[11px] font-semibold text-emerald-200 bg-emerald-950/70 border-emerald-600">
                    ✨ Auto Map Link
                  </Badge>
                ) : null}
              </div>
            </div>

            {/* Centered Trip Type Selector (One-Way / Up & Down / Round Trip) between dashed lines */}
            <div className="flex items-center justify-center py-2.5 border-b border-slate-700 border-dashed">
              <div className="flex flex-wrap items-center justify-center gap-1.5 bg-slate-800 p-1 rounded-lg border border-slate-700">
                <Button
                  type="button"
                  variant={effectiveTripMode === "one_way" ? "default" : "ghost"}
                  size="sm"
                  onClick={() => {
                    hasUserEditedPricingRef.current = true;
                    setTripTypeOverride("one_way");
                    setTripModeOverride("one_way");
                  }}
                  className={`h-8 text-xs font-bold px-3.5 ${effectiveTripMode === "one_way" ? "bg-white text-black hover:bg-slate-100 shadow-xs" : "text-slate-300 hover:text-white hover:bg-slate-700"}`}
                >
                  ➡️ One-Way
                </Button>
                <Button
                  type="button"
                  variant={effectiveTripMode === "up_and_down" ? "default" : "ghost"}
                  size="sm"
                  onClick={() => {
                    hasUserEditedPricingRef.current = true;
                    setTripTypeOverride("round_trip");
                    setTripModeOverride("up_and_down");
                  }}
                  className={`h-8 text-xs font-bold px-3.5 ${effectiveTripMode === "up_and_down" ? "shadow-xs bg-amber-500 text-black hover:bg-amber-400" : "text-slate-300 hover:text-white hover:bg-slate-700"}`}
                >
                  🔄 Up & Down
                </Button>
                <Button
                  type="button"
                  variant={effectiveTripMode === "round_trip" ? "default" : "ghost"}
                  size="sm"
                  onClick={() => {
                    hasUserEditedPricingRef.current = true;
                    setTripTypeOverride("round_trip");
                    setTripModeOverride("round_trip");
                  }}
                  className={`h-8 text-xs font-bold px-3.5 ${effectiveTripMode === "round_trip" ? "shadow-xs bg-sky-400 text-black hover:bg-sky-300" : "text-slate-300 hover:text-white hover:bg-slate-700"}`}
                >
                  🗺️ Round Trip
                </Button>
              </div>
            </div>
            </>
            )}

            {/* Row 2: Manual Calculation / Custom Override (Strictly Isolated from System Row) */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 pt-0.5">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs font-black uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                  ✍️ Manual Calculation:
                </span>

                <div className="flex items-center gap-1.5">
                  <Label className="text-xs font-bold text-slate-200">Manual Total KM:</Label>
                  <Input
                    type="number"
                    min="0"
                    placeholder={String(effectiveTotalDistance)}
                    value={manualDistanceKm !== null ? manualDistanceKm : ""}
                    onChange={(e) => {
                      const val = e.target.value === "" ? null : Math.max(0, Number(e.target.value) || 0);
                      setManualDistanceKm(val);
                    }}
                    className="w-24 h-8 text-xs font-black font-mono text-center bg-white text-black placeholder:text-slate-400 border border-slate-300"
                    title="Enter full tour total KM (does not change System Calculation)"
                  />
                </div>

                {isRentOrder && (
                  <div className="flex items-center gap-1.5">
                    <Label className="text-xs font-bold text-slate-200">Per Day Fare (Rs):</Label>
                    <Input
                      type="number"
                      min="0"
                      placeholder={String(Math.round(Number(categoryPrices[activeVehicleCategory] || activeFareForExtra || 0) / Math.max(1, rentDays)))}
                      value={manualPerDayFare !== null ? manualPerDayFare : ""}
                      onChange={(e) => {
                        if (e.target.value === "") {
                          setManualPerDayFare(null);
                          setManualFareOverride(null);
                        } else {
                          const perDay = Math.max(0, Number(e.target.value) || 0);
                          setManualPerDayFare(perDay);
                          setManualFareOverride(Math.round(perDay * Math.max(1, rentDays)));
                        }
                      }}
                      className="w-24 h-8 font-black text-xs font-mono text-center bg-white text-black placeholder:text-slate-400 border border-slate-300"
                      title="Enter per-day fare; multiplies automatically by Days"
                    />
                  </div>
                )}

                <div className="flex items-center gap-1.5">
                  <Label className="text-xs font-bold text-slate-200">Manual Total Fare (Rs):</Label>
                  <Input
                    type="number"
                    min="0"
                    placeholder={String(categoryPrices[activeVehicleCategory] || activeFareForExtra || 0)}
                    value={manualFareOverride !== null ? manualFareOverride : ""}
                    onChange={(e) => {
                      setManualPerDayFare(null);
                      const val = e.target.value === "" ? null : Math.max(0, Number(e.target.value) || 0);
                      setManualFareOverride(val);
                    }}
                    className="w-28 h-8 font-black text-xs font-mono text-center bg-white text-black placeholder:text-slate-400 border border-slate-300"
                    title="Enter custom total fare to override system calculation"
                  />
                </div>

                {isRentOrder && (
                  <div className="flex items-center gap-1.5">
                    <Label className="text-xs font-bold text-slate-200">Deposit (Rs):</Label>
                    <Input
                      type="number"
                      min="0"
                      placeholder={(() => {
                        const cfg: any = pricingConfig[activeCategoryMeta.settingsKey] || {};
                        const mdl: any = (cfg.models || []).find((m: any) => (m.id || m.name) === selectedVarIds[activeVehicleCategory]);
                        return String(Number(mdl?.rent_deposit ?? cfg.rent_deposit ?? 0));
                      })()}
                      value={manualDeposit !== null ? manualDeposit : ""}
                      onChange={(e) => {
                        const val = e.target.value === "" ? null : Math.max(0, Number(e.target.value) || 0);
                        setManualDeposit(val);
                      }}
                      className="w-24 h-8 font-black text-xs font-mono text-center bg-white text-black placeholder:text-slate-400 border border-slate-300"
                      title="Refundable security deposit for Rent a Car"
                    />
                  </div>
                )}

                <div className="flex items-center gap-1.5">
                  <Label className="text-xs font-bold text-slate-200">Extra/KM (Rs):</Label>
                  <Input
                    type="number"
                    min="0"
                    placeholder={String(calculatedExtraKmRate)}
                    value={manualExtraKmOverride !== null ? manualExtraKmOverride : (extraKmRateOverride !== null ? extraKmRateOverride : "")}
                    onChange={(e) => {
                      const val = e.target.value === "" ? null : Math.max(0, Number(e.target.value) || 0);
                      setManualExtraKmOverride(val);
                      setExtraKmRateOverride(val);
                    }}
                    className="w-20 h-8 text-xs font-black font-mono text-center bg-white text-black placeholder:text-slate-400 border border-slate-300"
                    title="Enter custom extra per KM rate to override configured rate"
                  />
                </div>

                {(manualDistanceKm !== null || manualFareOverride !== null || manualPerDayFare !== null || manualDeposit !== null || manualExtraKmOverride !== null || extraKmRateOverride !== null || discountAmount !== null) && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setManualDistanceKm(null);
                      setManualFareOverride(null);
                      setManualPerDayFare(null);
                      setManualDeposit(null);
                      setManualExtraKmOverride(null);
                      setExtraKmRateOverride(null);
                      setDiscountAmount(null);
                    }}
                    className="h-8 px-2 text-[11px] text-rose-300 hover:text-white hover:bg-rose-900/60 font-semibold"
                    title="Reset manual inputs back to system values"
                  >
                    Clear Manual
                  </Button>
                )}

                <div className="flex items-center gap-1.5">
                  <Label className="text-xs font-bold text-slate-200">Discount (Rs):</Label>
                  <Input
                    type="number"
                    min="0"
                    placeholder="0"
                    value={discountAmount !== null ? discountAmount : ""}
                    onChange={(e) => {
                      const val = e.target.value === "" ? null : Math.max(0, Number(e.target.value) || 0);
                      setDiscountAmount(val);
                    }}
                    className="w-24 h-8 font-black text-xs font-mono text-center bg-white text-black placeholder:text-slate-400 border border-slate-300"
                    title="Enter discount amount to deduct from calculated fare"
                  />
                </div>
              </div>

              {(manualDistanceKm !== null || manualFareOverride !== null || manualExtraKmOverride !== null || (discountAmount !== null && discountAmount > 0)) && (
                <Badge variant="outline" className="text-[11px] font-bold text-amber-300 bg-amber-950/70 border-amber-500">
                  {discountAmount && discountAmount > 0
                    ? `🏷️ Discount: -Rs ${discountAmount.toLocaleString("en-US")}`
                    : "⚡ Manual Override Active"}
                </Badge>
              )}
            </div>
          </div>

          {/* Color-Coded Checkbox Grid: Surcharges (+) vs Driver Allowance Deductions (−) — Hidden for Rent-a-Car flat rate */}
          <div className="pt-2 border-t space-y-2">
          {!isRentOrder && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5 text-xs">
              {/* Row 1 items */}
              <label className="flex items-center gap-2 font-semibold cursor-pointer text-amber-800 dark:text-amber-300">
                <Checkbox
                  checked={isAc}
                  onCheckedChange={(v) => {
                    hasUserEditedPricingRef.current = true;
                    setIsAc(!!v);
                    if (v) setIsNonAc(false);
                  }}
                />
                <span>Ac (+)</span>
              </label>

              <label className={`flex items-center gap-2 font-semibold ${isAnyVan ? "opacity-40 cursor-not-allowed text-muted-foreground" : "cursor-pointer text-amber-800 dark:text-amber-300"}`}>
                <Checkbox
                  checked={isHighroof}
                  disabled={isAnyVan}
                  onCheckedChange={(v) => {
                    hasUserEditedPricingRef.current = true;
                    setIsHighroof(!!v);
                    if (v) {
                      setIsFlatroof(false);
                      setIsAnyVan(false);
                    }
                  }}
                />
                <span>Highroof (+)</span>
              </label>

              <label className="flex items-center gap-2 font-semibold cursor-pointer">
                <Checkbox
                  checked={isSingleDay}
                  onCheckedChange={(v) => {
                    hasUserEditedPricingRef.current = true;
                    setIsSingleDay(!!v);
                    if (v) setIsMoreDay(false);
                  }}
                />
                <span>Single-day</span>
              </label>

              <label className="flex items-center gap-2 font-semibold cursor-pointer text-amber-800 dark:text-amber-300">
                <Checkbox
                  checked={isMountainArea}
                  onCheckedChange={(v) => {
                    hasUserEditedPricingRef.current = true;
                    setIsMountainArea(!!v);
                  }}
                />
                <span>Mountain (+)</span>
              </label>

              <label className="flex items-center gap-2 font-semibold cursor-pointer text-amber-800 dark:text-amber-300">
                <Checkbox
                  checked={isPeakSeason}
                  onCheckedChange={(v) => {
                    hasUserEditedPricingRef.current = true;
                    setIsPeakSeason(!!v);
                  }}
                />
                <span>Peak Season (+)</span>
              </label>

              <label className="flex items-center gap-2 font-semibold cursor-pointer text-emerald-700 dark:text-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/30 px-2 py-1 rounded border border-emerald-200 dark:border-emerald-800/50">
                <Checkbox
                  checked={isDAccommodation}
                  onCheckedChange={(v) => {
                    hasUserEditedPricingRef.current = true;
                    setIsDAccommodation(!!v);
                  }}
                />
                <span>D-Accomm (−)</span>
              </label>

              {/* Row 2 items */}
              <label className="flex items-center gap-2 font-semibold cursor-pointer">
                <Checkbox
                  checked={isNonAc}
                  onCheckedChange={(v) => {
                    hasUserEditedPricingRef.current = true;
                    setIsNonAc(!!v);
                    if (v) setIsAc(false);
                  }}
                />
                <span>Non Ac</span>
              </label>

              <label className={`flex items-center gap-2 font-semibold ${isAnyVan ? "opacity-40 cursor-not-allowed text-muted-foreground" : "cursor-pointer"}`}>
                <Checkbox
                  checked={isFlatroof}
                  disabled={isAnyVan}
                  onCheckedChange={(v) => {
                    hasUserEditedPricingRef.current = true;
                    setIsFlatroof(!!v);
                    if (v) {
                      setIsHighroof(false);
                      setIsAnyVan(false);
                    }
                  }}
                />
                <span>Flatroof</span>
              </label>

              <label className="flex items-center gap-2 font-semibold cursor-pointer text-blue-700 dark:text-blue-300">
                <Checkbox
                  checked={isMoreDay}
                  onCheckedChange={(v) => {
                    hasUserEditedPricingRef.current = true;
                    setIsMoreDay(!!v);
                    if (v) {
                      setIsSingleDay(false);
                      if (multiDayNights < 1) setMultiDayNights(1);
                    }
                  }}
                />
                <span>More-day (+)</span>
              </label>

              <label className="flex items-center gap-2 font-semibold cursor-pointer text-amber-800 dark:text-amber-300">
                <Checkbox
                  checked={isCountryArea}
                  onCheckedChange={(v) => {
                    hasUserEditedPricingRef.current = true;
                    setIsCountryArea(!!v);
                  }}
                />
                <span>Country (+)</span>
              </label>

              <label className="flex items-center gap-2 font-semibold cursor-pointer text-purple-700 dark:text-purple-300">
                <Checkbox
                  checked={isAnyVan}
                  onCheckedChange={(v) => {
                    hasUserEditedPricingRef.current = true;
                    const checked = !!v;
                    setIsAnyVan(checked);
                    if (checked) {
                      setIsHighroof(false);
                      setIsFlatroof(false);
                    }
                  }}
                />
                <span>Any Van</span>
              </label>

              <label className="flex items-center gap-2 font-semibold cursor-pointer text-emerald-700 dark:text-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/30 px-2 py-1 rounded border border-emerald-200 dark:border-emerald-800/50">
                <Checkbox
                  checked={isDMeals}
                  onCheckedChange={(v) => {
                    hasUserEditedPricingRef.current = true;
                    setIsDMeals(!!v);
                  }}
                />
                <span>D-Meals (−)</span>
              </label>

              <label className="flex items-center gap-2 font-semibold cursor-pointer text-indigo-700 dark:text-indigo-300 bg-indigo-50/70 dark:bg-indigo-950/30 px-2 py-1 rounded border border-indigo-200 dark:border-indigo-800/50">
                <Checkbox
                  checked={isHighwayTickets}
                  onCheckedChange={(v) => {
                    hasUserEditedPricingRef.current = true;
                    setIsHighwayTickets(!!v);
                  }}
                />
                <span>Highway Tickets (Customer Pays)</span>
              </label>

              <label className="flex items-center gap-2 font-semibold cursor-pointer text-indigo-700 dark:text-indigo-300 bg-indigo-50/70 dark:bg-indigo-950/30 px-2 py-1 rounded border border-indigo-200 dark:border-indigo-800/50">
                <Checkbox
                  checked={isParkingTickets}
                  onCheckedChange={(v) => {
                    hasUserEditedPricingRef.current = true;
                    setIsParkingTickets(!!v);
                  }}
                />
                <span>Parking Tickets (Customer Pays)</span>
              </label>
            </div>
          )}

            {/* Special Instructions / Note (shown in Hire Summary & Customer Summary) */}
            <div className="flex items-center gap-2 pt-1">
              <Label className="text-[11px] font-bold text-muted-foreground shrink-0">📝 Note:</Label>
              <Input
                value={specialInstructions}
                onChange={(e) => setSpecialInstructions(e.target.value)}
                placeholder="Special instructions / note (included in summary)..."
                className="h-7 text-xs bg-background"
              />
            </div>

            {/* Multi-day Overnight Driver Charges Bar (Days - 1 Nights) */}
            {isMoreDay && (
              <div className="flex flex-wrap items-center gap-3 p-2.5 rounded-lg bg-blue-50/80 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-xs">
                <span className="font-bold text-blue-900 dark:text-blue-200">
                  🌙 Overnight Driver Charges ({multiDayNights + 1} Days / {multiDayNights} {multiDayNights === 1 ? "Night" : "Nights"}):
                </span>
                <div className="flex items-center gap-1.5">
                  <Label className="text-[11px] font-bold text-blue-800 dark:text-blue-300">Nights:</Label>
                  <Input
                    type="number"
                    min="1"
                    max="60"
                    value={multiDayNights}
                    onChange={(e) => {
                      hasUserEditedPricingRef.current = true;
                      setMultiDayNights(Math.max(1, Number(e.target.value) || 1));
                    }}
                    className="w-16 h-7 text-xs font-black font-mono text-center bg-white text-black border border-blue-300"
                  />
                </div>
                <span className="text-[11px] text-blue-800 dark:text-blue-300">
                  +Rs {(
                    multiDayNights *
                    ((isDAccommodation ? 0 : Number((pricingConfig._surcharges || DEFAULT_SURCHARGES).driver_accommodation_per_day ?? 2500)) +
                      (isDMeals ? 0 : Number((pricingConfig._surcharges || DEFAULT_SURCHARGES).driver_meals_per_day ?? 1500)))
                  ).toLocaleString("en-US")}{" "}
                  driver batta added to fare
                </span>
              </div>
            )}
          </div>
        </div>

        {/* =========================================================================
            SELECTED VEHICLE CATEGORY & DISPATCH (ONLY SELECTED VEHICLE RENDERED)
           ========================================================================= */}
        <div className="space-y-4">
          {/* Pax (Passengers) Input Above Vehicle Category */}
          <div className="flex flex-wrap items-center gap-3 p-2.5 rounded-lg border bg-slate-50/80 dark:bg-slate-900/50">
            <Label className="text-xs font-bold text-foreground flex items-center gap-1.5 shrink-0">
              👥 Pax (Passengers):
            </Label>
            <Input
              value={pax}
              readOnly={isLockedForEdit}
              onClick={() => {
                if (isLockedForEdit) setShowUnlockDialog(true);
              }}
              onChange={(e) => {
                if (isLockedForEdit) {
                  setShowUnlockDialog(true);
                  return;
                }
                setPax(e.target.value);
              }}
              placeholder="e.g. 4 or 13 Pax"
              className="h-8 w-36 text-xs font-semibold bg-background"
            />
            <span className="text-[11px] text-muted-foreground">
              Enter passenger count before selecting vehicle category/variation.
            </span>
          </div>

          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 pb-2 border-b">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                Vehicle:
              </span>
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/90 rounded-lg border flex-wrap">
                {allCategories.map((cat) => {
                  const isActive = activeVehicleCategory === cat.key;
                  return (
                    <button
                      key={cat.key}
                      type="button"
                      onClick={() => {
                        if (isLockedForEdit) {
                          setShowUnlockDialog(true);
                          return;
                        }
                        setActiveVehicleCategory(cat.key);
                      }}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-all ${
                        isActive
                          ? "bg-white dark:bg-slate-900 text-primary shadow-xs border border-slate-200 dark:border-slate-700"
                          : "text-muted-foreground hover:text-foreground hover:bg-slate-200/50 dark:hover:bg-slate-700/50"
                      }`}
                    >
                      <span>{cat.icon}</span>
                      <span>{cat.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {order.vehicle_type && (
              <Badge variant="outline" className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800">
                Order Request: {order.vehicle_type}
              </Badge>
            )}
          </div>

          {/* Target Driver Groups & Quick Group Presets Bar */}
          {(totalAvailableGroups.length > 0 || isLoadingPhoneGroups) && (
            <div className={`relative p-3.5 rounded-xl border bg-slate-50/80 dark:bg-slate-900/60 space-y-3 ${isLockedForEdit ? "ring-1 ring-amber-300/60" : ""}`}>
              {isLockedForEdit && (
                <div
                  onClick={() => setShowUnlockDialog(true)}
                  className="absolute inset-0 z-10 rounded-xl bg-slate-900/5 dark:bg-slate-950/20 cursor-pointer flex items-start justify-end p-2.5"
                  title="Click to unlock and edit target driver groups"
                >
                  <Badge className="bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-bold gap-1 shadow-sm">
                    <Lock className="h-3 w-3" />
                    Locked — Click to Unlock
                  </Badge>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-primary" />
                  <span className="text-xs font-bold">
                    Target Driver Groups ({selectedGroupIds.size} of {totalAvailableGroups.length} selected)
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {totalAvailableGroups.length > 5 && (
                    <div className="relative">
                      <Search className="absolute left-2 top-1.5 h-3 w-3 text-muted-foreground" />
                      <Input
                        value={groupSearchQuery}
                        onChange={(e) => setGroupSearchQuery(e.target.value)}
                        placeholder="Search groups..."
                        className="h-6 w-32 pl-6 text-[11px]"
                      />
                    </div>
                  )}

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleFetchAllPhoneGroups}
                    disabled={isLoadingPhoneGroups}
                    className="h-6 px-2 text-[11px] gap-1 font-semibold border-emerald-500/30 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                    title="Load all groups from your connected WhatsApp phone"
                  >
                    <RefreshCw className={`h-3 w-3 ${isLoadingPhoneGroups ? "animate-spin" : ""}`} />
                    <span>{livePhoneGroups !== null ? `Phone Groups (${livePhoneGroups.length})` : "Load All Phone Groups"}</span>
                  </Button>

                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleClearGroups}
                    className="h-6 px-2 text-[11px] text-muted-foreground hover:text-foreground"
                  >
                    Clear
                  </Button>
                  {!isAddingPreset ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setIsAddingPreset(true)}
                      className="h-6 px-2 text-[11px] gap-1 font-semibold border-primary/30 text-primary hover:bg-primary/5"
                    >
                      <Plus className="h-3 w-3" />
                      Save Preset
                    </Button>
                  ) : (
                    <div className="flex items-center gap-1">
                      <Input
                        value={newPresetName}
                        onChange={(e) => setNewPresetName(e.target.value)}
                        placeholder="e.g. My Group"
                        className="h-6 w-32 text-[11px] px-2"
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleSaveNewPreset();
                          if (e.key === "Escape") setIsAddingPreset(false);
                        }}
                        autoFocus
                      />
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleSaveNewPreset}
                        disabled={savingPresets}
                        className="h-6 px-2 text-[11px]"
                      >
                        Save
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setIsAddingPreset(false)}
                        className="h-6 px-1.5 text-[11px]"
                      >
                        ✕
                      </Button>
                    </div>
                  )}
                </div>
              </div>

              {/* Group Checkboxes Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 max-h-48 overflow-y-auto pr-1">
                {displayedGroups.map((grp) => {
                  const gId = grp.chat_id || grp.id;
                  if (!gId) return null;
                  const isChecked = selectedGroupIds.has(gId);
                  return (
                    <label
                      key={gId}
                      className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                        isChecked
                          ? "bg-primary/10 border-primary/40 text-foreground font-semibold"
                          : "bg-white dark:bg-slate-950 border-border text-muted-foreground hover:bg-muted/50"
                      }`}
                    >
                      <Checkbox
                        checked={isChecked}
                        onCheckedChange={(checked) => {
                          setSelectedGroupIds((prev) => {
                            const next = new Set(prev);
                            if (checked) next.add(gId);
                            else next.delete(gId);
                            return next;
                          });
                          setActivePresetId("custom");
                        }}
                      />
                      <span className="truncate">{grp.name}</span>
                    </label>
                  );
                })}
                {displayedGroups.length === 0 && (
                  <div className="col-span-full py-4 text-center text-xs text-muted-foreground">
                    No matching groups found.
                  </div>
                )}
              </div>

              {/* Horizontal Quick-Preset Buttons Bar (All, My Group, Second Group, Third Group...) */}
              <div className="pt-2 border-t flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold text-muted-foreground mr-1">
                  Quick Select:
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant={activePresetId === "all" ? "default" : "outline"}
                  onClick={handleSelectAllGroups}
                  className="h-7 px-3 text-xs font-bold rounded-full"
                >
                  All ({totalAvailableGroups.length})
                </Button>

                {groupPresets.map((preset) => {
                  const isActive = activePresetIds.has(preset.id) || activePresetId === preset.id;
                  const isEditing = editingPresetId === preset.id;

                  if (isEditing) {
                    return (
                      <div key={preset.id} className="flex items-center gap-1 bg-white dark:bg-slate-950 border rounded-full px-2 py-0.5">
                        <Input
                          value={editingPresetName}
                          onChange={(e) => setEditingPresetName(e.target.value)}
                          className="h-5 w-24 text-[11px] border-0 p-0 focus-visible:ring-0"
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleRenamePreset(preset.id);
                            if (e.key === "Escape") setEditingPresetId(null);
                          }}
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={() => handleRenamePreset(preset.id)}
                          className="text-emerald-600 hover:text-emerald-700 text-[11px] font-bold px-1"
                        >
                          ✓
                        </button>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={preset.id}
                      className={`inline-flex items-center rounded-full border transition-all ${
                        isActive
                          ? "bg-primary text-primary-foreground border-primary shadow-xs"
                          : "bg-white dark:bg-slate-950 hover:bg-muted border-border"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleApplyPreset(preset)}
                        className="px-3 py-1 text-xs font-bold flex items-center gap-1.5"
                      >
                        <span>{preset.name}</span>
                        <span className={`text-[10px] ${isActive ? "opacity-85" : "text-muted-foreground"}`}>
                          ({preset.groupIds.length})
                        </span>
                      </button>
                      <div className={`flex items-center pr-1.5 gap-0.5 border-l pl-1 ${isActive ? "border-primary-foreground/25" : "border-border"}`}>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPresetId(preset.id);
                            setEditingPresetName(preset.name);
                          }}
                          title="Rename preset"
                          className={`p-0.5 rounded hover:opacity-100 opacity-70 ${isActive ? "text-primary-foreground" : "text-muted-foreground"}`}
                        >
                          <Pencil className="h-2.5 w-2.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeletePreset(preset.id)}
                          title="Delete preset"
                          className={`p-0.5 rounded hover:text-red-500 opacity-70 hover:opacity-100 ${isActive ? "text-primary-foreground" : "text-muted-foreground"}`}
                        >
                          <Trash2 className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Render ONLY the active vehicle category section */}
          {(() => {
            const activeMeta =
              allCategories.find((c) => c.key === activeVehicleCategory) ||
              allCategories[0];
            const currentVariations =
              categoryVariations[activeVehicleCategory] || [];
            const currentSelectedId = selectedVarIds[activeVehicleCategory] || "";
            const currentSelectedVar = currentSelectedId
              ? currentVariations.find((v) => v.id === currentSelectedId)
              : undefined;
            const currentPrice =
              categoryPrices[activeVehicleCategory] ?? currentSelectedVar?.price ?? 0;
            const currentVariationName = currentSelectedVar?.name || "";

            return (
              <VehicleDispatchSection
                key={activeMeta.key}
                title={activeMeta.label}
                icon={activeMeta.icon}
                variations={currentVariations}
                setVariations={(updater) => {
                  setCategoryVariations((prev) => {
                    const current = prev[activeVehicleCategory] || currentVariations;
                    const updated = typeof updater === "function" ? updater(current) : updater;
                    return { ...prev, [activeVehicleCategory]: updated };
                  });
                }}
                selectedVariationId={currentSelectedId}
                isNameOnlySelection={Boolean(nameOnlySelectedCats[activeVehicleCategory])}
                onSelectVehicleNameOnly={(id) => {
                  hasUserEditedPricingRef.current = true;
                  const isDeselect = selectedVarIds[activeVehicleCategory] === id;
                  setSelectedVarIds((prev) => ({
                    ...prev,
                    [activeVehicleCategory]: isDeselect ? "" : id,
                  }));
                  setNameOnlySelectedCats((prev) => ({
                    ...prev,
                    [activeVehicleCategory]: !isDeselect,
                  }));
                }}
                onSelectVariation={(id) => {
                  hasUserEditedPricingRef.current = true;
                  setNameOnlySelectedCats((prev) => ({
                    ...prev,
                    [activeVehicleCategory]: false,
                  }));
                  setSelectedVarIds((prev) => {
                    const nextId = prev[activeVehicleCategory] === id ? "" : id;
                    return { ...prev, [activeVehicleCategory]: nextId };
                  });
                  if (currentSelectedId === id) {
                    // Deselected -> recalculate using category Normal/Fallback rate
                    const catConf = pricingConfig[activeMeta.settingsKey] || DEFAULT_PRICING[activeMeta.settingsKey] || {
                      base_price: 500,
                      per_km_rate: 150,
                      coverage_km: 2,
                      discount_percentage: 10,
                    };
                    const normalFare = calculateModelFare(
                      Math.max(distanceKm, 0),
                      {},
                      catConf,
                      isRoundTrip,
                      {
                        isAc,
                        isHighroof,
                        isMountainArea,
                        isCountryArea,
                        isPeakSeason,
                        isMoreDay,
                        multiDayNights,
                        isDAccommodation,
                        isDMeals,
                        isMultiStop,
                      },
                      pricingConfig._surcharges,
                      activeMeta.settingsKey
                    );
                    setCategoryPrices((prev) => ({ ...prev, [activeVehicleCategory]: normalFare }));
                  } else {
                    const v = currentVariations.find((item) => item.id === id);
                    if (v) {
                      setCategoryPrices((prev) => ({ ...prev, [activeVehicleCategory]: v.price }));
                    }
                  }
                }}
                currentPrice={computeEffectiveFare(currentPrice)}
                onChangePrice={(price) => {
                  if (manualFareOverride !== null) {
                    setManualFareOverride(price);
                  } else {
                    setCategoryPrices((prev) => ({ ...prev, [activeVehicleCategory]: price }));
                  }
                }}
                hireMessage={generateHireMessage(
                  activeMeta.label,
                  currentVariationName,
                  currentPrice
                )}
                onSend={() =>
                  handleSendToGroups(
                    activeMeta.label,
                    currentVariationName,
                    currentPrice
                  )
                }
                onSaveOnly={() =>
                  handleSaveOnly(
                    activeMeta.label,
                    currentVariationName,
                    currentPrice
                  )
                }
                isSavingOnly={isSavingOnly}
                onSendCustomer={() =>
                  openSendCustomerModal(
                    activeMeta.label,
                    currentVariationName,
                    currentPrice
                  )
                }
                isSendingCustomer={isSendingCustomer}
                onOpenAssignModal={() => setIsAssignModalOpen(true)}
                isSending={sendingCategory === activeMeta.label}
                isCancelled={isCancelled}
                isLockedForEdit={isLockedForEdit}
                onRequestUnlock={() => setShowUnlockDialog(true)}
                onToggleLock={handleToggleLock}
                effectiveDistanceKm={effectiveTotalDistance}
                paxText={pax}
              />
            );
          })()}
        </div>

        {/* Save & Send Customer Multi-Number Dialog */}
        <Dialog open={showSendCustomerModal} onOpenChange={setShowSendCustomerModal}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="text-base font-bold flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-blue-600" />
                Save & Send Summary to Customer
              </DialogTitle>
              <DialogDescription className="text-xs">
                Review or edit the customer WhatsApp number(s) for Order #{order.order_code}. You can add extra numbers using +.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-2">
              {order.custom_fields?.saved_and_sent_to_customer && (
                <div className="p-2.5 rounded-lg border border-amber-300 bg-amber-50/80 dark:bg-amber-950/30 space-y-2 text-xs">
                  <div className="font-bold text-amber-900 dark:text-amber-200">
                    ⚠️ Already sent to customer once! Choose how to save this quote:
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setSendCustomerMode("duplicate")}
                      className={`p-2 rounded-md border text-left transition-all ${
                        sendCustomerMode === "duplicate"
                          ? "border-blue-600 bg-blue-50 text-blue-900 font-bold shadow-2xs"
                          : "border-slate-300 bg-background text-muted-foreground"
                      }`}
                    >
                      <div className="text-[11px]">📑 Create Duplicate</div>
                      <div className="text-[10px] font-normal opacity-80">
                        Keep #{order.order_code} &amp; save new #{String(order.order_code).replace(/-\d+$/, "")}-1
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSendCustomerMode("update")}
                      className={`p-2 rounded-md border text-left transition-all ${
                        sendCustomerMode === "update"
                          ? "border-blue-600 bg-blue-50 text-blue-900 font-bold shadow-2xs"
                          : "border-slate-300 bg-background text-muted-foreground"
                      }`}
                    >
                      <div className="text-[11px]">✏️ Update Current</div>
                      <div className="text-[10px] font-normal opacity-80">
                        Overwrite #{order.order_code}
                      </div>
                    </button>
                  </div>
                </div>
              )}

              {customerSendNumbers.map((num, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <Input
                    value={num}
                    onChange={(e) => {
                      const next = [...customerSendNumbers];
                      next[idx] = e.target.value;
                      setCustomerSendNumbers(next);
                    }}
                    placeholder="e.g. 94771234567"
                    className="h-8 text-xs font-mono"
                  />
                  {customerSendNumbers.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setCustomerSendNumbers((prev) => prev.filter((_, i) => i !== idx))}
                      className="h-8 w-8 p-0 text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCustomerSendNumbers((prev) => [...prev, ""])}
                className="h-7 text-xs gap-1"
              >
                <Plus className="h-3.5 w-3.5" /> Add Another Number
              </Button>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => setShowSendCustomerModal(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isSendingCustomer}
                onClick={() => {
                  if (pendingSendPayload) {
                    handleSendToCustomer(
                      pendingSendPayload.vehicleCategory,
                      pendingSendPayload.variationName,
                      pendingSendPayload.fare,
                      customerSendNumbers,
                      sendCustomerMode
                    );
                  }
                }}
                className="bg-blue-600 hover:bg-blue-700 text-white"
              >
                {isSendingCustomer ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null}
                OK & Send
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Locked Notice Dialog (Info-Only — NO Unlock button here! Admin must click dedicated Unlock button) */}
        <AlertDialog open={showUnlockDialog} onOpenChange={setShowUnlockDialog}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
                <Lock className="h-5 w-5" />
                Order Locked
              </AlertDialogTitle>
              <AlertDialogDescription className="text-xs leading-relaxed">
                Order <strong>#{order.order_code}</strong> is currently locked to prevent accidental edits.
                Please click the dedicated <strong>Unlock</strong> button in the header or Hire Information footer to make changes.
                <br />
                <span className="text-muted-foreground mt-1 block">
                  (මෙම ඇණවුම Lock කර ඇත. Edit කිරීමට අවශ්‍ය නම් කරුණාකර <strong>Unlock</strong> බටන් එක ඔබන්න.)
                </span>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="bg-amber-600 hover:bg-amber-700 text-white hover:text-white font-bold border-0">
                OK
              </AlertDialogCancel>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowBroadcastMonitor(true)}
            className="h-7 px-2.5 text-[11px] gap-1 font-semibold border-emerald-300 text-emerald-700 hover:bg-emerald-50"
          >
            <Radio className="h-3 w-3" />
            Live Broadcast Status
          </Button>
          {/* 3-Way Driver & Owner Assignment Modal */}
        <DriverAssignConfirmModal
          order={order}
          isOpen={isAssignModalOpen}
          onClose={() => setIsAssignModalOpen(false)}
          onConfirmed={() => {
            setIsAssignModalOpen(false);
            onOrderUpdated();
          }}
          driverGroups={totalAvailableGroups}
          editedPickup={fromLoc}
          editedDropoff={toLoc}
          editedFare={computeEffectiveFare(
            categoryPrices[activeVehicleCategory] ||
              categoryVariations[activeVehicleCategory]?.find(
                (v) => v.id === selectedVarIds[activeVehicleCategory]
              )?.price ||
              order.total_fare ||
              0
          )}
          editedVehicleType={`${activeCategoryMeta.label} (${
            categoryVariations[activeVehicleCategory]?.find(
              (v) => v.id === selectedVarIds[activeVehicleCategory]
            )?.name || "Standard"
          })`}
        />
        {/* Live Broadcast Queue Status Modal */}
        <OrderBroadcastStatusModal
          orderCode={order.order_code}
          isOpen={showBroadcastMonitor}
          onClose={() => setShowBroadcastMonitor(false)}
        />
      </CardContent>
    </Card>
  );
}

// Subcomponent for each vehicle category matching the PDF layout
interface VehicleDispatchSectionProps {
  title: string;
  icon: string;
  variations: VehicleVariation[];
  setVariations: React.Dispatch<React.SetStateAction<VehicleVariation[]>>;
  selectedVariationId: string;
  isNameOnlySelection?: boolean;
  onSelectVariation: (id: string) => void;
  onSelectVehicleNameOnly?: (id: string) => void;
  currentPrice: number;
  onChangePrice: (val: number) => void;
  hireMessage: string;
  onSend: () => void;
  onSaveOnly?: () => void;
  isSavingOnly?: boolean;
  onSendCustomer?: () => void;
  isSendingCustomer?: boolean;
  onOpenAssignModal?: () => void;
  isSending: boolean;
  isCancelled?: boolean;
  isLockedForEdit?: boolean;
  onRequestUnlock?: () => void;
  onToggleLock?: () => void;
  effectiveDistanceKm?: number;
  paxText?: string;
}

function VehicleDispatchSection({
  title,
  icon,
  variations,
  setVariations,
  selectedVariationId,
  isNameOnlySelection,
  onSelectVariation,
  onSelectVehicleNameOnly,
  currentPrice,
  onChangePrice,
  hireMessage,
  onSend,
  onSaveOnly,
  isSavingOnly,
  onSendCustomer,
  isSendingCustomer,
  onOpenAssignModal,
  isSending,
  isCancelled,
  isLockedForEdit,
  onRequestUnlock,
  onToggleLock,
  effectiveDistanceKm = 0,
  paxText = "",
}: VehicleDispatchSectionProps) {
  const handleVariationPriceChange = (id: string, price: number) => {
    if (isLockedForEdit && onRequestUnlock) {
      onRequestUnlock();
      return;
    }
    setVariations((prev) =>
      prev.map((v) => (v.id === id ? { ...v, price } : v))
    );
    if (selectedVariationId === id) {
      onChangePrice(price);
    }
  };

  return (
    <div className="bg-slate-100/90 dark:bg-slate-900/80 p-4 rounded-xl border shadow-xs space-y-3">
      <h3 className="text-base font-black tracking-tight text-slate-800 dark:text-slate-100 flex items-center gap-2">
        <span>{icon}</span>
        <span>{title}</span>
      </h3>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Left Side: 4 Variations (lg:col-span-7) */}
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {variations.map((v, idx) => {
            const isSelected = selectedVariationId === v.id;
            const isCardHighlighted = isSelected && !isNameOnlySelection;
            return (
              <div
                key={v.id}
                onClick={() => {
                  if (isLockedForEdit && onRequestUnlock) {
                    onRequestUnlock();
                    return;
                  }
                  onSelectVariation(v.id);
                }}
                className={`p-3 rounded-lg border-2 cursor-pointer transition-all flex flex-col justify-between gap-2 shadow-2xs ${
                  isCardHighlighted
                    ? "bg-white dark:bg-slate-800 border-primary ring-2 ring-primary/20"
                    : "bg-white/70 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 hover:border-slate-300"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  {isSelected ? (
                    <Input
                      type="text"
                      value={v.name}
                      readOnly={isLockedForEdit}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isLockedForEdit && onRequestUnlock) onRequestUnlock();
                      }}
                      onChange={(e) => {
                        const newName = e.target.value;
                        setVariations((prev) =>
                          prev.map((item) => (item.id === v.id ? { ...item, name: newName } : item))
                        );
                      }}
                      className="h-7 text-xs font-bold bg-background flex-1"
                    />
                  ) : (
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      Variation {idx + 1}: {v.name}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isLockedForEdit && onRequestUnlock) {
                        onRequestUnlock();
                        return;
                      }
                      if (onSelectVehicleNameOnly) {
                        onSelectVehicleNameOnly(v.id);
                      } else {
                        onSelectVariation(v.id);
                      }
                    }}
                    title="Select vehicle name only (keep current fare)"
                    className={`h-4 w-4 shrink-0 rounded-full border flex items-center justify-center transition-colors ${
                      isSelected
                        ? "bg-primary border-primary text-white"
                        : "border-slate-300 dark:border-slate-600 hover:border-primary"
                    }`}
                  >
                    {isSelected && <Check className="h-3 w-3 stroke-[3]" />}
                  </button>
                </div>

                <div className="flex items-center gap-1.5 pt-1">
                  <span className="text-xs font-bold text-muted-foreground">Rs</span>
                  <Input
                    type="number"
                    value={v.price || ""}
                    readOnly={isLockedForEdit}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isLockedForEdit && onRequestUnlock) onRequestUnlock();
                    }}
                    onChange={(e) =>
                      handleVariationPriceChange(v.id, Number(e.target.value) || 0)
                    }
                    className="h-7 text-xs font-mono font-bold bg-background"
                  />
                </div>
              </div>
            );
          })}
        </div>

        {/* Right Side: Hire Information Card (lg:col-span-5) */}
        <div className="lg:col-span-5 flex flex-col justify-between p-3.5 rounded-xl border-2 border-red-300 dark:border-red-900/60 bg-blue-100/70 dark:bg-blue-950/40 shadow-xs space-y-3">
          <div>
            <div className="text-xs font-black uppercase text-blue-900 dark:text-blue-300 tracking-wider mb-2 flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5" />
              Hire Information
            </div>

            <div className="rounded-lg bg-white/90 dark:bg-slate-900/90 p-2.5 border text-[11px] font-mono leading-relaxed max-h-48 overflow-y-auto whitespace-pre-wrap select-text">
              {hireMessage}
            </div>
          </div>

          {/* Price & Action Buttons Footer (Save & Send Customer, Assign Driver, Send to Groups) */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-blue-200 dark:border-blue-900">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Rs</span>
                <Input
                  type="number"
                  value={currentPrice || ""}
                  readOnly={isLockedForEdit}
                  onClick={() => {
                    if (isLockedForEdit && onRequestUnlock) onRequestUnlock();
                  }}
                  onChange={(e) => {
                    if (isLockedForEdit && onRequestUnlock) {
                      onRequestUnlock();
                      return;
                    }
                    onChangePrice(Number(e.target.value) || 0);
                  }}
                  className="w-24 sm:w-28 h-8 text-xs font-mono font-black bg-white text-black border border-slate-300"
                />
              </div>
              {(() => {
                const netFare = Number(currentPrice || 0);
                const distVal = Number(effectiveDistanceKm || 0);
                const paxMatch = String(paxText || "").match(/\d+/);
                const paxCount = paxMatch ? parseInt(paxMatch[0], 10) : 0;
                const perKmCost = netFare > 0 && distVal > 0 ? Math.round(netFare / distVal) : 0;
                const perPersonCost = netFare > 0 && paxCount > 0 ? Math.round(netFare / paxCount) : 0;
                return (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-sky-100 dark:bg-sky-950/60 border border-sky-300 dark:border-sky-700 text-[11px] font-bold text-sky-900 dark:text-sky-200">
                      🛣️ Per KM: <strong className="font-mono">{perKmCost > 0 ? `Rs ${perKmCost.toLocaleString("en-US")}` : "—"}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 text-[11px] font-bold text-emerald-900 dark:text-emerald-200">
                      👤 Per Person: <strong className="font-mono">{perPersonCost > 0 ? `Rs ${perPersonCost.toLocaleString("en-US")}` : "—"}</strong>
                    </span>
                  </div>
                );
              })()}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {onSaveOnly && (
                <Button
                  onClick={() => (isLockedForEdit && onRequestUnlock ? onRequestUnlock() : onSaveOnly())}
                  disabled={isSavingOnly || isCancelled}
                  type="button"
                  variant="outline"
                  className="gap-1.5 text-xs font-bold border-slate-400 text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 shadow-2xs h-8"
                  size="sm"
                  title="Save booking details to database (without messaging customer)"
                >
                  {isSavingOnly ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Saving...
                    </>
                  ) : (
                    <>
                      <Save className="h-3.5 w-3.5 text-slate-700 dark:text-slate-300" />
                      Save
                    </>
                  )}
                </Button>
              )}

              {onSendCustomer && (
                <Button
                  onClick={onSendCustomer}
                  disabled={isSendingCustomer || isCancelled}
                  type="button"
                  variant="outline"
                  className="gap-1.5 text-xs font-bold border-blue-600 text-blue-700 dark:text-blue-300 bg-white dark:bg-slate-900 hover:bg-blue-50 dark:hover:bg-blue-950/50 shadow-2xs h-8"
                  size="sm"
                  title="Save order details to database & send booking summary to customer on WhatsApp"
                >
                  {isSendingCustomer ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Saving & Sending...
                    </>
                  ) : (
                    <>
                      <MessageSquare className="h-3.5 w-3.5 text-blue-600" />
                      Save & Send Customer
                    </>
                  )}
                </Button>
              )}

              {onOpenAssignModal && (
                <Button
                  onClick={onOpenAssignModal}
                  disabled={isCancelled}
                  type="button"
                  variant="outline"
                  className="gap-1.5 text-xs font-bold border-emerald-500 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 shadow-2xs h-8"
                  size="sm"
                  title="Assign driver/owner and dispatch 3-way confirmation"
                >
                  <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                  Assign Driver
                </Button>
              )}

              <Button
                onClick={onSend}
                disabled={isSending || isCancelled}
                className={`gap-1.5 text-xs font-bold shadow-sm h-8 ${
                  isCancelled
                    ? "bg-slate-200 dark:bg-slate-800 text-slate-500 cursor-not-allowed border"
                    : "bg-primary hover:bg-primary/90 text-white"
                }`}
                size="sm"
              >
                {isSending ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Sending...
                  </>
                ) : isCancelled ? (
                  <>
                    <XCircle className="h-3.5 w-3.5 text-red-500" />
                    Cancelled
                  </>
                ) : (
                  <>
                    <Send className="h-3.5 w-3.5" />
                    Send
                  </>
                )}
              </Button>

              {onToggleLock && !isCancelled && (
                <Button
                  type="button"
                  onClick={onToggleLock}
                  size="sm"
                  variant="outline"
                  className={`gap-1.5 text-xs font-bold h-8 shadow-2xs ${
                    isLockedForEdit
                      ? "border-amber-500 text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100"
                      : "border-slate-400 text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-100"
                  }`}
                  title={isLockedForEdit ? "Unlock this order to edit details" : "Lock this order to prevent accidental edits"}
                >
                  {isLockedForEdit ? (
                    <>
                      <Unlock className="h-3.5 w-3.5 text-amber-600" />
                      Unlock
                    </>
                  ) : (
                    <>
                      <Lock className="h-3.5 w-3.5 text-slate-600" />
                      Lock
                    </>
                  )}
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
