import { processCustomerChatStep, BotSessionState } from "./stateMachine.ts";
import {
  isValidLocationInput,
  isGoogleMapsUrl,
  formatLocationDisplay,
  PricingSettings,
  calculateFare,
  calculateDeliveryFare,
  normalizeVehicleKey,
  DistanceDiscountSlab,
  VehicleModel,
  expandShortUrl,
  extractCoordinatesFromTextOrUrl,
  resolveLocationCoords,
  isSriLankaCoords,
  getRoutingDistance,
} from "./pricingEngine.ts";
import {
  SupportedLanguage,
  getDropoffHelpPoll,
  getDropoffHelpGuide,
  getDropoffDirectLinkPrompt,
  getLocationRejectMessage,
  formatLocationLinkForCustomer,
  getBookingSummaryCard,
  getDeliveryOrderSummaryCard,
  getTripTypePoll,
  getShortTripCustomerConfirmedMessage,
  getDestinationTypePoll,
  getMultiDestinationNotice,
  getReturnToMenuPoll,
  isSingleDestinationChoice,
  isMultiDestinationChoice,
  getDriverVehicleTypePoll,
  getCategoryPoll,
} from "./i18n.ts";
import { extractNaturalDate, extractNaturalTime } from "./flows/dateExtractor.ts";
import {
  handleAdminMessage,
  isAdminUser,
  extractOrderCode,
  extractShopPickupLocation,
  CabSystemSettings,
} from "./adminHandler.ts";
import { generateOrderCode } from "./flows/cabFlow.ts";

export interface TestResultItem {
  name: string;
  passed: boolean;
  details?: string;
  error?: string;
}

export async function runAllAutomatedTests(
  supabase: any,
  supabaseUrl: string,
  supabaseServiceKey: string,
  userId: string
): Promise<{ total: number; passed: number; failed: number; results: TestResultItem[] }> {
  const results: TestResultItem[] = [];

  function record(name: string, condition: boolean, details?: string) {
    results.push({
      name,
      passed: !!condition,
      details,
      error: condition ? undefined : details || "Assertion failed",
    });
  }

  const defaultPricing: PricingSettings = {
    motorbike: { base_price: 200, per_km_rate: 80, coverage_km: 2, discount_percentage: 10 },
    three_wheeler: { base_price: 300, per_km_rate: 100, coverage_km: 2, discount_percentage: 10 },
    car: { base_price: 600, per_km_rate: 150, coverage_km: 3, discount_percentage: 15 },
    van: { base_price: 900, per_km_rate: 200, coverage_km: 3, discount_percentage: 15 },
    lorry: { base_price: 1500, per_km_rate: 300, coverage_km: 5, discount_percentage: 10 },
    bus: { base_price: 3000, per_km_rate: 500, coverage_km: 10, discount_percentage: 10 },
  };

  const defaultSystemSettings: any = {
    admin_whatsapp_number: "94740237915",
    target_driver_groups: [],
  };

  const testPhone = "94740237915";

  try {
    // ------------------------------------------------------------------------
    // TEST 1: isValidLocationInput Unit Tests
    // ------------------------------------------------------------------------
    record("1.1 Reject plain text 'Colombo'", isValidLocationInput("Colombo", {}) === false);
    record("1.2 Reject plain text 'Katunayake Airport'", isValidLocationInput("Katunayake Airport", {}) === false);
    record("1.3 Reject plain text 'Galle Fort Road'", isValidLocationInput("Galle Fort Road", {}) === false);
    record("1.4 Accept maps.google.com URL", isValidLocationInput("https://maps.google.com/?q=6.9271,79.8612", {}) === true);
    record("1.5 Accept maps.app.goo.gl URL", isValidLocationInput("https://maps.app.goo.gl/u8W3G4vX1", {}) === true);
    record("1.6 Accept goo.gl/maps URL", isValidLocationInput("https://goo.gl/maps/abc123xyz", {}) === true);
    record("1.7 Accept WhatsApp Location Pin payload", isValidLocationInput("Location: Pin", { locationDetails: { latitude: 6.9271, longitude: 79.8612 } }) === true);
    record("1.8 Accept Raw GPS Coordinates", isValidLocationInput("6.9271, 79.8612", {}) === true);

    // ------------------------------------------------------------------------
    // TEST 2: formatLocationLinkForCustomer Unit Tests
    // ------------------------------------------------------------------------
    const pinLink = formatLocationLinkForCustomer("Pin Location (6.9271, 79.8612)", { lat: 6.9271, lng: 79.8612 });
    record("2.1 Pin formats into clickable Google Maps link", pinLink.includes("https://maps.google.com/?q=6.9271,79.8612"), pinLink);
    record("2.2 Pin does not show raw 'Pin Location'", !pinLink.includes("Pin Location"), pinLink);

    const shareUrl = "https://maps.app.goo.gl/sample123";
    const sharedFormatted = formatLocationLinkForCustomer(shareUrl, { lat: 6.0535, lng: 80.2210 });
    record("2.3 Preserves shared Google Maps URL", sharedFormatted.includes(shareUrl), sharedFormatted);

    // ------------------------------------------------------------------------
    // TEST 3: Drop-off Poll & Guide definitions
    // ------------------------------------------------------------------------
    const enPoll = getDropoffHelpPoll("en");
    record("3.1 English Dropoff Poll has 3 options", enPoll.options.length === 3);
    record("3.2 English Poll Option 1 is Direct Link", enPoll.options[0].includes("I know"));
    record("3.3 English Poll Option 2 is Help", enPoll.options[1].includes("Don't know"));

    const siPoll = getDropoffHelpPoll("si");
    record("3.4 Sinhala Poll Option 1 is Direct Link", siPoll.options[0].includes("දන්නවා"));
    record("3.5 Sinhala Poll Option 2 is Help", siPoll.options[1].includes("දන්නේ නෑ"));

    const enGuide = getDropoffHelpGuide("en");
    record("3.6 English Help Guide has 5-step tutorial", enGuide.includes("1️⃣") && enGuide.includes("Copy") && enGuide.includes("Paste"));

    const siGuide = getDropoffHelpGuide("si");
    record("3.7 Sinhala Help Guide has 5-step tutorial", siGuide.includes("1️⃣") && siGuide.includes("Copy") && siGuide.includes("Paste"));

    // 3.8 Selecting vehicle prompts CAB_DISTRICT_VILLAGE, and providing district prompts CAB_PICKUP with guide
    const vehicleSelectSession: BotSessionState = {
      phone_number: testPhone,
      user_id: userId,
      flow_type: "CAB_FLOW",
      current_step: "CAB_VEHICLE",
      session_data: {
        language: "si",
        booking_type: "now",
        customer_name: "Test User",
        customer_phone: "0740237915",
      },
    };
    const vehicleDistrictRes = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testPhone,
      "Three-wheeler 🛺",
      "text",
      {},
      vehicleSelectSession,
      defaultPricing,
      defaultSystemSettings
    );
    const districtPickupGuideRes = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testPhone,
      "Colombo, Wellawatte",
      "text",
      {},
      {
        ...vehicleSelectSession,
        current_step: vehicleDistrictRes.nextStep as any,
        session_data: vehicleDistrictRes.sessionData || vehicleSelectSession.session_data,
      },
      defaultPricing,
      defaultSystemSettings
    );
    record(
      "3.8 Vehicle selection to CAB_DISTRICT_VILLAGE and CAB_PICKUP includes pickup guide mediaUrl",
      vehicleDistrictRes.nextStep === "CAB_DISTRICT_VILLAGE" &&
      districtPickupGuideRes.nextStep === "CAB_PICKUP" &&
      districtPickupGuideRes.mediaUrl === "https://central-cab-customization.vercel.app/guides/pickup_guide.jpg",
      `Step 1: ${vehicleDistrictRes.nextStep}, Step 2: ${districtPickupGuideRes.nextStep}, media: ${districtPickupGuideRes.mediaUrl}`
    );

    // 3.9 Selecting Reset / Main Menu poll option from CAB_VEHICLE returns LANGUAGE_CHOICE
    const menuResetRes = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testPhone,
      "🔄 Reset / Main Menu (මුල් මෙනුව)",
      "poll_response",
      {},
      vehicleSelectSession,
      defaultPricing,
      defaultSystemSettings
    );
    record("3.9 Reset / Main Menu poll choice returns Language Selection Poll", menuResetRes.nextStep === "LANGUAGE_CHOICE" && (menuResetRes.poll?.name.toLowerCase().includes("language") || menuResetRes.poll?.name.includes("භාෂාව")));

    // ------------------------------------------------------------------------
    // TEST 4: CAB_PICKUP State Machine Validation
    // ------------------------------------------------------------------------
    const pickupSession: BotSessionState = {
      phone_number: testPhone,
      user_id: userId,
      flow_type: "CAB_FLOW",
      current_step: "CAB_PICKUP",
      session_data: {
        language: "en",
        booking_type: "now",
        customer_name: "Test User",
        customer_phone: "0740237915",
        vehicle_key: "three_wheeler",
        vehicle_name: "Three-wheeler 🛺",
      },
    };

    // 4.1 Plain text sent to CAB_PICKUP -> MUST BE REJECTED
    const pickupPlainRes = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testPhone,
      "Colombo Fort",
      "text",
      {},
      pickupSession,
      defaultPricing,
      defaultSystemSettings
    );
    record("4.1 Reject plain text at CAB_PICKUP", pickupPlainRes.nextStep === "CAB_PICKUP" && pickupPlainRes.replyText.includes("Typing location names is not accepted"), pickupPlainRes.replyText);

    // 4.2 Valid WhatsApp Pin sent to CAB_PICKUP -> ACCEPTED, moves to CAB_DROPOFF with poll
    const pinPayload = {
      locationDetails: { latitude: 6.9271, longitude: 79.8612, name: "Colombo Fort Station" },
    };
    const pickupPinRes = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testPhone,
      "Location: 6.9271, 79.8612",
      "location",
      pinPayload,
      pickupSession,
      defaultPricing,
      defaultSystemSettings
    );
    record("4.2 Accept Pin at CAB_PICKUP -> CAB_DROPOFF", pickupPinRes.nextStep === "CAB_DROPOFF");
    record("4.3 Returns Dropoff Help Poll on reaching CAB_DROPOFF", pickupPinRes.poll?.name.includes("drop-off") || pickupPinRes.poll?.name.includes("Drop"));

    // ------------------------------------------------------------------------
    // TEST 5: CAB_DROPOFF State Machine Validation
    // ------------------------------------------------------------------------
    const dropoffSession: BotSessionState = {
      phone_number: testPhone,
      user_id: userId,
      flow_type: "CAB_FLOW",
      current_step: "CAB_DROPOFF",
      session_data: {
        ...pickupPinRes.sessionData,
      },
    };

    // 5.1 User votes Option 2 / Help
    const dropoffHelpRes = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testPhone,
      "2. Don't know (Need Help Guide) ❓",
      "poll_response",
      {},
      dropoffSession,
      defaultPricing,
      defaultSystemSettings
    );
    record("5.1 Option 2 returns Help Guide", dropoffHelpRes.nextStep === "CAB_DROPOFF" && dropoffHelpRes.replyText.includes("Google Maps") && dropoffHelpRes.replyText.includes("Copy"), dropoffHelpRes.replyText);

    // 5.2 User votes Option 1 / Direct Link
    const dropoffDirectRes = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testPhone,
      "1. I know (Share Link Directly) 🔗",
      "poll_response",
      {},
      dropoffSession,
      defaultPricing,
      defaultSystemSettings
    );
    record("5.2 Option 1 prompts for Google Maps link", dropoffDirectRes.nextStep === "CAB_DROPOFF" && dropoffDirectRes.replyText.includes("Google Maps Link"));

    // 5.3 User types plain text location -> MUST BE REJECTED
    const dropoffPlainRes = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testPhone,
      "Galle Face Green",
      "text",
      {},
      dropoffSession,
      defaultPricing,
      defaultSystemSettings
    );
    record("5.3 Reject plain text at CAB_DROPOFF", dropoffPlainRes.nextStep === "CAB_DROPOFF" && dropoffPlainRes.replyText.includes("Typing location names is not accepted"));
    record("5.4 Rejection re-renders dropoff poll", dropoffPlainRes.poll?.name.includes("drop-off") || dropoffPlainRes.poll?.name.includes("Drop"));

    // 5.4 Hybrid Test: User asks a question/doubt at CAB_DROPOFF without question mark -> Intercepted as question, answered and flow resumed!
    const dropoffQuestionRes = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testPhone,
      "Thanagannadha avashava Enna",
      "text",
      {},
      dropoffSession,
      defaultPricing,
      defaultSystemSettings
    );
    record("5.4b Hybrid: Intercept inquiry without '?' at CAB_DROPOFF", dropoffQuestionRes.nextStep === "CAB_DROPOFF" && !dropoffQuestionRes.replyText.includes("Typing location names is not accepted"), dropoffQuestionRes.replyText);

    // 5.4 User sends valid Google Maps link -> ACCEPTED, moves to CAB_TRIP_TYPE with poll
    const dropoffLinkRes = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testPhone,
      "https://maps.google.com/?q=6.0535,80.2210",
      "text",
      {},
      dropoffSession,
      defaultPricing,
      defaultSystemSettings
    );
    record("5.5 Accept Google Maps link at CAB_DROPOFF -> CAB_TRIP_TYPE", dropoffLinkRes.nextStep === "CAB_TRIP_TYPE");
    record("5.6 Returns Trip Type poll on reaching CAB_TRIP_TYPE", dropoffLinkRes.poll?.name.includes("Trip Type"));

    // ------------------------------------------------------------------------
    // TEST 6: CAB_TRIP_TYPE & Order Summary with Clickable Links
    // ------------------------------------------------------------------------
    const tripTypeSession: BotSessionState = {
      phone_number: testPhone,
      user_id: userId,
      flow_type: "CAB_FLOW",
      current_step: "CAB_TRIP_TYPE",
      session_data: {
        ...dropoffLinkRes.sessionData,
      },
    };

    const tripTypeRes = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testPhone,
      "1. One-Way ➡️",
      "text",
      {},
      tripTypeSession,
      defaultPricing,
      defaultSystemSettings
    );

    record("6.1 Select Trip Type -> CAB_CONFIRM", tripTypeRes.nextStep === "CAB_CONFIRM");
    const summaryCard = tripTypeRes.replyText;
    record("6.2 Summary Card contains Pickup Google Maps URL", summaryCard.includes("https://maps.google.com/?q=6.9271,79.8612"), summaryCard);
    record("6.3 Summary Card contains Dropoff Google Maps URL", summaryCard.includes("https://maps.google.com/?q=6.0535,80.2210"), summaryCard);
    record("6.4 Summary Card does not contain raw 'Pin Location'", !summaryCard.includes("Pin Location (6.9271"), summaryCard);
    record("6.5 Summary Card contains fare calculation", summaryCard.includes("LKR") && summaryCard.includes("Total Fare:"), summaryCard);

    // ------------------------------------------------------------------------
    // TEST 7: Order Confirmation & Database Persistence
    // ------------------------------------------------------------------------
    const confirmSession: BotSessionState = {
      phone_number: testPhone,
      user_id: userId,
      flow_type: "CAB_FLOW",
      current_step: "CAB_CONFIRM",
      session_data: {
        ...tripTypeRes.sessionData,
      },
    };

    const confirmRes = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testPhone,
      "Yes, Confirm Booking ✅",
      "text",
      {},
      confirmSession,
      defaultPricing,
      defaultSystemSettings
    );

    record("7.1 Booking Confirmed -> IDLE / BOOKING_COMPLETED", confirmRes.nextStep === "BOOKING_COMPLETED" || confirmRes.nextFlow === "IDLE");
    const confirmedOrderCode = confirmRes.sessionData?.last_order_code;
    record("7.2 Order code generated", !!confirmedOrderCode, confirmedOrderCode);

    if (confirmedOrderCode) {
      const { data: dbOrder, error: dbErr } = await supabase
        .schema("central_cab")
        .from("orders")
        .select("order_code, pickup_address, dropoff_address, total_fare")
        .eq("order_code", confirmedOrderCode)
        .single();

      record("7.3 Order stored in orders table", !dbErr && !!dbOrder);
      record("7.4 Database pickup_address has Google Maps link", dbOrder?.pickup_address?.includes("maps.google.com"), dbOrder?.pickup_address);
      record("7.5 Database dropoff_address has Google Maps link", dbOrder?.dropoff_address?.includes("maps.google.com"), dbOrder?.dropoff_address);

      // 7.6 Test inquiry at BOOKING_COMPLETED: User asks "Kochchara welawak yaida" without "?"
      // MUST NOT dump the user to Main Menu Category Poll!
      const postBookingSession: BotSessionState = {
        phone_number: testPhone,
        user_id: userId,
        flow_type: "IDLE",
        current_step: "BOOKING_COMPLETED",
        session_data: {
          language: "si",
          last_order_code: confirmedOrderCode,
          vehicle_key: "car",
          pickup_text: "Colombo Fort",
          dropoff_text: "Kandy",
          distance_km: 122.7,
        },
      };

      const postBookingQuestionRes = await processCustomerChatStep(
        supabase,
        supabaseUrl,
        supabaseServiceKey,
        userId,
        testPhone,
        "Kochchara welawak yaida",
        "text",
        {},
        postBookingSession,
        defaultPricing,
        defaultSystemSettings
      );

      record("7.6 Question at BOOKING_COMPLETED stays in BOOKING_COMPLETED without dumping to Main Menu", postBookingQuestionRes.nextStep === "BOOKING_COMPLETED" && postBookingQuestionRes.poll?.name.includes("සහායක්"), postBookingQuestionRes.replyText);

      // 7.7 Explicit "Menu" at BOOKING_COMPLETED transitions to CATEGORY_CHOICE
      const postBookingMenuRes = await processCustomerChatStep(
        supabase,
        supabaseUrl,
        supabaseServiceKey,
        userId,
        testPhone,
        "Menu",
        "text",
        {},
        postBookingSession,
        defaultPricing,
        defaultSystemSettings
      );

      record("7.7 Explicit 'Menu' returns to Language Selection Poll", postBookingMenuRes.nextStep === "LANGUAGE_CHOICE" && (postBookingMenuRes.poll?.name.toLowerCase().includes("language") || postBookingMenuRes.poll?.name.includes("භාෂාව")));

      // Zero-Tolerance Guard: Immediately delete test order and its session so it NEVER pollutes client production database
      await supabase.schema("central_cab").from("orders").delete().eq("order_code", confirmedOrderCode);
      await supabase.schema("central_cab").from("bot_sessions").delete().eq("phone_number", testPhone);
    }

    // 7.8 DELIVERY_ITEMS to DELIVERY_VEHICLE progression
    const deliveryItemsSession: BotSessionState = {
      phone_number: testPhone,
      user_id: userId,
      flow_type: "DELIVERY_FLOW",
      current_step: "DELIVERY_ITEMS",
      session_data: {
        language: "en",
        delivery_category: "Food & Drinks",
      },
    };
    const deliveryVehiclePromptRes = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testPhone,
      "2 Burgers, 1 Coke",
      "text",
      {},
      deliveryItemsSession,
      defaultPricing,
      defaultSystemSettings
    );
    record("7.8 DELIVERY_ITEMS transitions to DELIVERY_VEHICLE with poll", deliveryVehiclePromptRes.nextStep === "DELIVERY_VEHICLE" && deliveryVehiclePromptRes.poll != null);

    // 7.9 Selecting Motorbike transitions to DELIVERY_PHONE
    const deliveryVehicleSession: BotSessionState = {
      phone_number: testPhone,
      user_id: userId,
      flow_type: "DELIVERY_FLOW",
      current_step: "DELIVERY_VEHICLE",
      session_data: {
        language: "en",
        delivery_category: "Food & Drinks",
        delivery_items: "2 Burgers, 1 Coke",
      },
    };
    const deliveryVehicleSelectRes = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testPhone,
      "1",
      "text",
      {},
      deliveryVehicleSession,
      defaultPricing,
      defaultSystemSettings
    );
    record("7.9 Selecting vehicle (1. Motorbike) transitions to DELIVERY_PHONE", deliveryVehicleSelectRes.nextStep === "DELIVERY_PHONE" && deliveryVehicleSelectRes.sessionData?.vehicle_key === "motorbike");

    // ------------------------------------------------------------------------
    // TEST 8: DELIVERY FLOW Location Validation
    // ------------------------------------------------------------------------
    const deliveryLocationSession: BotSessionState = {
      phone_number: testPhone,
      user_id: userId,
      flow_type: "DELIVERY_FLOW",
      current_step: "DELIVERY_LOCATION",
      session_data: {
        language: "en",
        delivery_category: "Food & Drinks",
        delivery_items: "2 Burgers",
        customer_phone: "0740237915",
      },
    };

    // Plain text in delivery
    const deliveryPlainRes = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testPhone,
      "Kollupitiya Supermarket",
      "text",
      {},
      deliveryLocationSession,
      defaultPricing,
      defaultSystemSettings
    );
    record("8.1 Reject plain text in DELIVERY_LOCATION", deliveryPlainRes.nextStep === "DELIVERY_LOCATION" && deliveryPlainRes.replyText.includes("Typing location names is not accepted"));

    // Google Maps link in delivery
    const deliveryLinkRes = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testPhone,
      "https://maps.google.com/?q=6.9147,79.8778",
      "text",
      {},
      deliveryLocationSession,
      defaultPricing,
      defaultSystemSettings
    );
    record("8.2 Accept Google Maps link in DELIVERY_LOCATION -> DELIVERY_CONFIRM", deliveryLinkRes.nextStep === "DELIVERY_CONFIRM");
    record("8.3 Delivery summary includes Google Maps link", deliveryLinkRes.replyText.includes("https://maps.google.com/?q=6.9147,79.8778"), deliveryLinkRes.replyText);

    // ------------------------------------------------------------------------
    // TEST 9: DYNAMIC VEHICLE CATEGORIES & VARIATIONS (MODELS)
    // ------------------------------------------------------------------------
    const dynamicPricing: PricingSettings = {
      ...defaultPricing,
      car: {
        ...defaultPricing.car,
        label: "Car",
        icon: "🚗",
        models: [
          { name: "Sedan", description: "4-seater budget sedan" },
          { name: "SUV", description: "Spacious 5-seater" },
        ],
      },
      suv_vip: {
        label: "VIP SUV",
        icon: "🚙",
        base_price: 1200,
        per_km_rate: 220,
        coverage_km: 5,
        discount_percentage: 10,
      },
    };

    // 9.1 Dynamic vehicle key normalization
    record("9.1 Match standard vehicle 'car'", normalizeVehicleKey("Car", "schedule", dynamicPricing) === "car");
    record("9.2 Match dynamic custom category 'VIP SUV'", normalizeVehicleKey("VIP SUV", "schedule", dynamicPricing) === "suv_vip");
    record("9.3 Match dynamic vehicle by digit index", normalizeVehicleKey("1", "schedule", dynamicPricing) === "car");

    // 9.2 CAB_VEHICLE -> CAB_MODEL progression
    const cabVehicleSession: BotSessionState = {
      phone_number: testPhone,
      user_id: userId,
      flow_type: "CAB_FLOW",
      current_step: "CAB_VEHICLE",
      session_data: {
        language: "en",
        customer_name: "Test Customer",
        customer_phone: "0740237915",
        booking_type: "schedule",
        trip_type: "one_way",
      },
    };

    const vehicleSelectRes = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testPhone,
      "1. Car 🚗",
      "text",
      {},
      cabVehicleSession,
      dynamicPricing,
      defaultSystemSettings
    );

    record("9.4 Selecting category with models transitions to CAB_MODEL", vehicleSelectRes.nextStep === "CAB_MODEL");
    record("9.5 Poll for models presented in chat", vehicleSelectRes.poll != null && vehicleSelectRes.poll.options.some((o: string) => o.includes("Sedan")));

    // 9.3 CAB_MODEL -> CAB_PICKUP progression
    const cabModelSession: BotSessionState = {
      ...cabVehicleSession,
      current_step: "CAB_MODEL",
      session_data: {
        ...cabVehicleSession.session_data,
        vehicle_type: "car",
      },
    };

    const modelSelectRes = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testPhone,
      "1. Sedan (4-seater budget sedan)",
      "text",
      {},
      cabModelSession,
      dynamicPricing,
      defaultSystemSettings
    );

    record("9.6 Selecting model transitions to CAB_DISTRICT_VILLAGE", modelSelectRes.nextStep === "CAB_DISTRICT_VILLAGE");
    record("9.7 Model name stored in session data", modelSelectRes.sessionData?.vehicle_model?.name === "Sedan");

    // ------------------------------------------------------------------------
    // TEST 10: PROGRESSIVE DISTANCE SLAB PRICING ENGINE
    // ------------------------------------------------------------------------
    const testSlabs: DistanceDiscountSlab[] = [
      { from_km: 0, to_km: 20, discount_percentage: 5 },
      { from_km: 20, to_km: 50, discount_percentage: 10 },
      { from_km: 50, to_km: 100, discount_percentage: 15 },
    ];

    const slabPricingSettings: PricingSettings = {
      ...defaultPricing,
      car: {
        base_price: 1000,
        per_km_rate: 100,
        coverage_km: 10,
        discount_percentage: 10,
        discount_slabs: testSlabs,
      },
    };

    // 10.1 One-way 100 km test:
    // Base: 1000 (covers 0-10 km)
    // Slab 1 (10-20 km, 10 km): 10 * (100 * 0.95) = 950
    // Slab 2 (20-50 km, 30 km): 30 * (100 * 0.90) = 2700
    // Slab 3 (50-100 km, 50 km): 50 * (100 * 0.85) = 4250
    // Expected total: 1000 + 950 + 2700 + 4250 = 8900
    // Expected gross: 1000 + (90 * 100) = 10000
    // Expected discount: 1100
    const fare100 = calculateFare(100, "100 km", "car", "one_way", slabPricingSettings);
    record("10.1 Progressive slab total fare matches exact mathematical model (8900)", fare100.totalFare === 8900, `Got: ${fare100.totalFare}`);
    record("10.2 Progressive slab discount amount matches exact model (1100)", fare100.discountAmount === 1100, `Got: ${fare100.discountAmount}`);
    record("10.3 Progressive slab gross fare is correct (10000)", fare100.grossFare === 10000, `Got: ${fare100.grossFare}`);

    // 10.2 Round trip 50 km (50 x 2 = 100 km total) with 10% round trip discount on total
    const fareRoundTrip = calculateFare(50, "50 km", "car", "round_trip", slabPricingSettings);
    record("10.4 Round-trip 50km correctly expands to 100km and applies both slabs and round-trip discount (8010)", fareRoundTrip.totalFare === 8010, `Got: ${fareRoundTrip.totalFare}`);

    // 10.3 Model-specific slabs override vehicle slabs
    const customModelWithSlabs: VehicleModel = {
      name: "Luxury",
      discount_slabs: [{ from_km: 0, to_km: 100, discount_percentage: 20 }],
    };
    // Base 1000 + 90 km * (100 * 0.80 = 80) = 1000 + 7200 = 8200
    const fareModelSlabs = calculateFare(100, "100 km", "car", "one_way", slabPricingSettings, customModelWithSlabs);
    record("10.5 Custom model discount slabs override category default slabs", fareModelSlabs.totalFare === 8200, `Got: ${fareModelSlabs.totalFare}`);

    // 10.4 Legacy fallback without slabs (Round-trip discount percentage applies)
    const legacyFare = calculateFare(100, "100 km", "three_wheeler", "round_trip", defaultPricing);
    record("10.6 Legacy pricing without slabs retains 100% backward compatibility", legacyFare.totalFare === 18090, `Got: ${legacyFare.totalFare}`);

    // ------------------------------------------------------------------------
    // TEST 11: GOOGLE MAPS SHORT LINK EXPANSION & COORDINATE EXTRACTION
    // ------------------------------------------------------------------------
    const userShortUrl = "https://maps.app.goo.gl/XwQrJ1JUZA27Mq5p9?g_st=ic";
    
    // 11.1 Expand short URL
    const { finalUrl, redirectChain } = await expandShortUrl(userShortUrl);
    record("11.1 Short link expands into canonical Google Maps URL", redirectChain.length >= 2 && finalUrl.includes("google.com/maps"), `Hops: ${redirectChain.length}, Final: ${finalUrl.substring(0, 60)}`);

    // 11.2 Extract dropoff coordinates (Maho Junction, Maho)
    const resolvedDropoff = await resolveLocationCoords({ text: userShortUrl }, "dropoff");
    const isDropoffValid = resolvedDropoff != null && isSriLankaCoords(resolvedDropoff.lat, resolvedDropoff.lng);
    record("11.2 Resolves dropoff coordinates within Sri Lanka bounds", isDropoffValid, `Coords: ${JSON.stringify(resolvedDropoff)}`);
    record("11.3 Dropoff matches Maho Junction (~7.82, ~80.27)", resolvedDropoff != null && Math.abs(resolvedDropoff.lat - 7.82) < 0.1 && Math.abs(resolvedDropoff.lng - 80.28) < 0.1, `Coords: ${JSON.stringify(resolvedDropoff)}`);
    record("11.4 Rejects foreign/German server default coordinates", resolvedDropoff != null && resolvedDropoff.lat < 15, `Lat: ${resolvedDropoff?.lat}`);

    // 11.3 Distance calculation from Batticaloa to Maho Junction
    const pickupInput = { text: "Batticaloa", coords: { lat: 7.7305, lng: 81.6804 } };
    const dropoffInput = { text: userShortUrl, coords: resolvedDropoff || undefined };
    const routeDist = await getRoutingDistance(pickupInput, dropoffInput);
    record("11.5 Route distance between Batticaloa and Maho Junction is realistic (~216 km)", routeDist != null && routeDist.distanceKm >= 200 && routeDist.distanceKm <= 240, `Distance: ${routeDist?.distanceKm} km`);

    // ------------------------------------------------------------------------
    // TEST 12: FARE CALCULATION ACROSS ALL VEHICLE CATEGORIES & VARIATIONS
    // ------------------------------------------------------------------------
    const allVehiclesSettings: PricingSettings = {
      motorbike: {
        base_price: 100,
        per_km_rate: 65,
        coverage_km: 1,
        discount_slabs: [
          { from_km: 10, to_km: 30, discount_percentage: 5 },
          { from_km: 30, to_km: 55, discount_percentage: 10 },
        ],
      },
      three_wheeler: {
        base_price: 130,
        per_km_rate: 70,
        coverage_km: 1,
        discount_slabs: [
          { from_km: 0, to_km: 15, discount_percentage: 0 },
          { from_km: 15, to_km: 35, discount_percentage: 5 },
          { from_km: 35, to_km: null, discount_percentage: 10 },
        ],
      },
      car: {
        base_price: 600,
        per_km_rate: 150,
        coverage_km: 3,
        discount_slabs: [
          { from_km: 0, to_km: 20, discount_percentage: 5 },
          { from_km: 20, to_km: 50, discount_percentage: 10 },
          { from_km: 50, to_km: 100, discount_percentage: 15 },
          { from_km: 100, to_km: null, discount_percentage: 20 },
        ],
      },
      van: {
        base_price: 900,
        per_km_rate: 200,
        coverage_km: 3,
        discount_slabs: [
          { from_km: 0, to_km: 30, discount_percentage: 5 },
          { from_km: 30, to_km: 80, discount_percentage: 10 },
          { from_km: 80, to_km: null, discount_percentage: 15 },
        ],
      },
      lorry: {
        base_price: 1500,
        per_km_rate: 300,
        coverage_km: 5,
        discount_slabs: [
          { from_km: 0, to_km: 40, discount_percentage: 0 },
          { from_km: 40, to_km: 100, discount_percentage: 8 },
          { from_km: 100, to_km: null, discount_percentage: 12 },
        ],
      },
      bus: {
        base_price: 3000,
        per_km_rate: 200,
        coverage_km: 10,
        discount_slabs: [
          { from_km: 0, to_km: 50, discount_percentage: 0 },
          { from_km: 50, to_km: 120, discount_percentage: 10 },
          { from_km: 120, to_km: null, discount_percentage: 15 },
        ],
      },
    };

    // 12.1 Motorbike fare test (10 km)
    // Base 100 covers 1 km -> 9 km chargeable at 65 = 585 -> total = 685
    const fareMotorbike = calculateFare(10, "10 km", "motorbike", "one_way", allVehiclesSettings);
    record("12.1 Motorbike 10km fare is correct (685)", fareMotorbike.totalFare === 685, `Got: ${fareMotorbike.totalFare}`);

    // 12.2 Three-wheeler fare test (20 km)
    // Base 130 covers 1 km -> 19 km chargeable:
    // 0-15km (1 to 15 = 14km) @ 0% (70) = 980
    // 15-20km (5km) @ 5% (66.5) = 332.5
    // Total = 130 + 980 + 332.5 = 1442.5
    const fareTukTuk = calculateFare(20, "20 km", "three_wheeler", "one_way", allVehiclesSettings);
    record("12.2 Three-wheeler 20km fare is correct (1442.5)", fareTukTuk.totalFare === 1442.5, `Got: ${fareTukTuk.totalFare}`);

    // 12.3 Car -> Sedan model test (216 km)
    const sedanModel: VehicleModel = {
      name: "Sedan",
      base_price: 700,
      coverage_km: 3,
      per_km_rate: 160,
      discount_slabs: [
        { from_km: 0, to_km: 20, discount_percentage: 5 },
        { from_km: 20, to_km: 50, discount_percentage: 10 },
        { from_km: 50, to_km: 100, discount_percentage: 15 },
        { from_km: 100, to_km: null, discount_percentage: 20 },
      ],
    };
    // Base 700 (3km) -> 213km chargeable:
    // 3-20km (17km) @ 152 = 2584
    // 20-50km (30km) @ 144 = 4320
    // 50-100km (50km) @ 136 = 6800
    // 100-216km (116km) @ 128 = 14848
    // Total = 700 + 2584 + 4320 + 6800 + 14848 = 29252
    const fareSedan = calculateFare(216, "216 km", "car", "one_way", allVehiclesSettings, sedanModel);
    record("12.3 Car Sedan 216km fare is correct (29252)", fareSedan.totalFare === 29252, `Got: ${fareSedan.totalFare}`);

    // 12.4 Car -> Hatchback model test (216 km)
    const hatchbackModel: VehicleModel = {
      name: "Hatchback",
      base_price: 500,
      coverage_km: 2,
      per_km_rate: 125,
      discount_slabs: [
        { from_km: 0, to_km: 20, discount_percentage: 5 },
        { from_km: 20, to_km: 50, discount_percentage: 10 },
        { from_km: 50, to_km: 100, discount_percentage: 15 },
        { from_km: 100, to_km: null, discount_percentage: 20 },
      ],
    };
    // Base 500 (2km) -> 214km chargeable:
    // 2-20km (18km) @ 118.75 = 2137.5
    // 20-50km (30km) @ 112.5 = 3375
    // 50-100km (50km) @ 106.25 = 5312.5
    // 100-216km (116km) @ 100 = 11600
    // Total = 500 + 2137.5 + 3375 + 5312.5 + 11600 = 22925
    const fareHatchback = calculateFare(216, "216 km", "car", "one_way", allVehiclesSettings, hatchbackModel);
    record("12.4 Car Hatchback 216km fare is correct (22925)", fareHatchback.totalFare === 22925, `Got: ${fareHatchback.totalFare}`);

    // 12.5 Car -> SUV model test (216 km)
    const suvModel: VehicleModel = {
      name: "SUV",
      base_price: 850,
      coverage_km: 3,
      per_km_rate: 185,
      discount_slabs: [
        { from_km: 0, to_km: 20, discount_percentage: 5 },
        { from_km: 20, to_km: 50, discount_percentage: 10 },
        { from_km: 50, to_km: 100, discount_percentage: 15 },
        { from_km: 100, to_km: null, discount_percentage: 20 },
      ],
    };
    // Base 850 (3km) -> 213km chargeable:
    // 3-20km (17km) @ 175.75 = 2987.75
    // 20-50km (30km) @ 166.5 = 4995
    // 50-100km (50km) @ 157.25 = 7862.5
    // 100-216km (116km) @ 148 = 17168
    // Total = 850 + 2987.75 + 4995 + 7862.5 + 17168 = 33863.25
    const fareSUV = calculateFare(216, "216 km", "car", "one_way", allVehiclesSettings, suvModel);
    record("12.5 Car SUV 216km fare is correct (33863.25)", fareSUV.totalFare === 33863.25, `Got: ${fareSUV.totalFare}`);

    // 12.6 Van -> KDH Flat Roof (100 km)
    const vanFlatModel: VehicleModel = {
      name: "KDH Flat Roof",
      base_price: 900,
      coverage_km: 3,
      per_km_rate: 190,
      discount_slabs: [
        { from_km: 0, to_km: 30, discount_percentage: 5 },
        { from_km: 30, to_km: 80, discount_percentage: 10 },
        { from_km: 80, to_km: null, discount_percentage: 15 },
      ],
    };
    // Base 900 (3km) -> 97km chargeable:
    // 3-30km (27km) @ 180.5 = 4873.5
    // 30-80km (50km) @ 171 = 8550
    // 80-100km (20km) @ 161.5 = 3230
    // Total = 900 + 4873.5 + 8550 + 3230 = 17553.5
    const fareVanFlat = calculateFare(100, "100 km", "van", "one_way", allVehiclesSettings, vanFlatModel);
    record("12.6 Van Flat Roof 100km fare is correct (17553.5)", fareVanFlat.totalFare === 17553.5, `Got: ${fareVanFlat.totalFare}`);

    // 12.7 Van -> KDH High Roof (100 km)
    const vanHighModel: VehicleModel = {
      name: "KDH High Roof",
      base_price: 1200,
      coverage_km: 3,
      per_km_rate: 240,
      discount_slabs: [
        { from_km: 0, to_km: 30, discount_percentage: 5 },
        { from_km: 30, to_km: 80, discount_percentage: 10 },
        { from_km: 80, to_km: null, discount_percentage: 15 },
      ],
    };
    // Base 1200 (3km) -> 97km chargeable:
    // 3-30km (27km) @ 228 = 6156
    // 30-80km (50km) @ 216 = 10800
    // 80-100km (20km) @ 204 = 4080
    // Total = 1200 + 6156 + 10800 + 4080 = 22236
    const fareVanHigh = calculateFare(100, "100 km", "van", "one_way", allVehiclesSettings, vanHighModel);
    record("12.7 Van High Roof 100km fare is correct (22236)", fareVanHigh.totalFare === 22236, `Got: ${fareVanHigh.totalFare}`);

    // 12.8 Lorry -> Dimo Batta (150 km)
    const lorryModel: VehicleModel = {
      name: "Dimo Batta",
      base_price: 1200,
      coverage_km: 3,
      per_km_rate: 220,
      discount_slabs: [
        { from_km: 0, to_km: 40, discount_percentage: 0 },
        { from_km: 40, to_km: 100, discount_percentage: 8 },
        { from_km: 100, to_km: null, discount_percentage: 12 },
      ],
    };
    // Base 1200 (3km) -> 147km chargeable:
    // 3-40km (37km) @ 220 = 8140
    // 40-100km (60km) @ 202.4 = 12144
    // 100-150km (50km) @ 193.6 = 9680
    // Total = 1200 + 8140 + 12144 + 9680 = 31164
    const fareLorry = calculateFare(150, "150 km", "lorry", "one_way", allVehiclesSettings, lorryModel);
    record("12.8 Lorry Dimo Batta 150km fare is correct (31164)", fareLorry.totalFare === 31164, `Got: ${fareLorry.totalFare}`);

    // 12.9 Bus -> Rosa Mini Bus (216 km: Real user booking scenario!)
    const busModel: VehicleModel = {
      name: "Rosa Mini Bus",
      base_price: 3000,
      coverage_km: 10,
      per_km_rate: 200,
      discount_slabs: [
        { from_km: 0, to_km: 50, discount_percentage: 0 },
        { from_km: 50, to_km: 120, discount_percentage: 10 },
        { from_km: 120, to_km: null, discount_percentage: 15 },
      ],
    };
    // Base 3000 (10km) -> 206km chargeable:
    // 10-50km (40km) @ 200 = 8000
    // 50-120km (70km) @ 180 = 12600
    // 120-216km (96km) @ 170 = 16320
    // Total = 3000 + 8000 + 12600 + 16320 = 39920
    // Gross = 3000 + (206 * 200) = 44200
    // Discount = 4280
    const fareBus = calculateFare(216, "216 km", "bus", "one_way", allVehiclesSettings, busModel);
    record("12.9 Bus Rosa Mini Bus 216km fare is correct (39920)", fareBus.totalFare === 39920, `Got: ${fareBus.totalFare}`);
    record("12.10 Bus Rosa Mini Bus gross fare is correct (44200)", fareBus.grossFare === 44200, `Got: ${fareBus.grossFare}`);
    record("12.11 Bus Rosa Mini Bus discount amount is correct (4280)", fareBus.discountAmount === 4280, `Got: ${fareBus.discountAmount}`);

    // 12.12 Delivery Vehicle Pricing test - Motorbike (10 km)
    const deliveryPricingConfig: PricingSettings = {
      ...allVehiclesSettings,
      delivery_motorbike: {
        base_price: 150,
        per_km_rate: 60,
        coverage_km: 1,
        discount_slabs: [
          { from_km: 0, to_km: 5, discount_percentage: 0 },
          { from_km: 5, to_km: 15, discount_percentage: 5 },
          { from_km: 15, to_km: null, discount_percentage: 10 },
        ],
      },
    };
    const delFareMb = calculateDeliveryFare(10, "10 km", "motorbike", deliveryPricingConfig);
    // Base 150 (1km) -> 9km chargeable:
    // 1-5km (4km) @ 60 = 240
    // 5-10km (5km) @ 57 = 285
    // Total = 150 + 240 + 285 = 675
    record("12.12 Delivery Motorbike 10km fare is correct (675)", delFareMb.totalFare === 675, `Got: ${delFareMb.totalFare}`);
    record("12.13 Delivery pricing is strictly one-way (no round-trip)", delFareMb.tripType === "one_way");

    // ------------------------------------------------------------------------
    // TEST 13: ADMIN HANDLING & SERVICE APPROVAL WORKFLOWS (ALL SERVICES)
    // ------------------------------------------------------------------------
    const adminSystemSettings: CabSystemSettings = {
      admin_whatsapp_number: "94770001122",
      hire_admin_number: "94770003344",
      rent_admin_number: "94770005566",
      delivery_admin_number: "94770007788",
      delivery_rider_admin_number: "94770009900",
      hire_driver_groups: [],
      rent_a_car_groups: [],
      delivery_driver_groups: [],
      delivery_rider_groups: [],
      broadcast_delay_seconds: 0,
    };

    // 13.1 - 13.6: Admin Authorization
    record("13.1 Master Admin phone authentication", isAdminUser("94770001122", adminSystemSettings) === true);
    record("13.2 Local Sri Lankan 07X formatting matches admin", isAdminUser("0770001122", adminSystemSettings) === true);
    record("13.3 Hire Admin phone authentication", isAdminUser("94770003344", adminSystemSettings) === true);
    record("13.4 Rent a Car Admin phone authentication", isAdminUser("94770005566", adminSystemSettings) === true);
    record("13.5 Delivery Admin phone authentication", isAdminUser("94770007788", adminSystemSettings) === true);
    record("13.5a Delivery Rider Admin phone authentication", isAdminUser("94770009900", adminSystemSettings) === true);
    record("13.6 Rejects non-admin phone", isAdminUser("94719998877", adminSystemSettings) === false);

    // 13.7 - 13.9: Order Code Extraction (Title Case normalized)
    record("13.7 Extract HIR order code", extractOrderCode("CONFIRM HIR 015") === "Hir 015");
    record("13.7a Extract HIRS order code", extractOrderCode("HIRS 022") === "Hirs 022");
    record("13.8 Extract RNT order code", extractOrderCode("RNT 003") === "Rnt 003");
    record("13.9 Extract DEL order code", extractOrderCode("DEL 008") === "Del 008");
    record("13.9a Extract DELR order code", extractOrderCode("DELR 008") === "Delr 008");
    record("13.9b Extract DELR with multiple spaces", extractOrderCode("DELR  020") === "Delr 020");
    record("13.9c Extract HIRS with multiple spaces", extractOrderCode("HIRS   004") === "Hirs 004");
    record("13.9f Extract lowercase hir order code", extractOrderCode("confirm hir 015") === "Hir 015");
    record("13.9g Extract lowercase hirs order code", extractOrderCode("hirs 022") === "Hirs 022");
    record("13.9h Extract lowercase rnt order code", extractOrderCode("rnt 003") === "Rnt 003");
    record("13.9i Extract lowercase del order code", extractOrderCode("del 008") === "Del 008");
    record("13.9j Extract lowercase delr order code", extractOrderCode("delr 008") === "Delr 008");
    record("13.9d Short Trip customer notification includes driver call notice", getShortTripCustomerConfirmedMessage("HIRS 004", "Loc A", "Loc B", "Motorbike", "3 km", "Rs. 300", "si").includes("Call කරනු ඇත"));
    record("13.9e Short Trip customer notification Tamil includes driver call notice", getShortTripCustomerConfirmedMessage("HIRS 004", "Loc A", "Loc B", "Motorbike", "3 km", "Rs. 300", "ta").includes("Call செய்வார்"));

    // 13.10: Shop Location Extraction
    const extractedShop = extractShopPickupLocation("CONFIRM DEL 008 Perera Bakers, Main Street", "DEL 008");
    record("13.10 Extract shop pickup location from delivery text", extractedShop === "Perera Bakers, Main Street", `Got: ${extractedShop}`);

    const testAdminPhone = "94770001122";
    const dummyApiKey = "test_key";

    // 13.11 - 13.12: Service 1 (Hire Cab) Admin Approval Workflow
    // Clean up any existing test records first
    await supabase.schema("central_cab").from("orders").delete().in("order_code", ["HIR 991", "Hir 991", "RNT 991", "Rnt 991", "DEL 991", "Del 991", "DEL 992", "Del 992", "DELR 991", "Delr 991", "DELR 992", "Delr 992", "HIRS 991", "Hirs 991"]);

    // Insert test Hire order
    await supabase.schema("central_cab").from("orders").insert({
      user_id: userId,
      order_code: "HIR 991",
      service_type: "transport",
      customer_name: "Test Customer",
      customer_phone: "0740237915",
      whatsapp_phone: "94740237915",
      vehicle_type: "Car (Sedan)",
      pickup_address: "Batticaloa Town",
      dropoff_address: "Kallady Beach",
      status: "pending",
      total_fare: 1500,
      total_amount: 1500,
      order_items: [],
    });

    // Step 1: Admin sends order code
    const hireRes1 = await handleAdminMessage(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testAdminPhone,
      "HIR 991",
      "text",
      {},
      adminSystemSettings,
      dummyApiKey
    );
    record(
      "13.11 Hire Cab Order step 1 prompts for Driver Voice Note",
      hireRes1.handled && (hireRes1.replyText?.includes("Driver Voice Note") ?? false),
      hireRes1.replyText
    );

    // Step 2: Admin sends voice note
    const hireRes2 = await handleAdminMessage(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testAdminPhone,
      "Voice Note Audio",
      "ptt",
      { directMediaUrl: "https://example.com/test-voice.ogg" },
      adminSystemSettings,
      dummyApiKey
    );
    record(
      "13.12 Hire Cab Order step 2 voice note saves voice URL for dashboard assign",
      hireRes2.handled && ((hireRes2.replyText?.includes("Voice note saved for Order *Hir 991*") || hireRes2.replyText?.includes("Voice note saved for Order *HIR 991*")) ?? false),
      hireRes2.replyText
    );

    const { data: verifiedHire } = await supabase
      .schema("central_cab")
      .from("orders")
      .select("status, assigned_voice_url")
      .ilike("order_code", "HIR 991")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    record("13.13 Hire Cab in DB has saved voice URL ready for dashboard assign", verifiedHire?.assigned_voice_url === "https://example.com/test-voice.ogg", `verifiedHire: ${JSON.stringify(verifiedHire)}`);

    // 13.14: Service 2 (Rent a Car) Admin Approval Workflow
    await supabase.schema("central_cab").from("orders").insert({
      user_id: userId,
      order_code: "RNT 991",
      service_type: "rent_a_car",
      customer_name: "Test Renter",
      customer_phone: "0740237915",
      whatsapp_phone: "94740237915",
      vehicle_type: "Toyota Axio",
      pickup_address: "Jaffna Town",
      dropoff_address: "Jaffna Town",
      status: "pending",
      total_fare: 45000,
      total_amount: 45000,
      order_items: [],
    });

    const rentRes = await handleAdminMessage(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testAdminPhone,
      "CONFIRM RNT 991",
      "text",
      {},
      adminSystemSettings,
      dummyApiKey
    );
    record(
      "13.14 Rent a Car immediate approval confirms order",
      rentRes.handled && ((rentRes.replyText?.includes("Rent a Car Order *Rnt 991* confirmed") || rentRes.replyText?.includes("Rent a Car Order *RNT 991* confirmed")) ?? false),
      rentRes.replyText
    );

    const { data: verifiedRent } = await supabase
      .schema("central_cab")
      .from("orders")
      .select("status")
      .eq("order_code", "RNT 991")
      .maybeSingle();
    record("13.15 Rent a Car status in DB is confirmed", verifiedRent?.status === "confirmed");

    // 13.16 - 13.20: Service 3 (Delivery) Two-Step Approval Workflow (DEL -> DELR -> Voice Note)
    await supabase.schema("central_cab").from("orders").insert({
      user_id: userId,
      order_code: "DEL 991",
      service_type: "delivery",
      customer_name: "Test Delivery Buyer",
      customer_phone: "0740237915",
      whatsapp_phone: "94740237915",
      vehicle_type: "Motorbike",
      pickup_address: "Pending Shop Pickup Assignment",
      dropoff_address: "No 12, Main Street, Batticaloa",
      delivery_items: "Chocolate Cake, Pastries",
      status: "pending",
      total_fare: 450,
      total_amount: 450,
      order_items: [],
    });

    const delRes1 = await handleAdminMessage(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testAdminPhone,
      "DEL 991",
      "text",
      {},
      adminSystemSettings,
      dummyApiKey
    );
    record(
      "13.16 Delivery Order step 1 prompts for Shop Pickup Location",
      delRes1.handled && (delRes1.replyText?.includes("Please send the Shop Pickup Location") ?? false),
      delRes1.replyText
    );

    const delRes2 = await handleAdminMessage(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testAdminPhone,
      "Cargills Food City, Batticaloa",
      "text",
      {},
      adminSystemSettings,
      dummyApiKey
    );
    record(
      "13.17 Delivery Order step 2 assigning shop location transitions to DELR and prompts Voice Note",
      delRes2.handled && (delRes2.replyText?.toLowerCase().includes("delr 991") ?? false) && (delRes2.replyText?.includes("Voice Note") ?? false),
      delRes2.replyText
    );

    const { data: verifiedDel1 } = await supabase
      .schema("central_cab")
      .from("orders")
      .select("status, order_code, pickup_address")
      .ilike("order_code", "DELR 991")
      .maybeSingle();
    record("13.18 Delivery Order in DB transitioned to DELR 991 with shop pickup", verifiedDel1?.order_code?.toUpperCase() === "DELR 991" && verifiedDel1?.pickup_address?.includes("Cargills Food City"));

    // Step 2b: Admin sends "DELR 991" code text -> prompts for Driver Voice Note
    const delRes2b = await handleAdminMessage(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testAdminPhone,
      "DELR 991",
      "text",
      {},
      adminSystemSettings,
      dummyApiKey
    );
    record(
      "13.18b Admin typing DELR 991 prompts for Driver Voice Note",
      delRes2b.handled && (delRes2b.replyText?.toLowerCase().includes("delr 991") ?? false) && (delRes2b.replyText?.includes("Voice Note") ?? false),
      delRes2b.replyText
    );

    // Step 3: Admin sends voice note to confirm DELR 991
    const delRes3 = await handleAdminMessage(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testAdminPhone,
      "Voice Note Audio",
      "ptt",
      { directMediaUrl: "https://example.com/test-del-voice.ogg" },
      adminSystemSettings,
      dummyApiKey
    );
    record(
      "13.19 Delivery Order step 3 voice note confirms DELR 991",
      delRes3.handled && (delRes3.replyText?.toLowerCase().includes("voice update for order *delr 991*") ?? false),
      delRes3.replyText
    );

    const { data: verifiedDelConfirmed } = await supabase
      .schema("central_cab")
      .from("orders")
      .select("status, assigned_voice_url")
      .ilike("order_code", "DELR 991")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    record("13.20 Delivery Order DELR 991 status in DB is confirmed with voice URL", verifiedDelConfirmed?.status === "confirmed" && verifiedDelConfirmed?.assigned_voice_url === "https://example.com/test-del-voice.ogg");

    // 13.21: Service 3 (Delivery) One-Step Approval with inline shop location -> transitions to DELR
    await supabase.schema("central_cab").from("orders").insert({
      user_id: userId,
      order_code: "DEL 992",
      service_type: "delivery",
      customer_name: "Test Fast Buyer",
      customer_phone: "0740237915",
      whatsapp_phone: "94740237915",
      vehicle_type: "Motorbike",
      pickup_address: "Pending Shop Pickup Assignment",
      dropoff_address: "No 5, Lake Road, Batticaloa",
      delivery_items: "Fried Rice x2",
      status: "pending",
      total_fare: 500,
      total_amount: 500,
      order_items: [],
    });

    const delFastRes = await handleAdminMessage(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testAdminPhone,
      "CONFIRM DEL 992 Royal Restaurant, Lake Road",
      "text",
      {},
      adminSystemSettings,
      dummyApiKey
    );
    record(
      "13.21 Delivery Order single-step shop assignment transitions to DELR 992 and prompts Voice Note",
      delFastRes.handled && (delFastRes.replyText?.toUpperCase().includes("DELR 992") ?? false) && (delFastRes.replyText?.includes("Voice Note") ?? false),
      delFastRes.replyText
    );

    const { data: verifiedDel2 } = await supabase
      .schema("central_cab")
      .from("orders")
      .select("status, order_code, pickup_address")
      .ilike("order_code", "DELR 992")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    record("13.22 Delivery Order DELR 992 in DB has shop pickup assigned", verifiedDel2?.order_code?.toUpperCase() === "DELR 992" && verifiedDel2?.pickup_address?.includes("Royal Restaurant"), `verifiedDel2: ${JSON.stringify(verifiedDel2)}`);

    // 13.23: Short Trip (Ride Now) HIRS 991 Confirmation with Voice Note
    await supabase.schema("central_cab").from("orders").insert({
      user_id: userId,
      order_code: "HIRS 991",
      service_type: "transport",
      customer_name: "Test Rider Customer",
      customer_phone: "0740237915",
      whatsapp_phone: "94740237915",
      vehicle_type: "Motorbike 🏍️",
      pickup_address: "Batticaloa Clock Tower",
      dropoff_address: "Kallady Bridge",
      status: "pending",
      booking_type: "now",
      total_fare: 350,
      total_amount: 350,
      order_items: [],
    });

    const hirsVoiceRes = await handleAdminMessage(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testAdminPhone,
      "HIRS 991 Voice Note Audio",
      "ptt",
      { directMediaUrl: "https://example.com/test-hirs-voice.ogg" },
      adminSystemSettings,
      dummyApiKey
    );
    record(
      "13.23 Short Trip (Ride Now) HIRS 991 voice note confirms order",
      hirsVoiceRes.handled && (hirsVoiceRes.replyText?.toUpperCase().includes("VOICE UPDATE FOR ORDER *HIRS 991*") ?? false),
      hirsVoiceRes.replyText
    );

    const { data: verifiedHirs } = await supabase
      .schema("central_cab")
      .from("orders")
      .select("status, assigned_voice_url")
      .ilike("order_code", "HIRS 991")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    record("13.24 Short Trip HIRS 991 status in DB is confirmed with voice URL", verifiedHirs?.status === "confirmed" && verifiedHirs?.assigned_voice_url === "https://example.com/test-hirs-voice.ogg");

    // ------------------------------------------------------------------------
    // TEST 14: PRODUCTION HARDENING & SYSTEM RESILIENCE
    // ------------------------------------------------------------------------
    // 14.1 Order Code Prefix Isolation: 'transport' yields 'Hir ...' and is isolated from 'Hirs'
    const generatedHireCode = await generateOrderCode(supabase, userId, "transport");
    record("14.1 generateOrderCode isolates Hir from Hirs prefix", (generatedHireCode.startsWith("Hir ") || generatedHireCode.startsWith("HIR ")) && !generatedHireCode.toUpperCase().startsWith("HIRS"), `Got: ${generatedHireCode}`);

    // 14.2 Stale Session Auto-Expiry: session inactive > 3 hours resets to WELCOME
    const staleFourHoursAgo = new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString();
    const staleSession: BotSessionState = {
      phone_number: testPhone,
      user_id: userId,
      flow_type: "CAB_FLOW",
      current_step: "CAB_PICKUP",
      session_data: { language: "si", booking_type: "now" },
      last_interaction: staleFourHoursAgo,
      updated_at: staleFourHoursAgo,
    };
    const staleStepRes = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testPhone,
      "Good morning",
      "text",
      {},
      staleSession,
      defaultPricing,
      defaultSystemSettings
    );
    record(
      "14.2 Stale session inactive > 3 hours automatically resets to WELCOME / LANGUAGE_CHOICE",
      staleStepRes.nextFlow === "IDLE" && (staleStepRes.nextStep === "LANGUAGE_CHOICE" || staleStepRes.nextStep === "WELCOME"),
      `nextFlow: ${staleStepRes.nextFlow}, nextStep: ${staleStepRes.nextStep}`
    );

    // 14.3 Category Choice Option 2 (Long Distance Trip) transitions to CAB_DESTINATION_CHOICE with poll
    const categoryScheduleSession: BotSessionState = {
      phone_number: testPhone,
      user_id: userId,
      flow_type: "IDLE",
      current_step: "CATEGORY_CHOICE",
      session_data: { language: "si" },
    };
    const categoryScheduleRes = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testPhone,
      "2. 🚗 දුර ගමනක් යන්න (Car / Van / Lorry / Bus)",
      "poll_response",
      {},
      categoryScheduleSession,
      defaultPricing,
      defaultSystemSettings
    );
    record(
      "14.3 Category Option 2 (Long Distance Trip) transitions to CAB_DESTINATION_CHOICE with Destination Poll",
      categoryScheduleRes.nextFlow === "CAB_FLOW" && categoryScheduleRes.nextStep === "CAB_DESTINATION_CHOICE" && Boolean(categoryScheduleRes.poll),
      `nextFlow: ${categoryScheduleRes.nextFlow}, nextStep: ${categoryScheduleRes.nextStep}`
    );

    // 14.3a CAB_DESTINATION_CHOICE Option 1 (Single Destination) advances to CAB_SCHEDULE_DATE
    const destChoiceSession: BotSessionState = {
      phone_number: testPhone,
      user_id: userId,
      flow_type: "CAB_FLOW",
      current_step: "CAB_DESTINATION_CHOICE",
      session_data: { language: "si", booking_type: "schedule" },
    };
    const destSingleRes = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testPhone,
      "1. 📍 එක් ස්ථානයකට පමණක් (Single Destination)",
      "poll_response",
      {},
      destChoiceSession,
      defaultPricing,
      defaultSystemSettings
    );
    record(
      "14.3a Destination Option 1 (Single Destination) advances to CAB_SCHEDULE_DATE",
      destSingleRes.nextFlow === "CAB_FLOW" && destSingleRes.nextStep === "CAB_SCHEDULE_DATE",
      `nextFlow: ${destSingleRes.nextFlow}, nextStep: ${destSingleRes.nextStep}`
    );

    // 14.3b CAB_DESTINATION_CHOICE Option 2 (Multiple Destinations) provides Hotline 0775996191 and Main Menu poll
    const destMultiRes = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testPhone,
      "2. 🗺️ ස්ථාන කිහිපයකට (Multiple Destinations)",
      "poll_response",
      {},
      destChoiceSession,
      defaultPricing,
      defaultSystemSettings
    );
    record(
      "14.3b Destination Option 2 (Multiple Destinations) provides Hotline 0775996191 & Main Menu poll",
      destMultiRes.replyText?.includes("0775996191") && Boolean(destMultiRes.poll),
      `replyText: ${destMultiRes.replyText}`
    );

    // 14.3c CAB_MULTI_DEST_INFO tapping Main Menu poll returns to CATEGORY_CHOICE
    const multiInfoSession: BotSessionState = {
      phone_number: testPhone,
      user_id: userId,
      flow_type: "CAB_FLOW",
      current_step: "CAB_MULTI_DEST_INFO",
      session_data: { language: "si", destination_type: "multiple" },
    };
    const returnMenuRes = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testPhone,
      "🏠 Main Menu (මුල් මෙනුව)",
      "poll_response",
      {},
      multiInfoSession,
      defaultPricing,
      defaultSystemSettings
    );
    record(
      "14.3c CAB_MULTI_DEST_INFO tapping Main Menu poll returns to CATEGORY_CHOICE",
      returnMenuRes.nextFlow === "IDLE" && returnMenuRes.nextStep === "CATEGORY_CHOICE" && Boolean(returnMenuRes.poll),
      `nextFlow: ${returnMenuRes.nextFlow}, nextStep: ${returnMenuRes.nextStep}`
    );

    // 14.4 Category Choice Option 1 (Short Distance Trip) transitions to CAB_NAME
    const categoryRideNowRes = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testPhone,
      "1. ⚡ ළඟ ගමනක් යන්න (Motorbike / Three-wheel)",
      "poll_response",
      {},
      categoryScheduleSession,
      defaultPricing,
      defaultSystemSettings
    );
    record(
      "14.4 Category Option 1 (Short Distance Trip) transitions to CAB_PICKUP (Price-First Flow)",
      categoryRideNowRes.nextFlow === "CAB_FLOW" && categoryRideNowRes.nextStep === "CAB_PICKUP",
      `nextFlow: ${categoryRideNowRes.nextFlow}, nextStep: ${categoryRideNowRes.nextStep}`
    );

    // 14.5 Dotted Date "2026.11.26" does NOT trigger time skip to CAB_NAME
    const dateInputSession: BotSessionState = {
      phone_number: testPhone,
      user_id: userId,
      flow_type: "CAB_FLOW",
      current_step: "CAB_SCHEDULE_DATE",
      session_data: { language: "si", booking_type: "schedule" },
    };
    const dottedDateRes = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      testPhone,
      "2026.11.26",
      "text",
      {},
      dateInputSession,
      defaultPricing,
      defaultSystemSettings
    );
    record(
      "14.5 Dotted Date '2026.11.26' prompts for CAB_SCHEDULE_TIME without auto-skipping to CAB_NAME",
      dottedDateRes.nextFlow === "CAB_FLOW" && dottedDateRes.nextStep === "CAB_SCHEDULE_TIME" && dottedDateRes.sessionData?.schedule_date === "2026/11/26",
      `nextStep: ${dottedDateRes.nextStep}, schedule_date: ${dottedDateRes.sessionData?.schedule_date}`
    );

    // ------------------------------------------------------------------------
    // TEST 15: NEW 11-STEP PRICE-FIRST CAB FLOW & RIDER-ONLY (BIKE/3-WHEEL) POLL
    // ------------------------------------------------------------------------
    // 15.1 Rider Poll ONLY allows Motorbike & Three-wheeler (no Car/Van/Lorry)
    const riderPoll = getDriverVehicleTypePoll("si");
    const hasOnlyBikeAndThreeWheel =
      riderPoll.options.length === 2 &&
      riderPoll.options.some((o) => o.includes("Motorbike")) &&
      riderPoll.options.some((o) => o.includes("Three-wheeler")) &&
      !riderPoll.options.some((o) => o.includes("Car") || o.includes("Van") || o.includes("Lorry"));
    record("15.1 Rider Poll has ONLY Motorbike & Three-wheeler", hasOnlyBikeAndThreeWheel, JSON.stringify(riderPoll.options));

    // 15.2 Rider flow rejects Car Driver selection
    const riderCarRejectRes = await processCustomerChatStep(
      supabase, supabaseUrl, supabaseServiceKey, userId, testPhone,
      "Car Driver", "text", {},
      { phone_number: testPhone, user_id: userId, flow_type: "DRIVER_HIRE_FLOW", current_step: "DRIVER_VEHICLE_TYPE", session_data: { language: "si" } },
      defaultPricing, defaultSystemSettings
    );
    record("15.2 Rider flow rejects Car Driver", riderCarRejectRes.nextStep === "DRIVER_VEHICLE_TYPE", riderCarRejectRes.replyText);

    // 15.3 New 11-Step Flow: Short Trip shows ONLY Bike/3-Wheel; Long Trip shows ONLY Car/Van/Lorry/Bus + Main Menu brackets
    const mainPollSi = getCategoryPoll("si");
    const hasMenuBrackets =
      mainPollSi.options[0].includes("(Bike / Three-Wheel)") &&
      mainPollSi.options[1].includes("(Car / Van / Lorry / Bus)");
    record("15.3a Main Menu shows (Bike / Three-Wheel) & (Car / Van / Lorry / Bus) in brackets", hasMenuBrackets, JSON.stringify(mainPollSi.options));

    const p1 = await processCustomerChatStep(
      supabase, supabaseUrl, supabaseServiceKey, userId, testPhone,
      "https://maps.google.com/?q=6.9271,79.8612", "text", {},
      { phone_number: testPhone, user_id: userId, flow_type: "CAB_FLOW", current_step: "CAB_PICKUP", session_data: { language: "si", service_type: "transport", booking_type: "now" } },
      defaultPricing, defaultSystemSettings
    );
    const p2 = await processCustomerChatStep(
      supabase, supabaseUrl, supabaseServiceKey, userId, testPhone,
      "https://maps.google.com/?q=7.2906,80.6337", "text", {},
      { phone_number: testPhone, user_id: userId, flow_type: "CAB_FLOW", current_step: p1.nextStep, session_data: p1.sessionData },
      defaultPricing, defaultSystemSettings
    );
    const p3 = await processCustomerChatStep(
      supabase, supabaseUrl, supabaseServiceKey, userId, testPhone,
      "1. One Way", "text", {},
      { phone_number: testPhone, user_id: userId, flow_type: "CAB_FLOW", current_step: p2.nextStep, session_data: p2.sessionData },
      defaultPricing, defaultSystemSettings
    );
    const shortTripOnlyBikeAndThreeWheel =
      p3.nextStep === "CAB_VEHICLE" &&
      p3.replyText.includes("Motorbike") &&
      p3.replyText.toLowerCase().includes("three-wheel") &&
      !p3.replyText.includes("Car") &&
      !p3.replyText.includes("Van") &&
      p3.replyText.includes("Extra per KM");
    record("15.3b Short Trip Price Display shows ONLY Motorbike & Three-Wheel + Extra per KM", shortTripOnlyBikeAndThreeWheel, p3.replyText.slice(0, 180));

    const p3Long = await processCustomerChatStep(
      supabase, supabaseUrl, supabaseServiceKey, userId, testPhone,
      "1. One Way", "text", {},
      { phone_number: testPhone, user_id: userId, flow_type: "CAB_FLOW", current_step: "CAB_TRIP_TYPE", session_data: { language: "si", service_type: "transport", booking_type: "schedule", pickup_text: "Colombo", dropoff_text: "Kandy" } },
      defaultPricing, defaultSystemSettings
    );
    const longTripOnlyCarVanEtc =
      p3Long.nextStep === "CAB_VEHICLE" &&
      p3Long.replyText.includes("Car") &&
      p3Long.replyText.includes("Van") &&
      !p3Long.replyText.includes("Motorbike") &&
      !p3Long.replyText.includes("Three-wheel") &&
      p3Long.replyText.includes("Extra per KM");
    record("15.3c Long Trip Price Display shows ONLY Car/Van/Lorry/Bus + Extra per KM", longTripOnlyCarVanEtc, p3Long.replyText.slice(0, 180));

    const noSurchargesOrDeliveryInLongTrip =
      !p3Long.replyText.includes("_surcharges") &&
      !p3Long.replyText.includes("Delivery") &&
      !p3Long.poll?.options.some((o: string) => o.includes("_surcharges") || o.includes("Delivery"));
    record("15.3d Long Trip excludes _surcharges and Delivery vehicles from prices and poll", noSurchargesOrDeliveryInLongTrip, JSON.stringify(p3Long.poll?.options));

    // 15.4 Selecting Vehicle -> CAB_PRICE_INTEREST ("No, just checking" exits cleanly without DB save)
    const p4 = await processCustomerChatStep(
      supabase, supabaseUrl, supabaseServiceKey, userId, testPhone,
      "1. Motorbike", "text", {},
      { phone_number: testPhone, user_id: userId, flow_type: "CAB_FLOW", current_step: p3.nextStep, session_data: p3.sessionData },
      defaultPricing, defaultSystemSettings
    );
    const p4No = await processCustomerChatStep(
      supabase, supabaseUrl, supabaseServiceKey, userId, testPhone,
      "2. නැහැ, දැනට මිල බැලුවා විතරයි.", "text", {},
      { phone_number: testPhone, user_id: userId, flow_type: "CAB_FLOW", current_step: p4.nextStep, session_data: p4.sessionData },
      defaultPricing, defaultSystemSettings
    );
    record("15.4 Price Interest 'No' exits cleanly to IDLE without creating booking", p4.nextStep === "CAB_PRICE_INTEREST" && p4No.nextFlow === "IDLE", `p4=${p4.nextStep}, p4No=${p4No.nextFlow}`);

    // 15.5 Price Interest 'Yes' -> Name -> Phone -> Date -> Time -> CAB_CONFIRM (Final Summary with Extra KM & Disclaimer)
    const p5Yes = await processCustomerChatStep(
      supabase, supabaseUrl, supabaseServiceKey, userId, testPhone,
      "1. ✅ ඔව්, වෙන්කරවා ගනිමු.", "text", {},
      { phone_number: testPhone, user_id: userId, flow_type: "CAB_FLOW", current_step: p4.nextStep, session_data: p4.sessionData },
      defaultPricing, defaultSystemSettings
    );
    const p6Name = await processCustomerChatStep(
      supabase, supabaseUrl, supabaseServiceKey, userId, testPhone,
      "Test Rider", "text", {},
      { phone_number: testPhone, user_id: userId, flow_type: "CAB_FLOW", current_step: p5Yes.nextStep, session_data: p5Yes.sessionData },
      defaultPricing, defaultSystemSettings
    );
    const p7Phone = await processCustomerChatStep(
      supabase, supabaseUrl, supabaseServiceKey, userId, testPhone,
      "0740237915", "text", {},
      { phone_number: testPhone, user_id: userId, flow_type: "CAB_FLOW", current_step: p6Name.nextStep, session_data: p6Name.sessionData },
      defaultPricing, defaultSystemSettings
    );
    const p8Date = await processCustomerChatStep(
      supabase, supabaseUrl, supabaseServiceKey, userId, testPhone,
      "2026/12/20", "text", {},
      { phone_number: testPhone, user_id: userId, flow_type: "CAB_FLOW", current_step: p7Phone.nextStep, session_data: p7Phone.sessionData },
      defaultPricing, defaultSystemSettings
    );
    const p9Time = await processCustomerChatStep(
      supabase, supabaseUrl, supabaseServiceKey, userId, testPhone,
      "10:00 AM", "text", {},
      { phone_number: testPhone, user_id: userId, flow_type: "CAB_FLOW", current_step: p8Date.nextStep, session_data: p8Date.sessionData },
      defaultPricing, defaultSystemSettings
    );
    const finalSummaryValid =
      p9Time.nextStep === "CAB_CONFIRM" &&
      p9Time.replyText.includes("Extra KM") &&
      p9Time.replyText.includes("Test Rider");
    record("15.5 Price Interest 'Yes' -> Name -> Phone -> Date -> Time -> CAB_CONFIRM summary", finalSummaryValid, `nextStep=${p9Time.nextStep}`);

    // 15.6 Guard against late Trip Type poll vote at CAB_VEHICLE
    const lateTripTypeRes = await processCustomerChatStep(
      supabase, supabaseUrl, supabaseServiceKey, userId, testPhone,
      "2. යාමට සහ ඒමට (Up & Down) 🔄", "text", {},
      { phone_number: testPhone, user_id: userId, flow_type: "CAB_FLOW", current_step: "CAB_VEHICLE", session_data: { language: "si", booking_type: "schedule", distance_km: 37.9, distance_text: "37.9 km", trip_type: "round_trip" } },
      defaultPricing, defaultSystemSettings
    );
    record("15.6 Late Trip Type poll vote at CAB_VEHICLE does not falsely select Car", lateTripTypeRes.nextStep === "CAB_VEHICLE", `nextStep=${lateTripTypeRes.nextStep}`);

    // 15.7 Vehicle Category switch ("3. Van 🚐") at CAB_MODEL switches to Van instead of Car model #3
    const vanSwitchAtModelRes = await processCustomerChatStep(
      supabase, supabaseUrl, supabaseServiceKey, userId, testPhone,
      "3. Van 🚐", "text", {},
      { phone_number: testPhone, user_id: userId, flow_type: "CAB_FLOW", current_step: "CAB_MODEL", session_data: { language: "si", booking_type: "schedule", vehicle_key: "car", distance_km: 37.9, distance_text: "37.9 km", trip_type: "round_trip" } },
      defaultPricing, defaultSystemSettings
    );
    record("15.7 Selecting '3. Van 🚐' at CAB_MODEL switches to Van instead of Car Sedan", vanSwitchAtModelRes.sessionData?.vehicle_key === "van", `vehicle_key=${vanSwitchAtModelRes.sessionData?.vehicle_key}`);

    // 15.8 Round Trip Extra KM divides by (distance * 2), not one-way distance
    const rtSummary = getBookingSummaryCard({
      booking_type: "schedule",
      scheduled_time: "2026/12/25",
      pickup_text: "Colombo",
      dropoff_text: "Jaffna",
      vehicle_key: "van",
      trip_type: "round_trip",
      distance_km: 250,
      distance_text: "250 km",
      total_fare: 75000,
      per_km_rate: 150,
      customer_name: "Test",
      customer_phone: "0740237915",
    }, "en", false);
    record("15.8 Round Trip Extra KM divides total fare by (250 * 2 = 500 km) -> LKR 150.00", rtSummary.includes("1 KM = LKR 150.00") && !rtSummary.includes("300.00"), rtSummary);

    // Clean up test orders
    await supabase.schema("central_cab").from("orders").delete().in("order_code", ["HIR 991", "Hir 991", "HIRS 991", "Hirs 991", "RNT 991", "Rnt 991", "DEL 991", "Del 991", "DELR 991", "Delr 991", "DEL 992", "Del 992", "DELR 992", "Delr 992"]);

  } catch (err: any) {
    record("Fatal Test Exception", false, err.message + "\n" + err.stack);
  }

  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.filter((r) => !r.passed).length;

  return {
    total: results.length,
    passed: passedCount,
    failed: failedCount,
    results,
  };
}
