import React, { useState, useEffect, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Car,
  Bike,
  Navigation,
  Clock,
  Loader2,
  MapPin,
  Sparkles,
  Phone,
  User,
  PlusCircle,
  AlertCircle,
  Truck,
  Bus,
  RotateCcw,
  Trash2,
  ArrowUp,
  ArrowDown,
  Route,
  Save,
} from "lucide-react";
import {
  DEFAULT_PRICING,
  DEFAULT_SURCHARGES,
  isSurchargeApplicableToVehicle,
  computeConditionCharge,
  VehiclePricing,
  VehicleModel,
  PricingConfigMap,
} from "./VehiclePricingSettings";
import CalendarDatePicker, { parseSafeDate } from "./CalendarDatePicker";

interface CreateManualOrderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOrderCreated: () => void;
}

type ServiceCategoryType = "transport" | "rent_a_car" | "driver_hire" | "delivery";
type VehicleKey = "car" | "van" | "three_wheeler" | "motorbike" | "lorry" | "bus";

interface ManualStopItem {
  id: string;
  address: string;
  district: string;
  village: string;
}

interface RouteLegItem {
  from: string;
  to: string;
  distance_km: number;
  is_return_leg?: boolean;
}

const VEHICLE_OPTIONS: { key: VehicleKey; label: string; icon: string }[] = [
  { key: "car", label: "Car", icon: "🚗" },
  { key: "van", label: "Van", icon: "🚐" },
  { key: "three_wheeler", label: "Three-wheeler", icon: "🛺" },
  { key: "motorbike", label: "Bike", icon: "🏍️" },
  { key: "lorry", label: "Lorry", icon: "🚚" },
  { key: "bus", label: "Bus", icon: "🚌" },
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

export default function CreateManualOrderModal({
  isOpen,
  onClose,
  onOrderCreated,
}: CreateManualOrderModalProps) {
  const { user } = useAuth();
  const { toast } = useToast();

  // Service Type
  const [serviceType, setServiceType] = useState<ServiceCategoryType>("transport");
  const isRentMode = serviceType === "rent_a_car";
  const [rentDays, setRentDays] = useState<number>(1);

  // Customer Details
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");

  // Route Details
  const [isMultiStop, setIsMultiStop] = useState(false);
  const [pickupAddress, setPickupAddress] = useState("");
  const [dropoffAddress, setDropoffAddress] = useState("");
  const [pickupDistrict, setPickupDistrict] = useState("");
  const [pickupVillage, setPickupVillage] = useState("");
  const [dropoffDistrict, setDropoffDistrict] = useState("");
  const [dropoffVillage, setDropoffVillage] = useState("");
  const [stops, setStops] = useState<ManualStopItem[]>([
    { id: "stop-1", address: "", district: "", village: "" },
    { id: "stop-2", address: "", district: "", village: "" },
  ]);
  const [routeLegs, setRouteLegs] = useState<RouteLegItem[]>([]);
  const [distanceKm, setDistanceKm] = useState<number>(0);
  const [isCalculatingDistance, setIsCalculatingDistance] = useState(false);
  const [distanceSource, setDistanceSource] = useState<string | null>(null);

  // Booking & Schedule (default to Schedule Date so date/time pickers are immediately ready)
  const [bookingType, setBookingType] = useState<"now" | "schedule">("schedule");
  const [scheduledDate, setScheduledDate] = useState("");
  const [scheduledEndDate, setScheduledEndDate] = useState("");
  const [scheduledClockTime, setScheduledClockTime] = useState("");
  const [scheduledTime, setScheduledTime] = useState("");
  const [tripType, setTripType] = useState<"one_way" | "round_trip">("round_trip");
  const [tripMode, setTripMode] = useState<"one_way" | "up_and_down" | "round_trip">("up_and_down");
  const [multiDayNights, setMultiDayNights] = useState<number>(1);

  // Vehicle Category & Model Selection
  const [selectedVehicleKey, setSelectedVehicleKey] = useState<VehicleKey>("car");
  const [selectedModelId, setSelectedModelId] = useState<string>("");
  const [pricingConfig, setPricingConfig] = useState<PricingConfigMap>(DEFAULT_PRICING);

  // Fare Details (System Auto-Calculation vs Manual Calculation)
  const [totalFare, setTotalFare] = useState<number>(0);
  const [systemCalculatedFare, setSystemCalculatedFare] = useState<number>(0);
  const [manualDistanceKm, setManualDistanceKm] = useState<number | null>(null);
  const [manualTotalFare, setManualTotalFare] = useState<number | null>(null);
  const [manualPerDayFare, setManualPerDayFare] = useState<number | null>(null);
  const [manualDeposit, setManualDeposit] = useState<number | null>(null);
  const [manualExtraKmRate, setManualExtraKmRate] = useState<number | null>(null);
  const [discountAmount, setDiscountAmount] = useState<number | null>(null);
  const [isFareOverridden, setIsFareOverridden] = useState(false);
  const [extraKmOverride, setExtraKmOverride] = useState<number | null>(null);

  // Extra Attributes
  const [isAc, setIsAc] = useState(false);
  const [isNonAc, setIsNonAc] = useState(false);
  const [isSingleDay, setIsSingleDay] = useState(true);
  const [isMoreDay, setIsMoreDay] = useState(false);
  const [isHighroof, setIsHighroof] = useState(false);
  const [isFlatroof, setIsFlatroof] = useState(false);
  const [isAnyVan, setIsAnyVan] = useState(false);
  const [isMountainArea, setIsMountainArea] = useState(false);
  const [isCountryArea, setIsCountryArea] = useState(false);
  const [isPeakSeason, setIsPeakSeason] = useState(false);
  const [isDAccommodation, setIsDAccommodation] = useState(false);
  const [isDMeals, setIsDMeals] = useState(false);
  const [isHighwayTickets, setIsHighwayTickets] = useState(true);
  const [isParkingTickets, setIsParkingTickets] = useState(true);
  const [specialInstructions, setSpecialInstructions] = useState("");
  const [pax, setPax] = useState("");

  // Submitting
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Load latest pricing settings from DB & apply Admin Auto-Apply Surcharge defaults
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

        const { data } = await query.order("updated_at", { ascending: false }).limit(1).maybeSingle();
        let loaded = data?.value as any;
        if (!loaded) {
          const { data: fallback } = await supabase
            .schema("central_cab")
            .from("settings")
            .select("value")
            .eq("key", "cab_pricing")
            .order("updated_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          loaded = fallback?.value as any;
        }

        if (loaded && typeof loaded === "object") {
          const merged: PricingConfigMap = { ...DEFAULT_PRICING };
          for (const k of Object.keys(loaded)) {
            if (k === "_surcharges") {
              merged._surcharges = { ...DEFAULT_SURCHARGES, ...(loaded._surcharges || {}) };
            } else if (loaded[k]) {
              merged[k] = {
                ...(DEFAULT_PRICING[k] || {}),
                ...loaded[k],
                models: Array.isArray(loaded[k].models) && loaded[k].models.length > 0
                  ? loaded[k].models
                  : DEFAULT_PRICING[k]?.models || [],
              };
            }
          }
          if (!merged._surcharges) {
            merged._surcharges = { ...DEFAULT_SURCHARGES };
          }
          setPricingConfig(merged);

          // Apply Admin Settings Auto-Apply defaults for fresh booking
          const sc = merged._surcharges;
          setIsAc(Boolean(sc.auto_apply_ac));
          setIsNonAc(Boolean(sc.auto_apply_non_ac) && !Boolean(sc.auto_apply_ac));
          setIsHighroof(Boolean(sc.auto_apply_highroof));
          setIsMountainArea(Boolean(sc.auto_apply_mountain));
          setIsCountryArea(Boolean(sc.auto_apply_country));
          setIsPeakSeason(Boolean(sc.auto_apply_peak_season));
          setIsDAccommodation(Boolean(sc.auto_apply_driver_accommodation));
          setIsDMeals(Boolean(sc.auto_apply_driver_meals));
          setIsHighwayTickets(sc.auto_apply_highway_tickets ?? true);
          setIsParkingTickets(sc.auto_apply_parking_tickets ?? true);
        }
      } catch (err) {
        console.warn("Failed to load cab_pricing in CreateManualOrderModal:", err);
      }
    }
    if (isOpen) {
      loadPricing();
    }
  }, [isOpen, user]);

  // Auto-detect multi-day trips & Nights (Days - 1) from From Date -> To Date
  useEffect(() => {
    if (!scheduledDate || !scheduledEndDate) return;
    const start = parseSafeDate(scheduledDate);
    const end = parseSafeDate(scheduledEndDate);
    if (start && end) {
      const startDay = new Date(start.getFullYear(), start.getMonth(), start.getDate());
      const endDay = new Date(end.getFullYear(), end.getMonth(), end.getDate());
      const diffNights = Math.round((endDay.getTime() - startDay.getTime()) / (1000 * 60 * 60 * 24));
      if (diffNights >= 1) {
        setIsMoreDay(true);
        setIsSingleDay(false);
        setMultiDayNights(diffNights);
      } else {
        setIsSingleDay(true);
        setIsMoreDay(false);
        setMultiDayNights(1);
      }
    }
  }, [scheduledDate, scheduledEndDate]);

  // Current category configuration
  const currentCategoryConfig: VehiclePricing = useMemo(() => {
    return pricingConfig[selectedVehicleKey] || DEFAULT_PRICING[selectedVehicleKey] || {
      label: selectedVehicleKey,
      base_price: 500,
      per_km_rate: 150,
      coverage_km: 2,
      discount_percentage: 10,
      models: [],
    };
  }, [pricingConfig, selectedVehicleKey]);

  // Available models for currently selected vehicle category
  const availableModels: VehicleModel[] = useMemo(() => {
    if (Array.isArray(currentCategoryConfig.models) && currentCategoryConfig.models.length > 0) {
      return currentCategoryConfig.models;
    }
    return DEFAULT_PRICING[selectedVehicleKey]?.models || [];
  }, [currentCategoryConfig, selectedVehicleKey]);

  // Reset model selection when category changes (never auto-select the first model)
  useEffect(() => {
    setSelectedModelId("");
  }, [selectedVehicleKey]);

  // Active selected model (undefined until admin explicitly clicks a model)
  const activeModel: Partial<VehicleModel> | undefined = useMemo(() => {
    if (!selectedModelId) return undefined;
    return availableModels.find((m) => m.id === selectedModelId);
  }, [availableModels, selectedModelId]);

  // Auto-calculate inclusive Rent-a-Car Days whenever scheduledDate or scheduledEndDate changes
  useEffect(() => {
    if (!isRentMode) return;
    if (scheduledDate && scheduledEndDate) {
      const start = new Date(`${scheduledDate}T00:00:00`);
      const end = new Date(`${scheduledEndDate}T00:00:00`);
      if (!isNaN(start.getTime()) && !isNaN(end.getTime()) && end >= start) {
        const diffDays = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
        setRentDays(Math.max(1, diffDays));
        return;
      }
    }
    if (scheduledDate && !scheduledEndDate) {
      setRentDays(1);
    }
  }, [isRentMode, scheduledDate, scheduledEndDate]);

  // Auto-calculate system fare whenever distance, model, trip type, or conditions change
  useEffect(() => {
    if (isRentMode) {
      const dailyRate = Number((activeModel as any)?.rent_daily_rate ?? (currentCategoryConfig as any).rent_daily_rate ?? 0) || 0;
      const slabs: any[] =
        Array.isArray((activeModel as any)?.rent_discount_slabs) && (activeModel as any).rent_discount_slabs.length > 0
          ? (activeModel as any).rent_discount_slabs
          : Array.isArray((currentCategoryConfig as any).rent_discount_slabs)
            ? (currentCategoryConfig as any).rent_discount_slabs
            : [];
      const days = Math.max(1, Number(rentDays) || 1);
      let rawTotal = days * dailyRate;
      if (slabs.length > 0 && dailyRate > 0) {
        const matched = [...slabs]
          .sort((a, b) => (Number(b.min_days) || 0) - (Number(a.min_days) || 0))
          .find((s) => days >= (Number(s.min_days) || 1));
        if (matched) {
          const val = Math.max(0, Number(matched.discount_value) || 0);
          if (matched.discount_type === "fixed") {
            rawTotal = Math.max(0, rawTotal - val);
          } else {
            rawTotal = Math.max(0, Math.round(rawTotal * (1 - Math.min(100, val) / 100)));
          }
        }
      }
      setSystemCalculatedFare(Math.round(rawTotal));
      if (!isFareOverridden) {
        setTotalFare(Math.round(rawTotal));
      }
      return;
    }

    // When distance is 0 KM (fresh form or after Reset Form), fare must be 0 — never show base fare for 0 KM
    if (!distanceKm || Number(distanceKm) <= 0) {
      setSystemCalculatedFare(0);
      if (!isFareOverridden) {
        setTotalFare(0);
      }
      return;
    }

    const basePrice = Number(activeModel?.base_price ?? currentCategoryConfig.base_price) || 0;
    const perKmRate = Number(activeModel?.per_km_rate ?? currentCategoryConfig.per_km_rate) || 0;
    const coverageKm = Number(activeModel?.coverage_km ?? currentCategoryConfig.coverage_km) || 0;
    const discountPercentage = Number(activeModel?.discount_percentage ?? currentCategoryConfig.discount_percentage) || 0;

    const slabs =
      activeModel?.discount_slabs && activeModel.discount_slabs.length > 0
        ? activeModel.discount_slabs
        : currentCategoryConfig.discount_slabs && currentCategoryConfig.discount_slabs.length > 0
        ? currentCategoryConfig.discount_slabs
        : [];

    const surcharges = pricingConfig._surcharges || DEFAULT_SURCHARGES;
    // distanceKm in CreateManualOrderModal already represents the full Tour Distance for the selected tripType
    // (Up & Down holds full round-trip KM; One-Way divides by 2; Multi-Stop sums exact chained legs)
    const effectiveDistance = distanceKm;
    const chargeableKm = Math.max(0, effectiveDistance - coverageKm);
    let calculated = basePrice + chargeableKm * perKmRate;

    // Progressive slab-by-slab calculation (matches OrderDetailDispatchCard & pricingEngine)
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
      calculated = basePrice + totalSlabKmCharge;
    }

    if (tripType === "round_trip" && discountPercentage > 0) {
      const discount = calculated * (discountPercentage / 100);
      calculated = Math.max(0, calculated - discount);
    }

    // Condition & Terrain Surcharges (+) and Non-AC / Ticket Reductions (−)
    const modelId = activeModel?.id;
    if (isAc && isSurchargeApplicableToVehicle(surcharges, "ac_vehicles", selectedVehicleKey, modelId)) {
      calculated += computeConditionCharge(
        surcharges,
        "ac_by_vehicle",
        Number(surcharges?.ac_extra_charge ?? 1000),
        Number(surcharges?.ac_rate_per_km ?? 0),
        selectedVehicleKey,
        modelId,
        effectiveDistance
      );
    } else if (isNonAc && isSurchargeApplicableToVehicle(surcharges, "non_ac_vehicles", selectedVehicleKey, modelId)) {
      calculated -= computeConditionCharge(
        surcharges,
        "non_ac_by_vehicle",
        Number(surcharges?.non_ac_discount_charge ?? 1000),
        Number(surcharges?.non_ac_rate_per_km ?? 0),
        selectedVehicleKey,
        modelId,
        effectiveDistance
      );
    }
    if (!isHighwayTickets && isSurchargeApplicableToVehicle(surcharges, "highway_tickets_vehicles", selectedVehicleKey, modelId)) {
      calculated -= computeConditionCharge(
        surcharges,
        "highway_tickets_by_vehicle",
        Number(surcharges?.highway_tickets_charge ?? 0),
        Number(surcharges?.highway_tickets_rate_per_km ?? 0),
        selectedVehicleKey,
        modelId,
        effectiveDistance
      );
    }
    if (!isParkingTickets && isSurchargeApplicableToVehicle(surcharges, "parking_tickets_vehicles", selectedVehicleKey, modelId)) {
      calculated -= computeConditionCharge(
        surcharges,
        "parking_tickets_by_vehicle",
        Number(surcharges?.parking_tickets_charge ?? 0),
        Number(surcharges?.parking_tickets_rate_per_km ?? 0),
        selectedVehicleKey,
        modelId,
        effectiveDistance
      );
    }
    if (isHighroof && isSurchargeApplicableToVehicle(surcharges, "highroof_vehicles", selectedVehicleKey, modelId)) {
      calculated += Number(surcharges?.highroof_extra_charge ?? 1500);
    }
    if (isMountainArea && isSurchargeApplicableToVehicle(surcharges, "mountain_vehicles", selectedVehicleKey, modelId)) {
      calculated += Number(surcharges?.mountain_area_extra_charge ?? 2000);
    }
    if (isCountryArea && isSurchargeApplicableToVehicle(surcharges, "country_vehicles", selectedVehicleKey, modelId)) {
      calculated += Number(surcharges?.country_area_extra_charge ?? 1000);
    }
    if (isPeakSeason && isSurchargeApplicableToVehicle(surcharges, "peak_season_vehicles", selectedVehicleKey, modelId)) {
      calculated += Number(surcharges?.peak_season_extra_charge ?? 5000);
    }

    // Multi-Day Driver Charges (+) & Customer-Provided Facility Deductions (−)
    const accommAllowed = isSurchargeApplicableToVehicle(surcharges, "driver_accommodation_vehicles", selectedVehicleKey, modelId);
    const mealsAllowed = isSurchargeApplicableToVehicle(surcharges, "driver_meals_vehicles", selectedVehicleKey, modelId);
    const accommPerNight = accommAllowed ? Number(surcharges?.driver_accommodation_per_day ?? 2500) : 0;
    const mealsPerNight = mealsAllowed ? Number(surcharges?.driver_meals_per_day ?? 1500) : 0;
    if (isMoreDay) {
      const nights = Math.max(1, Number(multiDayNights) || 1);
      // Add driver accommodation + meals for all overnight nights (Days - 1)
      calculated += nights * (accommPerNight + mealsPerNight);
      // Deduct only when multi-day overnight charges were added and customer provides them
      if (isDAccommodation) {
        calculated -= nights * accommPerNight;
      }
      if (isDMeals) {
        calculated -= nights * mealsPerNight;
      }
    }

    const calculatedTotal = Math.max(basePrice, Math.round(calculated));
    setSystemCalculatedFare(calculatedTotal);
    if (!isFareOverridden) {
      setTotalFare(calculatedTotal);
    }
  }, [
    distanceKm,
    selectedVehicleKey,
    activeModel,
    currentCategoryConfig,
    tripType,
    isFareOverridden,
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
    pricingConfig,
    isMultiStop,
    isRentMode,
    rentDays,
  ]);

  // System Extra per KM rate strictly comes from configured vehicle/model per_km_rate in Settings
  // (Never inflated by condition/facility surcharges like AC, Highroof, Peak Season, etc.)
  const systemExtraKmRate = useMemo(() => {
    const configuredRate = Number(activeModel?.per_km_rate ?? currentCategoryConfig.per_km_rate);
    return configuredRate > 0 ? configuredRate : 120;
  }, [activeModel, currentCategoryConfig]);

  // Auto-calculate distance silently when District / Village selectors populate both Pickup & Drop-off (Single Drop only)
  useEffect(() => {
    if (isMultiStop) return;
    if (!pickupDistrict && !pickupVillage && !dropoffDistrict && !dropoffVillage) return;
    if (!pickupAddress.trim() || !dropoffAddress.trim()) return;
    const timer = setTimeout(async () => {
      try {
        setIsCalculatingDistance(true);
        const { data, error } = await supabase.functions.invoke("resolve-location-central_cab", {
          body: { from: pickupAddress.trim(), to: dropoffAddress.trim() },
        });
        if (!error && data?.ok && data.distance_km) {
          const oneWayKm = Number(data.distance_km);
          const mult = Number((pricingConfig._surcharges || DEFAULT_SURCHARGES).round_trip_multiplier) || 2;
          const tourKm = tripType === "round_trip" ? Math.round(oneWayKm * mult * 10) / 10 : oneWayKm;
          setDistanceKm(tourKm);
          setRouteLegs([]);
          setIsFareOverridden(false);
          setDistanceSource(`${data.source || "OSRM Road Routing"} (1-Way: ${oneWayKm} KM)`);
        }
      } catch (e) {
        console.warn("Auto distance from district/village notice:", e);
      } finally {
        setIsCalculatingDistance(false);
      }
    }, 700);
    return () => clearTimeout(timer);
  }, [isMultiStop, pickupDistrict, pickupVillage, dropoffDistrict, dropoffVillage, pickupAddress, dropoffAddress]);

  // Multi-Stop helpers
  const handleAddStop = () => {
    if (stops.length >= 10) return;
    setStops((prev) => [...prev, { id: `stop-${Date.now()}-${prev.length + 1}`, address: "", district: "", village: "" }]);
  };

  const handleRemoveStop = (id: string) => {
    setStops((prev) => (prev.length <= 2 ? prev : prev.filter((s) => s.id !== id)));
    setRouteLegs([]);
  };

  const handleMoveStop = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= stops.length) return;
    setStops((prev) => {
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
    setRouteLegs([]);
  };

  const handleUpdateStop = (id: string, patch: Partial<ManualStopItem>) => {
    setStops((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  // Auto-recalculate Multi-Stop distance when toggling One-Way vs Round-Trip if route was already calculated
  useEffect(() => {
    if (!isMultiStop || routeLegs.length === 0) return;
    const validStops = stops.map((s) => s.address.trim()).filter(Boolean);
    if (!pickupAddress.trim() || validStops.length < 2) return;
    const hasReturnNow = routeLegs.some((l) => l.is_return_leg);
    const shouldHaveReturn = tripType === "round_trip";
    if (hasReturnNow !== shouldHaveReturn) {
      handleCalculateDistance(shouldHaveReturn);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripType, isMultiStop]);

  // Auto-calculate distance via resolve-location-central_cab (supports both Single Drop & Multi-Stop Waypoints)
  const handleCalculateDistance = async (overrideIncludeReturn?: boolean) => {
    if (isMultiStop) {
      const validStops = stops.map((s) => s.address.trim()).filter(Boolean);
      if (!pickupAddress.trim() || validStops.length < 2) {
        toast({
          title: "Pickup & At Least 2 Stops Required",
          description: "Please enter Pickup and at least 2 stop locations to calculate multi-stop distance.",
          variant: "destructive",
        });
        return;
      }

      try {
        setIsCalculatingDistance(true);
        setDistanceSource(null);
        const includeReturn = overrideIncludeReturn !== undefined ? overrideIncludeReturn : tripType === "round_trip";
        const waypoints = [pickupAddress.trim(), ...validStops];
        const { data, error } = await supabase.functions.invoke("resolve-location-central_cab", {
          body: { waypoints, include_return_leg: includeReturn },
        });

        if (!error && data?.ok && data.total_distance_km) {
          const totalKm = Number(data.total_distance_km);
          const legs: RouteLegItem[] = Array.isArray(data.legs)
            ? data.legs.map((l: any) => ({
                from: l.from,
                to: l.to,
                distance_km: Number(l.distance_km),
                is_return_leg: Boolean(l.is_return_leg),
              }))
            : [];
          setRouteLegs(legs);
          setDistanceKm(totalKm);
          setDropoffAddress(validStops.join(" → "));
          setIsFareOverridden(false);
          setDistanceSource(
            `Multi-Stop (${validStops.length} Stops${includeReturn ? " + Return Leg" : ""}) = ${totalKm} KM`
          );
          toast({
            title: "Multi-Stop Distance Calculated",
            description: `Total chained route distance: ${totalKm} KM across ${legs.length} legs.`,
          });
        } else {
          toast({
            title: "Route Notice",
            description: data?.error || "Could not auto-calculate one or more stop locations. Check spelling or enter KM manually.",
            variant: "destructive",
          });
        }
      } catch (err: any) {
        console.warn("Multi-stop distance calculate error:", err);
        toast({
          title: "Distance Error",
          description: "Failed to calculate multi-stop route. You can manually enter the total KM.",
          variant: "destructive",
        });
      } finally {
        setIsCalculatingDistance(false);
      }
      return;
    }

    if (!pickupAddress.trim() || !dropoffAddress.trim()) {
      toast({
        title: "Pickup & Drop-off Required",
        description: "Please enter both pickup and destination locations to calculate route distance.",
        variant: "destructive",
      });
      return;
    }

    try {
      setIsCalculatingDistance(true);
      setDistanceSource(null);

      const { data, error } = await supabase.functions.invoke("resolve-location-central_cab", {
        body: { from: pickupAddress.trim(), to: dropoffAddress.trim() },
      });

      if (!error && data?.ok && data.distance_km) {
        const oneWayKm = Number(data.distance_km);
        const mult = Number((pricingConfig._surcharges || DEFAULT_SURCHARGES).round_trip_multiplier) || 2;
        const tourKm = tripType === "round_trip" ? Math.round(oneWayKm * mult * 10) / 10 : oneWayKm;
        setDistanceKm(tourKm);
        setRouteLegs([]);
        setIsFareOverridden(false);
        setDistanceSource(`${data.source || "OSRM Road Routing"} (1-Way: ${oneWayKm} KM)`);
        toast({
          title: "Distance Calculated",
          description: tripType === "round_trip"
            ? `Tour distance: ${tourKm} KM (1-Way: ${oneWayKm} KM × ${mult}).`
            : `Route distance: ${oneWayKm} KM via road routing.`,
        });
      } else {
        toast({
          title: "Notice",
          description: "Could not auto-calculate GPS distance. You can type the KM manually.",
        });
      }
    } catch (err: any) {
      console.warn("Distance calculate error:", err);
      toast({
        title: "Distance Error",
        description: "Failed to calculate road route. You can manually enter the KM.",
        variant: "destructive",
      });
    } finally {
      setIsCalculatingDistance(false);
    }
  };

  // Generate prefix-based sequential order code (e.g. Hir 001, Rnt 001, Drv 001, Del 001)
  const generateNewOrderCode = async (prefix: string): Promise<string> => {
    try {
      const { data, error } = await supabase
        .schema("central_cab")
        .from("orders")
        .select("order_code")
        .ilike("order_code", `${prefix} %`)
        .order("created_at", { ascending: false })
        .limit(50);

      if (!error && Array.isArray(data)) {
        let maxNum = 0;
        for (const row of data) {
          const match = String(row.order_code || "").match(/\d+/);
          if (match) {
            const val = parseInt(match[0], 10);
            if (!isNaN(val) && val > maxNum) {
              maxNum = val;
            }
          }
        }
        const nextNum = maxNum + 1;
        return `${prefix} ${String(nextNum).padStart(3, "0")}`;
      }
    } catch (e) {
      console.warn("Error getting order sequence:", e);
    }
    return `${prefix} ${Date.now().toString().slice(-4)}`;
  };

  // Submit and create order in DB (silentSaveOnly = true skips Admin WhatsApp copy)
  const handleCreateOrder = async (silentSaveOnly = false) => {
    // Default Customer Name to "Guest" if left blank
    const finalCustomerName = customerName.trim() || "Guest";

    const cleanPhone = customerPhone.replace(/\D/g, "");
    if (!cleanPhone || cleanPhone.length < 9) {
      toast({
        title: "Valid Phone Required",
        description: "Please enter a valid customer WhatsApp / phone number (at least 9 digits).",
        variant: "destructive",
      });
      return;
    }

    // Standardize Sri Lankan phone number (077... -> 9477...)
    let formattedPhone = cleanPhone;
    if (formattedPhone.startsWith("0")) {
      formattedPhone = "94" + formattedPhone.slice(1);
    } else if (!formattedPhone.startsWith("94") && formattedPhone.length === 9) {
      formattedPhone = "94" + formattedPhone;
    }

    if (!pickupAddress.trim()) {
      toast({ title: "Pickup Location Required", description: "Please provide a pickup location.", variant: "destructive" });
      return;
    }

    if (!pickupDistrict) {
      toast({
        title: "Pickup District Required",
        description: "Please select the Pickup District (දිස්ත්‍රික්කය) before creating the order.",
        variant: "destructive",
      });
      return;
    }

    const validMultiStops = stops.filter((s) => s.address.trim().length > 0);
    if (isMultiStop) {
      if (validMultiStops.length < 2) {
        toast({
          title: "At Least 2 Stops Required",
          description: "Please enter at least 2 stop locations for a Multi-Stop Trip.",
          variant: "destructive",
        });
        return;
      }
    } else if (serviceType !== "rent_a_car" && !dropoffAddress.trim()) {
      toast({ title: "Drop-off Location Required", description: "Please provide a drop-off location.", variant: "destructive" });
      return;
    } else if (serviceType !== "rent_a_car" && !dropoffDistrict) {
      toast({
        title: "Drop-off District Required",
        description: "Please select the Drop-off District (දිස්ත්‍රික්කය) before creating the order.",
        variant: "destructive",
      });
      return;
    }

    const finalDropoffAddress = isMultiStop
      ? validMultiStops.map((s) => s.address.trim()).join(" → ")
      : dropoffAddress.trim() || pickupAddress.trim();

    try {
      setIsSubmitting(true);

      // Determine prefix according to service category
      let codePrefix = "Hir";
      if (serviceType === "rent_a_car") codePrefix = "Rnt";
      else if (serviceType === "driver_hire") codePrefix = "Drv";
      else if (serviceType === "delivery") codePrefix = "Del";

      const orderCode = await generateNewOrderCode(codePrefix);

      // Vehicle display name (only append model name if admin explicitly selected a model)
      const variationName = activeModel?.name || "";
      const vehicleTypeDisplay = variationName
        ? `${currentCategoryConfig.label} (${variationName})`
        : `${currentCategoryConfig.label}`;

      // Schedule string (includes From -> To date range if multi-day)
      const dateRangePart =
        scheduledDate.trim() && scheduledEndDate.trim() && scheduledEndDate.trim() !== scheduledDate.trim()
          ? `${scheduledDate.trim()} to ${scheduledEndDate.trim()}`
          : scheduledDate.trim();
      const combinedCalStr = [dateRangePart, scheduledClockTime.trim()].filter(Boolean).join(" at ");
      const schedTime =
        bookingType === "schedule"
          ? combinedCalStr || scheduledTime.trim() || "Scheduled"
          : "Immediate (Now)";

      const roundTripMult = Number((pricingConfig._surcharges || DEFAULT_SURCHARGES).round_trip_multiplier) || 2;
      const systemTotalDistance = Number(distanceKm) || 0;
      const oneWayBaseDistance =
        tripType === "round_trip" && !isMultiStop && systemTotalDistance > 0
          ? Math.round((systemTotalDistance / roundTripMult) * 10) / 10
          : systemTotalDistance;
      const effectiveDistance = isRentMode
        ? (manualDistanceKm !== null
            ? Number(manualDistanceKm)
            : Number((activeModel as any)?.rent_per_day_km ?? (currentCategoryConfig as any).rent_per_day_km ?? 100))
        : (manualDistanceKm !== null ? Number(manualDistanceKm) : systemTotalDistance);
      const baseFareBeforeDiscount = manualTotalFare !== null
        ? Number(manualTotalFare)
        : Number(totalFare || systemCalculatedFare || 0);
      const appliedDiscount = discountAmount !== null ? Math.max(0, Number(discountAmount) || 0) : 0;
      const effectiveFare = Math.max(0, baseFareBeforeDiscount - appliedDiscount);
      const rentDefaultExtraKm = Number((activeModel as any)?.rent_extra_km_rate ?? (currentCategoryConfig as any).rent_extra_km_rate ?? systemExtraKmRate ?? 0);
      const computedExtraKm =
        manualExtraKmRate !== null
          ? Number(manualExtraKmRate)
          : extraKmOverride !== null
          ? extraKmOverride
          : isRentMode
            ? rentDefaultExtraKm
            : systemExtraKmRate;

      // Custom fields payload — strictly persists manual overrides, dates, model & conditions so OrderDetailDispatchCard never resets them
      const customFields = {
        manual_creation: true,
        created_by_admin: true,
        created_at_utc: new Date().toISOString(),
        vehicle_category_key: selectedVehicleKey,
        vehicle_model_id: selectedModelId || null,
        vehicle_variation_name: variationName || null,
        extra_km_rate: computedExtraKm,
        system_distance_km: oneWayBaseDistance,
        system_calculated_fare: Number(systemCalculatedFare) || 0,
        system_extra_km_rate: Number(systemExtraKmRate) || 0,
        manual_distance_km: manualDistanceKm,
        manual_fare: manualTotalFare !== null ? Number(manualTotalFare) : (isFareOverridden ? effectiveFare : null),
        manual_extra_km: manualExtraKmRate !== null ? Number(manualExtraKmRate) : extraKmOverride,
        discount_amount: discountAmount,
        rent_days: isRentMode ? Math.max(1, Number(rentDays) || 1) : undefined,
        rent_deposit: isRentMode
          ? (manualDeposit !== null
              ? Number(manualDeposit)
              : Number((activeModel as any)?.rent_deposit ?? (currentCategoryConfig as any).rent_deposit ?? 0))
          : undefined,
        pax: pax.trim() || null,
        saved_total_fare: effectiveFare,
        saved_distance_km: effectiveDistance,
        scheduled_start_date: scheduledDate.trim() || null,
        scheduled_end_date: scheduledEndDate.trim() || null,
        scheduled_clock_time: scheduledClockTime.trim() || null,
        trip_type: tripType,
        trip_mode: tripMode,
        is_ac: isAc,
        is_non_ac: isNonAc,
        is_single_day: isSingleDay,
        is_more_day: isMoreDay,
        multi_day_nights: isMoreDay ? Math.max(1, Number(multiDayNights) || 1) : 0,
        is_highroof: isHighroof,
        is_flatroof: isFlatroof,
        is_any_van: isAnyVan,
        is_mountain_area: isMountainArea,
        is_country_area: isCountryArea,
        is_peak_season: isPeakSeason,
        is_d_accommodation: isDAccommodation,
        is_d_meals: isDMeals,
        is_highway_tickets: isHighwayTickets,
        is_parking_tickets: isParkingTickets,
        pickup_district: pickupDistrict || null,
        pickup_village: pickupVillage.trim() || null,
        dropoff_district: dropoffDistrict || null,
        dropoff_village: dropoffVillage.trim() || null,
        is_multi_stop: isMultiStop,
        stops: isMultiStop
          ? validMultiStops.map((s) => ({
              text: s.address.trim(),
              district: s.district,
              village: s.village,
            }))
          : [],
        route_legs: isMultiStop ? routeLegs : [],
        one_way_distance_km: isMultiStop
          ? Math.round(routeLegs.filter((l) => !l.is_return_leg).reduce((sum, l) => sum + l.distance_km, 0) * 10) / 10
          : null,
        return_leg: isMultiStop ? routeLegs.find((l) => l.is_return_leg) || null : null,
        raw_data: {
          driver_date_duration: isMoreDay
            ? `${schedTime} (${Math.max(1, Number(multiDayNights) || 1) + 1} Days / ${Math.max(1, Number(multiDayNights) || 1)} Nights)`
            : schedTime,
          rent_duration: isMoreDay ? `${Math.max(1, Number(multiDayNights) || 1) + 1} Days` : "1 Day",
        },
      };

      const { data: newOrder, error } = await supabase
        .schema("central_cab")
        .from("orders")
        .insert([
          {
            user_id: user?.id,
            order_code: orderCode,
            service_type: serviceType,
            customer_name: finalCustomerName,
            customer_phone: formattedPhone,
            whatsapp_phone: formattedPhone,
            pickup_address: pickupAddress.trim(),
            dropoff_address: finalDropoffAddress,
            distance_km: effectiveDistance,
            base_price: Number(activeModel?.base_price ?? currentCategoryConfig.base_price) || 0,
            per_km_rate: Number(activeModel?.per_km_rate ?? currentCategoryConfig.per_km_rate) || 0,
            coverage_km: Number(activeModel?.coverage_km ?? currentCategoryConfig.coverage_km) || 0,
            discount_percentage: Number(activeModel?.discount_percentage ?? currentCategoryConfig.discount_percentage) || 0,
            total_fare: effectiveFare,
            total_amount: effectiveFare,
            vehicle_type: vehicleTypeDisplay,
            booking_type: bookingType,
            scheduled_time: schedTime,
            trip_type: tripType,
            special_instructions: specialInstructions.trim() || null,
            status: "pending",
            broadcasted_groups: [],
            order_items: [],
            custom_fields: customFields,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
        ])
        .select()
        .single();

      if (error) throw error;

      // Send Admin Copy to configured Admin WhatsApp Numbers (unless silent Save)
      if (!silentSaveOnly) {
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
        [
          val.admin_phone,
          val.admin_whatsapp_number,
          val.hire_admin_number,
          val.rent_admin_number,
          val.driver_hire_admin_number,
        ].forEach((n) => {
          if (n && String(n).trim()) adminNumbers.add(String(n).trim());
        });
        if (Array.isArray(val.admin_whatsapp_numbers)) {
          val.admin_whatsapp_numbers.forEach((n: any) => {
            if (n && String(n).trim()) adminNumbers.add(String(n).trim());
          });
        }

        const pickupPrefix = pickupDistrict && !pickupAddress.toLowerCase().includes(pickupDistrict.toLowerCase())
          ? `${pickupDistrict}${pickupVillage.trim() ? `, ${pickupVillage.trim()}` : ""} — `
          : "";
        const dropoffPrefix = dropoffDistrict && !finalDropoffAddress.toLowerCase().includes(dropoffDistrict.toLowerCase())
          ? `${dropoffDistrict}${dropoffVillage.trim() ? `, ${dropoffVillage.trim()}` : ""} — `
          : "";
        const routeSummaryAdmin = isMultiStop && routeLegs.length > 0
          ? `📍 *From:* ${pickupPrefix}${pickupAddress.trim()}\n🗺️ *Multi-Stop Route (${validMultiStops.length} Stops):*\n${routeLegs.map((l, i) => (l.is_return_leg ? `   ↩️ Return: ${l.from} → ${l.to} (${l.distance_km} km)` : `   ${i + 1}. ${l.from} → ${l.to} (${l.distance_km} km)`)).join("\n")}`
          : `📍 *From:* ${pickupPrefix}${pickupAddress.trim()}\n🏁 *To:* ${dropoffPrefix}${finalDropoffAddress}`;

        const paxLine = pax.trim() ? `\n👥 *Pax:* ${pax.trim()}` : "";
        const notesLine = specialInstructions.trim() ? `\n📝 *Note:* ${specialInstructions.trim()}` : "";
        const adminFareLine =
          appliedDiscount > 0
            ? `💵 *Original Fare:* LKR ${rawCalculatedFare.toLocaleString("en-US")}\n🏷️ *Discount:* -LKR ${appliedDiscount.toLocaleString("en-US")}\n💰 *Final Fare:* LKR ${Number(effectiveFare).toLocaleString("en-US")}`
            : `💰 *Total Fare:* LKR ${Number(effectiveFare).toLocaleString("en-US")}`;
        const adminMsg = `📋 *[ADMIN COPY - NEW MANUAL BOOKING]*\n━━━━━━━━━━━━━━━━━━━━\n📌 *Order Code:* #${orderCode}\n👤 *Customer:* ${finalCustomerName} (${formattedPhone})\n🚗 *Vehicle:* ${vehicleTypeDisplay}${paxLine}\n${routeSummaryAdmin}\n📅 *Schedule:* ${schedTime}\n🛣️ *Distance:* ${effectiveDistance} KM\n${adminFareLine}\n➕ *Extra per KM:* Rs ${Number(computedExtraKm).toLocaleString("en-US")}${notesLine}\n━━━━━━━━━━━━━━━━━━━━`;
        for (const adminNum of adminNumbers) {
          if (adminNum) {
            supabase.functions
              .invoke("send-whatsapp-central_cab", {
                body: { to: adminNum, message: adminMsg },
              })
              .catch((e) => console.warn("Admin copy manual booking warning:", e));
          }
        }
      } catch (adminErr) {
        console.warn("Failed to notify admin of manual booking:", adminErr);
      }
      }

      toast({
        title: silentSaveOnly ? "✅ Order Saved!" : "🎉 Order Created Successfully!",
        description: silentSaveOnly
          ? `Manual order #${orderCode} saved to Dispatch Center (no WhatsApp sent).`
          : `Manual order #${orderCode} has been recorded in the Dispatch Center.`,
      });

      onOrderCreated();
      onClose();
    } catch (err: any) {
      console.error("Manual order creation failed:", err);
      toast({
        title: "Order Creation Failed",
        description: err.message || "Could not save manual order.",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Reset Form / Clear All Data (Client requested: ඩේට clear කරගන්න)
  const handleResetForm = () => {
    setCustomerName("");
    setCustomerPhone("");
    setIsMultiStop(false);
    setPickupAddress("");
    setDropoffAddress("");
    setPickupDistrict("");
    setPickupVillage("");
    setDropoffDistrict("");
    setDropoffVillage("");
    setStops([
      { id: "stop-1", address: "", district: "", village: "" },
      { id: "stop-2", address: "", district: "", village: "" },
    ]);
    setRouteLegs([]);
    setDistanceKm(0);
    setDistanceSource(null);
    setSelectedVehicleKey("car");
    setSelectedModelId("");
    setManualDistanceKm(null);
    setManualTotalFare(null);
    setManualExtraKmRate(null);
    setIsFareOverridden(false);
    setExtraKmOverride(null);
    setBookingType("schedule");
    setScheduledTime("");
    setScheduledDate("");
    setScheduledEndDate("");
    setScheduledClockTime("");
    setTripType("round_trip");
    setMultiDayNights(1);
    const sc = pricingConfig._surcharges || DEFAULT_SURCHARGES;
    setIsAc(Boolean(sc.auto_apply_ac));
    setIsNonAc(false);
    setIsSingleDay(true);
    setIsMoreDay(false);
    setIsHighroof(Boolean(sc.auto_apply_highroof));
    setIsFlatroof(false);
    setIsMountainArea(Boolean(sc.auto_apply_mountain));
    setIsCountryArea(Boolean(sc.auto_apply_country));
    setIsPeakSeason(Boolean(sc.auto_apply_peak_season));
    setIsDAccommodation(Boolean(sc.auto_apply_driver_accommodation));
    setIsDMeals(Boolean(sc.auto_apply_driver_meals));
    setSpecialInstructions("");
    toast({
      title: "Form Cleared",
      description: "All entered booking details have been reset.",
    });
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-5xl xl:max-w-6xl w-[96vw] max-h-[92dvh] flex flex-col p-0 overflow-hidden shadow-2xl rounded-xl">
        {/* Header */}
        <div className="p-3.5 sm:p-5 sm:pb-4 pr-10 border-b bg-background shrink-0">
          <DialogHeader className="text-left">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className="bg-primary text-primary-foreground font-mono font-bold text-[10px] sm:text-xs">
                MANUAL ENTRY
              </Badge>
              <DialogTitle className="text-base sm:text-lg font-bold flex items-center gap-1.5">
                <PlusCircle className="h-4 w-4 sm:h-5 sm:w-5 text-primary shrink-0" />
                Create Manual Booking
              </DialogTitle>
            </div>
            <DialogDescription className="text-[11px] sm:text-xs mt-1">
              Add phone-in or walk-in customer bookings with auto-distance and dynamic pricing calculation.
            </DialogDescription>
          </DialogHeader>
        </div>

        {/* Scrollable Form Body */}
        <div className="overflow-y-auto overscroll-contain p-3.5 sm:p-6 space-y-3.5 sm:space-y-4 flex-1 text-xs">
          {/* 1. Customer Information (Top — matching Order Detail layout) */}
          <div className="p-4 rounded-xl border bg-slate-50/70 dark:bg-slate-900/50 space-y-3">
            <div className="font-bold text-foreground flex items-center gap-1.5">
              <User className="h-4 w-4 text-primary" />
              <span>1. Customer Details</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Customer Name (Optional — defaults to Guest)</Label>
                <Input
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Guest (auto-filled if left blank)"
                  className="h-8 text-xs font-medium"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">WhatsApp / Phone Number *</Label>
                <div className="relative">
                  <Input
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="e.g. 0771234567 or 94771234567"
                    className="h-8 text-xs font-medium pl-7 font-mono"
                  />
                  <Phone className="h-3.5 w-3.5 absolute left-2 top-2.5 text-muted-foreground" />
                </div>
              </div>
            </div>
          </div>

          {/* 2. Service Category Tabs */}
          <div className="space-y-1.5">
            <Label className="font-bold text-muted-foreground uppercase tracking-wider text-[11px]">
              2. Service Category *
            </Label>
            <Tabs
              value={serviceType}
              onValueChange={(v) => setServiceType(v as ServiceCategoryType)}
              className="w-full"
            >
              <TabsList className="grid grid-cols-2 sm:grid-cols-4 h-auto sm:h-9 gap-1 p-1">
                <TabsTrigger value="transport" className="text-xs gap-1 font-semibold py-2 sm:py-1.5">
                  🚖 Cab / Taxi
                </TabsTrigger>
                <TabsTrigger value="rent_a_car" className="text-xs gap-1 font-semibold py-2 sm:py-1.5">
                  🚗 Rent a Car
                </TabsTrigger>
                <TabsTrigger value="driver_hire" className="text-xs gap-1 font-semibold py-2 sm:py-1.5">
                  👨‍✈️ Driver Hire
                </TabsTrigger>
                <TabsTrigger value="delivery" className="text-xs gap-1 font-semibold py-2 sm:py-1.5">
                  📦 Delivery
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          {/* 3. Route & Distance Calculation */}
          <div className="p-4 rounded-xl border bg-slate-50/70 dark:bg-slate-900/50 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-foreground flex items-center gap-2 flex-wrap">
                <MapPin className="h-4 w-4 text-emerald-600" />
                <span>Route & Distance</span>
                {/* Single Drop vs Multi-Stop Trip Mode Toggle */}
                <div className="inline-flex items-center rounded-lg border bg-background p-0.5 ml-1">
                  <button
                    type="button"
                    onClick={() => {
                      setIsMultiStop(false);
                      setRouteLegs([]);
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${
                      !isMultiStop
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    📍 Single Drop
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsMultiStop(true);
                      setRouteLegs([]);
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all flex items-center gap-1 ${
                      isMultiStop
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <Route className="h-3 w-3" />
                    Multi-Stop Trip
                  </button>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handleCalculateDistance()}
                disabled={
                  isCalculatingDistance ||
                  !pickupAddress.trim() ||
                  (!isMultiStop ? !dropoffAddress.trim() : stops.filter((s) => s.address.trim()).length < 2)
                }
                className="h-7 text-xs gap-1.5 border-primary/30 text-primary hover:bg-primary/10"
              >
                {isCalculatingDistance ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                )}
                <span>{isMultiStop ? "Calculate Chained Distance" : "Auto-Calculate Road Distance"}</span>
              </Button>
            </div>

            {!isMultiStop ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold">
                    Pickup Location (From) *
                  </Label>
                  <Input
                    value={pickupAddress}
                    onChange={(e) => setPickupAddress(e.target.value)}
                    placeholder="Location name or Google/Apple Maps link"
                    className="h-8 text-xs"
                  />
                  {/* District + Town/Village (ගම) Underneath Pickup */}
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      value={pickupDistrict}
                      onChange={(e) => {
                        const d = e.target.value;
                        setPickupDistrict(d);
                        const hasUrlOrCoords = /https?:\/\//i.test(pickupAddress) || /^\s*-?\d+\.\d+\s*,\s*-?\d+\.\d+/.test(pickupAddress);
                        if (!hasUrlOrCoords) {
                          const combined = buildDistrictVillageLocation(d, pickupVillage);
                          if (combined) setPickupAddress(combined);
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
                      value={pickupVillage}
                      onChange={(e) => {
                        const v = e.target.value;
                        setPickupVillage(v);
                        const hasUrlOrCoords = /https?:\/\//i.test(pickupAddress) || /^\s*-?\d+\.\d+\s*,\s*-?\d+\.\d+/.test(pickupAddress);
                        if (!hasUrlOrCoords) {
                          const combined = buildDistrictVillageLocation(pickupDistrict, v);
                          if (combined) setPickupAddress(combined);
                        }
                      }}
                      placeholder="Town / Village (ගම)"
                      className="h-7 text-[11px]"
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-red-700 dark:text-red-400 font-semibold">
                    Drop-off Location (To) {serviceType === "rent_a_car" ? "(Optional)" : "*"}
                  </Label>
                  <Input
                    value={dropoffAddress}
                    onChange={(e) => setDropoffAddress(e.target.value)}
                    placeholder="Destination name or Google/Apple Maps link"
                    className="h-8 text-xs"
                  />
                  {/* District + Town/Village (ගම) Underneath Drop-off */}
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      value={dropoffDistrict}
                      onChange={(e) => {
                        const d = e.target.value;
                        setDropoffDistrict(d);
                        const hasUrlOrCoords = /https?:\/\//i.test(dropoffAddress) || /^\s*-?\d+\.\d+\s*,\s*-?\d+\.\d+/.test(dropoffAddress);
                        if (!hasUrlOrCoords) {
                          const combined = buildDistrictVillageLocation(d, dropoffVillage);
                          if (combined) setDropoffAddress(combined);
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
                      value={dropoffVillage}
                      onChange={(e) => {
                        const v = e.target.value;
                        setDropoffVillage(v);
                        const hasUrlOrCoords = /https?:\/\//i.test(dropoffAddress) || /^\s*-?\d+\.\d+\s*,\s*-?\d+\.\d+/.test(dropoffAddress);
                        if (!hasUrlOrCoords) {
                          const combined = buildDistrictVillageLocation(dropoffDistrict, v);
                          if (combined) setDropoffAddress(combined);
                        }
                      }}
                      placeholder="Town / Village (ගම)"
                      className="h-7 text-[11px]"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                {/* Pickup Point */}
                <div className="p-2.5 rounded-lg border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/40 dark:bg-emerald-950/20 space-y-1.5">
                  <Label className="text-xs text-emerald-700 dark:text-emerald-400 font-bold flex items-center gap-1.5">
                    <span>🟢 Pickup Location (Start) *</span>
                  </Label>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                    <Input
                      value={pickupAddress}
                      onChange={(e) => setPickupAddress(e.target.value)}
                      placeholder="Starting location or Maps link (e.g. Urani, Batticaloa)"
                      className="h-8 text-xs md:col-span-1"
                    />
                    <select
                      value={pickupDistrict}
                      onChange={(e) => {
                        const d = e.target.value;
                        setPickupDistrict(d);
                        const combined = buildDistrictVillageLocation(d, pickupVillage);
                        if (combined) setPickupAddress(combined);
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
                      value={pickupVillage}
                      onChange={(e) => {
                        const v = e.target.value;
                        setPickupVillage(v);
                        const hasUrlOrCoords = /https?:\/\//i.test(pickupAddress) || /^\s*-?\d+\.\d+\s*,\s*-?\d+\.\d+/.test(pickupAddress);
                        if (!hasUrlOrCoords) {
                          const combined = buildDistrictVillageLocation(pickupDistrict, v);
                          if (combined) setPickupAddress(combined);
                        }
                      }}
                      placeholder="Town / Village (ගම)"
                      className="h-8 text-[11px]"
                    />
                  </div>
                </div>

                {/* Ordered Multi-Stop Rows */}
                <div className="space-y-2">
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
                            className={`text-xs font-bold flex items-center gap-1.5 ${
                              isFinal ? "text-red-700 dark:text-red-400" : "text-indigo-700 dark:text-indigo-300"
                            }`}
                          >
                            <span>{isFinal ? `🏁 Stop ${idx + 1} (Final Drop) *` : `🔵 Stop ${idx + 1} *`}</span>
                            {legForStop && (
                              <Badge variant="outline" className="text-[10px] font-mono bg-background px-1.5 py-0">
                                +{legForStop.distance_km} km
                              </Badge>
                            )}
                          </Label>
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => handleMoveStop(idx, -1)}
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
                              onClick={() => handleMoveStop(idx, 1)}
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
                              onClick={() => handleRemoveStop(stop.id)}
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
                            value={stop.address}
                            onChange={(e) => handleUpdateStop(stop.id, { address: e.target.value })}
                            placeholder={`Stop ${idx + 1} location or Maps link`}
                            className="h-8 text-xs md:col-span-1"
                          />
                          <select
                            value={stop.district}
                            onChange={(e) => {
                              const d = e.target.value;
                              const combined = buildDistrictVillageLocation(d, stop.village);
                              handleUpdateStop(stop.id, {
                                district: d,
                                ...(combined ? { address: combined } : {}),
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
                            value={stop.village}
                            onChange={(e) => {
                              const v = e.target.value;
                              const combined = buildDistrictVillageLocation(stop.district, v);
                              handleUpdateStop(stop.id, {
                                village: v,
                                ...(combined ? { address: combined } : {}),
                              });
                            }}
                            placeholder="Town / Village (ගම)"
                            className="h-8 text-[11px]"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Add Stop Button */}
                <div className="flex items-center justify-between gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleAddStop}
                    disabled={stops.length >= 10}
                    className="h-7 text-xs gap-1 border-dashed border-indigo-400 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
                  >
                    <PlusCircle className="h-3.5 w-3.5" />
                    <span>Add Stop ({stops.length}/10)</span>
                  </Button>
                  <span className="text-[11px] text-muted-foreground">
                    {tripType === "round_trip"
                      ? "Round Trip adds exact return leg (Final Stop → Pickup), NOT ×2"
                      : "Calculates chained leg-by-leg distance"}
                  </span>
                </div>

                {/* Chained Leg Breakdown Summary Box */}
                {routeLegs.length > 0 && (
                  <div className="p-2.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-background space-y-1">
                    <div className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 flex items-center justify-between">
                      <span>🗺️ Chained Route Breakdown</span>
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

            {/* Tour Distance Highlight Bar (Slim full-width dark bar with centered Yellow/Black highlight) */}
            <div className="pt-2 border-t space-y-1.5">
              <div className="rounded-xl border-2 border-slate-700 bg-slate-900 text-white px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-sm">
                <span className="text-xs font-black uppercase tracking-wider text-sky-300 flex items-center gap-1.5">
                  🛣️ Tour Distance
                </span>
                <div className="flex items-center justify-center gap-2 mx-auto w-full sm:w-auto">
                  <div className="inline-flex flex-wrap sm:flex-nowrap items-center justify-center gap-1.5 sm:gap-2 bg-amber-400 text-black border-2 border-amber-500 rounded-lg px-2.5 sm:px-3 py-1 shadow-sm max-w-full">
                    <Label className="text-[11px] sm:text-xs font-black text-black shrink-0">Tour Distance (KM):</Label>
                    <Input
                      type="number"
                      min="0"
                      step="0.5"
                      value={distanceKm || ""}
                      onChange={(e) => {
                        setDistanceKm(Math.max(0, Number(e.target.value) || 0));
                        setIsFareOverridden(false);
                      }}
                      className="w-20 sm:w-24 h-7 text-center font-black font-mono text-sm bg-white text-black border border-amber-600"
                      placeholder="0"
                    />
                    <span className="text-[11px] sm:text-xs font-black text-black">KM</span>
                  </div>
                </div>
                <span className="text-[11px] font-semibold text-slate-300 hidden sm:inline">
                  {tripType === "round_trip" && !isMultiStop && distanceKm > 0
                    ? `Up & Down (1-Way: ${Math.round((distanceKm / (Number((pricingConfig._surcharges || DEFAULT_SURCHARGES).round_trip_multiplier) || 2)) * 10) / 10} KM)`
                    : tripType === "round_trip"
                    ? "Up & Down (Round Trip)"
                    : "One-Way"}
                </span>
              </div>
              {distanceSource && (
                <div className="flex items-center justify-center">
                  <Badge variant="outline" className="text-[11px] text-emerald-700 bg-emerald-50 border-emerald-300">
                    ✨ {distanceSource}
                  </Badge>
                </div>
              )}
            </div>
          </div>

          {/* 4. Booking Timing & Date Range (Moved up right below Route — matching Dispatch Card) */}
          <div className="p-4 rounded-xl border bg-slate-50/70 dark:bg-slate-900/50 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-foreground flex items-center gap-1.5">
                <Clock className="h-4 w-4 text-amber-600" />
                <span>Booking Timing & Date</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant={bookingType === "now" ? "default" : "outline"}
                  onClick={() => setBookingType("now")}
                  className="h-7 text-xs px-3 font-semibold"
                >
                  ⚡ Immediate (Now)
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={bookingType === "schedule" ? "default" : "outline"}
                  onClick={() => setBookingType("schedule")}
                  className="h-7 text-xs px-3 font-semibold"
                >
                  📅 Schedule Date
                </Button>
              </div>
            </div>

            {bookingType === "schedule" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">From Date *</Label>
                  <CalendarDatePicker
                    value={scheduledDate}
                    onChange={(d) => setScheduledDate(d)}
                    placeholder="Start date"
                    disablePast={true}
                    modalPopover={true}
                    className="w-full"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">To Date (Multi-day)</Label>
                  <CalendarDatePicker
                    value={scheduledEndDate}
                    onChange={(d) => setScheduledEndDate(d)}
                    placeholder="Return / End date"
                    minDate={parseSafeDate(scheduledDate)}
                    disablePast={true}
                    modalPopover={true}
                    className="w-full"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Pickup Time</Label>
                  <Input
                    type="time"
                    value={scheduledClockTime}
                    onChange={(e) => setScheduledClockTime(e.target.value)}
                    className="h-8 text-xs font-medium"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Or Custom Note</Label>
                  <Input
                    value={scheduledTime}
                    onChange={(e) => setScheduledTime(e.target.value)}
                    placeholder="e.g. Tomorrow 09:00 AM"
                    className="h-8 text-xs font-medium"
                  />
                </div>
              </div>
            )}
          </div>

          {/* 5. Vehicle Category, Model Variations (4-in-a-row) & Dual Pricing */}
          <div className="p-4 rounded-xl border bg-slate-50/70 dark:bg-slate-900/50 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-foreground flex items-center gap-1.5">
                <Car className="h-4 w-4 text-blue-600" />
                <span>Vehicle & Dynamic Pricing</span>
              </div>
              <div className="flex items-center gap-2">
                <Label className="text-xs font-bold text-foreground shrink-0">👥 Pax:</Label>
                <Input
                  type="text"
                  value={pax}
                  onChange={(e) => setPax(e.target.value)}
                  placeholder="e.g. 4 or 13 Pax"
                  className="h-8 w-36 text-xs font-semibold bg-background"
                />
              </div>
            </div>

            {/* Vehicle Category Chips */}
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {VEHICLE_OPTIONS.map((item) => {
                const isSelected = selectedVehicleKey === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setSelectedVehicleKey(item.key);
                      setIsFareOverridden(false);
                    }}
                    className={`p-2 rounded-lg border text-center transition-all ${
                      isSelected
                        ? "bg-primary text-primary-foreground font-bold shadow-xs border-primary"
                        : "bg-background hover:bg-slate-100 dark:hover:bg-slate-800 text-foreground"
                    }`}
                  >
                    <div className="text-base">{item.icon}</div>
                    <div className="text-[11px] mt-0.5 truncate">{item.label}</div>
                  </button>
                );
              })}
            </div>

            {/* Models / Variations — 4 side-by-side in 1 row on wide desktop monitors (unselected by default) */}
            {availableModels.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <Label className="text-xs font-semibold text-muted-foreground">
                    Select Model / Variation{" "}
                    <span className="font-normal text-[11px]">
                      (Optional — click to select, or leave unselected for Normal Rate)
                    </span>
                  </Label>
                  {selectedModelId && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedModelId("");
                        setIsFareOverridden(false);
                      }}
                      className="text-[11px] font-semibold text-muted-foreground hover:text-destructive underline"
                    >
                      Clear Selection
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {availableModels.map((m) => {
                    const isSelected = selectedModelId === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setSelectedModelId((prev) => (prev === (m.id || "") ? "" : m.id || ""));
                          setIsFareOverridden(false);
                        }}
                        className={`p-2.5 rounded-lg border text-left transition-all ${
                          isSelected
                            ? "bg-blue-50 dark:bg-blue-950/40 border-blue-500 shadow-2xs ring-1 ring-blue-400/40"
                            : "bg-background hover:bg-slate-100 dark:hover:bg-slate-800"
                        }`}
                      >
                        <div className="font-bold text-xs flex items-center justify-between gap-1">
                          <span className="truncate">{m.name}</span>
                          {isSelected && <Badge className="text-[10px] h-4 px-1.5 shrink-0">Selected</Badge>}
                        </div>
                        {m.description && (
                          <div className="text-[10px] text-muted-foreground truncate mt-0.5">
                            {m.description}
                          </div>
                        )}
                        <div className="text-[11px] font-semibold text-primary mt-1">
                          {isRentMode
                            ? `Daily: Rs ${Number((m as any).rent_daily_rate ?? (currentCategoryConfig as any).rent_daily_rate ?? 0).toLocaleString("en-US")}/day | ${Number((m as any).rent_per_day_km ?? (currentCategoryConfig as any).rent_per_day_km ?? 100)} km/day`
                            : `Base: Rs ${m.base_price || currentCategoryConfig.base_price} | Rs ${m.per_km_rate || currentCategoryConfig.per_km_rate}/km`}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Dual Fare Summary: Full Dark Container + High-Contrast White/Black Value Boxes + One-Way/Round Trip Toggle */}
            <div className="rounded-xl border-2 border-slate-700 bg-slate-900 text-white p-3.5 sm:p-4 space-y-3 mt-2 shadow-md">
              {/* Row 1: System Calculation (Auto Reference) + Trip Direction Toggle (or Rent-a-Car Days × Daily Rate) */}
              {isRentMode ? (
              <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-slate-700 border-dashed">
                <div className="flex flex-wrap items-center gap-2.5">
                  <Badge variant="outline" className="bg-sky-950/80 text-sky-300 border-sky-600 font-bold text-xs px-2.5 py-0.5">
                    🚗 Rent a Car Calculation
                  </Badge>
                  <div className="flex items-center gap-1.5 bg-white text-black border border-slate-300 rounded-lg px-2 py-0.5 shadow-xs">
                    <span className="text-[11px] font-bold text-slate-600">Days:</span>
                    <Input
                      type="number"
                      min="1"
                      value={rentDays}
                      onChange={(e) => {
                        const d = Math.max(1, Number(e.target.value) || 1);
                        setRentDays(d);
                        if (manualPerDayFare !== null) {
                          setManualTotalFare(Math.round(manualPerDayFare * d));
                        }
                      }}
                      className="w-14 h-6 text-xs font-black font-mono text-center border-0 p-0 focus-visible:ring-0"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 bg-white text-black border border-slate-300 rounded-lg px-2.5 py-1 shadow-xs">
                    <span className="text-[11px] font-bold text-slate-600">Per Day:</span>
                    <span className="font-black font-mono text-xs text-black">
                      Rs {Math.round(Number(manualTotalFare !== null ? manualTotalFare : systemCalculatedFare) / Math.max(1, rentDays)).toLocaleString("en-US")}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 bg-white text-black border border-slate-300 rounded-lg px-2.5 py-1 shadow-xs">
                    <span className="text-[11px] font-bold text-slate-600">Deposit:</span>
                    <span className="font-black font-mono text-xs text-black">
                      Rs {Number(manualDeposit !== null ? manualDeposit : ((activeModel as any)?.rent_deposit ?? (currentCategoryConfig as any).rent_deposit ?? 0)).toLocaleString("en-US")}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 bg-white text-black border border-slate-300 rounded-lg px-2.5 py-1 shadow-xs">
                    <span className="text-[11px] font-bold text-slate-600">Per Day KM:</span>
                    <span className="font-black font-mono text-xs text-black">
                      {Number((activeModel as any)?.rent_per_day_km ?? (currentCategoryConfig as any).rent_per_day_km ?? 100)} KM
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 bg-amber-400 text-black border-2 border-amber-500 rounded-lg px-2.5 py-1 shadow-xs">
                    <span className="text-[11px] font-black text-black">💵 Total:</span>
                    <span className="font-black font-mono text-sm text-black">
                      LKR {systemCalculatedFare.toLocaleString("en-US")}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 bg-white text-black border border-slate-300 rounded-lg px-2.5 py-1 shadow-xs">
                    <span className="text-[11px] font-bold text-slate-600">Extra/KM:</span>
                    <span className="font-black font-mono text-xs text-black">
                      Rs. {Number((activeModel as any)?.rent_extra_km_rate ?? (currentCategoryConfig as any).rent_extra_km_rate ?? systemExtraKmRate ?? 0)}
                    </span>
                  </div>
                </div>
                <Badge variant="outline" className="text-xs font-bold text-amber-300 bg-amber-950/60 border-amber-500 px-3 py-1">
                  🚗 Rent a Car (Days × Daily Rate)
                </Badge>
              </div>
              ) : (
              <>
              <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-slate-700 border-dashed">
                <div className="flex flex-wrap items-center gap-2.5">
                  <Badge variant="outline" className="bg-sky-950/80 text-sky-300 border-sky-600 font-bold text-xs px-2.5 py-0.5">
                    🖥️ System Calculation
                  </Badge>
                  <div className="flex items-center gap-1.5 bg-white text-black border border-slate-300 rounded-lg px-2.5 py-1 shadow-xs">
                    <span className="text-[11px] font-bold text-slate-600">Dist:</span>
                    <span className="font-black font-mono text-sm text-black">
                      {tripType === "round_trip" && !isMultiStop
                        ? Math.round((distanceKm / (Number((pricingConfig._surcharges || DEFAULT_SURCHARGES).round_trip_multiplier) || 2)) * 10) / 10
                        : distanceKm}{" "}
                      KM (Total: {distanceKm} KM)
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 bg-amber-400 text-black border-2 border-amber-500 rounded-lg px-2.5 py-1 shadow-xs">
                    <span className="text-[11px] font-black text-black">💵 Fare:</span>
                    <span className="font-black font-mono text-sm text-black">
                      LKR {systemCalculatedFare.toLocaleString("en-US")}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 bg-white text-black border border-slate-300 rounded-lg px-2.5 py-1 shadow-xs">
                    <span className="text-[11px] font-bold text-slate-600">Extra/KM:</span>
                    <span className="font-black font-mono text-sm text-black">
                      Rs. {systemExtraKmRate}
                    </span>
                  </div>
                </div>
              </div>

              {/* Centered Trip Type Selector (One-Way / Up & Down / Round Trip) between dashed lines */}
              <div className="flex items-center justify-center py-2.5 border-b border-slate-700 border-dashed">
                <div className="flex flex-wrap items-center justify-center gap-1.5 bg-slate-800 p-1 rounded-lg border border-slate-700">
                  <Button
                    type="button"
                    size="sm"
                    variant={tripMode === "one_way" ? "default" : "ghost"}
                    onClick={() => {
                      if (tripType !== "one_way") {
                        const mult = Number((pricingConfig._surcharges || DEFAULT_SURCHARGES).round_trip_multiplier) || 2;
                        if (!isMultiStop && distanceKm > 0) {
                          setDistanceKm(Math.round((distanceKm / mult) * 10) / 10);
                        }
                        setTripType("one_way");
                      }
                      setTripMode("one_way");
                      setIsFareOverridden(false);
                    }}
                    className={`h-8 text-xs font-bold px-3.5 ${tripMode === "one_way" ? "bg-white text-black hover:bg-slate-100 shadow-xs" : "text-slate-300 hover:text-white hover:bg-slate-700"}`}
                  >
                    ➡️ One-Way
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={tripMode === "up_and_down" ? "default" : "ghost"}
                    onClick={() => {
                      if (tripType !== "round_trip") {
                        const mult = Number((pricingConfig._surcharges || DEFAULT_SURCHARGES).round_trip_multiplier) || 2;
                        if (!isMultiStop && distanceKm > 0) {
                          setDistanceKm(Math.round(distanceKm * mult * 10) / 10);
                        }
                        setTripType("round_trip");
                      }
                      setTripMode("up_and_down");
                      setIsFareOverridden(false);
                    }}
                    className={`h-8 text-xs font-bold px-3.5 ${tripMode === "up_and_down" ? "bg-amber-500 text-black hover:bg-amber-400 shadow-xs" : "text-slate-300 hover:text-white hover:bg-slate-700"}`}
                  >
                    🔄 Up & Down
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={tripMode === "round_trip" ? "default" : "ghost"}
                    onClick={() => {
                      if (tripType !== "round_trip") {
                        const mult = Number((pricingConfig._surcharges || DEFAULT_SURCHARGES).round_trip_multiplier) || 2;
                        if (!isMultiStop && distanceKm > 0) {
                          setDistanceKm(Math.round(distanceKm * mult * 10) / 10);
                        }
                        setTripType("round_trip");
                      }
                      setTripMode("round_trip");
                      setIsFareOverridden(false);
                    }}
                    className={`h-8 text-xs font-bold px-3.5 ${tripMode === "round_trip" ? "bg-sky-400 text-black hover:bg-sky-300 shadow-xs" : "text-slate-300 hover:text-white hover:bg-slate-700"}`}
                  >
                    🗺️ Round Trip
                  </Button>
                </div>
              </div>
              </>
              )}

              {/* Row 2: Manual Calculation (Editable Overrides) */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="bg-amber-950/80 text-amber-300 border-amber-500 font-bold text-xs px-2.5 py-0.5">
                      ✍️ Manual Calculation (Custom Override)
                    </Badge>
                  </div>
                  <p className="text-[10px] text-slate-300">
                    Enter custom values below to override system calculations. Leave blank to use System values.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="flex items-center gap-1.5">
                    <Label className="text-xs font-bold text-slate-200">{isRentMode ? "Per Day KM:" : "Manual Total KM:"}</Label>
                    <Input
                      type="number"
                      min="0"
                      step="0.5"
                      placeholder={String(isRentMode ? Number((activeModel as any)?.rent_per_day_km ?? (currentCategoryConfig as any).rent_per_day_km ?? 100) : distanceKm)}
                      value={manualDistanceKm !== null ? manualDistanceKm : ""}
                      onChange={(e) => setManualDistanceKm(e.target.value === "" ? null : Math.max(0, Number(e.target.value) || 0))}
                      className="w-24 h-8 text-xs font-black font-mono text-center bg-white text-black placeholder:text-slate-400 border border-slate-300"
                      title={isRentMode ? "Override Per Day KM allowance" : "Enter full tour total KM (including return if Up & Down)"}
                    />
                  </div>

                  {isRentMode && (
                    <div className="flex items-center gap-1.5">
                      <Label className="text-xs font-bold text-slate-200">Per Day Fare (Rs):</Label>
                      <Input
                        type="number"
                        min="0"
                        placeholder={String(Math.round(systemCalculatedFare / Math.max(1, rentDays)))}
                        value={manualPerDayFare !== null ? manualPerDayFare : ""}
                        onChange={(e) => {
                          if (e.target.value === "") {
                            setManualPerDayFare(null);
                            setManualTotalFare(null);
                          } else {
                            const perDay = Math.max(0, Number(e.target.value) || 0);
                            setManualPerDayFare(perDay);
                            setManualTotalFare(Math.round(perDay * Math.max(1, rentDays)));
                          }
                        }}
                        className="w-24 h-8 font-black text-xs font-mono text-center bg-white text-black placeholder:text-slate-400 border border-slate-300"
                        title="Enter per-day rate; multiplies automatically by Days"
                      />
                    </div>
                  )}

                  <div className="flex items-center gap-1.5">
                    <Label className="text-xs font-bold text-slate-200">Manual Total Fare (LKR):</Label>
                    <Input
                      type="number"
                      min="0"
                      placeholder={String(systemCalculatedFare)}
                      value={manualTotalFare !== null ? manualTotalFare : ""}
                      onChange={(e) => {
                        setManualPerDayFare(null);
                        setManualTotalFare(e.target.value === "" ? null : Math.max(0, Number(e.target.value) || 0));
                      }}
                      className="w-28 h-8 font-black text-xs font-mono text-center bg-white text-black placeholder:text-slate-400 border border-slate-300"
                      title="Enter custom total fare to override system calculated fare"
                    />
                  </div>

                  {isRentMode && (
                    <div className="flex items-center gap-1.5">
                      <Label className="text-xs font-bold text-slate-200">Deposit (Rs):</Label>
                      <Input
                        type="number"
                        min="0"
                        placeholder={String(Number((activeModel as any)?.rent_deposit ?? (currentCategoryConfig as any).rent_deposit ?? 0))}
                        value={manualDeposit !== null ? manualDeposit : ""}
                        onChange={(e) => setManualDeposit(e.target.value === "" ? null : Math.max(0, Number(e.target.value) || 0))}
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
                      placeholder={String(systemExtraKmRate)}
                      value={manualExtraKmRate !== null ? manualExtraKmRate : ""}
                      onChange={(e) => setManualExtraKmRate(e.target.value === "" ? null : Math.max(0, Number(e.target.value) || 0))}
                      className="w-20 h-8 text-xs font-black font-mono text-center bg-white text-black placeholder:text-slate-400 border border-slate-300"
                      title="Enter custom extra per KM rate to override configured rate"
                    />
                  </div>

                  {(manualDistanceKm !== null || manualTotalFare !== null || manualPerDayFare !== null || manualDeposit !== null || manualExtraKmRate !== null || discountAmount !== null) && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setManualDistanceKm(null);
                        setManualTotalFare(null);
                        setManualPerDayFare(null);
                        setManualDeposit(null);
                        setManualExtraKmRate(null);
                        setDiscountAmount(null);
                      }}
                      className="h-8 px-2 text-[11px] text-rose-300 hover:text-white hover:bg-rose-900/60 font-semibold"
                      title="Reset manual fields back to system values"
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
                      onChange={(e) => setDiscountAmount(e.target.value === "" ? null : Math.max(0, Number(e.target.value) || 0))}
                      className="w-24 h-8 font-black text-xs font-mono text-center bg-white text-black placeholder:text-slate-400 border border-slate-300"
                      title="Enter discount amount to deduct from calculated fare"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Condition & Facilities Checkboxes (Matching Dispatch Card + Multi-Day Nights Counter) — Hidden for Rent-a-Car flat rate */}
            <div className="pt-2 border-t space-y-2">
              {!isRentMode && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5 text-xs">
                <label className="flex items-center gap-1.5 cursor-pointer font-semibold text-amber-800 dark:text-amber-300">
                  <Checkbox
                    checked={isAc}
                    onCheckedChange={(v) => {
                      setIsAc(!!v);
                      if (v) setIsNonAc(false);
                    }}
                  />
                  <span>Ac (+)</span>
                </label>
                <label className={`flex items-center gap-1.5 font-semibold ${isAnyVan ? "opacity-40 cursor-not-allowed text-muted-foreground" : "cursor-pointer text-amber-800 dark:text-amber-300"}`}>
                  <Checkbox
                    checked={isHighroof}
                    disabled={isAnyVan}
                    onCheckedChange={(v) => {
                      setIsHighroof(!!v);
                      if (v) {
                        setIsFlatroof(false);
                        setIsAnyVan(false);
                      }
                    }}
                  />
                  <span>Highroof (+)</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer font-semibold">
                  <Checkbox
                    checked={isSingleDay}
                    onCheckedChange={(v) => {
                      setIsSingleDay(!!v);
                      if (v) setIsMoreDay(false);
                    }}
                  />
                  <span>Single-day</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer font-semibold text-amber-800 dark:text-amber-300">
                  <Checkbox checked={isMountainArea} onCheckedChange={(v) => setIsMountainArea(!!v)} />
                  <span>Mountain (+)</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer font-semibold text-amber-800 dark:text-amber-300">
                  <Checkbox checked={isPeakSeason} onCheckedChange={(v) => setIsPeakSeason(!!v)} />
                  <span>Peak Season (+)</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/30 px-2 py-1 rounded border border-emerald-200 dark:border-emerald-800/50">
                  <Checkbox checked={isDAccommodation} onCheckedChange={(v) => setIsDAccommodation(!!v)} />
                  <span>D-Accomm (−)</span>
                </label>

                <label className="flex items-center gap-1.5 cursor-pointer font-semibold">
                  <Checkbox
                    checked={isNonAc}
                    onCheckedChange={(v) => {
                      setIsNonAc(!!v);
                      if (v) setIsAc(false);
                    }}
                  />
                  <span>Non-AC</span>
                </label>
                <label className={`flex items-center gap-1.5 font-semibold ${isAnyVan ? "opacity-40 cursor-not-allowed text-muted-foreground" : "cursor-pointer"}`}>
                  <Checkbox
                    checked={isFlatroof}
                    disabled={isAnyVan}
                    onCheckedChange={(v) => {
                      setIsFlatroof(!!v);
                      if (v) {
                        setIsHighroof(false);
                        setIsAnyVan(false);
                      }
                    }}
                  />
                  <span>Flatroof</span>
                </label>
                <div className="flex items-center gap-1.5">
                  <label className="flex items-center gap-1.5 cursor-pointer font-semibold text-blue-700 dark:text-blue-300">
                    <Checkbox
                      checked={isMoreDay}
                      onCheckedChange={(v) => {
                        setIsMoreDay(!!v);
                        if (v) {
                          setIsSingleDay(false);
                          if (multiDayNights < 1) setMultiDayNights(1);
                        }
                      }}
                    />
                    <span>More-day (+)</span>
                  </label>
                </div>
                <label className="flex items-center gap-1.5 cursor-pointer font-semibold text-amber-800 dark:text-amber-300">
                  <Checkbox checked={isCountryArea} onCheckedChange={(v) => setIsCountryArea(!!v)} />
                  <span>Country (+)</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer font-semibold text-purple-700 dark:text-purple-300">
                  <Checkbox
                    checked={isAnyVan}
                    onCheckedChange={(v) => {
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
                <label className="flex items-center gap-1.5 cursor-pointer font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/30 px-2 py-1 rounded border border-emerald-200 dark:border-emerald-800/50">
                  <Checkbox checked={isDMeals} onCheckedChange={(v) => setIsDMeals(!!v)} />
                  <span>D-Meals (−)</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50/70 dark:bg-indigo-950/30 px-2 py-1 rounded border border-indigo-200 dark:border-indigo-800/50">
                  <Checkbox checked={isHighwayTickets} onCheckedChange={(v) => setIsHighwayTickets(!!v)} />
                  <span>Highway Tickets (Customer Pays)</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50/70 dark:bg-indigo-950/30 px-2 py-1 rounded border border-indigo-200 dark:border-indigo-800/50">
                  <Checkbox checked={isParkingTickets} onCheckedChange={(v) => setIsParkingTickets(!!v)} />
                  <span>Parking Tickets (Customer Pays)</span>
                </label>
              </div>
              )}

              {/* Multi-day Driver Allowance Nights Bar */}
              {!isRentMode && isMoreDay && (
                <div className="flex flex-wrap items-center gap-3 p-2 rounded-lg bg-blue-50/80 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-xs">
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
                      onChange={(e) => setMultiDayNights(Math.max(1, Number(e.target.value) || 1))}
                      className="w-16 h-7 text-xs font-black font-mono text-center bg-white text-black border border-blue-300"
                    />
                  </div>
                  <span className="text-[11px] text-blue-800 dark:text-blue-300">
                    +Rs {(
                      multiDayNights *
                      ((isDAccommodation ? 0 : Number((pricingConfig._surcharges || DEFAULT_SURCHARGES).driver_accommodation_per_day ?? 2500)) +
                        (isDMeals ? 0 : Number((pricingConfig._surcharges || DEFAULT_SURCHARGES).driver_meals_per_day ?? 1500)))
                    ).toLocaleString("en-US")}{" "}
                    added to fare
                  </span>
                </div>
              )}
              {/* Final Total Tour Price Slim Highlight Bar (live total after checkboxes, nights & manual overrides) */}
              <div className="rounded-xl border-2 border-slate-700 bg-slate-900 text-white px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-sm mt-2">
                <span className="text-xs font-black uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                  💵 Final Tour Price
                </span>
                <div className="flex flex-wrap items-center justify-center gap-2 mx-auto">
                  <div className="inline-flex items-center gap-2 bg-blue-600 text-white border-2 border-blue-400 rounded-lg px-4 py-1 shadow-sm">
                    <span className="text-xs font-black text-white">💵 Total Price:</span>
                    <span className="font-black font-mono text-base text-white">
                      LKR {(manualTotalFare !== null
                        ? Number(manualTotalFare)
                        : Number(totalFare || systemCalculatedFare || 0)
                      ).toLocaleString("en-US")}
                    </span>
                  </div>
                  {discountAmount !== null && discountAmount > 0 && (
                    <span className="text-xs font-bold text-emerald-300 bg-emerald-950/70 border border-emerald-500/60 rounded-lg px-3 py-1.5">
                      🏷️ -Rs {discountAmount.toLocaleString("en-US")}
                    </span>
                  )}
                  <div className="inline-flex items-center gap-2 bg-amber-400 text-black border-2 border-amber-500 rounded-lg px-4 py-1 shadow-sm">
                    <span className="text-xs font-black text-black">💵 Final Fare:</span>
                    <span className="font-black font-mono text-base text-black">
                      LKR {Math.max(0, (manualTotalFare !== null
                        ? Number(manualTotalFare)
                        : Number(totalFare || systemCalculatedFare || 0)) - (discountAmount !== null ? Math.max(0, Number(discountAmount) || 0) : 0)
                      ).toLocaleString("en-US")}
                    </span>
                  </div>
                </div>
                <span className="text-[11px] font-semibold text-slate-300 hidden sm:inline">
                  {isRentMode ? "Per Day KM:" : "Total KM:"}{" "}
                  <strong className="text-white font-mono">
                    {manualDistanceKm !== null
                      ? manualDistanceKm
                      : isRentMode
                        ? Number((activeModel as any)?.rent_per_day_km ?? (currentCategoryConfig as any).rent_per_day_km ?? 100)
                        : distanceKm}{" "}
                    KM
                  </strong>
                </span>
              </div>
            </div>
          </div>

          {/* 6. Special Instructions */}
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Special Instructions / Customer Notes (Optional)</Label>
            <Textarea
              value={specialInstructions}
              onChange={(e) => setSpecialInstructions(e.target.value)}
              placeholder="e.g. Customer requested infant car seat, airport terminal pickup..."
              rows={2}
              className="text-xs leading-relaxed"
            />
          </div>
        </div>

        {/* Footer — stacked cleanly on mobile so Create & Record Order is always 100% visible and touchable */}
        <div className="p-3 sm:p-4 border-t bg-slate-50 dark:bg-slate-900/60 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 shrink-0">
          <div className="flex items-center justify-between sm:justify-start gap-2 w-full sm:w-auto">
            <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={isSubmitting} className="flex-1 sm:flex-none h-9">
              Cancel
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleResetForm}
              disabled={isSubmitting}
              className="flex-1 sm:flex-none h-9 text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs gap-1.5 font-semibold"
              title="Clear all fields in this form (ඩේට clear කරගන්න)"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Form</span>
            </Button>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleCreateOrder(true)}
              disabled={isSubmitting}
              className="flex-1 sm:flex-none h-10 sm:h-9 gap-1.5 border-slate-400 text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 font-bold px-3.5"
              title="Save order to Dispatch Center without sending Admin WhatsApp message"
            >
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              <span>Save</span>
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => handleCreateOrder(false)}
              disabled={isSubmitting}
              className="flex-1 sm:flex-none h-10 sm:h-9 gap-1.5 bg-primary text-primary-foreground font-bold px-4"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Creating...</span>
                </>
              ) : (
                <>
                  <PlusCircle className="h-4 w-4" />
                  <span>Create & Record Order</span>
                </>
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
