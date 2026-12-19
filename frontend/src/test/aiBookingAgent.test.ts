import { describe, it, expect } from "vitest";
import {
  formatVehicleCatalog,
  normalizeVehicleType,
} from "../../../supabase/functions/process-message-central_cab/aiBookingAgent";

const sampleProducts = [
  {
    id: "p1",
    name: "Toyota Prius",
    description: "AC Hybrid Car, 4 passengers",
    price: 1500,
    delivery_price: 0,
    product_type: "physical",
    variations: [
      {
        name: "Package",
        options: [
          { label: "Standard AC", price: 1500 },
          { label: "Airport Drop", price: 3500 },
        ],
      },
    ],
    images: ["https://example.com/prius.jpg"],
    video_url: null,
  },
  {
    id: "p2",
    name: "KDH Highroof Van",
    description: "14 seats, dual AC",
    price: 0,
    delivery_price: 0,
    product_type: "physical",
    variations: [],
    images: [],
    video_url: "https://example.com/kdh.mp4",
  },
  {
    id: "p3",
    name: "Three-wheeler",
    description: "City rides & small parcel delivery",
    price: 300,
    delivery_price: 0,
    product_type: "physical",
    variations: [],
    images: [],
    video_url: null,
  },
];

describe("aiBookingAgent - Product Tab Vehicles", () => {
  it("formats active products into a vehicle catalog with details, options, and media", () => {
    const catalog = formatVehicleCatalog(sampleProducts);
    expect(catalog).toContain("- Toyota Prius | Listed rate: LKR 1500 | Details: AC Hybrid Car, 4 passengers");
    expect(catalog).toContain("Options: Package: Standard AC: LKR 1500, Airport Drop: LKR 3500");
    expect(catalog).toContain("Images: https://example.com/prius.jpg");
    expect(catalog).toContain("- KDH Highroof Van | Details: 14 seats, dual AC | Video: https://example.com/kdh.mp4");
    expect(catalog).not.toContain("Listed rate: LKR 0");
  });

  it("matches exact and variation vehicle names against active products", () => {
    expect(normalizeVehicleType("Toyota Prius", "transport", sampleProducts)).toBe("Toyota Prius");
    expect(normalizeVehicleType("toyota prius - airport drop", "transport", sampleProducts)).toBe(
      "Toyota Prius (Airport Drop)"
    );
    expect(normalizeVehicleType("KDH Highroof Van", "transport", sampleProducts)).toBe("KDH Highroof Van");
    expect(normalizeVehicleType("tuk tuk", "delivery", sampleProducts)).toBe("Three-wheeler");
  });

  it("rejects unlisted vehicles when products are configured", () => {
    expect(normalizeVehicleType("Helicopter", "transport", sampleProducts)).toBeNull();
    expect(normalizeVehicleType("Bus", "transport", sampleProducts)).toBeNull();
  });

  it("falls back to default allow-lists when products tab is empty", () => {
    expect(normalizeVehicleType("Car", "transport", [])).toBe("Car");
    expect(normalizeVehicleType("tuk", "delivery", [])).toBe("Three-wheeler");
    expect(normalizeVehicleType("Van", "delivery", [])).toBeNull();
  });
});
