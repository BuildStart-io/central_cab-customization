import React, { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  UserCheck,
  Phone,
  Car,
  MapPin,
  Clock,
  Send,
  Loader2,
  Users,
  CheckCircle2,
  AlertCircle,
  Upload,
  X,
  Image as ImageIcon,
  Download,
} from "lucide-react";
import { CabOrder } from "./CabOrdersList";
import { DriverGroup } from "./CabSystemSettings";
import { uploadMedia } from "@/lib/mediaStorage";

interface DriverAssignConfirmModalProps {
  order: CabOrder | null;
  isOpen: boolean;
  onClose: () => void;
  onConfirmed: () => void;
  driverGroups?: DriverGroup[];
  editedPickup?: string;
  editedDropoff?: string;
  editedFare?: number;
  editedVehicleType?: string;
}

// Format and render location cleanly without truncation or raw long URLs
function renderCleanLocation(loc: string) {
  if (!loc) return <span className="text-muted-foreground">N/A</span>;
  const urlMatch = loc.match(/https?:\/\/[^\s]+/i);
  const cleanText = loc
    .replace(/\*?Google Maps:\*?\s*https?:\/\/[^\s]+/gi, "")
    .replace(/https?:\/\/[^\s]+/gi, "")
    .replace(/["*]/g, "")
    .trim();
  const mapsUrl = urlMatch ? urlMatch[0].replace(/["*]/g, "") : null;

  return (
    <div className="flex flex-col gap-1">
      <span className="font-semibold text-slate-800 dark:text-slate-100 break-words leading-relaxed">
        {cleanText || loc}
      </span>
      {mapsUrl && (
        <a
          href={mapsUrl}
          target="_blank"
          rel="noreferrer"
          className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 font-medium w-fit mt-0.5"
        >
          <MapPin className="h-3 w-3" />
          <span>Open in Google Maps ↗</span>
        </a>
      )}
    </div>
  );
}

export default function DriverAssignConfirmModal({
  order,
  isOpen,
  onClose,
  onConfirmed,
  driverGroups = [],
  editedPickup,
  editedDropoff,
  editedFare,
  editedVehicleType,
}: DriverAssignConfirmModalProps) {
  const { user } = useAuth();
  const { toast } = useToast();

  const isRent = Boolean(
    order?.service_type?.includes("rent") ||
      order?.order_code?.toUpperCase().startsWith("RNT")
  );

  // Form states
  const [assigneeName, setAssigneeName] = useState(
    order?.custom_fields?.assigned_driver_name || ""
  );
  const [assigneePhone, setAssigneePhone] = useState(
    order?.custom_fields?.assigned_driver_phone || ""
  );
  const [vehicleIdentifier, setVehicleIdentifier] = useState(
    order?.custom_fields?.assigned_vehicle_number || ""
  );
  const [licensePhotoUrl, setLicensePhotoUrl] = useState<string>(
    order?.custom_fields?.assigned_driver_license_url || ""
  );
  const [isUploadingLicense, setIsUploadingLicense] = useState(false);
  const [isDraggingLicense, setIsDraggingLicense] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Update defaults when order changes
  React.useEffect(() => {
    if (order) {
      setAssigneeName(order.custom_fields?.assigned_driver_name || "");
      setAssigneePhone(order.custom_fields?.assigned_driver_phone || "");
      setVehicleIdentifier(order.custom_fields?.assigned_vehicle_number || "");
      setLicensePhotoUrl(order.custom_fields?.assigned_driver_license_url || "");
    }
  }, [order]);

  const uploadLicenseFile = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      toast({
        title: "Invalid File",
        description: "Please upload an image file (JPG / PNG / WebP) for the driver's license.",
        variant: "destructive",
      });
      return;
    }
    try {
      setIsUploadingLicense(true);
      const uploadedUrl = await uploadMedia(file, "broadcast");
      setLicensePhotoUrl(uploadedUrl);
      toast({
        title: "License Photo Uploaded",
        description: "Driver license photo attached for internal record.",
      });
    } catch (err: any) {
      toast({
        title: "Upload Failed",
        description: err.message || "Could not upload license photo.",
        variant: "destructive",
      });
    } finally {
      setIsUploadingLicense(false);
    }
  };

  const handleLicenseFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await uploadLicenseFile(file);
    e.target.value = "";
  };

  const handleLicenseDrop = async (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingLicense(false);
    if (isUploadingLicense) return;
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      await uploadLicenseFile(file);
    }
  };

  if (!order) return null;

  // Crucial: Use the latest edited addresses and fare if provided, else fall back to order row
  const activePickup = (editedPickup || order.pickup_address || "").trim();
  const activeDropoff = (editedDropoff || order.dropoff_address || "").trim();
  const activeFare = typeof editedFare === "number" ? editedFare : order.total_fare;
  const activeVehicle = editedVehicleType || order.vehicle_type || (isRent ? "Car" : "Standard Vehicle");

  const formatLKR = (amount: number) => {
    return `LKR ${Number(amount || 0).toLocaleString("en-US", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    })}`;
  };

  const handleConfirmAndDispatch = async () => {
    if (!assigneeName.trim()) {
      toast({
        title: isRent ? "Owner Name Required" : "Driver Name Required",
        description: `Please enter the ${isRent ? "vehicle owner's" : "driver's"} name.`,
        variant: "destructive",
      });
      return;
    }

    if (!assigneePhone.trim() || assigneePhone.replace(/\D/g, "").length < 9) {
      toast({
        title: "Valid Phone Required",
        description: `Please enter a valid WhatsApp contact number for the ${
          isRent ? "vehicle owner" : "driver"
        }.`,
        variant: "destructive",
      });
      return;
    }

    try {
      setIsSubmitting(true);

      const cleanAssigneePhone = assigneePhone.trim();
      const cleanCustomerPhone = (order.whatsapp_phone || order.customer_phone || "").trim();
      const scheduledText =
        order.booking_type === "schedule" && order.scheduled_time
          ? order.scheduled_time
          : "Immediate (Now)";

      // ====================================================================
      // 1. DISPATCH TO DRIVER / OWNER PRIVATE WHATSAPP
      // Must include EDITED pickup and dropoff locations
      // ====================================================================
      let driverMessage = "";
      if (isRent) {
        driverMessage = `🚗 *CENTRAL CAB - RENT A CAR BOOKING CONFIRMED*\n━━━━━━━━━━━━━━━━━━━━\n🆔 *Order Code:* #${order.order_code}\n👤 *Customer:* ${order.customer_name}\n📱 *Customer Contact:* ${cleanCustomerPhone}\n📍 *Handover Location:*\n${activePickup}\n🚗 *Vehicle Assigned:* ${vehicleIdentifier || activeVehicle}\n⏱️ *Rental Period:* ${order.custom_fields?.raw_data?.rent_duration || "1 Day"}\n💰 *Agreed Fare:* ${formatLKR(activeFare)}\n━━━━━━━━━━━━━━━━━━━━\n📌 Please contact the customer directly to confirm vehicle handover details.`;
      } else {
        driverMessage = `🚖 *CENTRAL CAB - HIRE ASSIGNED TO YOU*\n━━━━━━━━━━━━━━━━━━━━\n🆔 *Order Code:* #${order.order_code}\n👤 *Customer:* ${order.customer_name}\n📱 *Customer Phone:* ${cleanCustomerPhone}\n📍 *Pickup Location:*\n${activePickup}\n🏁 *Drop-off Location:*\n${activeDropoff}\n📅 *Trip Time:* ${scheduledText}\n🛣️ *Distance:* ${order.distance_km} KM\n💰 *Total Trip Fare:* ${formatLKR(activeFare)}\n🚗 *Vehicle:* ${vehicleIdentifier || activeVehicle}\n━━━━━━━━━━━━━━━━━━━━\n📌 Please contact the customer immediately and proceed for pickup. Have a safe journey!`;
      }

      await supabase.functions
        .invoke("send-whatsapp-central_cab", {
          body: {
            to: cleanAssigneePhone,
            message: driverMessage,
          },
        })
        .catch((err) => console.warn("Driver private WhatsApp dispatch error:", err));

      // ====================================================================
      // 2. DISPATCH TO ALL PREVIOUSLY SENT DRIVER GROUP(S) - "HIRE ASSIGNED"
      // Strictly NO vehicle number in group messages; MUST include route + driver name + driver phone
      // ====================================================================
      const routeLinesForGroup = isRent
        ? `📍 *Location:* ${activePickup}`
        : `📍 *From:* ${activePickup}\n🏁 *To:* ${activeDropoff}`;

      const groupNoticeText = `🔒 *හයරය රියදුරු මහතෙකු විසින් ලබාගෙන ඇත*\n*(This Hire is Assigned to a Driver)*\n━━━━━━━━━━━━━━━━━━━━\n🆔 *Order Code:* #${order.order_code}\n${routeLinesForGroup}\n🚗 *Vehicle:* ${activeVehicle}\n👨‍✈️ *${isRent ? "Owner" : "Driver"}:* ${assigneeName.trim()}\n📞 *Contact:* ${cleanAssigneePhone}\n━━━━━━━━━━━━━━━━━━━━\n✅ සියලු රියදුරන්ට ස්තූතියි! (Thank you all drivers!)`;

      // Collect EVERY unique group that ever received this order (across List 1, List 2, etc.)
      // Source A: order.broadcasted_groups (accumulated across batches)
      const broadcasted = Array.isArray(order.broadcasted_groups) ? order.broadcasted_groups : [];
      const targetGroupMap = new Map<string, string>();

      broadcasted.forEach((g: any) => {
        const cId =
          g?.chat_id ||
          g?.group_chat_id ||
          driverGroups.find((dg) => dg.name === g?.group_name)?.chat_id;
        if (cId) {
          targetGroupMap.set(
            String(cId),
            g?.group_name || driverGroups.find((dg) => dg.chat_id === cId)?.name || "Driver Group"
          );
        }
      });

      // Source B: central_cab.order_broadcast_queue history for this order_code (guarantees List 1 + List 2 + ... are all included)
      try {
        const { data: sentQueueRows } = await supabase
          .schema("central_cab")
          .from("order_broadcast_queue")
          .select("group_chat_id, group_name")
          .eq("order_code", order.order_code);

        if (Array.isArray(sentQueueRows)) {
          sentQueueRows.forEach((row: any) => {
            if (row?.group_chat_id && !targetGroupMap.has(String(row.group_chat_id))) {
              targetGroupMap.set(String(row.group_chat_id), row.group_name || "Driver Group");
            }
          });
        }
      } catch (qHistErr) {
        console.warn("Could not fetch order_broadcast_queue history:", qHistErr);
      }

      // Fallback: if never broadcasted yet, notify matching driverGroups from settings
      if (targetGroupMap.size === 0 && driverGroups.length > 0) {
        driverGroups.forEach((dg) => {
          if (dg.chat_id) {
            targetGroupMap.set(String(dg.chat_id), dg.name || "Driver Group");
          }
        });
      }

      if (targetGroupMap.size > 0) {
        const queueRows = Array.from(targetGroupMap.entries()).map(([chatId, groupName]) => ({
          order_code: order.order_code,
          user_id: user?.id || order.id,
          group_chat_id: chatId,
          group_name: groupName,
          message_text: groupNoticeText,
          status: "pending",
        }));

        try {
          await supabase
            .schema("central_cab")
            .from("order_broadcast_queue")
            .insert(queueRows);
        } catch (queueErr) {
          console.warn("Driver group closed notice queue error:", queueErr);
        }

        supabase.functions
          .invoke("send-broadcast-central_cab", {
            body: { trigger: "admin_manual_assigned_close", orderCode: order.order_code },
          })
          .catch((err) => console.warn("Trigger send-broadcast error:", err));
      }

      // ====================================================================
      // 3. DISPATCH TO CUSTOMER PRIVATE WHATSAPP
      // Notifies customer that vehicle/driver is booked with driver contact
      // ====================================================================
      const isRoundTripConfirm =
        order.trip_type === "round_trip" ||
        Boolean(order.custom_fields?.return_leg) ||
        Boolean(order.custom_fields?.trip_mode && order.custom_fields.trip_mode !== "one_way");
      const tripModeConfirm = String(order.custom_fields?.trip_mode || (isRoundTripConfirm ? "up_and_down" : "one_way"));
      const tripTypeConfirmLabel =
        tripModeConfirm === "round_trip"
          ? "🗺️ Round Trip (වට සංචාරය)"
          : isRoundTripConfirm
            ? "🔄 Up & Down (යාමට සහ ඒමට)"
            : "➡️ One-Way (යාමට පමණි)";
      const dropoffWithReturn =
        isRoundTripConfirm &&
        activePickup &&
        activePickup !== "N/A" &&
        !activeDropoff.toLowerCase().endsWith(activePickup.toLowerCase())
          ? `${activeDropoff} → ${activePickup}`
          : activeDropoff;

      let customerMessage = "";
      if (isRent) {
        customerMessage = `✅ *Central Cab - Rent a Car Confirmed!*\n━━━━━━━━━━━━━━━━━━━━\n🆔 *Order Code:* #${order.order_code}\n🚗 *Vehicle:* ${activeVehicle}\n👤 *Owner / Agent:* ${assigneeName.trim()}\n📞 *Contact Number:* ${cleanAssigneePhone}\n🔢 *Vehicle Details:* ${vehicleIdentifier.trim() || activeVehicle}\n📍 *Handover Location:*\n${activePickup}\n💰 *Total Fare:* ${formatLKR(activeFare)}\n━━━━━━━━━━━━━━━━━━━━\nVehicle owner has been assigned and will contact you shortly.\nThank you for choosing Central Cabs!`;
      } else {
        customerMessage = `✅ *Central Cab - Ride Confirmed!*\n━━━━━━━━━━━━━━━━━━━━\n🆔 *Order Code:* #${order.order_code}\n🔄 *Trip Type:* ${tripTypeConfirmLabel}\n🚗 *Vehicle:* ${activeVehicle}\n👨‍✈️ *Driver Name:* ${assigneeName.trim()}\n📞 *Driver Contact:* ${cleanAssigneePhone}\n🔢 *Vehicle Number:* ${vehicleIdentifier.trim() || "Assigned"}\n📍 *Pickup:* ${activePickup}\n🏁 *Drop-off:* ${dropoffWithReturn}\n📅 *Trip Time:* ${scheduledText}\n💰 *Trip Fare:* ${formatLKR(activeFare)}\n━━━━━━━━━━━━━━━━━━━━\nDriver has been assigned and will arrive promptly.\nThank you for choosing Central Cabs!`;
      }

      await supabase.functions
        .invoke("send-whatsapp-central_cab", {
          body: {
            to: cleanCustomerPhone,
            message: customerMessage,
          },
        })
        .catch((err) => console.warn("Customer WhatsApp confirmation error:", err));

      // ====================================================================
      // 4. PERSIST UPDATED ORDER TO DATABASE
      // ====================================================================
      const updatedCustom = {
        ...(order.custom_fields || {}),
        assigned_driver_name: assigneeName.trim(),
        assigned_driver_phone: cleanAssigneePhone,
        assigned_vehicle_number: vehicleIdentifier.trim(),
        assigned_driver_license_url: licensePhotoUrl || null,
        assigned_driver_message: driverMessage,
        assigned_customer_message: customerMessage,
        driver_assigned_at: new Date().toISOString(),
        confirmation_3way_dispatched: true,
      };

      const { error: updateErr } = await supabase
        .schema("central_cab")
        .from("orders")
        .update({
          status: "confirmed",
          pickup_address: activePickup,
          dropoff_address: activeDropoff,
          total_fare: activeFare,
          vehicle_type: activeVehicle,
          custom_fields: updatedCustom,
          updated_at: new Date().toISOString(),
        })
        .eq("id", order.id);

      if (updateErr) throw updateErr;

      toast({
        title: "🎉 3-Way Confirmation Dispatched!",
        description: `Order #${order.order_code} confirmed: Driver, Customer, and Driver Groups notified successfully.`,
      });

      onConfirmed();
      onClose();
    } catch (err: any) {
      console.error("Confirmation dispatch failed:", err);
      toast({
        title: "Confirmation Failed",
        description: err.message || "Failed to complete driver assignment.",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl sm:max-w-3xl w-[95vw] max-h-[92vh] flex flex-col p-0 overflow-hidden shadow-2xl">
        <div className="p-5 pb-4 border-b bg-background shrink-0">
          <DialogHeader>
            <div className="flex items-center gap-2">
              <Badge className="bg-primary text-primary-foreground font-mono font-bold text-xs">
                #{order.order_code}
              </Badge>
              <DialogTitle className="text-lg font-bold flex items-center gap-1.5">
                <UserCheck className="h-5 w-5 text-emerald-600" />
                {isRent ? "Assign Vehicle Owner & Confirm" : "Assign Driver & Confirm Hire"}
              </DialogTitle>
            </div>
            <DialogDescription className="text-xs mt-1">
              Confirm this booking and trigger instant 3-way notification to{" "}
              <strong>{isRent ? "Owner" : "Driver"}</strong>, <strong>Customer</strong>, and{" "}
              <strong>Driver Groups</strong>.
            </DialogDescription>
          </DialogHeader>
        </div>

        {/* Scrollable Modal Body */}
        <div className="overflow-y-auto p-5 sm:p-6 space-y-4 flex-1">
          {/* Order Summary Snapshot with Full Non-Truncated Locations */}
          <div className="bg-slate-50 dark:bg-slate-900/60 p-4 rounded-xl border text-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2.5">
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground font-medium">Customer:</span>
                <strong className="text-foreground text-sm">{order.customer_name}</strong>
                <a
                  href={`https://wa.me/${(order.customer_phone || "").replace(/\D/g, "")}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1 font-semibold ml-1"
                >
                  <Phone className="h-3 w-3" />
                  {order.customer_phone}
                </a>
              </div>
              <div className="flex items-center gap-2">
                <Badge className="bg-primary/10 text-primary border-primary/20 font-bold text-xs px-2.5 py-0.5">
                  {formatLKR(activeFare)}
                </Badge>
                <Badge variant="outline" className="text-xs">
                  {order.distance_km} KM
                </Badge>
              </div>
            </div>

            {/* Full Non-truncated Locations Grid */}
            <div className={`grid grid-cols-1 ${!isRent ? "sm:grid-cols-2" : ""} gap-3 pt-1`}>
              <div className="p-3 rounded-lg bg-white dark:bg-slate-800/90 border space-y-1.5 shadow-2xs">
                <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  <span>PICKUP LOCATION:</span>
                </div>
                <div className="text-xs text-foreground font-medium break-words leading-relaxed pl-4.5">
                  {renderCleanLocation(activePickup)}
                </div>
              </div>

              {!isRent && (
                <div className="p-3 rounded-lg bg-white dark:bg-slate-800/90 border space-y-1.5 shadow-2xs">
                  <div className="text-[11px] font-bold text-red-700 dark:text-red-400 flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5 text-red-500 shrink-0" />
                    <span>DROP-OFF LOCATION:</span>
                  </div>
                  <div className="text-xs text-foreground font-medium break-words leading-relaxed pl-4.5">
                    {renderCleanLocation(activeDropoff)}
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground pt-1.5 border-t">
              <span className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300">
                <Car className="h-3.5 w-3.5 text-blue-600" /> {activeVehicle}
              </span>
              <span className="flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-400">
                <Clock className="h-3.5 w-3.5 text-amber-600" />
                {order.booking_type === "schedule" && order.scheduled_time
                  ? `Scheduled: ${order.scheduled_time}`
                  : "Immediate (Now)"}
              </span>
            </div>
          </div>

          <Separator />

          {/* Form Inputs */}
          <div className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">
                  {isRent ? "Vehicle Owner Name" : "Driver Name"} *
                </Label>
                <Input
                  placeholder={isRent ? "e.g. Nimal Perera" : "e.g. Kamal Silva"}
                  value={assigneeName}
                  onChange={(e) => setAssigneeName(e.target.value)}
                  className="text-xs h-9"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">
                  {isRent ? "Owner WhatsApp Number" : "Driver WhatsApp Number"} *
                </Label>
                <div className="relative">
                  <Phone className="h-3.5 w-3.5 absolute left-3 top-3 text-muted-foreground" />
                  <Input
                    placeholder="e.g. 0771234567"
                    value={assigneePhone}
                    onChange={(e) => setAssigneePhone(e.target.value)}
                    className="text-xs h-9 pl-9"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">
                  {isRent ? "Vehicle Model & Plate Number" : "Vehicle Number (Optional — Not sent to Groups)"}
                </Label>
                <Input
                  placeholder={isRent ? "e.g. Toyota Prius (WP CAA-1234)" : "e.g. WP CAD-4567"}
                  value={vehicleIdentifier}
                  onChange={(e) => setVehicleIdentifier(e.target.value)}
                  className="text-xs h-9"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold flex items-center gap-1.5">
                  <ImageIcon className="h-3.5 w-3.5 text-primary" />
                  <span>Driver License Photo (Optional Record)</span>
                </Label>
                {licensePhotoUrl ? (
                  <div className="flex items-center gap-2 p-1.5 rounded-md border bg-slate-50 dark:bg-slate-900 h-9">
                    <a
                      href={licensePhotoUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-2 flex-1 min-w-0 text-xs text-blue-600 hover:underline font-medium"
                    >
                      <img
                        src={licensePhotoUrl}
                        alt="Driver License"
                        className="h-6 w-9 object-cover rounded border shrink-0"
                      />
                      <span className="truncate">View License Photo ↗</span>
                    </a>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const resp = await fetch(licensePhotoUrl);
                          const blob = await resp.blob();
                          const blobUrl = URL.createObjectURL(blob);
                          const a = document.createElement("a");
                          a.href = blobUrl;
                          a.download = `license-${order.order_code || "driver"}.jpg`;
                          document.body.appendChild(a);
                          a.click();
                          a.remove();
                          URL.revokeObjectURL(blobUrl);
                        } catch {
                          window.open(licensePhotoUrl, "_blank");
                        }
                      }}
                      className="p-1 text-emerald-700 hover:text-emerald-900 rounded"
                      title="Download license photo"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setLicensePhotoUrl("")}
                      className="p-1 text-muted-foreground hover:text-destructive rounded"
                      title="Remove license photo"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <label
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (!isDraggingLicense) setIsDraggingLicense(true);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsDraggingLicense(false);
                    }}
                    onDrop={handleLicenseDrop}
                    className={`flex items-center justify-center gap-1.5 h-9 px-3 rounded-md border border-dashed cursor-pointer text-xs font-medium transition-colors ${
                      isDraggingLicense
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-slate-300 dark:border-slate-700 bg-background hover:bg-muted/50 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {isUploadingLicense ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                        <span>Uploading...</span>
                      </>
                    ) : (
                      <>
                        <Upload className="h-3.5 w-3.5 text-primary" />
                        <span>{isDraggingLicense ? "Drop Photo Here" : "Upload / Drop License Photo"}</span>
                      </>
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleLicenseFileChange}
                      disabled={isUploadingLicense}
                      className="hidden"
                    />
                  </label>
                )}
              </div>
            </div>
          </div>

          {/* Voice Note Attachment Preview */}
          {order.assigned_voice_url ? (
            <div className="bg-purple-50 dark:bg-purple-950/30 border border-purple-300 dark:border-purple-700 rounded-xl p-3 text-xs space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-purple-900 dark:text-purple-200 flex items-center gap-1.5">
                  🎙️ Voice Note Selected (Attached)
                </span>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-purple-200/80 text-purple-900">
                  Will Forward to Groups
                </span>
              </div>
              <audio controls src={order.assigned_voice_url} className="w-full h-8" />
            </div>
          ) : (
            <div className="bg-slate-50 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-[11px] text-muted-foreground">
              🎙️ No driver voice note attached — assignment will proceed with text notice only.
            </div>
          )}

          {/* 3-Way Notification Preview Info Card */}
          <div className="bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/70 rounded-xl p-3.5 text-xs space-y-1.5">
            <p className="font-semibold text-emerald-900 dark:text-emerald-300 flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              Automatic 3-Way Dispatch Action:
            </p>
            <ul className="space-y-1 text-emerald-800 dark:text-emerald-400 pl-4 list-disc text-[11px] leading-relaxed">
              <li>
                <strong>{isRent ? "Owner" : "Driver"} WhatsApp:</strong> Full customer contact,
                fare, and <u>sanitized edited pickup/dropoff</u> details.
              </li>
              <li>
                <strong>Driver Group(s):</strong> "🔒 Hire Assigned & Closed" announcement with driver
                name so others stop waiting.
              </li>
              <li>
                <strong>Customer WhatsApp:</strong> "✅ Ride Confirmed" alert with driver name,
                contact phone, and vehicle number.
              </li>
            </ul>
          </div>
        </div>

        {/* Pinned Sticky Footer - Always 100% visible and never cut off */}
        <div className="p-4 border-t bg-slate-50 dark:bg-slate-900/90 flex flex-col-reverse sm:flex-row justify-end items-center gap-2.5 shrink-0 z-10">
          <Button
            variant="outline"
            onClick={onClose}
            disabled={isSubmitting}
            className="text-xs h-9 w-full sm:w-auto px-4"
          >
            Cancel
          </Button>
          <Button
            onClick={handleConfirmAndDispatch}
            disabled={isSubmitting}
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs h-9 px-5 gap-1.5 shadow-sm w-full sm:w-auto"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Dispatching 3-Way Confirmation...
              </>
            ) : (
              <>
                <Send className="h-3.5 w-3.5" />
                Confirm & 3-Way Dispatch
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
