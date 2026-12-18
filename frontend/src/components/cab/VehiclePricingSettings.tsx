import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Loader2,
  Save,
  Car,
  Bike,
  Truck,
  Bus,
  CheckCircle2,
  Percent,
  DollarSign,
  Navigation,
  Plus,
  Minus,
  Trash2,
  Zap,
  Calendar,
  Sparkles,
  Info,
  Layers,
  Package,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  ArrowDownUp,
} from "lucide-react";

export interface DistanceDiscountSlab {
  id: string;
  from_km: number;
  to_km?: number | null;
  discount_percentage: number;
}

export interface RentDiscountSlab {
  id: string;
  from_days: number;
  to_days?: number | null;
  discount_type: "percent" | "fixed";
  discount_value: number;
}

export interface VehicleModel {
  id: string;
  name: string;
  description: string;
  base_price: number;
  per_km_rate: number;
  coverage_km: number;
  discount_percentage?: number;
  discount_slabs?: DistanceDiscountSlab[];
  rent_daily_rate?: number;
  rent_per_day_km?: number;
  rent_extra_km_rate?: number;
  rent_deposit?: number;
  rent_discount_slabs?: RentDiscountSlab[];
}

export interface VehiclePricing {
  label?: string;
  icon?: string;
  badge_color?: string;
  accent_color?: string;
  is_ride_now?: boolean;
  rent_daily_rate?: number;
  rent_per_day_km?: number;
  rent_extra_km_rate?: number;
  rent_deposit?: number;
  rent_discount_slabs?: RentDiscountSlab[];
  is_delivery?: boolean;
  base_price: number;
  per_km_rate: number;
  coverage_km: number;
  discount_percentage?: number;
  discount_slabs?: DistanceDiscountSlab[];
  models?: VehicleModel[];
  auto_average_models?: boolean;
}

export interface VehicleRateOverride {
  fixed: number;
  per_km: number;
}

export interface TripConditionSurcharges {
  ac_extra_charge: number;
  ac_rate_per_km: number;
  ac_by_vehicle?: Record<string, VehicleRateOverride>;
  non_ac_discount_charge?: number;
  non_ac_rate_per_km?: number;
  non_ac_by_vehicle?: Record<string, VehicleRateOverride>;
  highroof_extra_charge: number;
  mountain_area_extra_charge: number;
  country_area_extra_charge: number;
  peak_season_extra_charge: number;
  driver_accommodation_per_day: number;
  driver_meals_per_day: number;
  highway_tickets_charge?: number;
  highway_tickets_rate_per_km?: number;
  highway_tickets_by_vehicle?: Record<string, VehicleRateOverride>;
  parking_tickets_charge?: number;
  parking_tickets_rate_per_km?: number;
  parking_tickets_by_vehicle?: Record<string, VehicleRateOverride>;
  round_trip_multiplier: number;
  // Admin default auto-apply toggles (when ticked, auto-applied in Bot price check & default-checked in booking forms)
  auto_apply_ac?: boolean;
  auto_apply_non_ac?: boolean;
  auto_apply_highroof?: boolean;
  auto_apply_mountain?: boolean;
  auto_apply_country?: boolean;
  auto_apply_peak_season?: boolean;
  auto_apply_driver_accommodation?: boolean;
  auto_apply_driver_meals?: boolean;
  auto_apply_highway_tickets?: boolean;
  auto_apply_parking_tickets?: boolean;
  // Target vehicle categories / models (e.g. "car", "van", "van:kdh_highroof") each surcharge applies to
  ac_vehicles?: string[];
  non_ac_vehicles?: string[];
  highroof_vehicles?: string[];
  mountain_vehicles?: string[];
  country_vehicles?: string[];
  peak_season_vehicles?: string[];
  driver_accommodation_vehicles?: string[];
  driver_meals_vehicles?: string[];
  highway_tickets_vehicles?: string[];
  parking_tickets_vehicles?: string[];
}

export type SurchargeVehiclesField =
  | "ac_vehicles"
  | "non_ac_vehicles"
  | "highroof_vehicles"
  | "mountain_vehicles"
  | "country_vehicles"
  | "peak_season_vehicles"
  | "driver_accommodation_vehicles"
  | "driver_meals_vehicles"
  | "highway_tickets_vehicles"
  | "parking_tickets_vehicles";

export const DEFAULT_SURCHARGES: TripConditionSurcharges = {
  ac_extra_charge: 1000,
  ac_rate_per_km: 0,
  non_ac_discount_charge: 1000,
  non_ac_rate_per_km: 0,
  highroof_extra_charge: 1500,
  mountain_area_extra_charge: 2000,
  country_area_extra_charge: 1000,
  peak_season_extra_charge: 5000,
  driver_accommodation_per_day: 2500,
  driver_meals_per_day: 1500,
  highway_tickets_charge: 0,
  highway_tickets_rate_per_km: 0,
  parking_tickets_charge: 0,
  parking_tickets_rate_per_km: 0,
  round_trip_multiplier: 2.0,
  auto_apply_ac: false,
  auto_apply_non_ac: false,
  auto_apply_highroof: false,
  auto_apply_mountain: false,
  auto_apply_country: false,
  auto_apply_peak_season: false,
  auto_apply_driver_accommodation: false,
  auto_apply_driver_meals: false,
  auto_apply_highway_tickets: true,
  auto_apply_parking_tickets: true,
  ac_vehicles: ["car", "van", "bus"],
  non_ac_vehicles: ["car", "van", "bus"],
  highway_tickets_vehicles: ["car", "van", "lorry", "bus"],
  parking_tickets_vehicles: ["car", "van", "lorry", "bus"],
  highroof_vehicles: ["van"],
  mountain_vehicles: ["car", "van", "lorry", "bus"],
  country_vehicles: ["car", "van", "lorry", "bus"],
  peak_season_vehicles: ["car", "van", "lorry", "bus"],
  driver_accommodation_vehicles: ["car", "van", "lorry", "bus"],
  driver_meals_vehicles: ["car", "van", "lorry", "bus"],
};

// Shared helper to check if a given surcharge applies to a specific vehicle category / model
export function isSurchargeApplicableToVehicle(
  surcharges: Partial<TripConditionSurcharges> | undefined,
  field: SurchargeVehiclesField,
  vehicleSettingsKey: string,
  modelId?: string
): boolean {
  const allowed =
    surcharges && Array.isArray(surcharges[field])
      ? (surcharges[field] as string[])
      : (DEFAULT_SURCHARGES[field] as string[]) || [];
  if (allowed.length === 0) return false;
  if (allowed.includes(vehicleSettingsKey)) return true;
  if (modelId && allowed.includes(`${vehicleSettingsKey}:${modelId}`)) return true;
  return false;
}

/**
 * Compute condition charge (fixed + per-KM * distanceKm) using per-vehicle override if configured,
 * falling back to the global fixed & per-KM defaults.
 */
export function computeConditionCharge(
  surcharges: Partial<TripConditionSurcharges> | undefined,
  byVehicleField: "ac_by_vehicle" | "non_ac_by_vehicle" | "highway_tickets_by_vehicle" | "parking_tickets_by_vehicle",
  globalFixed: number,
  globalPerKm: number,
  vehicleSettingsKey: string,
  modelId: string | undefined,
  distanceKm: number
): number {
  const byVeh = surcharges?.[byVehicleField];
  const override =
    (modelId && byVeh?.[`${vehicleSettingsKey}:${modelId}`]) ||
    byVeh?.[vehicleSettingsKey];
  const fixed = override ? Number(override.fixed) || 0 : Number(globalFixed) || 0;
  const perKm = override ? Number(override.per_km) || 0 : Number(globalPerKm) || 0;
  return fixed + perKm * Math.max(0, Number(distanceKm) || 0);
}

export type PricingConfigMap = Record<string, any>;

export const DEFAULT_PRICING: PricingConfigMap = {
  motorbike: {
    label: "Motorbike",
    icon: "🏍️",
    badge_color: "bg-amber-500/10 text-amber-600 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300",
    is_ride_now: true,
    base_price: 200,
    per_km_rate: 80,
    coverage_km: 2,
    discount_percentage: 10,
    discount_slabs: [
      { id: "mb_s1", from_km: 0, to_km: 10, discount_percentage: 0 },
      { id: "mb_s2", from_km: 10, to_km: 30, discount_percentage: 5 },
      { id: "mb_s3", from_km: 30, to_km: null, discount_percentage: 10 },
    ],
  },
  three_wheeler: {
    label: "Three-wheeler (Tuk-Tuk)",
    icon: "🛺",
    badge_color: "bg-yellow-500/10 text-yellow-600 border-yellow-300 dark:bg-yellow-950/40 dark:text-yellow-300",
    is_ride_now: true,
    base_price: 300,
    per_km_rate: 100,
    coverage_km: 2,
    discount_percentage: 10,
    discount_slabs: [
      { id: "tw_s1", from_km: 0, to_km: 15, discount_percentage: 0 },
      { id: "tw_s2", from_km: 15, to_km: 35, discount_percentage: 5 },
      { id: "tw_s3", from_km: 35, to_km: null, discount_percentage: 10 },
    ],
  },
  car: {
    label: "Car",
    icon: "🚗",
    badge_color: "bg-blue-500/10 text-blue-600 border-blue-300 dark:bg-blue-950/40 dark:text-blue-300",
    accent_color: "border-l-blue-500",
    is_ride_now: false,
    base_price: 600,
    per_km_rate: 150,
    coverage_km: 3,
    discount_percentage: 15,
    discount_slabs: [
      { id: "car_s1", from_km: 0, to_km: 20, discount_percentage: 5 },
      { id: "car_s2", from_km: 20, to_km: 50, discount_percentage: 10 },
      { id: "car_s3", from_km: 50, to_km: 100, discount_percentage: 15 },
      { id: "car_s4", from_km: 100, to_km: null, discount_percentage: 20 },
    ],
    models: [
      {
        id: "car_sedan",
        name: "Sedan",
        description: "Luxury A/C, 4 Pax, Corolla / Axio / Prius",
        base_price: 750,
        per_km_rate: 175,
        coverage_km: 3,
        discount_percentage: 15,
        discount_slabs: [
          { id: "sedan_s1", from_km: 0, to_km: 20, discount_percentage: 5 },
          { id: "sedan_s2", from_km: 20, to_km: 50, discount_percentage: 10 },
          { id: "sedan_s3", from_km: 50, to_km: 100, discount_percentage: 15 },
          { id: "sedan_s4", from_km: 100, to_km: null, discount_percentage: 20 },
        ],
      },
      {
        id: "car_suv",
        name: "SUV",
        description: "High Clearance, 4-5 Pax, Vezel / Raize / CHR",
        base_price: 850,
        per_km_rate: 190,
        coverage_km: 3,
        discount_percentage: 15,
        discount_slabs: [
          { id: "suv_s1", from_km: 0, to_km: 20, discount_percentage: 5 },
          { id: "suv_s2", from_km: 20, to_km: 50, discount_percentage: 10 },
          { id: "suv_s3", from_km: 50, to_km: 100, discount_percentage: 15 },
          { id: "suv_s4", from_km: 100, to_km: null, discount_percentage: 20 },
        ],
      },
      {
        id: "car_hatchback",
        name: "Hatchback",
        description: "Budget A/C, 3-4 Pax, Alto / Wagon R / Vitz",
        base_price: 550,
        per_km_rate: 130,
        coverage_km: 2,
        discount_percentage: 10,
        discount_slabs: [
          { id: "hatch_s1", from_km: 0, to_km: 20, discount_percentage: 5 },
          { id: "hatch_s2", from_km: 20, to_km: 50, discount_percentage: 10 },
          { id: "hatch_s3", from_km: 50, to_km: 100, discount_percentage: 15 },
          { id: "hatch_s4", from_km: 100, to_km: null, discount_percentage: 20 },
        ],
      },
    ],
  },
  van: {
    label: "Van",
    icon: "🚐",
    badge_color: "bg-purple-500/10 text-purple-600 border-purple-300 dark:bg-purple-950/40 dark:text-purple-300",
    accent_color: "border-l-purple-500",
    is_ride_now: false,
    base_price: 900,
    per_km_rate: 200,
    coverage_km: 3,
    discount_percentage: 15,
    discount_slabs: [
      { id: "van_s1", from_km: 0, to_km: 30, discount_percentage: 5 },
      { id: "van_s2", from_km: 30, to_km: 80, discount_percentage: 10 },
      { id: "van_s3", from_km: 80, to_km: null, discount_percentage: 15 },
    ],
    models: [
      {
        id: "van_1",
        name: "KDH Flat Roof",
        description: "Dual A/C, 9-10 Pax",
        base_price: 900,
        per_km_rate: 190,
        coverage_km: 3,
        discount_percentage: 15,
        discount_slabs: [
          { id: "v1_s1", from_km: 0, to_km: 30, discount_percentage: 5 },
          { id: "v1_s2", from_km: 30, to_km: 80, discount_percentage: 10 },
          { id: "v1_s3", from_km: 80, to_km: null, discount_percentage: 15 },
        ],
      },
      {
        id: "van_2",
        name: "KDH High Roof",
        description: "Luxury Dual A/C, 14 Pax",
        base_price: 1200,
        per_km_rate: 240,
        coverage_km: 3,
        discount_percentage: 15,
        discount_slabs: [
          { id: "v2_s1", from_km: 0, to_km: 30, discount_percentage: 5 },
          { id: "v2_s2", from_km: 30, to_km: 80, discount_percentage: 10 },
          { id: "v2_s3", from_km: 80, to_km: null, discount_percentage: 15 },
        ],
      },
    ],
  },
  lorry: {
    label: "Lorry / Truck",
    icon: "🚚",
    badge_color: "bg-orange-500/10 text-orange-600 border-orange-300 dark:bg-orange-950/40 dark:text-orange-300",
    accent_color: "border-l-orange-500",
    is_ride_now: false,
    base_price: 1500,
    per_km_rate: 300,
    coverage_km: 5,
    discount_percentage: 10,
    discount_slabs: [
      { id: "lorry_s1", from_km: 0, to_km: 40, discount_percentage: 0 },
      { id: "lorry_s2", from_km: 40, to_km: 100, discount_percentage: 8 },
      { id: "lorry_s3", from_km: 100, to_km: null, discount_percentage: 12 },
    ],
    models: [
      {
        id: "lorry_1",
        name: "Dimo Batta",
        description: "1 Ton Open/Closed Cargo",
        base_price: 1500,
        per_km_rate: 260,
        coverage_km: 5,
        discount_percentage: 10,
      },
    ],
  },
  bus: {
    label: "Bus",
    icon: "🚌",
    badge_color: "bg-red-500/10 text-red-600 border-red-300 dark:bg-red-950/40 dark:text-red-300",
    accent_color: "border-l-red-500",
    is_ride_now: false,
    base_price: 3000,
    per_km_rate: 500,
    coverage_km: 10,
    discount_percentage: 10,
    discount_slabs: [
      { id: "bus_s1", from_km: 0, to_km: 50, discount_percentage: 0 },
      { id: "bus_s2", from_km: 50, to_km: 120, discount_percentage: 10 },
      { id: "bus_s3", from_km: 120, to_km: null, discount_percentage: 15 },
    ],
    models: [
      {
        id: "bus_1",
        name: "Rosa Mini Bus",
        description: "A/C, 29-33 Seats",
        base_price: 3000,
        per_km_rate: 450,
        coverage_km: 10,
        discount_percentage: 10,
      },
    ],
  },
};

/**
 * Sub-component to manage Progressive Distance Slabs
 */
function SlabEditor({
  slabs,
  baseRate,
  onChange,
}: {
  slabs: DistanceDiscountSlab[];
  baseRate: number;
  onChange: (newSlabs: DistanceDiscountSlab[]) => void;
}) {
  const [open, setOpen] = useState(false);

  const handleAddSlab = () => {
    const newSlabs = slabs.map((s) => ({ ...s }));
    const lastSlab = newSlabs[newSlabs.length - 1];
    let nextFromKm = 0;
    if (lastSlab) {
      if (lastSlab.to_km === null || lastSlab.to_km === undefined) {
        lastSlab.to_km = (lastSlab.from_km || 0) + 30;
      }
      nextFromKm = lastSlab.to_km;
    }
    const newSlab: DistanceDiscountSlab = {
      id: `slab_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      from_km: nextFromKm,
      to_km: null,
      discount_percentage: lastSlab ? Math.min(50, lastSlab.discount_percentage + 5) : 5,
    };
    onChange([...newSlabs, newSlab]);
    setOpen(true);
  };

  const handleRemoveSlab = (id: string) => {
    onChange(slabs.filter((s) => s.id !== id));
  };

  const handleFieldChange = (id: string, field: "from_km" | "to_km" | "discount_percentage", val: string) => {
    const slabIndex = slabs.findIndex((s) => s.id === id);
    if (slabIndex === -1) return;

    const newSlabs = slabs.map((s) => ({ ...s }));
    const current = newSlabs[slabIndex];

    if (field === "to_km") {
      const trimmed = val.trim();
      const newTo = trimmed === "" ? null : Math.max(0, Number(trimmed));
      current.to_km = newTo;

      // Auto-chain: when to_km increases or changes, set next slab's from_km to match
      if (newTo !== null && slabIndex + 1 < newSlabs.length) {
        newSlabs[slabIndex + 1].from_km = newTo;
        if (newSlabs[slabIndex + 1].to_km !== null && (newSlabs[slabIndex + 1].to_km as number) <= newTo) {
          newSlabs[slabIndex + 1].to_km = newTo + 20;
        }
      }
    } else if (field === "from_km") {
      const trimmed = val.trim();
      const num = trimmed === "" ? 0 : Math.max(0, Number(trimmed));
      current.from_km = num;
      if (current.to_km !== null && current.to_km <= num) {
        current.to_km = num + 20;
        if (slabIndex + 1 < newSlabs.length) {
          newSlabs[slabIndex + 1].from_km = current.to_km;
        }
      }
    } else {
      const trimmed = val.trim();
      const num = trimmed === "" ? 0 : Math.min(100, Math.max(0, Number(trimmed)));
      current.discount_percentage = num;
    }

    onChange(newSlabs);
  };

  const handleStepKm = (id: string, field: "from_km" | "to_km", delta: number) => {
    const idx = slabs.findIndex((s) => s.id === id);
    if (idx === -1) return;
    const slab = slabs[idx];
    if (field === "to_km") {
      const currentVal = slab.to_km !== null && slab.to_km !== undefined ? slab.to_km : (slab.from_km + 30);
      const newVal = Math.max(slab.from_km + 1, currentVal + delta);
      handleFieldChange(id, field, String(newVal));
    } else {
      const currentVal = slab.from_km ?? 0;
      const newVal = Math.max(0, currentVal + delta);
      handleFieldChange(id, field, String(newVal));
    }
  };

  return (
    <div className="space-y-2 border rounded-xl p-3 bg-slate-50/70 dark:bg-slate-900/40">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="flex items-center gap-1.5 text-xs font-bold text-foreground hover:text-primary transition-colors"
        >
          <Layers className="h-3.5 w-3.5 text-primary" />
          <span>Distance Discount Slabs ({slabs.length})</span>
          {open ? <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />}
        </button>

        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={handleAddSlab}
          className="h-6 text-[11px] gap-1 px-2 font-semibold"
        >
          <Plus className="h-3 w-3" />
          Add Slab
        </Button>
      </div>

      {open && (
        <div className="space-y-2 pt-2 border-t text-xs">
          {slabs.length === 0 ? (
            <p className="text-[11px] text-muted-foreground italic">
              No distance slabs defined. Standard flat KM rate will apply.
            </p>
          ) : (
            <div className="space-y-2">
              {slabs.map((slab, idx) => {
                const effectiveRate =
                  baseRate > 0
                    ? Math.round(baseRate * (1 - (slab.discount_percentage || 0) / 100) * 100) / 100
                    : 0;

                return (
                  <div
                    key={slab.id}
                    className="flex flex-wrap items-center gap-2 p-2 rounded-lg bg-background border text-xs"
                  >
                    <Badge variant="outline" className="text-[10px] font-mono px-1.5 py-0 h-5">
                      #{idx + 1}
                    </Badge>

                    <div className="flex items-center gap-1">
                      <span className="text-[11px] text-muted-foreground">From</span>
                      <div className="inline-flex items-center rounded-md border shadow-xs overflow-hidden">
                        <button
                          type="button"
                          onClick={() => handleStepKm(slab.id, "from_km", -1)}
                          className="h-7 w-6 flex items-center justify-center bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors border-r"
                          title="Decrease 1 KM"
                        >
                          <Minus className="h-2.5 w-2.5" />
                        </button>
                        <Input
                          type="number"
                          min="0"
                          value={slab.from_km}
                          onChange={(e) => handleFieldChange(slab.id, "from_km", e.target.value)}
                          className="h-7 w-16 border-0 rounded-none text-center text-xs font-mono font-bold px-1 focus-visible:ring-0"
                          placeholder="0"
                        />
                        <button
                          type="button"
                          onClick={() => handleStepKm(slab.id, "from_km", 1)}
                          className="h-7 w-6 flex items-center justify-center bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors border-l"
                          title="Increase 1 KM"
                        >
                          <Plus className="h-2.5 w-2.5" />
                        </button>
                      </div>
                      <span className="text-[11px] text-muted-foreground">KM</span>
                    </div>

                    <div className="flex items-center gap-1">
                      <span className="text-[11px] text-muted-foreground">To</span>
                      <div className="inline-flex items-center rounded-md border shadow-xs overflow-hidden">
                        <button
                          type="button"
                          onClick={() => handleStepKm(slab.id, "to_km", -1)}
                          className="h-7 w-6 flex items-center justify-center bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors border-r"
                          title="Decrease 1 KM"
                        >
                          <Minus className="h-2.5 w-2.5" />
                        </button>
                        <Input
                          type="number"
                          min="0"
                          value={slab.to_km ?? ""}
                          onChange={(e) => handleFieldChange(slab.id, "to_km", e.target.value)}
                          className="h-7 w-16 border-0 rounded-none text-center text-xs font-mono font-bold px-1 focus-visible:ring-0"
                          placeholder="Above"
                        />
                        <button
                          type="button"
                          onClick={() => handleStepKm(slab.id, "to_km", 1)}
                          className="h-7 w-6 flex items-center justify-center bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors border-l"
                          title="Increase 1 KM"
                        >
                          <Plus className="h-2.5 w-2.5" />
                        </button>
                      </div>
                      <span className="text-[11px] text-muted-foreground">KM</span>
                    </div>

                    <div className="flex items-center gap-1">
                      <span className="text-[11px] text-muted-foreground">Off</span>
                      <Input
                        type="number"
                        min="0"
                        max="100"
                        value={slab.discount_percentage}
                        onChange={(e) => handleFieldChange(slab.id, "discount_percentage", e.target.value)}
                        className="h-7 w-14 text-xs font-mono font-bold text-emerald-600"
                        placeholder="%"
                      />
                      <span className="text-[11px] font-bold text-emerald-600">%</span>
                    </div>

                    <div className="text-[10px] text-muted-foreground font-mono ml-auto">
                      Rate: <span className="font-bold text-foreground">LKR {effectiveRate}/km</span>
                    </div>

                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      onClick={() => handleRemoveSlab(slab.id)}
                      className="h-6 w-6 text-destructive hover:bg-destructive/10"
                      title="Remove Slab"
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function VehiclePricingSettings() {
  const [pricing, setPricing] = useState<PricingConfigMap>(DEFAULT_PRICING);
  const [activeTab, setActiveTab] = useState<"ride_now" | "ride_later" | "surcharges" | "rent_a_car">("ride_now");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const { user } = useAuth();
  const { toast } = useToast();

  // Dialog State for adding a new Category
  const [showAddCategoryModal, setShowAddCategoryModal] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [newCatKey, setNewCatKey] = useState("");
  const [newCatIcon, setNewCatIcon] = useState("🚙");
  const [newCatBasePrice, setNewCatBasePrice] = useState("800");
  const [newCatKmRate, setNewCatKmRate] = useState("180");
  const [newCatCoverageKm, setNewCatCoverageKm] = useState("3");

  useEffect(() => {
    if (user) {
      loadPricing();
    }
  }, [user]);

  const loadPricing = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .schema("central_cab")
        .from("settings")
        .select("value")
        .eq("user_id", user?.id)
        .eq("key", "cab_pricing")
        .maybeSingle();

      if (error && error.code !== "PGRST116") {
        console.error("Failed to load cab pricing:", error);
      }

      if (data?.value) {
        const loaded = data.value;
        const merged: PricingConfigMap = { ...DEFAULT_PRICING };

        // Merge loaded keys with defaults
        for (const k of Object.keys(loaded)) {
          let models = loaded[k]?.models && Array.isArray(loaded[k].models)
            ? loaded[k].models
            : (DEFAULT_PRICING[k]?.models || []);

          // Auto-migrate legacy car models (Alto, Wagon R, etc.) to modern variations: Sedan, Hatchback, SUV
          if (k === "car") {
            const hasLegacyModels = models.some((m: any) =>
              /alto|wagon\s*r|shuttle/i.test(m?.name || "")
            );
            const hasStandardModels =
              models.some((m: any) => /sedan/i.test(m?.name || "")) &&
              models.some((m: any) => /suv/i.test(m?.name || "")) &&
              models.some((m: any) => /hatchback/i.test(m?.name || ""));
            if (hasLegacyModels || !hasStandardModels) {
              models = DEFAULT_PRICING.car.models || [];
            }
          }

          // Ensure every model has discount_slabs configured
          models = models.map((m: any, mIdx: number) => ({
            ...m,
            discount_slabs: m.discount_slabs && m.discount_slabs.length > 0
              ? m.discount_slabs
              : (loaded[k]?.discount_slabs || DEFAULT_PRICING[k]?.discount_slabs || [
                  { id: `m_slab_${mIdx}_1`, from_km: 0, to_km: 20, discount_percentage: 5 },
                  { id: `m_slab_${mIdx}_2`, from_km: 20, to_km: 50, discount_percentage: 10 },
                  { id: `m_slab_${mIdx}_3`, from_km: 50, to_km: 100, discount_percentage: 15 },
                  { id: `m_slab_${mIdx}_4`, from_km: 100, to_km: null, discount_percentage: 20 },
                ]),
          }));

          merged[k] = {
            ...(DEFAULT_PRICING[k] || {}),
            ...loaded[k],
            models,
            discount_slabs: loaded[k]?.discount_slabs && Array.isArray(loaded[k].discount_slabs)
              ? loaded[k].discount_slabs
              : (DEFAULT_PRICING[k]?.discount_slabs || []),
          };
        }
        setPricing(merged);
      }
    } catch (err) {
      console.error("Load error:", err);
    } finally {
      setLoading(false);
    }
  };

  const handleFieldChange = (vehicleKey: string, field: keyof VehiclePricing, val: any) => {
    setPricing((prev) => {
      const current = prev[vehicleKey] || DEFAULT_PRICING[vehicleKey];

      if (field === "discount_slabs") {
        return {
          ...prev,
          [vehicleKey]: {
            ...current,
            discount_slabs: Array.isArray(val) ? val : [],
          },
        };
      }

      const parsedVal = typeof val === "number" || typeof val === "string" ? (Number(val) >= 0 ? Number(val) : val) : val;

      let updatedSlabs = current.discount_slabs;
      if (field === "coverage_km" && Array.isArray(updatedSlabs) && updatedSlabs.length > 0) {
        const nextFrom = Math.round(Number(parsedVal)) + 1;
        updatedSlabs = updatedSlabs.map((s, idx) => (idx === 0 ? { ...s, from_km: nextFrom } : s));
      }

      const isManualRateEdit =
        field === "base_price" ||
        field === "per_km_rate" ||
        field === "coverage_km" ||
        field === "discount_percentage";

      return {
        ...prev,
        [vehicleKey]: {
          ...current,
          [field]: parsedVal,
          ...(isManualRateEdit ? { auto_average_models: false } : {}),
          discount_slabs: updatedSlabs,
        },
      };
    });
  };

  const handleAddCategory = () => {
    if (!newCatName.trim()) {
      toast({ title: "Name required", description: "Please enter category name.", variant: "destructive" });
      return;
    }
    const cleanKey = (newCatKey.trim() || newCatName.toLowerCase().replace(/[^a-z0-9]/g, "_")).slice(0, 20);

    if (pricing[cleanKey]) {
      toast({ title: "Category Exists", description: "A category with this key already exists.", variant: "destructive" });
      return;
    }

    const newCategory: VehiclePricing = {
      label: newCatName.trim(),
      icon: newCatIcon || "🚙",
      badge_color: "bg-indigo-500/10 text-indigo-600 border-indigo-300 dark:bg-indigo-950/40 dark:text-indigo-300",
      accent_color: "border-l-indigo-500",
      is_ride_now: false,
      base_price: Number(newCatBasePrice) || 800,
      per_km_rate: Number(newCatKmRate) || 180,
      coverage_km: Number(newCatCoverageKm) || 3,
      discount_percentage: 15,
      discount_slabs: [
        { id: `slab_${Date.now()}_1`, from_km: 0, to_km: 20, discount_percentage: 5 },
        { id: `slab_${Date.now()}_2`, from_km: 20, to_km: 50, discount_percentage: 10 },
        { id: `slab_${Date.now()}_3`, from_km: 50, to_km: 100, discount_percentage: 15 },
        { id: `slab_${Date.now()}_4`, from_km: 100, to_km: null, discount_percentage: 20 },
      ],
      models: [
        {
          id: `model_${cleanKey}_1`,
          name: `Standard ${newCatName.trim()}`,
          description: "Comfort A/C, Standard Seats",
          base_price: Number(newCatBasePrice) || 800,
          per_km_rate: Number(newCatKmRate) || 180,
          coverage_km: Number(newCatCoverageKm) || 3,
          discount_percentage: 15,
          discount_slabs: [
            { id: `m_slab_${Date.now()}_1`, from_km: 0, to_km: 20, discount_percentage: 5 },
            { id: `m_slab_${Date.now()}_2`, from_km: 20, to_km: 50, discount_percentage: 10 },
            { id: `m_slab_${Date.now()}_3`, from_km: 50, to_km: 100, discount_percentage: 15 },
            { id: `m_slab_${Date.now()}_4`, from_km: 100, to_km: null, discount_percentage: 20 },
          ],
        },
      ],
    };

    setPricing((prev) => ({
      ...prev,
      [cleanKey]: newCategory,
    }));

    setShowAddCategoryModal(false);
    setNewCatName("");
    setNewCatKey("");

    toast({
      title: "Vehicle Category Added",
      description: `Added "${newCatName}". Save pricing to apply to WhatsApp bot.`,
    });
  };

  const handleRemoveCategory = (key: string) => {
    // Only allow removing custom categories (not core car, van, lorry, bus, motorbike, three_wheeler)
    if (["motorbike", "three_wheeler", "car", "van", "lorry", "bus"].includes(key)) {
      toast({
        title: "Protected Category",
        description: "Core vehicle categories cannot be deleted, but you can change their rates and models.",
        variant: "destructive",
      });
      return;
    }
    setPricing((prev) => {
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
    toast({ title: "Category Removed", description: `Removed category "${key}".` });
  };

  const computeAverageFromModels = (models: VehicleModel[], fallback: VehiclePricing) => {
    if (!Array.isArray(models) || models.length === 0) return null;
    const count = models.length;
    const avgBase = Math.round(models.reduce((s, m) => s + (Number(m.base_price) || 0), 0) / count);
    const avgPerKm = Math.round(models.reduce((s, m) => s + (Number(m.per_km_rate) || 0), 0) / count);
    const avgCov = Math.round((models.reduce((s, m) => s + (Number(m.coverage_km) || 0), 0) / count) * 10) / 10;
    const avgDisc = Math.round(
      models.reduce((s, m) => s + (Number(m.discount_percentage ?? fallback.discount_percentage ?? 15) || 0), 0) / count
    );
    return {
      base_price: avgBase,
      per_km_rate: avgPerKm,
      coverage_km: avgCov,
      discount_percentage: avgDisc,
    };
  };

  const handleApplyAverageFromModels = (categoryKey: string, enableAuto = false) => {
    setPricing((prev) => {
      const current = prev[categoryKey] || DEFAULT_PRICING[categoryKey];
      const models: VehicleModel[] = current?.models || [];
      const avg = computeAverageFromModels(models, current);
      if (!avg) return prev;
      return {
        ...prev,
        [categoryKey]: {
          ...current,
          ...avg,
          ...(enableAuto ? { auto_average_models: true } : {}),
        },
      };
    });
    toast({
      title: "Normal Rate Updated (Model Average)",
      description: `Calculated average rate from all ${categoryKey.toUpperCase()} models. Click Save Pricing Settings to apply on WhatsApp.`,
    });
  };

  const handleAddModel = (categoryKey: string) => {
    const categoryDefaults = pricing[categoryKey] || DEFAULT_PRICING[categoryKey] || {
      base_price: 600,
      per_km_rate: 150,
      coverage_km: 3,
      discount_percentage: 15,
    };

    const newId = `model_${categoryKey}_${Date.now()}`;
    const newModel: VehicleModel = {
      id: newId,
      name: `New Variation`,
      description: "A/C, Standard Seats",
      base_price: categoryDefaults.base_price,
      per_km_rate: categoryDefaults.per_km_rate,
      coverage_km: categoryDefaults.coverage_km,
      discount_percentage: categoryDefaults.discount_percentage,
      discount_slabs: categoryDefaults.discount_slabs
        ? JSON.parse(JSON.stringify(categoryDefaults.discount_slabs))
        : [
            { id: `slab_${Date.now()}_1`, from_km: 0, to_km: 20, discount_percentage: 5 },
            { id: `slab_${Date.now()}_2`, from_km: 20, to_km: 50, discount_percentage: 10 },
            { id: `slab_${Date.now()}_3`, from_km: 50, to_km: 100, discount_percentage: 15 },
            { id: `slab_${Date.now()}_4`, from_km: 100, to_km: null, discount_percentage: 20 },
          ],
    };

    setPricing((prev) => {
      const currentCat = prev[categoryKey];
      const nextModels = [...(currentCat?.models || []), newModel];
      const avgPatch = currentCat?.auto_average_models ? computeAverageFromModels(nextModels, currentCat) : null;
      return {
        ...prev,
        [categoryKey]: {
          ...currentCat,
          ...(avgPatch || {}),
          models: nextModels,
        },
      };
    });

    toast({
      title: "Model Added",
      description: `Added model to ${categoryKey.toUpperCase()}. Click Save to persist.`,
    });
  };

  const handleRemoveModel = (categoryKey: string, modelId: string) => {
    setPricing((prev) => {
      const currentCat = prev[categoryKey];
      const nextModels = (currentCat?.models || []).filter((m: VehicleModel) => m.id !== modelId);
      const avgPatch = currentCat?.auto_average_models ? computeAverageFromModels(nextModels, currentCat) : null;
      return {
        ...prev,
        [categoryKey]: {
          ...currentCat,
          ...(avgPatch || {}),
          models: nextModels,
        },
      };
    });
  };

  const handleModelFieldChange = (
    categoryKey: string,
    modelId: string,
    field: keyof VehicleModel,
    val: any
  ) => {
    setPricing((prev) => {
      const currentCat = prev[categoryKey];
      const currentModels = currentCat?.models || [];
      const updatedModels = currentModels.map((m: VehicleModel) => {
        if (m.id !== modelId) return m;
        if (field === "name" || field === "description") {
          return { ...m, [field]: val };
        }
        if (field === "discount_slabs") {
          return { ...m, discount_slabs: val };
        }
        const num = Number(val) >= 0 ? Number(val) : 0;

        let updatedSlabs = m.discount_slabs;
        if (field === "coverage_km" && Array.isArray(updatedSlabs) && updatedSlabs.length > 0) {
          const nextFrom = Math.round(num) + 1;
          updatedSlabs = updatedSlabs.map((s, idx) => (idx === 0 ? { ...s, from_km: nextFrom } : s));
        }

        return { ...m, [field]: num, discount_slabs: updatedSlabs };
      });

      const avgPatch =
        currentCat?.auto_average_models &&
        (field === "base_price" || field === "per_km_rate" || field === "coverage_km" || field === "discount_percentage")
          ? computeAverageFromModels(updatedModels, currentCat)
          : null;

      return {
        ...prev,
        [categoryKey]: {
          ...currentCat,
          ...(avgPatch || {}),
          models: updatedModels,
        },
      };
    });
  };

  const handleMoveModel = (categoryKey: string, modelIndex: number, direction: -1 | 1) => {
    setPricing((prev) => {
      const currentModels = [...(prev[categoryKey]?.models || [])];
      const targetIndex = modelIndex + direction;
      if (targetIndex < 0 || targetIndex >= currentModels.length) return prev;
      const [moved] = currentModels.splice(modelIndex, 1);
      currentModels.splice(targetIndex, 0, moved);
      return {
        ...prev,
        [categoryKey]: {
          ...prev[categoryKey],
          models: currentModels,
        },
      };
    });
  };

  const handleSortModelsByPrice = (categoryKey: string) => {
    setPricing((prev) => {
      const currentModels = [...(prev[categoryKey]?.models || [])];
      currentModels.sort((a, b) => (Number(a.base_price) || 0) - (Number(b.base_price) || 0));
      return {
        ...prev,
        [categoryKey]: {
          ...prev[categoryKey],
          models: currentModels,
        },
      };
    });
    toast({
      title: "Variations Sorted",
      description: `Variations arranged with lowest base fare first. Click Save Pricing to persist.`,
    });
  };

  const handleSave = async () => {
    if (!user) return;
    try {
      setSaving(true);
      const { error } = await supabase
        .schema("central_cab")
        .from("settings")
        .upsert(
          {
            user_id: user.id,
            key: "cab_pricing",
            value: pricing,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id,key" }
        );

      if (error) throw error;

      toast({
        title: "Pricing & Slabs Saved Successfully",
        description: "Dynamic categories, sub-models, and progressive distance slabs are now live on WhatsApp.",
      });
    } catch (err: any) {
      toast({
        title: "Error Saving Pricing",
        description: err.message || "Failed to update pricing settings.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center p-12">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  // Filter categories for Ride Now vs Ride Later
  const rideNowKeys = Object.keys(pricing).filter(
    (k) =>
      k !== "delivery_motorbike" &&
      k !== "delivery_three_wheeler" &&
      (k === "motorbike" || k === "three_wheeler" || Boolean(pricing[k]?.is_ride_now))
  );

  const scheduleKeys = Object.keys(pricing).filter(
    (k) =>
      k !== "motorbike" &&
      k !== "three_wheeler" &&
      k !== "delivery_motorbike" &&
      k !== "delivery_three_wheeler" &&
      !pricing[k]?.is_ride_now &&
      !pricing[k]?.is_delivery
  );

  const rideLaterTotalModels = scheduleKeys.reduce(
    (acc, k) => acc + (pricing[k]?.models?.length || 0),
    0
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Vehicle Pricing, Variations & Distance Slabs</h2>
          <p className="text-sm text-muted-foreground">
            Configure dynamic vehicle categories (Sedan, SUV, etc.) and progressive slab-by-slab distance discounts.
          </p>
        </div>
        <Button onClick={handleSave} disabled={saving} className="gap-2 shadow-sm font-semibold">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Save Pricing Settings
        </Button>
      </div>

      {/* Tabs: Ride Now vs Ride Later vs Surcharges */}
      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as any)} className="w-full">
        <TabsList className="grid grid-cols-2 sm:grid-cols-4 h-auto p-1 bg-muted rounded-lg gap-1 max-w-2xl">
          <TabsTrigger
            value="ride_now"
            className="py-2.5 px-3 text-xs sm:text-sm font-medium transition-all"
          >
            Ride Now ({rideNowKeys.length})
          </TabsTrigger>

          <TabsTrigger
            value="ride_later"
            className="py-2.5 px-3 text-xs sm:text-sm font-medium transition-all"
          >
            Ride Later ({scheduleKeys.length})
          </TabsTrigger>

          <TabsTrigger
            value="rent_a_car"
            className="py-2.5 px-3 text-xs sm:text-sm font-medium transition-all"
          >
            🚗 Rent a Car
          </TabsTrigger>

          <TabsTrigger
            value="surcharges"
            className="py-2.5 px-3 text-xs sm:text-sm font-medium transition-all"
          >
            ✨ AC & Surcharges
          </TabsTrigger>
        </TabsList>

        {/* ========================================================================= */}
        {/* SUB-TAB 1: RIDE NOW */}
        {/* ========================================================================= */}
        <TabsContent value="ride_now" className="space-y-4 pt-4">
          <div className="p-3.5 rounded-xl border border-amber-300 bg-amber-50/70 dark:bg-amber-950/20 text-xs text-amber-950 dark:text-amber-200 flex items-start gap-2 shadow-2xs">
            <Info className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold">Ride Now Rules:</span> Local short trips exclusively offer quick-dispatch vehicles (Motorbike 🏍️ and Three-wheeler 🛺). Base Price covers the first Base Coverage KM, after which distance is calculated across defined progressive slabs.
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {rideNowKeys.map((key) => {
              const item = pricing[key] || DEFAULT_PRICING[key] || {
                base_price: 300,
                per_km_rate: 100,
                coverage_km: 2,
                discount_percentage: 10,
              };

              const label = item.label || (key === "motorbike" ? "Motorbike" : "Three-wheeler (Tuk-Tuk)");
              const icon = item.icon || (key === "motorbike" ? "🏍️" : "🛺");

              return (
                <Card key={key} className="border-2 border-amber-200/80 dark:border-amber-900/60 shadow-sm hover:border-amber-400 transition-all">
                  <CardHeader className="pb-3 bg-amber-50/40 dark:bg-amber-950/10 border-b">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <span className="text-2xl">{icon}</span>
                        <div>
                          <CardTitle className="text-base font-bold">{label}</CardTitle>
                          <CardDescription className="text-xs">Immediate Ride Option</CardDescription>
                        </div>
                      </div>
                      <Badge className="bg-amber-500 text-slate-950 font-bold border-amber-600">Ride Now</Badge>
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-4 pt-4">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                      <div>
                        <Label className="text-xs font-semibold flex items-center gap-1.5 text-muted-foreground mb-1">
                          <DollarSign className="h-3.5 w-3.5 text-amber-600" />
                          Base Price (LKR)
                        </Label>
                        <Input
                          type="number"
                          min="0"
                          step="10"
                          value={item.base_price}
                          onChange={(e) => handleFieldChange(key, "base_price", e.target.value)}
                          className="font-semibold text-sm"
                        />
                      </div>

                      <div>
                        <Label className="text-xs font-semibold flex items-center gap-1.5 text-muted-foreground mb-1">
                          <Navigation className="h-3.5 w-3.5 text-amber-600" />
                          Base KM Rate (LKR)
                        </Label>
                        <Input
                          type="number"
                          min="0"
                          step="5"
                          value={item.per_km_rate}
                          onChange={(e) => handleFieldChange(key, "per_km_rate", e.target.value)}
                          className="font-semibold text-sm"
                        />
                      </div>

                      <div>
                        <Label className="text-xs font-semibold flex items-center gap-1.5 text-muted-foreground mb-1">
                          <CheckCircle2 className="h-3.5 w-3.5 text-amber-600" />
                          Base Coverage (KM)
                        </Label>
                        <Input
                          type="number"
                          min="0"
                          step="0.5"
                          value={item.coverage_km}
                          onChange={(e) => handleFieldChange(key, "coverage_km", e.target.value)}
                          className="font-semibold text-sm"
                        />
                      </div>

                      <div>
                        <Label className="text-xs font-semibold flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 mb-1">
                          <Percent className="h-3.5 w-3.5 text-emerald-600" />
                          Round Trip Off (%)
                        </Label>
                        <Input
                          type="number"
                          min="0"
                          max="100"
                          step="1"
                          value={item.discount_percentage ?? 10}
                          onChange={(e) => handleFieldChange(key, "discount_percentage", e.target.value)}
                          className="font-semibold text-sm text-emerald-600 dark:text-emerald-400"
                        />
                      </div>
                    </div>

                    {/* Distance Slabs Editor */}
                    <SlabEditor
                      slabs={item.discount_slabs || []}
                      baseRate={item.per_km_rate}
                      onChange={(newSlabs) => handleFieldChange(key, "discount_slabs", newSlabs)}
                    />
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </TabsContent>

        {/* ========================================================================= */}
        {/* SUB-TAB 2: RIDE LATER / SCHEDULE */}
        {/* ========================================================================= */}
        <TabsContent value="ride_later" className="space-y-6 pt-4">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 p-3.5 rounded-xl border border-blue-300 bg-blue-50/70 dark:bg-blue-950/20 text-xs text-blue-950 dark:text-blue-200 shadow-2xs">
            <div className="flex items-start gap-2">
              <Sparkles className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold">Dynamic Vehicle Categories & Variations:</span> The WhatsApp bot prompts customers with all active categories below. When a category is tapped (e.g. <strong>Car</strong>), the bot presents its variations (<strong>Sedan</strong>, <strong>SUV</strong>, etc.). Fares are dynamically calculated using each variation&apos;s progressive distance slabs!
              </div>
            </div>

            <Button
              type="button"
              onClick={() => setShowAddCategoryModal(true)}
              size="sm"
              className="gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold shrink-0 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              Add New Category
            </Button>
          </div>

          <div className="space-y-6">
            {scheduleKeys.map((key) => {
              const categoryConfig = pricing[key] || DEFAULT_PRICING[key] || {
                label: key,
                base_price: 600,
                per_km_rate: 150,
                coverage_km: 3,
                discount_percentage: 15,
                models: [],
              };

              const label = categoryConfig.label || key;
              const icon = categoryConfig.icon || "🚗";
              const accentColor = categoryConfig.accent_color || "border-l-blue-500";
              const models = categoryConfig.models || [];
              const isCustomCategory = !["car", "van", "lorry", "bus"].includes(key);

              return (
                <Card key={key} className={`border-l-4 ${accentColor} border shadow-sm`}>
                  <CardHeader className="pb-3 border-b bg-muted/20">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                      <div className="flex items-center gap-3">
                        <span className="text-2xl">{icon}</span>
                        <div>
                          <div className="flex items-center gap-2">
                            <CardTitle className="text-base sm:text-lg font-bold">{label}</CardTitle>
                            <Badge variant="outline" className="text-xs font-bold px-2 py-0.5">
                              {models.length} Variation{models.length === 1 ? "" : "s"}
                            </Badge>
                            {isCustomCategory && (
                              <Badge className="bg-purple-100 text-purple-800 border-purple-300 text-[10px]">
                                Custom Category
                              </Badge>
                            )}
                          </div>
                          <CardDescription className="text-xs mt-0.5 font-mono">
                            Category Code: <code>{key}</code> | Default Base: LKR {categoryConfig.base_price} | KM: LKR {categoryConfig.per_km_rate}
                          </CardDescription>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {isCustomCategory && (
                          <Button
                            onClick={() => handleRemoveCategory(key)}
                            size="sm"
                            variant="ghost"
                            className="text-xs text-destructive hover:bg-destructive/10"
                            title="Delete category"
                          >
                            <Trash2 className="h-3.5 w-3.5 mr-1" />
                            Delete
                          </Button>
                        )}
                        <Button
                          onClick={() => handleAddModel(key)}
                          size="sm"
                          variant="outline"
                          className="gap-1.5 text-xs font-bold border-primary/40 hover:bg-primary/10 text-primary"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Add Variation to {label}
                        </Button>
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-4 pt-4">
                    {/* Category Level Normal / Average Rate (Sent to Customers on WhatsApp Estimate) */}
                    <div className="p-3.5 bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-transparent dark:from-amber-950/30 dark:via-amber-950/15 rounded-xl border-2 border-amber-300/80 dark:border-amber-700/60 space-y-3 shadow-2xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-amber-200/60 dark:border-amber-800/40">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge className="bg-amber-500 text-slate-950 dark:bg-amber-400 dark:text-slate-950 font-bold text-xs flex items-center gap-1.5 py-0.5 px-2.5 shadow-xs border-amber-600">
                            📊 Normal Rate (WhatsApp Customer Estimate)
                          </Badge>
                          <span className="text-[11px] text-amber-900/80 dark:text-amber-200/80 font-medium">
                            Shown to customers before selecting a specific model
                          </span>
                        </div>
                        {models.length > 0 && (
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer text-amber-950 dark:text-amber-200 bg-amber-100/70 dark:bg-amber-900/40 px-2 py-1 rounded-md border border-amber-300/70 dark:border-amber-700">
                              <Checkbox
                                checked={Boolean(categoryConfig.auto_average_models)}
                                onCheckedChange={(checked) => {
                                  if (checked) {
                                    handleApplyAverageFromModels(key, true);
                                  } else {
                                    handleFieldChange(key, "auto_average_models", false);
                                  }
                                }}
                              />
                              <span>Auto-Average from Models</span>
                            </label>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => handleApplyAverageFromModels(key, false)}
                              className="h-7 text-[11px] font-bold border-amber-400 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50"
                            >
                              Calc Average ({models.length} Models)
                            </Button>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div>
                          <Label className="text-[11px] font-medium text-muted-foreground">Base Price (LKR)</Label>
                          <Input
                            type="number"
                            min="0"
                            value={categoryConfig.base_price}
                            onChange={(e) => handleFieldChange(key, "base_price", e.target.value)}
                            className="h-8 text-xs font-semibold"
                          />
                        </div>
                        <div>
                          <Label className="text-[11px] font-medium text-muted-foreground">Per KM Rate (LKR)</Label>
                          <Input
                            type="number"
                            min="0"
                            value={categoryConfig.per_km_rate}
                            onChange={(e) => handleFieldChange(key, "per_km_rate", e.target.value)}
                            className="h-8 text-xs font-semibold"
                          />
                        </div>
                        <div>
                          <Label className="text-[11px] font-medium text-muted-foreground">Base Coverage (KM)</Label>
                          <Input
                            type="number"
                            min="0"
                            step="0.5"
                            value={categoryConfig.coverage_km}
                            onChange={(e) => handleFieldChange(key, "coverage_km", e.target.value)}
                            className="h-8 text-xs font-semibold"
                          />
                        </div>
                        <div>
                          <Label className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">Round Trip Off (%)</Label>
                          <Input
                            type="number"
                            min="0"
                            max="100"
                            step="1"
                            value={categoryConfig.discount_percentage ?? 15}
                            onChange={(e) => handleFieldChange(key, "discount_percentage", e.target.value)}
                            className="h-8 text-xs font-semibold text-emerald-600 dark:text-emerald-400"
                          />
                        </div>
                      </div>

                      <SlabEditor
                        slabs={categoryConfig.discount_slabs || []}
                        baseRate={categoryConfig.per_km_rate}
                        onChange={(newSlabs) => handleFieldChange(key, "discount_slabs", newSlabs)}
                      />
                    </div>

                    {/* Variations / Models List */}
                    <div className="pt-2 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                          Configured Variations ({models.length})
                        </h4>
                        {models.length > 1 && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleSortModelsByPrice(key)}
                            className="h-7 text-xs gap-1.5 font-semibold text-emerald-600 border-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                          >
                            <ArrowDownUp className="h-3.5 w-3.5" />
                            Sort Lowest Price First
                          </Button>
                        )}
                      </div>

                      {models.length === 0 ? (
                        <div className="text-center py-6 border border-dashed rounded-xl bg-muted/20 space-y-2">
                          <p className="text-xs font-medium text-muted-foreground">
                            No specific variations added yet for {label}.
                          </p>
                          <Button
                            onClick={() => handleAddModel(key)}
                            size="sm"
                            variant="secondary"
                            className="gap-1 text-xs"
                          >
                            <Plus className="h-3 w-3" />
                            Add First Variation (e.g. Sedan, SUV)
                          </Button>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                          {models.map((model, idx) => (
                            <div
                              key={model.id}
                              className="p-4 rounded-xl border bg-background/90 shadow-2xs space-y-3 relative hover:border-primary/50 transition-all"
                            >
                              <div className="flex items-center justify-between gap-2 border-b pb-2">
                                <span className="text-xs font-bold text-primary uppercase tracking-wider">
                                  Variation #{idx + 1}: {model.name}
                                </span>
                                <div className="flex items-center gap-1">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    onClick={() => handleMoveModel(key, idx, -1)}
                                    disabled={idx === 0}
                                    title="Move earlier / left"
                                    className="h-7 w-7 text-muted-foreground hover:text-foreground"
                                  >
                                    <ChevronLeft className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    onClick={() => handleMoveModel(key, idx, 1)}
                                    disabled={idx === models.length - 1}
                                    title="Move later / right"
                                    className="h-7 w-7 text-muted-foreground hover:text-foreground"
                                  >
                                    <ChevronRight className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button
                                    type="button"
                                    onClick={() => handleRemoveModel(key, model.id)}
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7 p-0 text-destructive hover:bg-destructive/10"
                                    title="Remove variation"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                              </div>

                              {/* Variation Name & Description */}
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <div>
                                  <Label className="text-[11px] font-semibold text-foreground block mb-1">
                                    Variation Name (e.g. Sedan, SUV)
                                  </Label>
                                  <Input
                                    value={model.name}
                                    onChange={(e) =>
                                      handleModelFieldChange(key, model.id, "name", e.target.value)
                                    }
                                    placeholder="e.g. Sedan / SUV / Hatchback"
                                    className="h-8 text-xs font-semibold"
                                  />
                                </div>

                                <div>
                                  <Label className="text-[11px] font-semibold text-foreground block mb-1">
                                    Description (Shown on WhatsApp Poll)
                                  </Label>
                                  <Input
                                    value={model.description}
                                    onChange={(e) =>
                                      handleModelFieldChange(key, model.id, "description", e.target.value)
                                    }
                                    placeholder="e.g. 4 Pax, Luxury A/C"
                                    className="h-8 text-xs"
                                  />
                                </div>
                              </div>

                              {/* Pricing Inputs */}
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                                <div>
                                  <Label className="text-[10px] font-medium text-muted-foreground block mb-0.5">
                                    Base Fare (LKR)
                                  </Label>
                                  <Input
                                    type="number"
                                    min="0"
                                    step="10"
                                    value={model.base_price}
                                    onChange={(e) =>
                                      handleModelFieldChange(key, model.id, "base_price", e.target.value)
                                    }
                                    className="h-8 text-xs font-semibold"
                                  />
                                </div>

                                <div>
                                  <Label className="text-[10px] font-medium text-muted-foreground block mb-0.5">
                                    Per KM (LKR)
                                  </Label>
                                  <Input
                                    type="number"
                                    min="0"
                                    step="5"
                                    value={model.per_km_rate}
                                    onChange={(e) =>
                                      handleModelFieldChange(key, model.id, "per_km_rate", e.target.value)
                                    }
                                    className="h-8 text-xs font-semibold"
                                  />
                                </div>

                                <div>
                                  <Label className="text-[10px] font-medium text-muted-foreground block mb-0.5">
                                    Coverage (KM)
                                  </Label>
                                  <Input
                                    type="number"
                                    min="0"
                                    step="0.5"
                                    value={model.coverage_km}
                                    onChange={(e) =>
                                      handleModelFieldChange(key, model.id, "coverage_km", e.target.value)
                                    }
                                    className="h-8 text-xs font-semibold"
                                  />
                                </div>

                                <div>
                                  <Label className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 block mb-0.5">
                                    Round Trip Off (%)
                                  </Label>
                                  <Input
                                    type="number"
                                    min="0"
                                    max="100"
                                    step="1"
                                    value={model.discount_percentage ?? 15}
                                    onChange={(e) =>
                                      handleModelFieldChange(key, model.id, "discount_percentage", e.target.value)
                                    }
                                    className="h-8 text-xs font-semibold text-emerald-600 dark:text-emerald-400"
                                  />
                                </div>
                              </div>

                              {/* Variation Slabs Editor */}
                              <SlabEditor
                                slabs={model.discount_slabs || categoryConfig.discount_slabs || []}
                                baseRate={model.per_km_rate}
                                onChange={(newSlabs) =>
                                  handleModelFieldChange(key, model.id, "discount_slabs", newSlabs)
                                }
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </TabsContent>

        {/* ========================================================================= */}
        {/* SUB-TAB: RENT A CAR DAILY RATES                                           */}
        {/* ========================================================================= */}
        <TabsContent value="rent_a_car" className="space-y-4 pt-4">
          <div className="p-3.5 rounded-xl border border-blue-300 bg-blue-50/70 dark:bg-blue-950/20 text-xs text-blue-950 dark:text-blue-200 flex items-start gap-2 shadow-2xs">
            <Info className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold">Rent a Car Pricing Rules:</span> Set the{" "}
              <strong>Daily Rate (Rs/Day)</strong>, <strong>Per Day KM Limit</strong>, and{" "}
              <strong>Extra/KM (Rs)</strong> for each vehicle category &amp; model. Rent-a-Car orders
              calculate total price as <strong>Days × Daily Rate</strong> (no pickup/drop route KM).
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[...rideNowKeys, ...scheduleKeys].map((catKey) => {
              const cat = pricing[catKey];
              if (!cat || typeof cat !== "object") return null;
              const models = Array.isArray(cat.models) ? cat.models : [];

              return (
                <Card key={`rent-${catKey}`} className="border shadow-2xs">
                  <CardHeader className="pb-2 pt-3.5 px-4 flex flex-row items-center justify-between gap-2">
                    <CardTitle className="text-sm font-bold flex items-center gap-2">
                      <span>{cat.icon || "🚗"}</span>
                      <span>{cat.label || catKey}</span>
                    </CardTitle>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-[11px] gap-1"
                      onClick={() => {
                        setPricing((prev) => {
                          const existing = prev[catKey] || {};
                          const existingModels = Array.isArray(existing.models) ? existing.models : [];
                          const newModel: VehicleModel = {
                            id: `rent_${catKey}_${Date.now()}`,
                            name: `New ${existing.label || catKey} Model`,
                            description: "Rent a Car model",
                            base_price: existing.base_price || 0,
                            per_km_rate: existing.per_km_rate || 0,
                            coverage_km: existing.coverage_km || 0,
                            rent_daily_rate: existing.rent_daily_rate || 0,
                            rent_per_day_km: existing.rent_per_day_km || 100,
                            rent_extra_km_rate: existing.rent_extra_km_rate || 0,
                            rent_deposit: existing.rent_deposit || 0,
                          };
                          return {
                            ...prev,
                            [catKey]: {
                              ...existing,
                              models: [...existingModels, newModel],
                            },
                          };
                        });
                      }}
                    >
                      <Plus className="h-3 w-3" />
                      Add Model
                    </Button>
                  </CardHeader>

                  <CardContent className="px-4 pb-4 space-y-3">
                    {/* Category Default (Normal Rate) */}
                    <div className="p-2.5 rounded-lg bg-muted/40 border space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-[11px] font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                          <Badge variant="secondary" className="text-[10px] px-1.5 py-0">Normal Rate</Badge>
                          <span>Category Default</span>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-6 px-2 text-[10px] gap-1"
                          onClick={() => {
                            setPricing((prev) => {
                              const existing = prev[catKey] || {};
                              const existingSlabs = Array.isArray(existing.rent_discount_slabs) ? existing.rent_discount_slabs : [];
                              const newSlab: RentDiscountSlab = {
                                id: `rslab_${Date.now()}`,
                                from_days: 7,
                                to_days: null,
                                discount_type: "percent",
                                discount_value: 10,
                              };
                              return {
                                ...prev,
                                [catKey]: { ...existing, rent_discount_slabs: [...existingSlabs, newSlab] },
                              };
                            });
                          }}
                        >
                          <Plus className="h-2.5 w-2.5" />
                          Add Slab
                        </Button>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <div>
                          <Label className="text-[11px]">Daily Rate (Rs)</Label>
                          <Input
                            type="number"
                            min="0"
                            value={cat.rent_daily_rate ?? ""}
                            placeholder="0"
                            onChange={(e) => {
                              const val = e.target.value === "" ? 0 : Math.max(0, Number(e.target.value) || 0);
                              setPricing((prev) => ({
                                ...prev,
                                [catKey]: { ...prev[catKey], rent_daily_rate: val },
                              }));
                            }}
                            className="h-8 text-xs font-mono mt-0.5"
                          />
                        </div>
                        <div>
                          <Label className="text-[11px]">Per Day KM</Label>
                          <Input
                            type="number"
                            min="0"
                            value={cat.rent_per_day_km ?? ""}
                            placeholder="100"
                            onChange={(e) => {
                              const val = e.target.value === "" ? 0 : Math.max(0, Number(e.target.value) || 0);
                              setPricing((prev) => ({
                                ...prev,
                                [catKey]: { ...prev[catKey], rent_per_day_km: val },
                              }));
                            }}
                            className="h-8 text-xs font-mono mt-0.5"
                          />
                        </div>
                        <div>
                          <Label className="text-[11px]">Extra/KM (Rs)</Label>
                          <Input
                            type="number"
                            min="0"
                            value={cat.rent_extra_km_rate ?? ""}
                            placeholder="0"
                            onChange={(e) => {
                              const val = e.target.value === "" ? 0 : Math.max(0, Number(e.target.value) || 0);
                              setPricing((prev) => ({
                                ...prev,
                                [catKey]: { ...prev[catKey], rent_extra_km_rate: val },
                              }));
                            }}
                            className="h-8 text-xs font-mono mt-0.5"
                          />
                        </div>
                        <div>
                          <Label className="text-[11px]">Deposit (Rs)</Label>
                          <Input
                            type="number"
                            min="0"
                            value={cat.rent_deposit ?? ""}
                            placeholder="0"
                            onChange={(e) => {
                              const val = e.target.value === "" ? 0 : Math.max(0, Number(e.target.value) || 0);
                              setPricing((prev) => ({
                                ...prev,
                                [catKey]: { ...prev[catKey], rent_deposit: val },
                              }));
                            }}
                            className="h-8 text-xs font-mono mt-0.5"
                          />
                        </div>
                      </div>

                      {/* Category Rent Day-Based Discount Slabs */}
                      {Array.isArray(cat.rent_discount_slabs) && cat.rent_discount_slabs.length > 0 && (
                        <div className="space-y-1.5 pt-1 border-t border-dashed">
                          <div className="text-[10px] font-semibold text-muted-foreground">
                            Day Discount Slabs (Week / Month):
                          </div>
                          {cat.rent_discount_slabs.map((slab, sIdx) => (
                            <div key={slab.id || sIdx} className="grid grid-cols-12 items-center gap-1.5 text-[11px]">
                              <Input
                                type="number"
                                min="1"
                                placeholder="From Days"
                                value={slab.from_days}
                                onChange={(e) => {
                                  const v = Math.max(1, Number(e.target.value) || 1);
                                  setPricing((prev) => {
                                    const nextSlabs = [...(prev[catKey]?.rent_discount_slabs || [])];
                                    nextSlabs[sIdx] = { ...nextSlabs[sIdx], from_days: v };
                                    return { ...prev, [catKey]: { ...prev[catKey], rent_discount_slabs: nextSlabs } };
                                  });
                                }}
                                className="col-span-3 h-7 text-[11px] font-mono px-1.5"
                                title="From Days (e.g. 7 for weekly, 30 for monthly)"
                              />
                              <Input
                                type="number"
                                min="1"
                                placeholder="To (∞)"
                                value={slab.to_days ?? ""}
                                onChange={(e) => {
                                  const v = e.target.value === "" ? null : Math.max(1, Number(e.target.value) || 1);
                                  setPricing((prev) => {
                                    const nextSlabs = [...(prev[catKey]?.rent_discount_slabs || [])];
                                    nextSlabs[sIdx] = { ...nextSlabs[sIdx], to_days: v };
                                    return { ...prev, [catKey]: { ...prev[catKey], rent_discount_slabs: nextSlabs } };
                                  });
                                }}
                                className="col-span-3 h-7 text-[11px] font-mono px-1.5"
                                title="To Days (leave blank for unlimited)"
                              />
                              <select
                                value={slab.discount_type}
                                onChange={(e) => {
                                  const t = e.target.value === "fixed" ? "fixed" : "percent";
                                  setPricing((prev) => {
                                    const nextSlabs = [...(prev[catKey]?.rent_discount_slabs || [])];
                                    nextSlabs[sIdx] = { ...nextSlabs[sIdx], discount_type: t };
                                    return { ...prev, [catKey]: { ...prev[catKey], rent_discount_slabs: nextSlabs } };
                                  });
                                }}
                                className="col-span-2 h-7 rounded border bg-background text-[11px] px-1 font-semibold"
                              >
                                <option value="percent">%</option>
                                <option value="fixed">Rs</option>
                              </select>
                              <Input
                                type="number"
                                min="0"
                                placeholder="Disc"
                                value={slab.discount_value}
                                onChange={(e) => {
                                  const v = Math.max(0, Number(e.target.value) || 0);
                                  setPricing((prev) => {
                                    const nextSlabs = [...(prev[catKey]?.rent_discount_slabs || [])];
                                    nextSlabs[sIdx] = { ...nextSlabs[sIdx], discount_value: v };
                                    return { ...prev, [catKey]: { ...prev[catKey], rent_discount_slabs: nextSlabs } };
                                  });
                                }}
                                className="col-span-3 h-7 text-[11px] font-mono px-1.5"
                                title="Discount value (% or fixed Rs)"
                              />
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => {
                                  setPricing((prev) => {
                                    const nextSlabs = [...(prev[catKey]?.rent_discount_slabs || [])];
                                    nextSlabs.splice(sIdx, 1);
                                    return { ...prev, [catKey]: { ...prev[catKey], rent_discount_slabs: nextSlabs } };
                                  });
                                }}
                                className="col-span-1 h-7 w-7 text-destructive hover:bg-destructive/10"
                              >
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Models List */}
                    {models.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                          Models / Variations ({models.length})
                        </div>
                        {models.map((m, idx) => (
                          <div key={m.id || idx} className="p-2.5 rounded-lg border bg-background space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <Input
                                value={m.name}
                                placeholder="Variation Name"
                                onChange={(e) => {
                                  const nextName = e.target.value;
                                  setPricing((prev) => {
                                    const updated = [...(prev[catKey]?.models || [])];
                                    updated[idx] = { ...updated[idx], name: nextName };
                                    return { ...prev, [catKey]: { ...prev[catKey], models: updated } };
                                  });
                                }}
                                className="h-7 text-xs font-semibold flex-1"
                              />
                              <Input
                                value={m.description || ""}
                                placeholder="Description (e.g. A/C, 4 Pax)"
                                onChange={(e) => {
                                  const nextDesc = e.target.value;
                                  setPricing((prev) => {
                                    const updated = [...(prev[catKey]?.models || [])];
                                    updated[idx] = { ...updated[idx], description: nextDesc };
                                    return { ...prev, [catKey]: { ...prev[catKey], models: updated } };
                                  });
                                }}
                                className="h-7 text-xs flex-1"
                              />
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => {
                                  setPricing((prev) => {
                                    const updated = [...(prev[catKey]?.models || [])];
                                    updated.splice(idx, 1);
                                    return { ...prev, [catKey]: { ...prev[catKey], models: updated } };
                                  });
                                }}
                                className="h-7 w-7 text-destructive hover:bg-destructive/10 shrink-0"
                                title="Delete variation"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                              <div>
                                <Label className="text-[10px] text-muted-foreground">Daily Rate (Rs)</Label>
                                <Input
                                  type="number"
                                  min="0"
                                  value={m.rent_daily_rate ?? ""}
                                  placeholder={String(cat.rent_daily_rate || 0)}
                                  onChange={(e) => {
                                    const val = e.target.value === "" ? 0 : Math.max(0, Number(e.target.value) || 0);
                                    setPricing((prev) => {
                                      const updated = [...(prev[catKey]?.models || [])];
                                      updated[idx] = { ...updated[idx], rent_daily_rate: val };
                                      return { ...prev, [catKey]: { ...prev[catKey], models: updated } };
                                    });
                                  }}
                                  className="h-7 text-xs font-mono mt-0.5"
                                />
                              </div>
                              <div>
                                <Label className="text-[10px] text-muted-foreground">Per Day KM</Label>
                                <Input
                                  type="number"
                                  min="0"
                                  value={m.rent_per_day_km ?? ""}
                                  placeholder={String(cat.rent_per_day_km || 100)}
                                  onChange={(e) => {
                                    const val = e.target.value === "" ? 0 : Math.max(0, Number(e.target.value) || 0);
                                    setPricing((prev) => {
                                      const updated = [...(prev[catKey]?.models || [])];
                                      updated[idx] = { ...updated[idx], rent_per_day_km: val };
                                      return { ...prev, [catKey]: { ...prev[catKey], models: updated } };
                                    });
                                  }}
                                  className="h-7 text-xs font-mono mt-0.5"
                                />
                              </div>
                              <div>
                                <Label className="text-[10px] text-muted-foreground">Extra/KM (Rs)</Label>
                                <Input
                                  type="number"
                                  min="0"
                                  value={m.rent_extra_km_rate ?? ""}
                                  placeholder={String(cat.rent_extra_km_rate || 0)}
                                  onChange={(e) => {
                                    const val = e.target.value === "" ? 0 : Math.max(0, Number(e.target.value) || 0);
                                    setPricing((prev) => {
                                      const updated = [...(prev[catKey]?.models || [])];
                                      updated[idx] = { ...updated[idx], rent_extra_km_rate: val };
                                      return { ...prev, [catKey]: { ...prev[catKey], models: updated } };
                                    });
                                  }}
                                  className="h-7 text-xs font-mono mt-0.5"
                                />
                              </div>
                              <div>
                                <Label className="text-[10px] text-muted-foreground">Deposit (Rs)</Label>
                                <Input
                                  type="number"
                                  min="0"
                                  value={m.rent_deposit ?? ""}
                                  placeholder={String(cat.rent_deposit || 0)}
                                  onChange={(e) => {
                                    const val = e.target.value === "" ? 0 : Math.max(0, Number(e.target.value) || 0);
                                    setPricing((prev) => {
                                      const updated = [...(prev[catKey]?.models || [])];
                                      updated[idx] = { ...updated[idx], rent_deposit: val };
                                      return { ...prev, [catKey]: { ...prev[catKey], models: updated } };
                                    });
                                  }}
                                  className="h-7 text-xs font-mono mt-0.5"
                                />
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </TabsContent>

        {/* ========================================================================= */}
        {/* SUB-TAB 3: TRIP CONDITIONS & SURCHARGES (AC, HIGHROOF, MOUNTAIN, ETC) */}
        {/* ========================================================================= */}
        <TabsContent value="surcharges" className="space-y-6 pt-4">
          <div className="p-3.5 rounded-xl border border-indigo-300 bg-indigo-50/70 dark:bg-indigo-950/20 text-xs text-indigo-950 dark:text-indigo-200 flex items-start gap-2 shadow-2xs">
            <Sparkles className="h-4 w-4 text-indigo-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold">Trip Conditions & Surcharges:</span> Configure surcharge/deduction prices and tick <strong>"Auto-Apply by Default"</strong> on any item (e.g. Peak Season) to automatically include it in WhatsApp Bot price quotes and pre-tick it on new bookings. You can still untick or tick any item individually on each order!
            </div>
          </div>

          <Card className="border shadow-sm">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-sm font-bold flex items-center gap-2">
                    ❄️ Air Conditioning (A/C) Surcharge
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Additional cost added when A/C option is enabled for ride requests.
                  </CardDescription>
                </div>
                <label className="flex items-center gap-2 text-xs font-bold cursor-pointer bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 px-3 py-1.5 rounded-lg text-blue-800 dark:text-blue-200">
                  <Checkbox
                    checked={Boolean(pricing._surcharges?.auto_apply_ac)}
                    onCheckedChange={(v) =>
                      setPricing((prev) => ({
                        ...prev,
                        _surcharges: {
                          ...DEFAULT_SURCHARGES,
                          ...prev._surcharges,
                          auto_apply_ac: !!v,
                        },
                      }))
                    }
                  />
                  <span>Auto-Apply A/C</span>
                </label>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Fixed A/C Extra Surcharge (LKR)</Label>
                  <Input
                    type="number"
                    min="0"
                    step="50"
                    value={pricing._surcharges?.ac_extra_charge ?? DEFAULT_SURCHARGES.ac_extra_charge}
                    onChange={(e) =>
                      setPricing((prev) => ({
                        ...prev,
                        _surcharges: {
                          ...DEFAULT_SURCHARGES,
                          ...prev._surcharges,
                          ac_extra_charge: Math.max(0, Number(e.target.value) || 0),
                        },
                      }))
                    }
                    className="h-9 text-xs font-medium"
                    placeholder="1000"
                  />
                  <p className="text-[11px] text-muted-foreground">Fixed amount added to total fare when A/C is ticked.</p>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Per KM A/C Extra (LKR / km)</Label>
                  <Input
                    type="number"
                    min="0"
                    step="5"
                    value={pricing._surcharges?.ac_rate_per_km ?? DEFAULT_SURCHARGES.ac_rate_per_km}
                    onChange={(e) =>
                      setPricing((prev) => ({
                        ...prev,
                        _surcharges: {
                          ...DEFAULT_SURCHARGES,
                          ...prev._surcharges,
                          ac_rate_per_km: Math.max(0, Number(e.target.value) || 0),
                        },
                      }))
                    }
                    className="h-9 text-xs font-medium"
                    placeholder="0"
                  />
                  <p className="text-[11px] text-muted-foreground">Optional additional per-km surcharge (e.g. Rs 10/km).</p>
                </div>
              </div>
              <SurchargeVehiclePicker
                pricing={pricing}
                selected={pricing._surcharges?.ac_vehicles ?? DEFAULT_SURCHARGES.ac_vehicles ?? []}
                onChange={(next) =>
                  setPricing((prev) => ({
                    ...prev,
                    _surcharges: { ...DEFAULT_SURCHARGES, ...prev._surcharges, ac_vehicles: next },
                  }))
                }
              />
              <PerVehicleRateOverrides
                pricing={pricing}
                byVehicle={pricing._surcharges?.ac_by_vehicle}
                title="Per-Vehicle A/C Rates (Optional Override)"
                onChange={(next) =>
                  setPricing((prev) => ({
                    ...prev,
                    _surcharges: { ...DEFAULT_SURCHARGES, ...prev._surcharges, ac_by_vehicle: next },
                  }))
                }
              />
            </CardContent>
          </Card>

          <Card className="border border-sky-200 dark:border-sky-800/60 bg-sky-50/30 dark:bg-sky-950/10 shadow-sm">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-sm font-bold flex items-center gap-2 text-sky-900 dark:text-sky-200">
                    🌬️ Non-AC Discount (−) from Middle / Normal Rate
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Deducted from the Normal middle rate when Non-AC is selected (e.g. Normal Rs 5,000 → Non-AC Rs 3,000).
                  </CardDescription>
                </div>
                <label className="flex items-center gap-1.5 text-[11px] font-bold cursor-pointer bg-sky-100 dark:bg-sky-900/50 border border-sky-300 dark:border-sky-700 px-2.5 py-1 rounded-md text-sky-900 dark:text-sky-200">
                  <Checkbox
                    checked={Boolean(pricing._surcharges?.auto_apply_non_ac)}
                    onCheckedChange={(v) =>
                      setPricing((prev) => ({
                        ...prev,
                        _surcharges: {
                          ...DEFAULT_SURCHARGES,
                          ...prev._surcharges,
                          auto_apply_non_ac: !!v,
                        },
                      }))
                    }
                  />
                  <span>Default Non-AC (−)</span>
                </label>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Fixed Non-AC Reduction (− LKR)</Label>
                  <Input
                    type="number"
                    min="0"
                    step="50"
                    value={pricing._surcharges?.non_ac_discount_charge ?? DEFAULT_SURCHARGES.non_ac_discount_charge ?? 1000}
                    onChange={(e) =>
                      setPricing((prev) => ({
                        ...prev,
                        _surcharges: {
                          ...DEFAULT_SURCHARGES,
                          ...prev._surcharges,
                          non_ac_discount_charge: Math.max(0, Number(e.target.value) || 0),
                        },
                      }))
                    }
                    className="h-9 text-xs font-medium bg-white dark:bg-slate-900"
                    placeholder="1000"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Per KM Non-AC Reduction (− LKR / km)</Label>
                  <Input
                    type="number"
                    min="0"
                    step="5"
                    value={pricing._surcharges?.non_ac_rate_per_km ?? DEFAULT_SURCHARGES.non_ac_rate_per_km ?? 0}
                    onChange={(e) =>
                      setPricing((prev) => ({
                        ...prev,
                        _surcharges: {
                          ...DEFAULT_SURCHARGES,
                          ...prev._surcharges,
                          non_ac_rate_per_km: Math.max(0, Number(e.target.value) || 0),
                        },
                      }))
                    }
                    className="h-9 text-xs font-medium bg-white dark:bg-slate-900"
                    placeholder="0"
                  />
                </div>
              </div>
              <SurchargeVehiclePicker
                pricing={pricing}
                selected={pricing._surcharges?.non_ac_vehicles ?? DEFAULT_SURCHARGES.non_ac_vehicles ?? []}
                onChange={(next) =>
                  setPricing((prev) => ({
                    ...prev,
                    _surcharges: { ...DEFAULT_SURCHARGES, ...prev._surcharges, non_ac_vehicles: next },
                  }))
                }
              />
              <PerVehicleRateOverrides
                pricing={pricing}
                byVehicle={pricing._surcharges?.non_ac_by_vehicle}
                title="Per-Vehicle Non-AC Reduction Rates (Optional Override)"
                onChange={(next) =>
                  setPricing((prev) => ({
                    ...prev,
                    _surcharges: { ...DEFAULT_SURCHARGES, ...prev._surcharges, non_ac_by_vehicle: next },
                  }))
                }
              />
            </CardContent>
          </Card>

          <Card className="border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/30 dark:bg-indigo-950/10 shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-bold flex items-center gap-2 text-indigo-900 dark:text-indigo-200">
                🛣️ Highway Tickets & Parking Tickets (Customer Pays)
              </CardTitle>
              <CardDescription className="text-xs">
                Ticked by default in bookings. When unticked by admin, the configured Fixed + Per-KM amount is reduced from the fare.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2 p-3 rounded-lg border bg-white/70 dark:bg-slate-900/50">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-xs font-bold">🛣️ Highway Tickets</Label>
                    <label className="flex items-center gap-1.5 text-[11px] font-bold cursor-pointer text-indigo-700 dark:text-indigo-300">
                      <Checkbox
                        checked={pricing._surcharges?.auto_apply_highway_tickets ?? true}
                        onCheckedChange={(v) =>
                          setPricing((prev) => ({
                            ...prev,
                            _surcharges: { ...DEFAULT_SURCHARGES, ...prev._surcharges, auto_apply_highway_tickets: !!v },
                          }))
                        }
                      />
                      <span>Default Ticked</span>
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label className="text-[11px]">Fixed (LKR)</Label>
                      <Input
                        type="number"
                        min="0"
                        step="50"
                        value={pricing._surcharges?.highway_tickets_charge ?? 0}
                        onChange={(e) =>
                          setPricing((prev) => ({
                            ...prev,
                            _surcharges: { ...DEFAULT_SURCHARGES, ...prev._surcharges, highway_tickets_charge: Math.max(0, Number(e.target.value) || 0) },
                          }))
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px]">Per KM (LKR/km)</Label>
                      <Input
                        type="number"
                        min="0"
                        step="5"
                        value={pricing._surcharges?.highway_tickets_rate_per_km ?? 0}
                        onChange={(e) =>
                          setPricing((prev) => ({
                            ...prev,
                            _surcharges: { ...DEFAULT_SURCHARGES, ...prev._surcharges, highway_tickets_rate_per_km: Math.max(0, Number(e.target.value) || 0) },
                          }))
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                  <SurchargeVehiclePicker
                    pricing={pricing}
                    selected={pricing._surcharges?.highway_tickets_vehicles ?? DEFAULT_SURCHARGES.highway_tickets_vehicles ?? []}
                    onChange={(next) =>
                      setPricing((prev) => ({
                        ...prev,
                        _surcharges: { ...DEFAULT_SURCHARGES, ...prev._surcharges, highway_tickets_vehicles: next },
                      }))
                    }
                  />
                  <PerVehicleRateOverrides
                    pricing={pricing}
                    byVehicle={pricing._surcharges?.highway_tickets_by_vehicle}
                    title="Per-Vehicle Highway Ticket Rates"
                    onChange={(next) =>
                      setPricing((prev) => ({
                        ...prev,
                        _surcharges: { ...DEFAULT_SURCHARGES, ...prev._surcharges, highway_tickets_by_vehicle: next },
                      }))
                    }
                  />
                </div>

                <div className="space-y-2 p-3 rounded-lg border bg-white/70 dark:bg-slate-900/50">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-xs font-bold">🅿️ Parking Tickets</Label>
                    <label className="flex items-center gap-1.5 text-[11px] font-bold cursor-pointer text-indigo-700 dark:text-indigo-300">
                      <Checkbox
                        checked={pricing._surcharges?.auto_apply_parking_tickets ?? true}
                        onCheckedChange={(v) =>
                          setPricing((prev) => ({
                            ...prev,
                            _surcharges: { ...DEFAULT_SURCHARGES, ...prev._surcharges, auto_apply_parking_tickets: !!v },
                          }))
                        }
                      />
                      <span>Default Ticked</span>
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label className="text-[11px]">Fixed (LKR)</Label>
                      <Input
                        type="number"
                        min="0"
                        step="50"
                        value={pricing._surcharges?.parking_tickets_charge ?? 0}
                        onChange={(e) =>
                          setPricing((prev) => ({
                            ...prev,
                            _surcharges: { ...DEFAULT_SURCHARGES, ...prev._surcharges, parking_tickets_charge: Math.max(0, Number(e.target.value) || 0) },
                          }))
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px]">Per KM (LKR/km)</Label>
                      <Input
                        type="number"
                        min="0"
                        step="5"
                        value={pricing._surcharges?.parking_tickets_rate_per_km ?? 0}
                        onChange={(e) =>
                          setPricing((prev) => ({
                            ...prev,
                            _surcharges: { ...DEFAULT_SURCHARGES, ...prev._surcharges, parking_tickets_rate_per_km: Math.max(0, Number(e.target.value) || 0) },
                          }))
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                  <SurchargeVehiclePicker
                    pricing={pricing}
                    selected={pricing._surcharges?.parking_tickets_vehicles ?? DEFAULT_SURCHARGES.parking_tickets_vehicles ?? []}
                    onChange={(next) =>
                      setPricing((prev) => ({
                        ...prev,
                        _surcharges: { ...DEFAULT_SURCHARGES, ...prev._surcharges, parking_tickets_vehicles: next },
                      }))
                    }
                  />
                  <PerVehicleRateOverrides
                    pricing={pricing}
                    byVehicle={pricing._surcharges?.parking_tickets_by_vehicle}
                    title="Per-Vehicle Parking Ticket Rates"
                    onChange={(next) =>
                      setPricing((prev) => ({
                        ...prev,
                        _surcharges: { ...DEFAULT_SURCHARGES, ...prev._surcharges, parking_tickets_by_vehicle: next },
                      }))
                    }
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card className="border shadow-sm">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-bold flex items-center gap-2">
                  🚐 Vehicle Feature Surcharges
                </CardTitle>
                <CardDescription className="text-xs">
                  Surcharges for specialized body types & configurations.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-xs font-semibold">Highroof Van Extra Charge (LKR)</Label>
                    <label className="flex items-center gap-1.5 text-[11px] font-bold cursor-pointer text-primary">
                      <Checkbox
                        checked={Boolean(pricing._surcharges?.auto_apply_highroof)}
                        onCheckedChange={(v) =>
                          setPricing((prev) => ({
                            ...prev,
                            _surcharges: {
                              ...DEFAULT_SURCHARGES,
                              ...prev._surcharges,
                              auto_apply_highroof: !!v,
                            },
                          }))
                        }
                      />
                      <span>Auto-Apply</span>
                    </label>
                  </div>
                  <Input
                    type="number"
                    min="0"
                    step="100"
                    value={pricing._surcharges?.highroof_extra_charge ?? DEFAULT_SURCHARGES.highroof_extra_charge}
                    onChange={(e) =>
                      setPricing((prev) => ({
                        ...prev,
                        _surcharges: {
                          ...DEFAULT_SURCHARGES,
                          ...prev._surcharges,
                          highroof_extra_charge: Math.max(0, Number(e.target.value) || 0),
                        },
                      }))
                    }
                    className="h-9 text-xs font-medium"
                    placeholder="1500"
                  />
                  <SurchargeVehiclePicker
                    pricing={pricing}
                    selected={pricing._surcharges?.highroof_vehicles ?? DEFAULT_SURCHARGES.highroof_vehicles ?? []}
                    onChange={(next) =>
                      setPricing((prev) => ({
                        ...prev,
                        _surcharges: { ...DEFAULT_SURCHARGES, ...prev._surcharges, highroof_vehicles: next },
                      }))
                    }
                  />
                </div>
              </CardContent>
            </Card>

            <Card className="border shadow-sm">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-bold flex items-center gap-2">
                  ⛰️ Geography & Terrain Surcharges
                </CardTitle>
                <CardDescription className="text-xs">
                  Charges for demanding hill-country & remote terrain.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-xs font-semibold">Mountain Area Surcharge (LKR)</Label>
                    <label className="flex items-center gap-1.5 text-[11px] font-bold cursor-pointer text-primary">
                      <Checkbox
                        checked={Boolean(pricing._surcharges?.auto_apply_mountain)}
                        onCheckedChange={(v) =>
                          setPricing((prev) => ({
                            ...prev,
                            _surcharges: {
                              ...DEFAULT_SURCHARGES,
                              ...prev._surcharges,
                              auto_apply_mountain: !!v,
                            },
                          }))
                        }
                      />
                      <span>Auto-Apply</span>
                    </label>
                  </div>
                  <Input
                    type="number"
                    min="0"
                    step="100"
                    value={pricing._surcharges?.mountain_area_extra_charge ?? DEFAULT_SURCHARGES.mountain_area_extra_charge}
                    onChange={(e) =>
                      setPricing((prev) => ({
                        ...prev,
                        _surcharges: {
                          ...DEFAULT_SURCHARGES,
                          ...prev._surcharges,
                          mountain_area_extra_charge: Math.max(0, Number(e.target.value) || 0),
                        },
                      }))
                    }
                    className="h-9 text-xs font-medium"
                    placeholder="2000"
                  />
                  <SurchargeVehiclePicker
                    pricing={pricing}
                    selected={pricing._surcharges?.mountain_vehicles ?? DEFAULT_SURCHARGES.mountain_vehicles ?? []}
                    onChange={(next) =>
                      setPricing((prev) => ({
                        ...prev,
                        _surcharges: { ...DEFAULT_SURCHARGES, ...prev._surcharges, mountain_vehicles: next },
                      }))
                    }
                  />
                </div>

                <div className="space-y-1.5 pt-2 border-t">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-xs font-semibold">Country / Remote Area Surcharge (LKR)</Label>
                    <label className="flex items-center gap-1.5 text-[11px] font-bold cursor-pointer text-primary">
                      <Checkbox
                        checked={Boolean(pricing._surcharges?.auto_apply_country)}
                        onCheckedChange={(v) =>
                          setPricing((prev) => ({
                            ...prev,
                            _surcharges: {
                              ...DEFAULT_SURCHARGES,
                              ...prev._surcharges,
                              auto_apply_country: !!v,
                            },
                          }))
                        }
                      />
                      <span>Auto-Apply</span>
                    </label>
                  </div>
                  <Input
                    type="number"
                    min="0"
                    step="100"
                    value={pricing._surcharges?.country_area_extra_charge ?? DEFAULT_SURCHARGES.country_area_extra_charge}
                    onChange={(e) =>
                      setPricing((prev) => ({
                        ...prev,
                        _surcharges: {
                          ...DEFAULT_SURCHARGES,
                          ...prev._surcharges,
                          country_area_extra_charge: Math.max(0, Number(e.target.value) || 0),
                        },
                      }))
                    }
                    className="h-9 text-xs font-medium"
                    placeholder="1000"
                  />
                  <SurchargeVehiclePicker
                    pricing={pricing}
                    selected={pricing._surcharges?.country_vehicles ?? DEFAULT_SURCHARGES.country_vehicles ?? []}
                    onChange={(next) =>
                      setPricing((prev) => ({
                        ...prev,
                        _surcharges: { ...DEFAULT_SURCHARGES, ...prev._surcharges, country_vehicles: next },
                      }))
                    }
                  />
                </div>
              </CardContent>
            </Card>

            <Card className="border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/30 dark:bg-emerald-950/10 shadow-sm">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-bold flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                  🏨 Driver Allowances — Multi-Day (+) & Deductions (−)
                </CardTitle>
                <CardDescription className="text-xs">
                  Added (+) per night on More-day trips; <strong>subtracted (−)</strong> when the customer provides driver stay or meals.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">Driver Accommodation per Night (LKR)</Label>
                    <label className="flex items-center gap-1.5 text-[11px] font-bold cursor-pointer text-emerald-700 dark:text-emerald-300">
                      <Checkbox
                        checked={Boolean(pricing._surcharges?.auto_apply_driver_accommodation)}
                        onCheckedChange={(v) =>
                          setPricing((prev) => ({
                            ...prev,
                            _surcharges: {
                              ...DEFAULT_SURCHARGES,
                              ...prev._surcharges,
                              auto_apply_driver_accommodation: !!v,
                            },
                          }))
                        }
                      />
                      <span>Default D-Accomm (−)</span>
                    </label>
                  </div>
                  <Input
                    type="number"
                    min="0"
                    step="100"
                    value={pricing._surcharges?.driver_accommodation_per_day ?? DEFAULT_SURCHARGES.driver_accommodation_per_day}
                    onChange={(e) =>
                      setPricing((prev) => ({
                        ...prev,
                        _surcharges: {
                          ...DEFAULT_SURCHARGES,
                          ...prev._surcharges,
                          driver_accommodation_per_day: Math.max(0, Number(e.target.value) || 0),
                        },
                      }))
                    }
                    className="h-9 text-xs font-medium bg-white dark:bg-slate-900"
                    placeholder="2500"
                  />
                  <SurchargeVehiclePicker
                    pricing={pricing}
                    selected={pricing._surcharges?.driver_accommodation_vehicles ?? DEFAULT_SURCHARGES.driver_accommodation_vehicles ?? []}
                    onChange={(next) =>
                      setPricing((prev) => ({
                        ...prev,
                        _surcharges: { ...DEFAULT_SURCHARGES, ...prev._surcharges, driver_accommodation_vehicles: next },
                      }))
                    }
                  />
                </div>

                <div className="space-y-1.5 pt-2 border-t">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">Driver Meals per Night (LKR)</Label>
                    <label className="flex items-center gap-1.5 text-[11px] font-bold cursor-pointer text-emerald-700 dark:text-emerald-300">
                      <Checkbox
                        checked={Boolean(pricing._surcharges?.auto_apply_driver_meals)}
                        onCheckedChange={(v) =>
                          setPricing((prev) => ({
                            ...prev,
                            _surcharges: {
                              ...DEFAULT_SURCHARGES,
                              ...prev._surcharges,
                              auto_apply_driver_meals: !!v,
                            },
                          }))
                        }
                      />
                      <span>Default D-Meals (−)</span>
                    </label>
                  </div>
                  <Input
                    type="number"
                    min="0"
                    step="100"
                    value={pricing._surcharges?.driver_meals_per_day ?? DEFAULT_SURCHARGES.driver_meals_per_day}
                    onChange={(e) =>
                      setPricing((prev) => ({
                        ...prev,
                        _surcharges: {
                          ...DEFAULT_SURCHARGES,
                          ...prev._surcharges,
                          driver_meals_per_day: Math.max(0, Number(e.target.value) || 0),
                        },
                      }))
                    }
                    className="h-9 text-xs font-medium bg-white dark:bg-slate-900"
                    placeholder="1500"
                  />
                  <SurchargeVehiclePicker
                    pricing={pricing}
                    selected={pricing._surcharges?.driver_meals_vehicles ?? DEFAULT_SURCHARGES.driver_meals_vehicles ?? []}
                    onChange={(next) =>
                      setPricing((prev) => ({
                        ...prev,
                        _surcharges: { ...DEFAULT_SURCHARGES, ...prev._surcharges, driver_meals_vehicles: next },
                      }))
                    }
                  />
                </div>
              </CardContent>
            </Card>

            <Card className="border border-amber-200 dark:border-amber-800/60 bg-amber-50/30 dark:bg-amber-950/10 shadow-sm">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-bold flex items-center gap-2 text-amber-800 dark:text-amber-300">
                  📈 Peak Season & Trip Multiplier (+)
                </CardTitle>
                <CardDescription className="text-xs">
                  Busy month / holiday season surcharge (e.g. December) and round-trip distance multiplier.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-xs font-semibold text-amber-900 dark:text-amber-200">Peak Season Surcharge (+ LKR)</Label>
                    <label className="flex items-center gap-1.5 text-[11px] font-bold cursor-pointer bg-amber-100 dark:bg-amber-900/50 border border-amber-300 dark:border-amber-700 px-2 py-0.5 rounded text-amber-900 dark:text-amber-200">
                      <Checkbox
                        checked={Boolean(pricing._surcharges?.auto_apply_peak_season)}
                        onCheckedChange={(v) =>
                          setPricing((prev) => ({
                            ...prev,
                            _surcharges: {
                              ...DEFAULT_SURCHARGES,
                              ...prev._surcharges,
                              auto_apply_peak_season: !!v,
                            },
                          }))
                        }
                      />
                      <span>Auto-Apply (Bot & Forms)</span>
                    </label>
                  </div>
                  <Input
                    type="number"
                    min="0"
                    step="500"
                    value={pricing._surcharges?.peak_season_extra_charge ?? DEFAULT_SURCHARGES.peak_season_extra_charge}
                    onChange={(e) =>
                      setPricing((prev) => ({
                        ...prev,
                        _surcharges: {
                          ...DEFAULT_SURCHARGES,
                          ...prev._surcharges,
                          peak_season_extra_charge: Math.max(0, Number(e.target.value) || 0),
                        },
                      }))
                    }
                    className="h-9 text-xs font-medium bg-white dark:bg-slate-900"
                    placeholder="5000"
                  />
                  <p className="text-[11px] text-muted-foreground">When "Auto-Apply" is ticked, automatically added ONLY to the selected vehicles below.</p>
                  <SurchargeVehiclePicker
                    pricing={pricing}
                    selected={pricing._surcharges?.peak_season_vehicles ?? DEFAULT_SURCHARGES.peak_season_vehicles ?? []}
                    onChange={(next) =>
                      setPricing((prev) => ({
                        ...prev,
                        _surcharges: { ...DEFAULT_SURCHARGES, ...prev._surcharges, peak_season_vehicles: next },
                      }))
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Round Trip Distance Multiplier (Default 2.0)</Label>
                  <Input
                    type="number"
                    min="1"
                    max="5"
                    step="0.1"
                    value={pricing._surcharges?.round_trip_multiplier ?? DEFAULT_SURCHARGES.round_trip_multiplier}
                    onChange={(e) =>
                      setPricing((prev) => ({
                        ...prev,
                        _surcharges: {
                          ...DEFAULT_SURCHARGES,
                          ...prev._surcharges,
                          round_trip_multiplier: Math.max(1, Number(e.target.value) || 2),
                        },
                      }))
                    }
                    className="h-9 text-xs font-medium bg-white dark:bg-slate-900"
                    placeholder="2.0"
                  />
                  <p className="text-[11px] text-muted-foreground">e.g. 2.0 doubles distance for return trips.</p>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {/* Save Button Footer */}
      <div className="flex justify-end pt-4 border-t">
        <Button onClick={handleSave} disabled={saving} size="lg" className="gap-2 shadow-md font-bold">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Save Pricing Settings
        </Button>
      </div>

      {/* Add New Category Modal */}
      <Dialog open={showAddCategoryModal} onOpenChange={setShowAddCategoryModal}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <Plus className="h-5 w-5 text-primary" />
              Add New Vehicle Category
            </DialogTitle>
            <DialogDescription className="text-xs">
              Add a new top-level vehicle category (e.g. SUV, Luxury, Electric EV) for Ride Later bookings.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div>
              <Label className="text-xs font-semibold">Category Name</Label>
              <Input
                value={newCatName}
                onChange={(e) => {
                  setNewCatName(e.target.value);
                  if (!newCatKey) {
                    setNewCatKey(e.target.value.toLowerCase().replace(/[^a-z0-9]/g, "_").slice(0, 15));
                  }
                }}
                placeholder="e.g. SUV & 4WD"
                className="mt-1"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-xs font-semibold">Category Code / Key</Label>
                <Input
                  value={newCatKey}
                  onChange={(e) => setNewCatKey(e.target.value)}
                  placeholder="e.g. suv"
                  className="mt-1 font-mono text-xs"
                />
              </div>

              <div>
                <Label className="text-xs font-semibold">Emoji Icon</Label>
                <Input
                  value={newCatIcon}
                  onChange={(e) => setNewCatIcon(e.target.value)}
                  placeholder="🚙"
                  className="mt-1 text-center text-base"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1">
              <div>
                <Label className="text-[11px] font-medium text-muted-foreground">Base Price</Label>
                <Input
                  type="number"
                  value={newCatBasePrice}
                  onChange={(e) => setNewCatBasePrice(e.target.value)}
                  className="mt-1 text-xs font-semibold"
                />
              </div>

              <div>
                <Label className="text-[11px] font-medium text-muted-foreground">Per KM</Label>
                <Input
                  type="number"
                  value={newCatKmRate}
                  onChange={(e) => setNewCatKmRate(e.target.value)}
                  className="mt-1 text-xs font-semibold"
                />
              </div>

              <div>
                <Label className="text-[11px] font-medium text-muted-foreground">Coverage KM</Label>
                <Input
                  type="number"
                  value={newCatCoverageKm}
                  onChange={(e) => setNewCatCoverageKm(e.target.value)}
                  className="mt-1 text-xs font-semibold"
                />
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" size="sm" onClick={() => setShowAddCategoryModal(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleAddCategory} className="font-bold">
              Add Category
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Collapsible Per-Vehicle Fixed & Per-KM Rate Overrides for AC, Non-AC, Highway & Parking Tickets
function PerVehicleRateOverrides({
  pricing,
  byVehicle,
  title,
  onChange,
}: {
  pricing: PricingConfigMap;
  byVehicle?: Record<string, VehicleRateOverride>;
  title: string;
  onChange: (next: Record<string, VehicleRateOverride>) => void;
}) {
  const [expanded, setExpanded] = useState(false);

  const vehicleCategories = Object.keys(pricing)
    .filter(
      (k) =>
        k !== "_surcharges" &&
        !k.startsWith("delivery_") &&
        k !== "rent_a_car" &&
        k !== "driver_hire" &&
        pricing[k] &&
        typeof pricing[k] === "object"
    )
    .map((key) => ({
      key,
      label: pricing[key]?.label || key,
      icon: pricing[key]?.icon || "🚗",
    }));

  const current = byVehicle || {};
  const overrideCount = Object.keys(current).length;

  const updateVehicleRate = (vehKey: string, field: "fixed" | "per_km", val: number) => {
    const existing = current[vehKey] || { fixed: 0, per_km: 0 };
    const updated = { ...existing, [field]: Math.max(0, val) };
    onChange({ ...current, [vehKey]: updated });
  };

  const clearVehicleRate = (vehKey: string) => {
    const copy = { ...current };
    delete copy[vehKey];
    onChange(copy);
  };

  return (
    <div className="pt-1.5 border-t border-dashed">
      <button
        type="button"
        onClick={() => setExpanded((p) => !p)}
        className="text-[11px] font-semibold text-primary hover:underline flex items-center gap-1"
      >
        <span>{expanded ? "▾" : "▸"} {title}</span>
        {overrideCount > 0 && (
          <span className="px-1.5 py-0.2 rounded-full bg-primary/10 text-primary text-[10px] font-bold">
            {overrideCount} custom
          </span>
        )}
      </button>
      {expanded && (
        <div className="mt-2 space-y-1.5 max-h-56 overflow-y-auto pr-1">
          {vehicleCategories.map((cat) => {
            const ov = current[cat.key];
            return (
              <div key={cat.key} className="grid grid-cols-12 items-center gap-1.5 text-[11px] bg-background/80 p-1.5 rounded border">
                <span className="col-span-5 font-medium truncate">
                  {cat.icon} {cat.label}
                </span>
                <Input
                  type="number"
                  min="0"
                  placeholder="Fixed"
                  value={ov ? ov.fixed : ""}
                  onChange={(e) => updateVehicleRate(cat.key, "fixed", Number(e.target.value) || 0)}
                  className="col-span-3 h-7 text-[11px] px-1.5"
                />
                <Input
                  type="number"
                  min="0"
                  placeholder="/KM"
                  value={ov ? ov.per_km : ""}
                  onChange={(e) => updateVehicleRate(cat.key, "per_km", Number(e.target.value) || 0)}
                  className="col-span-3 h-7 text-[11px] px-1.5"
                />
                {ov ? (
                  <button
                    type="button"
                    onClick={() => clearVehicleRate(cat.key)}
                    className="col-span-1 text-[10px] text-destructive hover:underline font-bold"
                    title="Reset to global default"
                  >
                    ✕
                  </button>
                ) : (
                  <span className="col-span-1" />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Reusable Per-Surcharge Vehicle Category & Model Selector (Client requested: choose which vehicles/models each surcharge applies to)
function SurchargeVehiclePicker({
  pricing,
  selected,
  onChange,
}: {
  pricing: PricingConfigMap;
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const [showModels, setShowModels] = useState(false);

  const vehicleCategories = Object.keys(pricing)
    .filter(
      (k) =>
        k !== "_surcharges" &&
        !k.startsWith("delivery_") &&
        k !== "rent_a_car" &&
        k !== "driver_hire" &&
        pricing[k] &&
        typeof pricing[k] === "object"
    )
    .map((key) => ({
      key,
      label: pricing[key]?.label || key,
      icon: pricing[key]?.icon || "🚗",
      models: (Array.isArray(pricing[key]?.models) ? pricing[key].models : []) as VehicleModel[],
    }));

  const selectedSet = new Set(selected || []);

  const toggleKey = (targetKey: string) => {
    const next = new Set(selectedSet);
    if (next.has(targetKey)) next.delete(targetKey);
    else next.add(targetKey);
    onChange(Array.from(next));
  };

  const selectAllCategories = () => {
    onChange(vehicleCategories.map((c) => c.key));
  };

  const clearAll = () => {
    onChange([]);
  };

  const hasAnyModels = vehicleCategories.some((c) => c.models.length > 0);

  return (
    <div className="mt-2 p-2.5 rounded-lg border bg-slate-50/90 dark:bg-slate-900/60 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
          🎯 Apply to Vehicles / Models ({selectedSet.size} selected):
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={selectAllCategories}
            className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-primary/10 text-primary hover:bg-primary/20"
          >
            All
          </button>
          <button
            type="button"
            onClick={clearAll}
            className="text-[10px] font-semibold px-1.5 py-0.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted"
          >
            Clear
          </button>
          {hasAnyModels && (
            <button
              type="button"
              onClick={() => setShowModels((v) => !v)}
              className="text-[10px] font-semibold px-1.5 py-0.5 rounded border bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:bg-muted"
            >
              {showModels ? "Hide Models ▲" : "Models ▾"}
            </button>
          )}
        </div>
      </div>

      {/* Vehicle Category Chips */}
      <div className="flex flex-wrap gap-1.5">
        {vehicleCategories.map((cat) => {
          const isCatSelected = selectedSet.has(cat.key);
          const hasSelectedChildModel = cat.models.some((m) => selectedSet.has(`${cat.key}:${m.id}`));
          return (
            <button
              key={cat.key}
              type="button"
              onClick={() => toggleKey(cat.key)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border transition-all ${
                isCatSelected
                  ? "bg-primary text-primary-foreground border-primary shadow-2xs"
                  : hasSelectedChildModel
                  ? "bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-400"
                  : "bg-white dark:bg-slate-950 text-muted-foreground border-border hover:bg-muted"
              }`}
              title={`Toggle ${cat.label} (all models)`}
            >
              <span>{cat.icon}</span>
              <span>{cat.label}</span>
              {isCatSelected && <span>✓</span>}
            </button>
          );
        })}
      </div>

      {/* Individual Model Chips (Optional Fine-Grained Selection) */}
      {showModels && hasAnyModels && (
        <div className="pt-2 border-t border-dashed space-y-1.5">
          <div className="text-[10px] font-semibold text-muted-foreground">
            Or pick specific vehicle models (untick the category above if you only want specific models):
          </div>
          <div className="flex flex-wrap gap-1.5">
            {vehicleCategories.map((cat) =>
              cat.models.map((m) => {
                const modelKey = `${cat.key}:${m.id}`;
                const isSelected = selectedSet.has(modelKey) || selectedSet.has(cat.key);
                const isDirectlySelected = selectedSet.has(modelKey);
                return (
                  <button
                    key={modelKey}
                    type="button"
                    onClick={() => toggleKey(modelKey)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-all ${
                      isDirectlySelected
                        ? "bg-emerald-600 text-white border-emerald-600"
                        : isSelected
                        ? "bg-primary/15 text-primary border-primary/40"
                        : "bg-white dark:bg-slate-950 text-muted-foreground border-border hover:bg-muted"
                    }`}
                  >
                    <span>{cat.icon}</span>
                    <span>{m.name}</span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
