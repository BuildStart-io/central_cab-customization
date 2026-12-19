import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useStaffAccess } from "@/hooks/useStaffAccess";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { Plus, Pencil, Trash2, Car, Loader2, AlertTriangle, Image as ImageIcon } from "lucide-react";
import VariationEditor, { type Variation } from "@/components/products/VariationEditor";
import ProductImageUpload from "@/components/products/ProductImageUpload";
import ProductVideoUpload from "@/components/products/ProductVideoUpload";
import { usePlanLimits } from "@/hooks/usePlanLimits";
import LimitWarningBanner from "@/components/LimitWarningBanner";

interface VehicleProduct {
  id: string;
  name: string;
  description: string | null;
  price: number;
  delivery_price: number;
  product_type: string;
  variations: unknown;
  images: string[];
  video_url: string | null;
  is_active: boolean;
  created_at: string;
}

const VEHICLE_PRESETS = [
  { name: "Motorbike", hint: "Quick city rides & small parcel delivery" },
  { name: "Three-wheeler", hint: "Up to 3 passengers, city hires & deliveries" },
  { name: "Car", hint: "Up to 4 passengers, Full A/C, comfortable city & airport hires" },
  { name: "Van", hint: "Up to 10-14 passengers, A/C, group & family tours" },
  { name: "Lorry", hint: "Goods transport & moving services" },
  { name: "Bus", hint: "Large group tours, weddings & excursions" },
] as const;

export default function Products() {
  const [vehicles, setVehicles] = useState<VehicleProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState<VehicleProduct | null>(null);
  const [deletingVehicle, setDeletingVehicle] = useState<VehicleProduct | null>(null);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const { toast } = useToast();
  const { user } = useAuth();
  const { effectiveUserId } = useStaffAccess();
  const { canAddProduct, usage, limits, isPaused } = usePlanLimits();
  const maxImages = limits?.max_images_per_product || 1;

  // Form state
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [variations, setVariations] = useState<Variation[]>([]);
  const [images, setImages] = useState<string[]>([]);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [isActive, setIsActive] = useState(true);

  const fetchVehicles = async () => {
    try {
      const { data, error } = await supabase
        .from("products")
        .select("*")
        .order("created_at", { ascending: false });

      if (error) throw error;
      setVehicles(data || []);
    } catch (error: any) {
      toast({
        title: "Error loading vehicles",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchVehicles();
  }, []);

  const resetForm = () => {
    setName("");
    setDescription("");
    setPrice("");
    setVariations([]);
    setImages([]);
    setVideoUrl(null);
    setIsActive(true);
    setEditingVehicle(null);
  };

  const openEditDialog = (vehicle: VehicleProduct) => {
    setEditingVehicle(vehicle);
    setName(vehicle.name);
    setDescription(vehicle.description || "");
    setPrice(vehicle.price > 0 ? vehicle.price.toString() : "");
    setVariations(Array.isArray(vehicle.variations) ? (vehicle.variations as Variation[]) : []);
    setImages(Array.isArray(vehicle.images) ? vehicle.images : []);
    setVideoUrl(vehicle.video_url || null);
    setIsActive(vehicle.is_active);
    setDialogOpen(true);
  };

  const applyPreset = (preset: (typeof VEHICLE_PRESETS)[number]) => {
    setName(preset.name);
    if (!description.trim()) {
      setDescription(preset.hint);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      toast({
        title: "Vehicle name required",
        description: "Please enter a vehicle name (e.g. Car, KDH Van, Three-wheeler).",
        variant: "destructive",
      });
      return;
    }

    const parsedPrice = price.trim() === "" ? 0 : parseFloat(price);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      toast({
        title: "Invalid rate",
        description: "Starting rate must be 0 or greater.",
        variant: "destructive",
      });
      return;
    }

    setSaving(true);

    try {
      const vehicleData = {
        name: trimmedName,
        description: description.trim() || null,
        price: parsedPrice,
        delivery_price: 0,
        product_type: "physical",
        variations: variations as unknown as import("@/integrations/supabase/types").Json,
        images,
        video_url: videoUrl,
        is_active: isActive,
        user_id: effectiveUserId || user!.id,
      } as any;

      if (editingVehicle) {
        const { error } = await supabase
          .from("products")
          .update(vehicleData)
          .eq("id", editingVehicle.id);

        if (error) throw error;
        toast({ title: "Vehicle updated successfully" });
      } else {
        if (!canAddProduct) {
          toast({
            title: "Vehicle limit reached",
            description: `Your plan allows ${limits?.max_products} vehicles. Upgrade to add more.`,
            variant: "destructive",
          });
          setSaving(false);
          return;
        }
        const { error } = await supabase
          .from("products")
          .insert([vehicleData]);

        if (error) throw error;
        toast({ title: "Vehicle added for hire" });
      }

      setDialogOpen(false);
      resetForm();
      fetchVehicles();
    } catch (error: any) {
      toast({
        title: "Error saving vehicle",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleAvailability = async (vehicle: VehicleProduct, nextActive: boolean) => {
    setTogglingId(vehicle.id);
    try {
      const { error } = await supabase
        .from("products")
        .update({ is_active: nextActive })
        .eq("id", vehicle.id);

      if (error) throw error;
      setVehicles((prev) =>
        prev.map((v) => (v.id === vehicle.id ? { ...v, is_active: nextActive } : v))
      );
      toast({
        title: nextActive ? `${vehicle.name} is now available` : `${vehicle.name} marked unavailable`,
      });
    } catch (error: any) {
      toast({
        title: "Error updating availability",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setTogglingId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deletingVehicle) return;
    const target = deletingVehicle;
    setDeletingVehicle(null);

    try {
      const { error } = await supabase.from("products").delete().eq("id", target.id);
      if (error) throw error;
      toast({ title: "Vehicle removed" });
      fetchVehicles();
    } catch (error: any) {
      toast({
        title: "Error deleting vehicle",
        description: error.message,
        variant: "destructive",
      });
    }
  };

  const activeCount = vehicles.filter((v) => v.is_active).length;

  const getOptionsCount = (vehicle: VehicleProduct): number => {
    if (!Array.isArray(vehicle.variations)) return 0;
    return (vehicle.variations as Variation[]).reduce(
      (sum, v) => sum + (Array.isArray(v?.options) ? v.options.length : 0),
      0
    );
  };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <LimitWarningBanner type="products" />
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Vehicles for Hire</h1>
            <p className="text-muted-foreground text-sm sm:text-base">
              Manage available vehicles for hire — automatically synced with your WhatsApp bot
            </p>
          </div>
          <Dialog
            open={dialogOpen}
            onOpenChange={(open) => {
              setDialogOpen(open);
              if (!open) resetForm();
            }}
          >
            <div className="flex flex-col items-end">
              <DialogTrigger asChild>
                <Button disabled={isPaused || (!canAddProduct && !editingVehicle)} className="w-full sm:w-auto">
                  <Plus className="mr-2 h-4 w-4" />
                  Add Vehicle
                </Button>
              </DialogTrigger>
              {!canAddProduct && (
                <p className="text-xs text-destructive flex items-center gap-1 mt-1">
                  <AlertTriangle className="h-3 w-3" />
                  Limit reached ({usage?.products}/{limits?.max_products})
                </p>
              )}
            </div>
            <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>{editingVehicle ? "Edit Vehicle" : "Add Vehicle for Hire"}</DialogTitle>
                <DialogDescription>
                  {editingVehicle
                    ? "Update vehicle details, hire options, and availability"
                    : "Add a vehicle so customers can browse and book it through the WhatsApp bot"}
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleSubmit} className="space-y-4">
                {!editingVehicle && (
                  <div className="space-y-2">
                    <Label className="text-xs text-muted-foreground">Quick Fill Category</Label>
                    <div className="flex flex-wrap gap-1.5">
                      {VEHICLE_PRESETS.map((preset) => (
                        <Button
                          key={preset.name}
                          type="button"
                          variant={name === preset.name ? "default" : "outline"}
                          size="sm"
                          className="h-7 text-xs"
                          onClick={() => applyPreset(preset)}
                        >
                          {preset.name}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="name">Vehicle Name / Model *</Label>
                    <Input
                      id="name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g., Toyota Prius, KDH Van, Three-wheeler"
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="price">Starting Rate (LKR, optional)</Label>
                    <Input
                      id="price"
                      type="number"
                      min="0"
                      step="0.01"
                      value={price}
                      onChange={(e) => setPrice(e.target.value)}
                      placeholder="Leave blank if team confirms fare"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="description">Vehicle Details & Features</Label>
                  <Textarea
                    id="description"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="e.g., 4 passengers, Full A/C, luggage space, suitable for city & airport hires..."
                    rows={3}
                  />
                </div>

                <div className="flex items-center justify-between rounded-lg border p-3">
                  <div>
                    <Label htmlFor="active" className="font-medium">
                      Available for Hire
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      Only available vehicles are shown and bookable on the WhatsApp bot
                    </p>
                  </div>
                  <Switch id="active" checked={isActive} onCheckedChange={setIsActive} />
                </div>

                <VariationEditor variations={variations} onChange={setVariations} />

                <ProductImageUpload images={images} onChange={setImages} maxImages={maxImages} />

                <ProductVideoUpload videoUrl={videoUrl} onChange={setVideoUrl} />

                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={saving}>
                    {saving ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Saving...
                      </>
                    ) : editingVehicle ? (
                      "Update Vehicle"
                    ) : (
                      "Add Vehicle"
                    )}
                  </Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Fleet Catalog</CardTitle>
            <CardDescription>
              {activeCount} of {vehicles.length} vehicle{vehicles.length !== 1 ? "s" : ""} currently available for hire
            </CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
              </div>
            ) : vehicles.length === 0 ? (
              <div className="text-center py-8">
                <Car className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                <p className="text-muted-foreground">
                  No vehicles added yet. Add your first vehicle for hire so the WhatsApp bot can offer it to customers.
                </p>
              </div>
            ) : (
              <>
                {/* Mobile: Card layout */}
                <div className="space-y-3 md:hidden">
                  {vehicles.map((vehicle) => {
                    const optCount = getOptionsCount(vehicle);
                    return (
                      <div key={vehicle.id} className="border rounded-lg p-4 space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0">
                            {vehicle.images?.[0] ? (
                              <img
                                src={vehicle.images[0]}
                                alt={vehicle.name}
                                className="w-12 h-12 rounded-md object-cover border shrink-0"
                              />
                            ) : (
                              <div className="w-12 h-12 rounded-md bg-muted flex items-center justify-center shrink-0">
                                <Car className="h-5 w-5 text-muted-foreground" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="font-medium truncate">{vehicle.name}</p>
                              {vehicle.description && (
                                <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5">
                                  {vehicle.description}
                                </p>
                              )}
                              {optCount > 0 && (
                                <Badge variant="secondary" className="mt-1 text-[10px]">
                                  {optCount} option{optCount !== 1 ? "s" : ""}
                                </Badge>
                              )}
                            </div>
                          </div>
                          <Switch
                            checked={vehicle.is_active}
                            disabled={togglingId === vehicle.id}
                            onCheckedChange={(checked) => handleToggleAvailability(vehicle, checked)}
                            aria-label={`Toggle availability for ${vehicle.name}`}
                          />
                        </div>
                        <div className="flex items-center justify-between pt-1 border-t">
                          <div>
                            <p className="text-sm font-medium">
                              {vehicle.price > 0 ? `LKR ${vehicle.price.toFixed(2)}` : "Fare on request"}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {vehicle.is_active ? "Available" : "Unavailable"}
                            </p>
                          </div>
                          <div className="flex gap-1">
                            <Button variant="ghost" size="icon" onClick={() => openEditDialog(vehicle)}>
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" onClick={() => setDeletingVehicle(vehicle)}>
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop: Table layout */}
                <div className="hidden md:block">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Vehicle</TableHead>
                        <TableHead>Details & Options</TableHead>
                        <TableHead>Starting Rate</TableHead>
                        <TableHead>Available</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {vehicles.map((vehicle) => {
                        const optCount = getOptionsCount(vehicle);
                        return (
                          <TableRow key={vehicle.id}>
                            <TableCell>
                              <div className="flex items-center gap-3">
                                {vehicle.images?.[0] ? (
                                  <img
                                    src={vehicle.images[0]}
                                    alt={vehicle.name}
                                    className="w-10 h-10 rounded-md object-cover border shrink-0"
                                  />
                                ) : (
                                  <div className="w-10 h-10 rounded-md bg-muted flex items-center justify-center shrink-0">
                                    <Car className="h-4 w-4 text-muted-foreground" />
                                  </div>
                                )}
                                <div>
                                  <p className="font-medium">{vehicle.name}</p>
                                  {vehicle.images?.length > 0 && (
                                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                                      <ImageIcon className="h-3 w-3" />
                                      {vehicle.images.length} photo{vehicle.images.length !== 1 ? "s" : ""}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </TableCell>
                            <TableCell className="max-w-xs">
                              {vehicle.description ? (
                                <p className="text-sm text-muted-foreground line-clamp-2">{vehicle.description}</p>
                              ) : (
                                <span className="text-xs text-muted-foreground">—</span>
                              )}
                              {optCount > 0 && (
                                <Badge variant="secondary" className="mt-1 text-xs">
                                  {optCount} hire option{optCount !== 1 ? "s" : ""}
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell>
                              {vehicle.price > 0 ? (
                                <span className="font-medium">LKR {vehicle.price.toFixed(2)}</span>
                              ) : (
                                <span className="text-sm text-muted-foreground">On request</span>
                              )}
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center gap-2">
                                <Switch
                                  checked={vehicle.is_active}
                                  disabled={togglingId === vehicle.id}
                                  onCheckedChange={(checked) => handleToggleAvailability(vehicle, checked)}
                                  aria-label={`Toggle availability for ${vehicle.name}`}
                                />
                                <span
                                  className={`text-xs font-medium ${
                                    vehicle.is_active ? "text-green-700" : "text-muted-foreground"
                                  }`}
                                >
                                  {vehicle.is_active ? "Available" : "Unavailable"}
                                </span>
                              </div>
                            </TableCell>
                            <TableCell className="text-right">
                              <Button variant="ghost" size="icon" onClick={() => openEditDialog(vehicle)}>
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button variant="ghost" size="icon" onClick={() => setDeletingVehicle(vehicle)}>
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <AlertDialog open={!!deletingVehicle} onOpenChange={(open) => !open && setDeletingVehicle(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove vehicle?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to remove{" "}
              <span className="font-medium text-foreground">{deletingVehicle?.name}</span> from your fleet catalog?
              The WhatsApp bot will no longer offer it for hire.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DashboardLayout>
  );
}
