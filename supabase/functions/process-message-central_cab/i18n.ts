// ============================================================================
// Ceylon Central Cabs & Delivery - Multi-Lingual Engine (i18n)
// Native Dual Language Support: Sinhala and English
// ============================================================================

export type SupportedLanguage = "si" | "en" | "ta";

export interface PollDefinition {
  name: string;
  options: string[];
  multipleAnswers?: boolean;
}

/**
 * Normalize and detect selected language from user input or poll vote
 * 1 -> Sinhala (si)
 * 2 -> English (en)
 */
export function detectLanguageSelection(input: string): SupportedLanguage | null {
  const text = (input || "").trim().toLowerCase();

  // Sinhala indicators (Option 1)
  if (
    text === "1" ||
    text.startsWith("1.") ||
    text.startsWith("1 ") ||
    text.includes("sinhala") ||
    text.includes("සිංහල") ||
    text.includes("singlish") ||
    text.includes("sinhala 🇱🇰")
  ) {
    return "si";
  }

  // English indicators (Option 2)
  if (
    text === "2" ||
    text.startsWith("2.") ||
    text.startsWith("2 ") ||
    text.includes("english") ||
    text.includes("eng") ||
    text.includes("en") ||
    text.includes("english 🇬🇧")
  ) {
    return "en";
  }

  return null;
}

/**
 * Normalize and detect selected service category from user input or poll vote
 */
export type ServiceCategory =
  | "ride_now"
  | "ride_schedule"
  | "rent_a_car"
  | "driver_hire"
  | "delivery"
  | "ask_a_question";

export function isResetChoice(input: string): boolean {
  const text = (input || "").trim().toLowerCase();
  if (
    text === "reset" ||
    text === "menu" ||
    text === "main menu" ||
    text === "restart" ||
    text === "start over" ||
    text === "home" ||
    text === "go to home page" ||
    text === "goto home page" ||
    text === "go to home" ||
    text === "goto home" ||
    text === "home page" ||
    text === "back" ||
    text.includes("reset") ||
    text.includes("main menu") ||
    text.includes("go to home") ||
    text.includes("goto home") ||
    text.includes("ප්‍රධාන මෙනුව") ||
    text.includes("මුල් මෙනුව")
  ) {
    return true;
  }
  return false;
}


export function detectServiceCategory(input: string): ServiceCategory | null {
  const text = (input || "").trim().toLowerCase();
  if (!text) return null;

  // Never match cancellation commands as service categories!
  if (
    text === "cancel" ||
    text.startsWith("cancel") ||
    text.includes("cancel booking") ||
    text.includes("cancel order") ||
    text.includes("අවලංගු") ||
    text.includes("keep order") ||
    text.includes("keep booking") ||
    text.includes("cancel - cancel") ||
    text.includes("cancel - අවලංගු")
  ) {
    return null;
  }

  // 1. Short Trip / Ride Now (Immediate)
  const isDirectRideNowOption =
    text.includes("ළඟ") ||
    text.includes("ලග") ||
    text.includes("short distance") ||
    text.includes("short trip") ||
    text.includes("ride now") ||
    text.includes("now ride") ||
    text.includes("local ride") ||
    text.includes("குறுகிய") ||
    text.includes("දැන්ම") ||
    text.includes("danma") ||
    text.includes("damma") ||
    text.includes("laga");

  const isExcludedFromRideNow =
    text.includes("one-way") ||
    text.includes("one way") ||
    text.includes("round") ||
    text.includes("direct link") ||
    text.includes("දන්නවා") ||
    text.includes("sinhala") ||
    text.includes("සිංහල") ||
    text.includes("yes") ||
    text.includes("confirm");

  if (!isExcludedFromRideNow) {
    if (
      isDirectRideNowOption ||
      text === "1" ||
      text.startsWith("1.") ||
      text.startsWith("1 ") ||
      text.startsWith("1-")
    ) {
      return "ride_now";
    }
  }

  // 2. Long Trip / Schedule Ride (Advance reservation)
  const isDirectRideScheduleOption =
    text.includes("දුර") ||
    text.includes("long distance") ||
    text.includes("long trip") ||
    text.includes("schedule ride") ||
    text.includes("schedule") ||
    text.includes("outstation") ||
    text.includes("நீண்ட") ||
    text.includes("reserve") ||
    text.includes("පසුවට") ||
    text.includes("passe") ||
    text.includes("pasuwata") ||
    text.includes("dura") ||
    text.includes("later");

  const isExcludedFromRideSchedule =
    text.includes("cancel") ||
    text.includes("අවලංගු") ||
    text.includes("round trip") ||
    text.includes("up & down") ||
    text.includes("දෙපැත්ත") ||
    text.includes("guide") ||
    text.includes("දන්නේ නෑ") ||
    text.includes("english") ||
    text.includes("no") ||
    text.includes("නැත");

  if (!isExcludedFromRideSchedule) {
    if (
      isDirectRideScheduleOption ||
      text === "2" ||
      text.startsWith("2.") ||
      text.startsWith("2 ") ||
      text.startsWith("2-")
    ) {
      return "ride_schedule";
    }
  }

  // 3. Rent a Car / Vehicle
  if (
    text === "3" ||
    text.startsWith("3.") ||
    text.startsWith("3 ") ||
    text.startsWith("3-") ||
    text.includes("rent a car") ||
    text.includes("rent a vehicle") ||
    text.includes("rent") ||
    text.includes("කුලියට") ||
    text.includes("වාහන කුලියට") ||
    text.includes("வாடகை")
  ) {
    return "rent_a_car";
  }

  // 4. Hire a Driver / Rider
  if (
    text === "4" ||
    text.startsWith("4.") ||
    text.startsWith("4 ") ||
    text.startsWith("4-") ||
    text.includes("රයිඩර්") ||
    text.includes("ඩ්‍රයිවර්") ||
    text.includes("හයර්") ||
    text.includes("rider") ||
    text.includes("driver") ||
    text.includes("hire a driver") ||
    text.includes("hire a rider") ||
    text.includes("சாரதி") ||
    text.includes("ரைடர்")
  ) {
    return "driver_hire";
  }

  // 5. Ask a question / More details & App
  if (
    text === "5" ||
    text.startsWith("5.") ||
    text.startsWith("5 ") ||
    text.includes("වැඩිවිස්තර") ||
    text.includes("වැඩි විස්තර") ||
    text.includes("ලබාගැනීමට") ||
    text.includes("app එක") ||
    text.includes("get app") ||
    text.includes("more details") ||
    text.includes("ask a question")
  ) {
    return "ask_a_question";
  }

  // Fallback keyword matching for transport without explicit timing
  if (text.includes("cab") || text.includes("taxi") || text.includes("ප්‍රවාහන")) {
    return "ride_now";
  }

  return null;
}

/**
 * Affirmative checks across Sinhala, English
 */
export function isAffirmativeInput(text: string): boolean {
  const l = (text || "").toLowerCase().trim();
  if (!l) return false;

  // Reject selections from other polls that happen to be option 1
  if (
    l.includes("one-way") ||
    l.includes("one way") ||
    l.includes("round trip") ||
    l.includes("up & down") ||
    l.includes("එක් පැත්ත") ||
    l.includes("දෙපැත්ත") ||
    l.includes("යාමට පමණක්") ||
    l.includes("යාමට සහ ඒමට") ||
    l.includes("car") ||
    l.includes("van") ||
    l.includes("bike") ||
    l.includes("kdh") ||
    l.includes("prius") ||
    l.includes("help") ||
    l.includes("faq") ||
    l.includes("support") ||
    l.includes("සහාය") ||
    l.includes("short trip") ||
    l.includes("ride now") ||
    l.includes("schedule ride") ||
    l.includes("direct link") ||
    l.includes("දන්නවා") ||
    l.includes("sinhala") ||
    l.includes("සිංහල")
  ) {
    return false;
  }

  if (
    l === "yes" ||
    l === "y" ||
    l === "1" ||
    l === "1." ||
    l === "ow" ||
    l === "ඔව්" ||
    l === "ok" ||
    l === "done" ||
    l === "confirm" ||
    l.startsWith("yes") ||
    l.startsWith("confirm") ||
    l.startsWith("තහවුරු") ||
    l.includes("confirm booking") ||
    l.includes("yes, confirm") ||
    l.includes("yes confirm") ||
    l.includes("yes - confirm") ||
    l.includes("yes - booking") ||
    l.includes("yes, cancel order") ||
    l.includes("yes cancel") ||
    l.includes("yes, cancel") ||
    l.includes("booking එක confirm කරන්න") ||
    ((l.startsWith("1.") || l.startsWith("1 ") || l.startsWith("1)") || l.startsWith("1-")) &&
      (l.includes("yes") || l.includes("confirm") || l.includes("තහවුරු") || l.includes("ඔව්") || l.includes("ow") || l.includes("ok")))
  ) {
    return true;
  }
  return false;
}

/**
 * Negative checks across Sinhala, English
 */
export function isNegativeInput(text: string): boolean {
  const l = (text || "").toLowerCase().trim();
  if (!l) return false;

  // Reject non-negative selections from other polls that happen to be option 2
  if (
    l.includes("round trip") ||
    l.includes("up & down") ||
    l.includes("දෙපැත්ත") ||
    l.includes("යාමට සහ ඒමට") ||
    l.includes("english") ||
    l.includes("van") ||
    l.includes("sedan") ||
    l.includes("schedule ride") ||
    l.includes("long trip") ||
    l.includes("guide") ||
    l.includes("දන්නේ නෑ")
  ) {
    return false;
  }

  if (
    l === "no" ||
    l === "n" ||
    l === "2" ||
    l === "2." ||
    l === "epa" ||
    l === "ne" ||
    l === "නැත" ||
    l === "cancel" ||
    l.startsWith("no") ||
    l.startsWith("cancel") ||
    l.includes("cancel booking") ||
    l.includes("cancel order") ||
    l.includes("no, cancel") ||
    l.includes("no cancel") ||
    l.includes("keep order") ||
    l.includes("keep booking") ||
    l.includes("අත්හැර") ||
    l.includes("අවලංගු") ||
    l.includes("එපා") ||
    ((l.startsWith("2.") || l.startsWith("2 ") || l.startsWith("2)") || l.startsWith("2-")) &&
      (l.includes("cancel") || l.includes("no") || l.includes("අවලංගු") || l.includes("keep") || l.includes("නැත") || l.includes("එපා")))
  ) {
    return true;
  }
  return false;
}

/**
 * Direct cancel command checks across Sinhala, English
 */
export function isCancelCommand(text: string): boolean {
  const l = (text || "").toLowerCase().trim();
  if (!l) return false;
  return (
    l === "cancel" ||
    l === "cancel order" ||
    l === "cancel booking" ||
    l === "අවලංගු" ||
    l === "අවලංගු කරන්න" ||
    l.includes("cancel booking") ||
    l.includes("cancel order") ||
    l.includes("booking එක අවලංගු කරන්න") ||
    l.includes("cancel - cancel booking") ||
    l.includes("cancel - අවලංගු") ||
    l.includes("❌ cancel") ||
    l.includes("cancel ❌")
  );
}

/**
 * Home page / Menu reset checks for confirmation steps
 */
export function isHomeOrResetInput(text: string, currentStep?: string): boolean {
  const l = (text || "").toLowerCase().trim();
  if (!l) return false;

  if (
    l === "main menu" ||
    l === "menu" ||
    l === "reset" ||
    l === "restart" ||
    l === "start over" ||
    l === "home" ||
    l.includes("main menu") ||
    l.includes("මුල් මෙනුව") ||
    l.includes("ප්‍රධාන මෙනුව") ||
    l.includes("பிரதான மெனு") ||
    l.includes("home page") ||
    l.includes("go to home") ||
    l.includes("goto home")
  ) {
    return true;
  }

  // In confirmation steps where Option 3 is "3. Home - Go to Home Page 🏠"
  if (
    currentStep === "CAB_CONFIRM" ||
    currentStep === "RENT_CONFIRM" ||
    currentStep === "DELIVERY_CONFIRM" ||
    currentStep === "DELIVERY_VEHICLE" ||
    currentStep === "BOOKING_COMPLETED"
  ) {
    if (l === "3" || l.startsWith("3.") || l.startsWith("3 ") || l.startsWith("3)")) {
      return true;
    }
  }

  if (currentStep === "CAB_MULTI_DEST_INFO") {
    if (l === "1" || l.startsWith("1.") || l.startsWith("1 ") || l.startsWith("1)")) {
      return true;
    }
  }

  return false;
}

export function isSingleDestinationChoice(text: string): boolean {
  const l = (text || "").toLowerCase().trim();
  if (l === "1" || l.startsWith("1.") || l.startsWith("1 ") || l.startsWith("1)")) return true;
  if (
    l.includes("single") ||
    l.includes("එක් ස්ථාන") ||
    l.includes("එක් තැන") ||
    l.includes("තනි") ||
    l.includes("one place") ||
    l.includes("one location") ||
    l.includes("ஒரு இடம்") ||
    l.includes("ஒரு இடத்திற்கு")
  ) {
    return true;
  }
  return false;
}

export function isMultiDestinationChoice(text: string): boolean {
  const l = (text || "").toLowerCase().trim();
  if (l === "2" || l.startsWith("2.") || l.startsWith("2 ") || l.startsWith("2)")) return true;
  if (
    l.includes("multiple") ||
    l.includes("multi-stop") ||
    l.includes("multi stop") ||
    l.includes("stops") ||
    l.includes("tour") ||
    l.includes("කිහිපය") ||
    l.includes("ස්ථාන කිහිපයකට") ||
    l.includes("තැන් කිහිපයකට") ||
    l.includes("பல இடம்") ||
    l.includes("பல இடங்களுக்கு") ||
    l.includes("multi")
  ) {
    return true;
  }
  return false;
}

export function isHelpChoice(text: string): boolean {
  const l = (text || "").toLowerCase().trim();
  if (
    l.includes("புரியாத") ||
    l.includes("invalid") ||
    l.includes("unrecognized") ||
    l.includes("error")
  ) {
    return false;
  }
  if (
    l === "help" ||
    l === "help me" ||
    l === "faq" ||
    l === "faqs" ||
    l === "support" ||
    l === "doubt" ||
    l === "doubts" ||
    l === "question" ||
    l === "questions" ||
    l === "inquiry" ||
    l === "inquiries" ||
    l === "සහාය" ||
    l === "ප්‍රශ්න" ||
    l === "විස්තර" ||
    l.startsWith("1. ❓") ||
    l.startsWith("1.❓") ||
    l.startsWith("❓") ||
    (l.includes("help") && !l.includes("confirm"))
  ) {
    return true;
  }
  return false;
}

export function isResumeBookingChoice(text: string): boolean {
  const l = (text || "").toLowerCase().trim();
  return (
    l === "continue" ||
    l === "resume" ||
    l === "booking" ||
    l === "ride" ||
    l === "ඉදිරියට" ||
    l === "බුකින්" ||
    l === "go back"
  );
}

export function isTimingNowChoice(text: string): boolean {
  const l = (text || "").toLowerCase().trim();
  if (l === "1" || l.startsWith("1.") || l.startsWith("1 ") || l === "1)") return true;
  if (l.includes("now") || l.includes("immediate") || l.includes("urgent")) return true;
  if (l.includes("short") || l.includes("ලග") || l.includes("ලඟ") || l.includes("laga")) return true;
  if (l.includes("dan") || l.includes("damma") || l.includes("danma") || l.includes("දැන්")) return true;
  return false;
}

export function isTimingScheduleChoice(text: string): boolean {
  const l = (text || "").toLowerCase().trim();
  if (l === "2" || l.startsWith("2.") || l.startsWith("2 ") || l.startsWith("2)")) return true;
  if (l.includes("sched") || l.includes("schd") || l.includes("later") || l.includes("reserve") || l.includes("advance")) return true;
  if (l.includes("long") || l.includes("දුර") || l.includes("dura")) return true;
  if (l.includes("passe") || l.includes("pasuwata") || l.includes("පසුව") || l.includes("කාලය")) return true;
  return false;
}

// ============================================================================
// Poll Generators
// ============================================================================

export function getLanguagePoll(): PollDefinition {
  return {
    name: "Please choose your preferred language / කරුණාකර ඔබගේ භාෂාව තෝරන්න:",
    options: [
      "1. සිංහල (Sinhala) 🇱🇰",
      "2. English 🇬🇧",
    ],
    multipleAnswers: false,
  };
}

export function getCategoryPoll(lang?: SupportedLanguage): PollDefinition {
  if (lang === "en") {
    return {
      name: "Central Cabs - Please select the service you need:",
      options: [
        "1. ⚡ Short Distance Trip (Bike / Three-Wheel)",
        "2. 🚗 Long Distance Trip (Car / Van / Lorry / Bus)",
        "3. 🔑 Rent a Vehicle (Self-Drive / Rental)",
        "4. 👨‍✈️ Hire a Rider",
      ],
      multipleAnswers: false,
    };
  }
  if (lang === "ta") {
    return {
      name: "Central Cabs - உங்களுக்கு தேவையான சேவையைத் தேர்ந்தெடுக்கவும்:",
      options: [
        "1. ⚡ குறுகிய தூர பயணம் (Bike / Three-Wheel)",
        "2. 🚗 நீண்ட தூர பயணம் (Car / Van / Lorry / Bus)",
        "3. 🔑 வாகனம் வாடகைக்கு (Rent a Vehicle)",
        "4. 👨‍✈️ ரைடரை அமர்த்த (Hire a Rider)",
      ],
      multipleAnswers: false,
    };
  }
  // Default: Sinhala
  return {
    name: "Central Cabs - ඔබට අවශ්‍ය සේවාව තෝරන්න:",
    options: [
      "1. ⚡ ලග ගමනක් යන්න (Bike / Three-Wheel)",
      "2. 🚗 දුර ගමනක් යන්න (Car / Van / Lorry / Bus)",
      "3. 🔑 කුලියට ගන්න",
      "4. 👨‍✈️ රයිඩර් කෙනෙක් හයර් කරන්න",
    ],
    multipleAnswers: false,
  };
}

export function getDestinationTypePoll(lang?: SupportedLanguage): PollDefinition {
  if (lang === "en") {
    return {
      name: "Central Cabs - Select your trip route type:",
      options: [
        "1. 📍 Single Drop (Pickup → Drop only)",
        "2. 🗺️ Multi-Stop Trip (Multiple Stops / Tour)",
        "🔄 Reset / Main Menu",
      ],
      multipleAnswers: false,
    };
  }
  if (lang === "ta") {
    return {
      name: "Central Cabs - உங்கள் பயண வகையைத் தேர்ந்தெடுக்கவும்:",
      options: [
        "1. 📍 ஒரு இடம் மட்டும் (Pickup → Drop)",
        "2. 🗺️ பல இடங்கள் / Trip (Multi-Stop)",
        "🔄 Reset / முதன்மை பட்டி",
      ],
      multipleAnswers: false,
    };
  }
  // Default: Sinhala
  return {
    name: "Central Cabs - ඔබගේ ගමන් වර්ගය තෝරන්න:",
    options: [
      "1. 📍 එක් ස්ථානයකට පමණක් (Single Drop)",
      "2. 🗺️ ස්ථාන කිහිපයකට යන ගමනක් (Multi-Stop Trip)",
      "🔄 Reset / Main Menu (මුල් මෙනුව)",
    ],
    multipleAnswers: false,
  };
}

export function getMultiDestinationNotice(lang?: SupportedLanguage): string {
  if (lang === "en") {
    return "🗺️ *Multiple Destinations Trip*\n\nFor long distance trips covering multiple destinations, custom route planning, and special package rates, please call our admin hotline:\n\n📞 *Hotline:* *0775996191*\n\nThank you for contacting Central Cabs! 🚗";
  }
  if (lang === "ta") {
    return "🗺️ *பல இடங்களுக்கான பயணம் (Multiple Destinations)*\n\nபல இடங்களுக்கு செல்லும் நீண்ட தூர பயணங்களுக்கான பாதை விபரங்கள் (Route Details) மற்றும் விசேட கட்டண விபரங்களை அறிந்து கொள்ள தயவுசெய்து எமது நிர்வாக இலக்கத்திற்கு அழைக்கவும்:\n\n📞 *Hotline:* *0775996191*\n\nநன்றி! Central Cabs 🚗";
  }
  // Default: Sinhala
  return "🗺️ *ස්ථාන කිහිපයකට ගමන් කිරීම (Multiple Destinations)*\n\nස්ථාන කිහිපයකට ගමන් කරන දුර ගමන් සඳහා මාර්ග විස්තර (Route Details) සහ විශේෂ මිල ගණන් දැනගැනීමට කරුණාකර අපගේ ක්ෂණික ඇමතුම් අංකයට කතා කරන්න:\n\n📞 *Hotline:* *0775996191*\n\nස්තූතියි! Central Cabs 🚗";
}

export function getReturnToMenuPoll(lang?: SupportedLanguage): PollDefinition {
  if (lang === "en") {
    return {
      name: "Central Cabs - Return to Main Menu:",
      options: ["🏠 Main Menu (මුල් මෙනුව)", "📞 Call Hotline (0775996191)"],
      multipleAnswers: false,
    };
  }
  if (lang === "ta") {
    return {
      name: "Central Cabs - பிரதான மெனுவுக்கு செல்ல:",
      options: ["🏠 Main Menu (මුල් මෙනුව)", "📞 Call Hotline (0775996191)"],
      multipleAnswers: false,
    };
  }
  return {
    name: "Central Cabs - ප්‍රධාන මෙනුවට (Main Menu) යාමට පහත බටනය ඔබන්න:",
    options: ["🏠 Main Menu (මුල් මෙනුව)", "📞 Call Hotline (0775996191)"],
    multipleAnswers: false,
  };
}

export function getTimingPoll(lang: SupportedLanguage = "si", isDelivery = false): PollDefinition {
  const resetOption = "🔄 Reset / Main Menu (මුල් මෙනුව)";
  if (lang === "en") {
    return {
      name: isDelivery
        ? "Do you need Delivery right now or would you like to schedule for later?"
        : "Do you need a Short Distance Trip or a Long Distance Trip?",
      options: [
        "1. Short Trip (Local Ride) ⚡",
        "2. Long Trip (Outstation) 🚗",
        resetOption,
      ],
      multipleAnswers: false,
    };
  }
  return {
    name: isDelivery
      ? "ඔබට Delivery පහසුකම දැන්ම අවශ්‍යද නැතහොත් Schedule කිරීමට අවශ්‍යද?"
      : "ඔබට අවශ්‍ය ලග ගමනක්ද නැතහොත් දුර ගමනක්ද?",
    options: [
      "1. ලග ගමනක් (Short Trip) ⚡",
      "2. දුර ගමනක් (Long Trip) 🚗",
      resetOption,
    ],
    multipleAnswers: false,
  };
}

export function getVehiclePoll(
  lang: SupportedLanguage = "si",
  isDelivery = false,
  bookingType: string = "now",
  pricingSettings?: any
): PollDefinition {
  const resetOption = "🔄 Reset / Main Menu (මුල් මෙනුව)";
  if (isDelivery) {
    if (lang === "en") {
      return {
        name: "Please choose delivery vehicle:",
        options: [
          "1. Motorbike 🏍️",
          "2. Three-wheeler 🛺",
          resetOption,
        ],
        multipleAnswers: false,
      };
    }
    return {
      name: "කරුණාකර Delivery සඳහා වාහනය තෝරන්න:",
      options: [
        "1. Motorbike 🏍️",
        "2. Three-wheeler 🛺",
        resetOption,
      ],
      multipleAnswers: false,
    };
  }

  // 1. Short Trip (Ride Now): Only Motorbike and Three-wheeler
  const isSchedule = bookingType === "schedule";
  if (!isSchedule) {
    if (lang === "en") {
      return {
        name: "Please choose vehicle for Short Distance Trip:",
        options: [
          "1. Motorbike 🏍️",
          "2. Three-wheeler 🛺",
          resetOption,
        ],
        multipleAnswers: false,
      };
    }
    return {
      name: "කරුණාකර ලග ගමනක් සඳහා වාහනය තෝරන්න:",
      options: [
        "1. Motorbike 🏍️",
        "2. Three-wheeler 🛺",
        resetOption,
      ],
      multipleAnswers: false,
    };
  }

  // 2. Long Trip (Schedule Ride): Dynamically read categories from pricingSettings if available
  let dynamicOptions: string[] = [];
  if (pricingSettings && typeof pricingSettings === "object") {
    const scheduleKeys = Object.keys(pricingSettings).filter(
      (k) =>
        !k.startsWith("_") &&
        !pricingSettings[k]?.is_delivery &&
        !k.toLowerCase().includes("delivery") &&
        k !== "motorbike" &&
        k !== "three_wheeler" &&
        !pricingSettings[k]?.is_ride_now
    );
    if (scheduleKeys.length > 0) {
      dynamicOptions = scheduleKeys.map((k, idx) => {
        const item = pricingSettings[k];
        const label = item?.label || (
          k === "car" ? "Car" :
            k === "van" ? "Van" :
              k === "lorry" ? "Lorry" :
                k === "bus" ? "Bus" : k
        );
        const icon = item?.icon || (
          k === "car" ? "🚗" :
            k === "van" ? "🚐" :
              k === "lorry" ? "🚚" :
                k === "bus" ? "🚌" : "🚙"
        );
        return `${idx + 1}. ${label} ${icon}`;
      });
    }
  }

  if (dynamicOptions.length === 0) {
    dynamicOptions = [
      "1. Car 🚗",
      "2. Van 🚐",
      "3. Lorry 🚚",
      "4. Bus 🚌",
    ];
  }

  dynamicOptions.push(resetOption);

  if (lang === "en") {
    return {
      name: "Please choose vehicle for Long Distance Trip:",
      options: dynamicOptions,
      multipleAnswers: false,
    };
  }
  return {
    name: "කරුණාකර දුර ගමනක් සඳහා වාහනය තෝරන්න:",
    options: dynamicOptions,
    multipleAnswers: false,
  };
}

export function getAllVehiclesPoll(
  lang: SupportedLanguage = "si",
  pricingSettings?: any
): PollDefinition {
  const resetOption = "🔄 Reset / Main Menu (මුල් මෙනුව)";
  let options: string[] = [];

  if (pricingSettings && typeof pricingSettings === "object") {
    const keys = Object.keys(pricingSettings).filter(
      (k) => !k.startsWith("_") && !pricingSettings[k]?.is_delivery
    );
    if (keys.length > 0) {
      options = keys.map((k, idx) => {
        const item = pricingSettings[k];
        const label = item?.label || (
          k === "motorbike" ? "Motorbike" :
            k === "three_wheeler" ? "Three-Wheel" :
              k === "car" ? "Car" :
                k === "van" ? "Van" :
                  k === "lorry" ? "Lorry" :
                    k === "bus" ? "Bus" : k
        );
        const icon = item?.icon || (
          k === "motorbike" ? "🏍️" :
            k === "three_wheeler" ? "🛺" :
              k === "car" ? "🚗" :
                k === "van" ? "🚐" :
                  k === "lorry" ? "🚚" :
                    k === "bus" ? "🚌" : "🚙"
        );
        return `${idx + 1}. ${label} ${icon}`;
      });
    }
  }

  if (options.length === 0) {
    options = [
      "1. Motorbike 🏍️",
      "2. Three-Wheel 🛺",
      "3. Car 🚗",
      "4. Van 🚐",
    ];
  }
  options.push(resetOption);

  if (lang === "en") {
    return {
      name: "Please select your preferred vehicle:",
      options,
      multipleAnswers: false,
    };
  }
  return {
    name: "ඔබට පහසු වාහනය තෝරාගන්න:",
    options,
    multipleAnswers: false,
  };
}

export function getVehicleModelPoll(
  vehicleKey: string,
  models: any[],
  lang: SupportedLanguage = "si",
  pricingSettings?: any
): PollDefinition {
  const resetOption = "🔄 Reset / Main Menu (මුල් මෙනුව)";
  const vName = pricingSettings?.[vehicleKey]?.label
    ? `${pricingSettings[vehicleKey].label} ${pricingSettings[vehicleKey].icon || "🚗"}`
    : vehicleKey === "car"
      ? "Car 🚗"
      : vehicleKey === "van"
        ? "Van 🚐"
        : vehicleKey === "lorry"
          ? "Lorry 🚚"
          : vehicleKey === "bus"
            ? "Bus 🚌"
            : vehicleKey;

  const title = lang === "en"
    ? `Central Cabs - Choose ${vName} model:`
    : `Central Cabs - ${vName} මාදිලිය තෝරන්න:`;

  const options = models.map((m, idx) => {
    const desc = m.description ? ` (${m.description})` : "";
    return `${idx + 1}. ${m.name}${desc}`;
  });

  options.push(resetOption);

  return {
    name: title.slice(0, 255),
    options: options.map((opt) => opt.slice(0, 100)),
    multipleAnswers: false,
  };
}

export function getRentVehiclePoll(lang: SupportedLanguage = "si"): PollDefinition {
  const resetOption = "🔄 Reset / Main Menu (මුල් මෙනුව)";
  if (lang === "en") {
    return {
      name: "Central Cabs - Please select rental vehicle category:",
      options: [
        "1. 🏍️ Bike",
        "2. 🛺 Three-Wheel",
        "3. 🚗 Car",
        "4. 🚐 Van",
        resetOption,
      ],
      multipleAnswers: false,
    };
  }
  return {
    name: "Central Cabs - කුලියට ගැනීමට අවශ්‍ය වාහන කාණ්ඩය තෝරන්න:",
    options: [
      "1. 🏍️ Bike (බයික්)",
      "2. 🛺 Three-Wheel (ත්‍රිරෝද රථ)",
      "3. 🚗 Car (කාර්)",
      "4. 🚐 Van (වෑන්)",
      resetOption,
    ],
    multipleAnswers: false,
  };
}

export function detectRentVehicleCategory(text: string): string {
  const t = (text || "").toLowerCase().trim();
  if (t.includes("bike") || t.includes("motorcycle") || t.includes("බයික්") || t.startsWith("1")) {
    return "Bike";
  }
  if (t.includes("three") || t.includes("tuk") || t.includes("ත්‍රිරෝද") || t.startsWith("2")) {
    return "Three-Wheel";
  }
  if (t.includes("car") || t.includes("කාර්") || t.startsWith("3")) {
    return "Car";
  }
  if (t.includes("van") || t.includes("වෑන්") || t.startsWith("4")) {
    return "Van";
  }
  return "Car";
}

export function getDeliveryCategoryPoll(lang: SupportedLanguage = "si"): PollDefinition {
  const resetOption = "🔄 Main Menu (මුල් මෙනුව)";
  if (lang === "en") {
    return {
      name: "Select Product Category (centralonline.lk):",
      options: [
        "1. Cakes 🎂",
        "2. Clothes & Fashion 👕",
        "3. Computer & Laptops 💻",
        "4. Cosmetics & Beauty 💄",
        "5. Gift Items 🎁",
        "6. Food & Drinks 🍔🥤",
        "7. Mobile & Phones 📱",
        "8. Party & School Items 🎉📚",
        "9. Electronics & Headphones 🎧",
        "10. Other Items 📦",
        resetOption,
      ],
      multipleAnswers: false,
    };
  }
  return {
    name: "භාණ්ඩ කාණ්ඩය තෝරන්න (centralonline.lk):",
    options: [
      "1. Cakes 🎂",
      "2. Cloth / ඇඳුම් 👕",
      "3. Computer & Laptops 💻",
      "4. Cosmetics 💄",
      "5. Gift Items 🎁",
      "6. Food & Drinks 🍔🥤",
      "7. Mobile & Phones 📱",
      "8. Party & School Items 🎉📚",
      "9. Electronics & Headphones 🎧",
      "10. Other Items 📦",
      resetOption,
    ],
    multipleAnswers: false,
  };
}

export function detectDeliveryCategory(text: string): string | null {
  const t = (text || "").toLowerCase().trim();
  if (t === "1" || t.startsWith("1.") || t.startsWith("1 ") || t.includes("cake")) return "Cakes 🎂";
  if (t === "2" || t.startsWith("2.") || t.startsWith("2 ") || t.includes("cloth") || t.includes("ඇඳුම්")) return "Cloth / Fashion 👕";
  if (t === "3" || t.startsWith("3.") || t.startsWith("3 ") || t.includes("comp") || t.includes("laptop")) return "Computer & Laptops 💻";
  if (t === "4" || t.startsWith("4.") || t.startsWith("4 ") || t.includes("cosmetic")) return "Cosmetics 💄";
  if (t === "5" || t.startsWith("5.") || t.startsWith("5 ") || t.includes("gift")) return "Gift Items 🎁";
  if (t === "6" || t.startsWith("6.") || t.startsWith("6 ") || t.includes("food") || t.includes("drink")) return "Food & Drinks 🍔🥤";
  if (t === "7" || t.startsWith("7.") || t.startsWith("7 ") || t.includes("mobile") || (t.includes("phone") && !t.includes("headphone")) || t.includes("දුරකථන")) return "Mobile & Phones 📱";
  if (t === "8" || t.startsWith("8.") || t.startsWith("8 ") || t.includes("party") || t.includes("school")) return "Party & School Items 🎉📚";
  if (t === "9" || t.startsWith("9.") || t.startsWith("9 ") || t.includes("electronic") || t.includes("headphone") || t.includes("විදුලි")) return "Electronics & Headphones 🎧";
  if (t === "10" || t.startsWith("10.") || t.startsWith("10 ") || t.includes("other")) return "General / Other Items 📦";
  if (t.length >= 2) return text.trim();
  return null;
}

export function getDeliveryVehiclePoll(lang: SupportedLanguage = "si"): PollDefinition {
  const resetOption = "🔄 Reset / Main Menu (මුල් මෙනුව)";
  if (lang === "en") {
    return {
      name: "🛵 Choose Delivery Vehicle:",
      options: [
        "1. Motorbike (Bike) 🏍️",
        "2. Three-wheeler (Tuk-Tuk) 🛺",
        resetOption,
      ],
      multipleAnswers: false,
    };
  }
  return {
    name: "🛵 බෙදාහැරීමේ වාහනය තෝරන්න (Delivery Vehicle):",
    options: [
      "1. යතුරුපැදිය (Motorbike) 🏍️",
      "2. ත්‍රිරෝද රථය (Three-wheeler) 🛺",
      resetOption,
    ],
    multipleAnswers: false,
  };
}

export function detectDeliveryVehicle(text: string): { key: string; name: string } | null {
  const t = (text || "").toLowerCase().trim();
  if (!t) return null;
  if (
    t === "1" ||
    t.startsWith("1.") ||
    t.startsWith("1 ") ||
    t.includes("bike") ||
    t.includes("motor") ||
    t.includes("යතුරුපැදි")
  ) {
    return { key: "motorbike", name: "Motorbike 🏍️" };
  }
  if (
    t === "2" ||
    t.startsWith("2.") ||
    t.startsWith("2 ") ||
    t.includes("three") ||
    t.includes("tuk") ||
    t.includes("auto") ||
    t.includes("ත්‍රිරෝද")
  ) {
    return { key: "three_wheeler", name: "Three-wheeler 🛺" };
  }
  return null;
}

export function getDropoffHelpPoll(lang: SupportedLanguage = "si"): PollDefinition {
  const resetOption = "🔄 Reset / Main Menu (මුල් මෙනුව)";
  if (lang === "en") {
    return {
      name: "Do you know how to share the drop-off location link?",
      options: [
        "1. I know (Share Link Directly) 🔗",
        "2. Don't know (Need Help Guide) ❓",
        resetOption,
      ],
      multipleAnswers: false,
    };
  }
  return {
    name: "ගමනාන්තයේ Map Link එක share කිරීමට දන්නවාද? (Drop Location):",
    options: [
      "1. මම දන්නවා (Direct Link යවන්න) 🔗",
      "2. මම දන්නේ නෑ (Help / උපදෙස්) ❓",
      resetOption,
    ],
    multipleAnswers: false,
  };
}

export function getDropoffHelpGuide(lang: SupportedLanguage): string {
  if (lang === "en") {
    return `🗺️ *How to Share a Google Maps Link (Guide):*\n━━━━━━━━━━━━━━━━━━━━\n🎥 *Please watch the video tutorial above!*\n1️⃣ Open the *Google Maps* app on your mobile phone.\n2️⃣ Search for your destination in the search bar (or long-press on the map to drop a pin 📍).\n3️⃣ Tap the *Share* button in the place details below.\n4️⃣ Tap *Copy link* to copy the location URL.\n5️⃣ Come back to this WhatsApp chat, Paste the link, and send it!\n━━━━━━━━━━━━━━━━━━━━\n👉 Now, please send your destination (Drop-off) *Google Maps Link* here:`;
  }
  return `🗺️ *Google Maps Link එක Share කරන්නේ කෙසේද? (උපදෙස්):*\n━━━━━━━━━━━━━━━━━━━━\n🎥 *කරුණාකර ඉහත වීඩියෝ උපදෙස් බලන්න!*\n1️⃣ ඔබගේ දුරකථනයේ *Google Maps* App එක විවෘත කරන්න.\n2️⃣ Search bar එකේ ඔබ යා යුතු ස්ථානය Search කරන්න (හෝ Map එකේ අදාළ ස්ථානය Long Press කර Pin කරන්න 📍).\n3️⃣ පහතින් දිස්වන විස්තර අතරින් *Share* බොත්තම ඔබන්න.\n4️⃣ *Copy Link* තෝරාගෙන Link එක Copy කරගන්න.\n5️⃣ නැවත මෙම WhatsApp Chat එකට පැමිණ එම Link එක Paste කර එවන්න!\n━━━━━━━━━━━━━━━━━━━━\n👉 කරුණාකර ඔබගේ ගමනාන්තයේ (Drop-off) *Google Maps Link* එක මෙහි එවන්න:`;
}

export function getDropoffDirectLinkPrompt(lang: SupportedLanguage): string {
  if (lang === "en") {
    return `📍 Please share the *Google Maps Link* of your drop-off destination here:`;
  }
  return `📍 කරුණාකර ඔබගේ ගමනාන්තයේ (Drop-off Location) *Google Maps Link* එක මෙහි share කරන්න:`;
}

export function getLocationRejectMessage(
  lang: SupportedLanguage,
  type: "pickup" | "dropoff" | "delivery" = "pickup"
): string {
  if (type === "pickup") {
    if (lang === "en") {
      return `⚠️ Typing location names is not accepted.\n\n📍 *How to share your Pickup Location:*\n1️⃣ Tap the + icon below\n2️⃣ Select Location\n3️⃣ Tap 'Send your current location'\n\nPlease follow the steps in the guide above and send your live location:`;
    }
    return `⚠️ ස්ථානයේ නම Type කිරීම පිළිගත නොහැක.\n\n📍 *සජීවී WhatsApp Location Pin එකක් එවන්නේ කෙසේද?*\n1️⃣ පහත + ලකුණ ඔබන්න\n2️⃣ Location තෝරන්න\n3️⃣ 'Send your current location' ඔබන්න\n\nකරුණාකර ඉහත පින්තූරයේ පියවර අනුගමනය කර ඔබගේ ස්ථානය share කරන්න:`;
  }

  if (type === "dropoff") {
    if (lang === "en") {
      return `⚠️ Typing location names is not accepted.\n\nPlease share the *Google Maps Link* of your destination directly.\nIf you don't know how to get the link, select *2. Don't know (Need Help)* below or type *Help*.`;
    }
    return `⚠️ ස්ථානයේ නම Type කිරීම පිළිගත නොහැක.\n\nකරුණාකර ඔබගේ ගමනාන්තයේ *Google Maps Link* එක පමණක් මෙහි share කරන්න.\nඔබට Link එක යැවීමට නොදන්නේ නම් පහත *2. මම දන්නේ නෑ (Help)* තෝරන්න හෝ *Help* ලෙස Type කරන්න.`;
  }

  // Delivery
  if (lang === "en") {
    return `⚠️ Typing location names is not accepted.\n\nPlease share your delivery location using a live *WhatsApp Location Pin* or a valid *Google Maps Link*.`;
  }
  return `⚠️ ස්ථානයේ නම Type කිරීම පිළිගත නොහැක.\n\nකරුණාකර භාණ්ඩ භාරදිය යුතු ඔබගේ ස්ථානයේ සජීවී *WhatsApp Location Pin* එකක් හෝ *Google Maps Link* එකක් මෙහි share කරන්න.`;
}

export function formatLocationLinkForCustomer(
  text?: string,
  coords?: { lat: number; lng: number } | null
): string {
  const clean = (text || "").trim();
  const urlMatch = clean.match(/https?:\/\/(?:maps\.google\.com|goo\.gl\/maps|maps\.app\.goo\.gl|www\.google\.com\/maps|google\.com\/maps)[^\s]*/i);

  if (urlMatch) {
    const namePart = clean
      .replace(urlMatch[0], "")
      .replace(/\s*\([-+]?\d{1,2}\.\d+,\s*[-+]?\d{1,3}\.\d+\)/g, "")
      .trim();
    if (namePart && !/^(location:?|gps:?|pin location)$/i.test(namePart)) {
      return `${namePart}\n🔗 ${urlMatch[0]}`;
    }
    return urlMatch[0];
  }

  let lat = coords?.lat;
  let lng = coords?.lng;
  if ((!lat || !lng) && clean) {
    const coordMatch = clean.match(/([-+]?\d{1,2}\.\d+)\s*,\s*([-+]?\d{1,3}\.\d+)/);
    if (coordMatch) {
      lat = parseFloat(coordMatch[1]);
      lng = parseFloat(coordMatch[2]);
    }
  }

  if (lat && lng) {
    let namePart = clean
      .replace(/\s*\([-+]?\d{1,2}\.\d+,\s*[-+]?\d{1,3}\.\d+\)/g, "")
      .replace(/^GPS:\s*[-+]?\d{1,2}\.\d+,\s*[-+]?\d{1,3}\.\d+/i, "")
      .trim();
    if (!namePart || /^(pin location|gps location|location:?|gps:?)$/i.test(namePart)) {
      namePart = "";
    }
    const mapUrl = `https://maps.google.com/?q=${lat},${lng}`;
    return namePart ? `${namePart}\n🔗 ${mapUrl}` : mapUrl;
  }

  return clean || "Location";
}

export function getTripTypePoll(lang: SupportedLanguage = "si"): PollDefinition {
  const resetOption = "🔄 Reset / Main Menu (මුල් මෙනුව)";
  if (lang === "en") {
    return {
      name: "Select Trip Type:",
      options: [
        "1. One-Way ➡️",
        "2. Round Trip (Up & Down) 🔄",
        resetOption,
      ],
      multipleAnswers: false,
    };
  }
  return {
    name: "ගමන් වර්ගය (Trip Type) තෝරන්න:",
    options: [
      "1. යාමට පමණයි (One-Way) ➡️",
      "2. යාමට සහ ඒමට (Up & Down) 🔄",
      resetOption,
    ],
    multipleAnswers: false,
  };
}

export function getBookingConfirmPoll(lang: SupportedLanguage = "si"): PollDefinition {
  if (lang === "en") {
    return {
      name: "Please confirm your booking:",
      options: [
        "1. Yes - Confirm Booking ✅",
        "2. Cancel - Cancel Booking ❌",
        "3. Home - Go to Home Page 🏠",
      ],
      multipleAnswers: false,
    };
  }
  return {
    name: "Booking එක තහවුරු කිරීමට තෝරන්න:",
    options: [
      "1. Yes - Booking එක Confirm කරන්න ✅",
      "2. Cancel - අවලංගු කරන්න ❌",
      "3. Home - ප්‍රධාන මෙනුවට යන්න 🏠",
    ],
    multipleAnswers: false,
  };
}

export function getPriceInterestPoll(lang: SupportedLanguage = "si"): PollDefinition {
  if (lang === "en") {
    return {
      name: "Would you like to book a vehicle at these prices?",
      options: [
        "1. ✅ Yes, let's book now",
        "2. ❌ No, just checking prices",
      ],
      multipleAnswers: false,
    };
  }
  return {
    name: "මේ මිල ගණන් අනුව ඔබ වාහනයක් වෙන්කරවා ගැනීමට කැමතිද?",
    options: [
      "1. ✅ ඔව්, වෙන්කරවා ගනිමු.",
      "2. ❌ නැහැ, දැනට මිල බැලුවා විතරයි.",
    ],
    multipleAnswers: false,
  };
}

export function getCancelConfirmPoll(lang: SupportedLanguage = "si"): PollDefinition {
  const resetOption = "🔄 Reset / Main Menu (මුල් මෙනුව)";
  if (lang === "en") {
    return {
      name: "Are you sure you want to cancel this booking?",
      options: [
        "Yes, Cancel Order ❌",
        "No, Keep Order ✅",
        resetOption,
      ],
      multipleAnswers: false,
    };
  }
  return {
    name: "Order එක Cancel කිරීමට අවශ්‍යද?",
    options: [
      "Yes, Cancel Order ❌",
      "No, Keep Order ✅",
      resetOption,
    ],
    multipleAnswers: false,
  };
}

export function getPostBookingPoll(lang: SupportedLanguage = "si"): PollDefinition {
  const resetOption = "🔄 Main Menu (මුල් මෙනුව)";
  if (lang === "en") {
    return {
      name: "Do you need any further assistance?",
      options: [
        "1. ❓ Help / Inquiries",
        "2. ❌ Cancel Booking",
        resetOption,
      ],
      multipleAnswers: false,
    };
  }
  return {
    name: "ඔබට වැඩිදුර සහායක් අවශ්‍යද?",
    options: [
      "1. ❓ සහාය / විමසීම් (Help)",
      "2. ❌ Booking එක අවලංගු කරන්න",
      resetOption,
    ],
    multipleAnswers: false,
  };
}

// ============================================================================
// Multi-lingual Text Prompts
// ============================================================================

export function getStepPromptText(flow: string, step: string, lang: SupportedLanguage): string {
  // 1. Language & Category selection
  if (step === "LANGUAGE_CHOICE") {
    return "Please select your language:\n1. සිංහල (Sinhala) 🇱🇰\n2. English 🇬🇧";
  }
  if (step === "CATEGORY_CHOICE") {
    if (lang === "en") {
      return "Central Cabs & Services - Please select the service you need:";
    }
    return "Central Cabs & Services - ඔබට අවශ්‍ය සේවාව තෝරන්න:";
  }

  // 2. Hire / Cab Flow
  if (flow === "CAB_FLOW") {
    switch (step) {
      case "CAB_TIMING_CHOICE":
        if (lang === "en") return "Do you need a Short Distance Trip or a Long Distance Trip?";
        return "ඔබට අවශ්‍ය ලග ගමනක්ද නැතහොත් දුර ගමනක්ද?";

      case "CAB_DESTINATION_CHOICE":
        if (lang === "en") return "🗺️ *Long Distance Trip — Choose Route Type:*\n\n1️⃣ *Single Drop* (Pickup → Drop only)\n2️⃣ *Multi-Stop Trip* (2 or more stops/destinations)";
        if (lang === "ta") return "🗺️ *நீண்ட தூர பயணம் — பயண வகையைத் தேர்ந்தெடுக்கவும்:*\n\n1️⃣ *ஒரு இடம் மட்டும்* (Pickup → Drop)\n2️⃣ *பல இடங்கள் / Trip* (2 அல்லது அதற்கு மேற்பட்ட இடங்கள்)";
        return "🗺️ *දුර ගමනක් — ඔබගේ ගමන් වර්ගය තෝරන්න:*\n\n1️⃣ *එක් ස්ථානයකට පමණක්* (Pickup → Drop පමණි)\n2️⃣ *ස්ථාන කිහිපයකට යන ගමනක් / Trip* (නැවතුම් 2ක් හෝ වැඩි ගණනක්)";

      case "CAB_STOP_COUNT":
        if (lang === "en") return "🔢 *How many stops/destinations will you visit?*\n\nPlease type a number (e.g., *2*, *3*, *4*, up to *10*):";
        if (lang === "ta") return "🔢 *நீங்கள் எத்தனை இடங்களில் (Stops) நிற்கப் போகிறீர்கள்?*\n\nதயவுசெய்து எண்ணை Type செய்யவும் (எ.கா: *2*, *3*, *4*, அதிகபட்சம் *10*):";
        return "🔢 *ඔබ ස්ථාන කීයකට (Stops) යාමට බලාපොරොත්තු වෙනවාද?*\n\nකරුණාකර අංකය Type කරන්න (උදා: *2*, *3*, *4*, උපරිම *10*):";

      case "CAB_MULTI_STOP_COLLECT":
        if (lang === "en") return "📍 *Please enter the next stop location* (District & Town/Village, or share a Google/Apple Maps link or Location Pin):";
        if (lang === "ta") return "📍 *அடுத்த நிறுத்தும் இடத்தை (Stop) குறிப்பிடவும்* (மாவட்டம் & ஊர், அல்லது Google/Apple Maps Link / Location Pin அனுப்பவும்):";
        return "📍 *කරුණාකර ඊළඟ ගමනාන්තය (Stop) සඳහන් කරන්න* (දිස්ත්‍රික්කය සහ නගරය/ගම හෝ Google/Apple Maps Link / Location Pin එකක් එවන්න):";

      case "CAB_SCHEDULE_DATE":
        if (lang === "en") return "Please specify the date for your ride:\n(e.g., 2026/10/25, Tomorrow, or Friday)";
        return "කරුණාකර ඔබගේ ගමනට අවශ්‍ය දිනය (Date) සඳහන් කරන්න:\n(උදා: 2026/10/25, Tomorrow, හෝ හෙට)";

      case "CAB_SCHEDULE_TIME":
        if (lang === "en") return "Please specify the time for your pickup:\n(e.g., 10:30 AM, 04:00 PM, or 8:00 AM)";
        return "කරුණාකර ඔබගේ ගමනට අවශ්‍ය වේලාව (Time) සඳහන් කරන්න:\n(උදා: 10:30 AM, 04:00 PM, හෝ 8:00 AM)";

      case "CAB_NAME":
        if (lang === "en") return "Please enter your name:";
        return "කරුණාකර ඔබගේ නම ඇතුළත් කරන්න:";

      case "CAB_PHONE":
        if (lang === "en") return "Please provide your contact phone number:";
        return "කරුණාකර ඔබගේ දුරකථන අංකය ලබා දෙන්න:";

      case "CAB_VEHICLE":
        if (lang === "en") return "Please choose your vehicle type:";
        return "කරුණාකර ඔබට අවශ්‍ය වාහනය තෝරන්න:";

      case "CAB_DISTRICT_VILLAGE":
        if (lang === "en") return "📍 *Pickup Location (Starting Point):*\n\nPlease specify both your District and Town/Village (e.g., *Urani, Batticaloa* or *Batticaloa, Urani*):";
        if (lang === "ta") return "📍 *புறப்படும் இடம் (Pickup Location):*\n\nதயவுசெய்து உங்கள் மாவட்டம் (District) மற்றும் ஊர்/நகரப் பெயரை (City/Village) சேர்த்து அனுப்பவும் (எ.கா: *Urani, Batticaloa* அல்லது *Batticaloa, Urani*):";
        return "📍 *ඔබ පිටත්වන ස්ථානය (Pickup Location):*\n\nකරුණාකර ඔබගේ දිස්ත්‍රික්කය (District) සහ නගරය/ගම (City/Village) යන දෙකම සඳහන් කරන්න (උදා: *Urani, Batticaloa* හෝ *Batticaloa, Urani*):";

      case "CAB_PICKUP":
        if (lang === "en") return "📍 *Please enter your starting District and Town/Village* (e.g. Kalutara / Dodangoda)";
        if (lang === "ta") return "📍 *நீங்கள் பயணம் தொடங்கும் மாவட்டம் மற்றும் ஊரைக் குறிப்பிடவும்* (எ.கா - களுத்துறை / தொடன்கொட)";
        return "📍 *ඔබ ගමන ආරම්භ කරන දිස්ත්‍රික්කය සහ ගම සඳහන් කරන්න* (උදා - කළුතර / දොඩන්ගොඩ)";

      case "CAB_DROPOFF":
        if (lang === "en") return "📍 *Please enter your destination District and Town/Village* (e.g. Colombo / Maradana)";
        if (lang === "ta") return "📍 *நீங்கள் பயணம் முடிக்கும் மாவட்டம் மற்றும் ஊரைக் குறிப்பிடவும்* (எ.கா - கொழும்பு / மருதானை)";
        return "📍 *ඔබ ගමන අවසන් කරන දිස්ත්‍රික්කය සහ ගම සඳහන් කරන්න* (උදා - කොලඹ / මරදාන)";

      case "CAB_TRIP_TYPE":
        if (lang === "en") return "Is this a One-Way ride or a Round Trip (Up & Down)?";
        return "මෙය යාමට පමණක් (One-Way) ගමනක් ද නැතහොත් යාමට සහ ඒමට (Up & Down) ගමනක් ද?";

      case "CAB_CONFIRM":
        return getBookingConfirmManualPrompt(lang);
    }
  }

  // 3. Driver / Rider Hire Flow
  if (flow === "DRIVER_HIRE_FLOW") {
    switch (step) {
      case "DRIVER_VEHICLE_TYPE":
        if (lang === "en") return "👨‍✈️ *Hire a Driver / Rider:*\n\nPlease select the vehicle type you need a driver/rider for:";
        if (lang === "ta") return "👨‍✈️ *சாரதி / ரைடரை அமர்த்த:*\n\nஎந்த வாகனத்திற்கு சாரதி தேவை என்பதைத் தேர்ந்தெடுக்கவும்:";
        return "👨‍✈️ *රයිඩර් / ඩ්‍රයිවර් කෙනෙක් හයර් කරන්න:*\n\nකරුණාකර ඔබට අවශ්‍ය රයිඩර් හෝ ඩ්‍රයිවර් වර්ගය තෝරන්න:";

      case "DRIVER_NAME":
        if (lang === "en") return "Please enter your name:";
        if (lang === "ta") return "உங்கள் பெயரை உள்ளிடவும்:";
        return "කරුණාකර ඔබගේ නම ඇතුළත් කරන්න:";

      case "DRIVER_PHONE":
        if (lang === "en") return "Please provide your contact phone number:";
        if (lang === "ta") return "உங்கள் தொலைபேசி இலக்கத்தை உள்ளிடவும்:";
        return "කරුණාකර ඔබගේ දුරකථන අංකය ලබා දෙන්න:";

      case "DRIVER_DATE_DURATION":
        if (lang === "en") return "📅 *Date & Duration:*\n\nPlease enter the date and how many days you need the driver (e.g., Tomorrow for 2 days / 1 Day):";
        if (lang === "ta") return "📅 *திகதி & காலம்:*\n\nசாரதி தேவைப்படும் திகதி மற்றும் எத்தனை நாட்களுக்கு தேவை என்பதைக் குறிப்பிடவும் (எ.கா: நாளை முதல் 2 நாட்கள்):";
        return "📅 *අවශ්‍ය දිනය සහ දින ගණන:*\n\nඔබට රයිඩර් / ඩ්‍රයිවර් අවශ්‍ය දිනය සහ දින කීයකටද යන්න සඳහන් කරන්න (උදා: හෙට සිට දින 2ක් / 1 Day):";

      case "DRIVER_PICKUP":
        if (lang === "en") return "📍 *Please enter your starting District and Town/Village* (e.g. Kalutara / Dodangoda)";
        if (lang === "ta") return "📍 *நீங்கள் பயணம் தொடங்கும் மாவட்டம் மற்றும் ஊரைக் குறிப்பிடவும்* (எ.கா - களுத்துறை / தொடன்கொட)";
        return "📍 *ඔබ ගමන ආරම්භ කරන දිස්ත්‍රික්කය සහ ගම සඳහන් කරන්න* (උදා - කළුතර / දොඩන්ගොඩ)";

      case "DRIVER_DROPOFF":
        if (lang === "en") return "📍 *Please enter your destination District and Town/Village* (e.g. Colombo / Maradana)";
        if (lang === "ta") return "📍 *நீங்கள் பயணம் முடிக்கும் மாவட்டம் மற்றும் ஊரைக் குறிப்பிடவும்* (எ.கா - கொழும்பு / மருதானை)";
        return "📍 *ඔබ ගමන අවසන් කරන දිස්ත්‍රික්කය සහ ගම සඳහන් කරන්න* (උදා - කොලඹ / මරදාන)";

      case "DRIVER_ROUTE":
        if (lang === "en") return "📍 *Route / From-To:*\n\nPlease specify District and Town for both From and To (e.g., *Urani, Batticaloa to Kaluthavalai, Batticaloa*):";
        if (lang === "ta") return "📍 *பயண பாதை (From - To):*\n\nபுறப்படும் இடம் மற்றும் சேருமிடத்தின் மாவட்டம் மற்றும் ஊர் பெயர்களைக் குறிப்பிடவும் (எ.கா: *Urani, Batticaloa to Kaluthavalai, Batticaloa*):";
        return "📍 *ගමන් මාර්ගය (From - To):*\n\nපිටත්වන සහ ළඟාවන ස්ථානවල දිස්ත්‍රික්කය සහ නගරය සඳහන් කරන්න (උදා: *Urani, Batticaloa to Kaluthavalai, Batticaloa*):";

      case "DRIVER_CONFIRM":
        if (lang === "en") return "Please confirm your driver hire request:";
        if (lang === "ta") return "உங்கள் பதிவை உறுதிப்படுத்தவும்:";
        return "කරුණාකර ඔබගේ ඉල්ලීම තහවුරු කරන්න:";
    }
  }

  // 4. Rent a Car Flow
  if (flow === "RENT_A_CAR_FLOW") {
    switch (step) {
      case "RENT_VEHICLE_CHOICE":
        if (lang === "en") return "🚗 *Rent a Car & Vehicle Service*\nPlease select your vehicle category:";
        return "🚗 *Rent a Car & වාහන සේවාව*\nකරුණාකර ඔබට අවශ්‍ය වාහන කාණ්ඩය තෝරන්න:";

      case "RENT_NAME":
        if (lang === "en") return "👤 Please enter your name:";
        return "👤 කරුණාකර ඔබගේ නම ඇතුළත් කරන්න (Your Name):";

      case "RENT_PHONE":
        if (lang === "en") return "📞 Please enter your contact phone number:";
        return "📞 ඔබව සම්බන්ධ කරගත හැකි දුරකථන අංකය ඇතුළත් කරන්න:";

      case "RENT_LOCATION":
        if (lang === "en") return "📍 Please enter the rental location or area (Location / City / Area):";
        return "📍 වාහනය අවශ්‍ය ස්ථානය / ප්‍රදේශය ඇතුළත් කරන්න (Location / City / Area):";

      case "RENT_MODEL":
        if (lang === "en") return "🚘 What vehicle model do you prefer?\n(e.g., Alto, Wagon R, Aqua, Prius, KDH Van, or Any Model):";
        return "🚘 ඔබ බලාපොරොත්තු වන වාහන මොඩලය කුමක්ද?\n(උදා: Alto, Wagon R, Aqua, Prius, KDH Van, හෝ Any Model):";

      case "RENT_DURATION":
        if (lang === "en") return "⏱️ For how many days or what duration do you need the vehicle?\n(e.g., 2 Days, 1 Week, 1 Month):";
        return "⏱️ වාහනය දින කීයකට හෝ කොපමණ කාලයකට අවශ්‍යද?\n(උදා: දින 2ක්, සති 1ක්, මාස 1ක්):";

      case "RENT_CONFIRM":
        return getBookingConfirmManualPrompt(lang);

      default:
        if (lang === "en") return "🚗 *Rent a Car Service*";
        return "🚗 *Rent a Car සේවාව*";
    }
  }

  // 5. Ask a Question / More Details & Get App Flow
  if (flow === "FAQ_FLOW" || step === "FAQ_ASK") {
    if (lang === "en") {
      return "📱 *Download - Hire Lanka Taxi App:*\n👉 https://play.google.com/store/apps/details?id=com.novascript.taxi_app\n\nInstall the app and send a WhatsApp message to 0756000500.\n\n💬 Our representative will answer all your questions.\n\n❓ *Would you like to know anything else?*\n(Type any question here, or type *Menu* to return to the main options)";
    }
    return "📱 *Download - Hire Lanka Taxi App:*\n👉 https://play.google.com/store/apps/details?id=com.novascript.taxi_app\n\nඇප් එක ඉන්ස්ටෝල් කරගෙන 0756000500 ට WhatsApp මැසේජ් එකක් දාන්න.\n\n💬 ඔබ අසන සියලු ප්‍රශ්න සඳහා අපේ නියෝජිතයෙකු පිළිතුරු සපයනු ඇත.\n\n❓ *තවත් යමක් දැනගැනීමට අවශ්‍යද?*\n(ඔබට ඇති ඕනෑම ප්‍රශ්නයක් මෙහි Type කරන්න, නැතහොත් ප්‍රධාන මෙනුවට යාමට *Menu* Type කරන්න)";
  }

  return lang === "en" ? "Please provide your answer." : "කරුණාකර ඔබගේ පිළිතුර ලබා දෙන්න.";
}

export function getBookingConfirmManualPrompt(lang: SupportedLanguage = "si"): string {
  if (lang === "en") {
    return "📝 *Please reply to confirm your booking:*\n" +
      "1️⃣ *Yes* - Confirm Booking ✅\n" +
      "2️⃣ *Cancel* - Cancel Booking ❌\n" +
      "3️⃣ *Home* - Go to Home Page 🏠\n\n" +
      "👉 Type *1*, *2*, *3* or *Yes*, *Cancel*, *Home* to reply.";
  }
  return "📝 *Booking එක තහවුරු කිරීමට පිළිතුරු දෙන්න (Please Reply):*\n" +
    "1️⃣ *Yes* - Booking එක Confirm කරන්න ✅\n" +
    "2️⃣ *Cancel* - අවලංගු කරන්න ❌\n" +
    "3️⃣ *Home* - ප්‍රධාන මෙනුවට යන්න (Go to Home Page) 🏠\n\n" +
    "👉 *1*, *2*, *3* හෝ *Yes*, *Cancel*, *Home* ලෙස Type කරන්න.";
}

export function getRentBookingSummaryCard(data: any, lang: SupportedLanguage): string {
  if (lang === "en") {
    return `🚗 *Rent a Car Booking Summary*\n━━━━━━━━━━━━━━━━━━━━\n👤 *Name:* ${data.customer_name || "Customer"}\n📞 *Contact:* ${data.customer_phone || "N/A"}\n🚗 *Category:* ${data.rent_vehicle_category || "Car"}\n🚘 *Model:* ${data.rent_model || "Any"}\n⏱️ *Duration:* ${data.rent_duration || "N/A"}\n📍 *Location:* ${data.rent_location || "N/A"}\n━━━━━━━━━━━━━━━━━━━━`;
  }
  return `🚗 *Rent a Car ඉල්ලුම් විස්තරය (Summary)*\n━━━━━━━━━━━━━━━━━━━━\n👤 *නම:* ${data.customer_name || "පාරිභෝගිකයා"}\n📞 *දුරකථන:* ${data.customer_phone || "N/A"}\n🚗 *වාහන වර්ගය:* ${data.rent_vehicle_category || "Car"}\n🚘 *මොඩලය:* ${data.rent_model || "ඕනෑම මාදිලියක් (Any)"}\n⏱️ *කාල සීමාව:* ${data.rent_duration || "N/A"}\n📍 *ස්ථානය:* ${data.rent_location || "N/A"}\n━━━━━━━━━━━━━━━━━━━━`;
}

export function getDriverVehicleTypePoll(lang?: SupportedLanguage): PollDefinition {
  if (lang === "en") {
    return {
      name: "Select the vehicle type you need a Rider for:",
      options: [
        "1. 🏍️ Motorbike Rider",
        "2. 🛺 Three-wheeler Rider",
      ],
      multipleAnswers: false,
    };
  }
  if (lang === "ta") {
    return {
      name: "ரைடர் தேவைப்படும் வாகன வகையைத் தேர்ந்தெடுக்கவும்:",
      options: [
        "1. 🏍️ மோட்டார் பைக் ரைடர் (Motorbike)",
        "2. 🛺 முச்சக்கர வண்டி ரைடர் (Three-wheeler)",
      ],
      multipleAnswers: false,
    };
  }
  return {
    name: "ඔබට රයිඩර් අවශ්‍ය වාහන වර්ගය තෝරන්න:",
    options: [
      "1. 🏍️ මෝටර් බයික් රයිඩර් (Motorbike)",
      "2. 🛺 ත්‍රීවීල් රයිඩර් (Three-wheeler)",
    ],
    multipleAnswers: false,
  };
}

export function getDriverHireSummaryCard(data: any, lang: SupportedLanguage): string {
  const pickupDisp = data.pickup_text || data.pickup_address || "N/A";
  const dropoffDisp = data.dropoff_text || data.dropoff_address || "N/A";
  const routeDisplay = data.route_summary || data.route || (data.pickup_text && data.dropoff_text ? `${data.pickup_text} ➔ ${data.dropoff_text}` : "N/A");
  const driverTypeDisplay = data.driver_vehicle_type || data.vehicle_name || "Car";
  if (lang === "en") {
    return `👨‍✈️ *Hire a Driver / Rider Request Summary*\n━━━━━━━━━━━━━━━━━━━━\n👤 *Name:* ${data.customer_name || "Customer"}\n📞 *Contact:* ${data.customer_phone || "N/A"}\n🚗 *Driver For:* ${driverTypeDisplay}\n📅 *Date & Duration:* ${data.driver_date_duration || "N/A"}\n📍 *From (Pickup):* ${pickupDisp}\n🏁 *To (Drop-off):* ${dropoffDisp}\n🛣️ *Route Summary:* ${routeDisplay}\n━━━━━━━━━━━━━━━━━━━━`;
  }
  if (lang === "ta") {
    return `👨‍✈️ *சாரதி / ரைடர் பதிவு விபரம்*\n━━━━━━━━━━━━━━━━━━━━\n👤 *பெயர்:* ${data.customer_name || "வாடிக்கையாளர்"}\n📞 *தொலைபேசி:* ${data.customer_phone || "N/A"}\n🚗 *வாகனம்:* ${driverTypeDisplay}\n📅 *திகதி & காலம்:* ${data.driver_date_duration || "N/A"}\n📍 *புறப்படும் இடம் (From):* ${pickupDisp}\n🏁 *செல்லும் இடம் (To):* ${dropoffDisp}\n🛣️ *பாதை:* ${routeDisplay}\n━━━━━━━━━━━━━━━━━━━━`;
  }
  return `👨‍✈️ *රයිඩර් / ඩ්‍රයිවර් ඉල්ලුම් විස්තරය (Summary)*\n━━━━━━━━━━━━━━━━━━━━\n👤 *නම:* ${data.customer_name || "පාරිභෝගිකයා"}\n📞 *දුරකථන:* ${data.customer_phone || "N/A"}\n🚗 *අවශ්‍ය රියදුරු:* ${driverTypeDisplay}\n📅 *දිනය සහ කාලය:* ${data.driver_date_duration || "N/A"}\n📍 *ආරම්භය (From):* ${pickupDisp}\n🏁 *ගමනාන්තය (To):* ${dropoffDisp}\n🛣️ *ගමන් මාර්ගය:* ${routeDisplay}\n━━━━━━━━━━━━━━━━━━━━`;
}

export function getDeliveryOrderSummaryCard(data: any, lang: SupportedLanguage): string {
  const loc = formatLocationLinkForCustomer(data.delivery_location || data.dropoff_address || data.pickup_address, data.dropoff_coords);
  const vehicleText = data.vehicle_name || (data.vehicle_key === "three_wheeler" ? (lang === "en" ? "Three-wheeler 🛺" : "ත්‍රිරෝද රථය 🛺") : (lang === "en" ? "Motorbike 🏍️" : "යතුරුපැදිය 🏍️"));
  const districtLine = data.district_village || data.district
    ? `🏘️ *${lang === "en" ? "District & Village" : "දිස්ත්‍රික්කය සහ නගරය"}:* ${data.district_village || data.district}\n`
    : "";
  if (lang === "en") {
    return `📦 *Delivery Order Summary*\n━━━━━━━━━━━━━━━━━━━━\n📂 *Category:* ${data.delivery_category || "General Items"}\n📝 *Products:* ${data.delivery_products || data.delivery_items || "N/A"}\n🛵 *Vehicle:* ${vehicleText}\n📞 *WhatsApp:* ${data.customer_phone || "N/A"}\n${districtLine}📍 *Delivery Location:*\n${loc}\n💰 *Delivery Fee:* Calculated upon Shop assignment\n🌐 *Website:* www.centralonline.lk\n━━━━━━━━━━━━━━━━━━━━`;
  }
  return `📦 *Delivery ඇණවුම් විස්තරය (Summary)*\n━━━━━━━━━━━━━━━━━━━━\n📂 *කාණ්ඩය (Category):* ${data.delivery_category || "General Items"}\n📝 *භාණ්ඩ (Products):* ${data.delivery_products || data.delivery_items || "N/A"}\n🛵 *වාහනය:* ${vehicleText}\n📞 *WhatsApp:* ${data.customer_phone || "N/A"}\n${districtLine}📍 *ස්ථානය (Delivery Location):*\n${loc}\n💰 *Delivery ගාස්තුව:* කඩය තහවුරු කළ පසු ගණනය කෙරේ\n🌐 *Website:* www.centralonline.lk\n━━━━━━━━━━━━━━━━━━━━`;
}

export function getDeliveryCustomerConfirmedMessage(
  orderCode: string,
  shopLocationDisplay: string,
  dropoffDisplay: string,
  vehicleName: string,
  distanceText: string,
  fareLKR: string,
  productList: string,
  lang: string = "si"
): string {
  if (lang === "en") {
    return `🛵 *Your Delivery Order has been Dispatched!*\n\n🏷️ *Order Code:* *${orderCode}*\n🏪 *Shop Pickup:* ${shopLocationDisplay}\n📍 *Delivery Location:* ${dropoffDisplay}\n🛵 *Vehicle:* ${vehicleName}\n🛣️ *Distance:* ${distanceText}\n💰 *Delivery Fee:* ${fareLKR}\n📦 *Items:* ${productList}\n\n🛵 A delivery rider has been assigned and is heading to the shop for pickup and delivery to you!\n\nThank you for choosing Central Delivery! 📦`;
  }
  if (lang === "ta") {
    return `🛵 *உங்கள் Delivery ஆர்டர் அனுப்பப்பட்டது (Dispatched)!*\n\n🏷️ *ஆர்டர் எண் (Order):* *${orderCode}*\n🏪 *கடை அமைவிடம் (Shop):* ${shopLocationDisplay}\n📍 *டெலிவரி இடம் (Location):* ${dropoffDisplay}\n🛵 *வாகனம்:* ${vehicleName}\n🛣️ *தூரம்:* ${distanceText}\n💰 *Delivery கட்டணம்:* ${fareLKR}\n📦 *பொருட்கள்:* ${productList}\n\n🛵 எமது டெலிவரி ரைடர் உங்கள் பொருட்களைப் பெற்றுக்கொண்டு உங்களிடம் வர கடைக்கு புறப்பட்டுள்ளார்!\n\nநன்றி! Central Delivery 📦`;
  }
  return `🛵 *ඔබගේ Delivery ඇණවුම පිටත් කරන ලදී (Order Dispatched)!*\n\n🏷️ *Order Code:* *${orderCode}*\n🏪 *කඩයේ ස්ථානය (Shop Pickup):*\n${shopLocationDisplay}\n📍 *භාරදිය යුතු ස්ථානය (Delivery Location):*\n${dropoffDisplay}\n🛵 *වාහනය:* ${vehicleName}\n🛣️ *දුර:* ${distanceText}\n💰 *Delivery ගාස්තුව:* ${fareLKR}\n📦 *භාණ්ඩ:* ${productList}\n\n🛵 Delivery Rider මහතා කඩයට ගොස් භාණ්ඩ ලබාගෙන ඔබගේ ස්ථානයට පැමිණීමට පිටත්ව ඇත!\n\nස්තූතියි! 📦`;
}

export function getShortTripCustomerConfirmedMessage(
  orderCode: string,
  pickupDisplay: string,
  dropoffDisplay: string,
  vehicleName: string,
  distanceText: string,
  fareLKR: string,
  lang: string = "si"
): string {
  if (lang === "en") {
    return `✅ *Your Short Trip Booking is Confirmed!*\n\n🏷️ *Order ID:* *${orderCode}*\n🛵 *Vehicle:* ${vehicleName}\n📍 *Pickup:* ${pickupDisplay}\n🏁 *Drop-off:* ${dropoffDisplay}\n🛣️ *Distance:* ${distanceText}\n💰 *Estimated Fare:* ${fareLKR}\n\n⚡ A quick-dispatch rider has been assigned and will call you shortly!`;
  }
  if (lang === "ta") {
    return `✅ *உங்கள் Short Trip முன்பதிவு உறுதிசெய்யப்பட்டது!*\n\n🏷️ *ஆர்டர் எண் (Order ID):* *${orderCode}*\n🛵 *வாகனம்:* ${vehicleName}\n📍 *ஆரம்ப இடம் (Pickup):* ${pickupDisplay}\n🏁 *சேருமிடம் (Drop-off):* ${dropoffDisplay}\n🛣️ *தூரம்:* ${distanceText}\n💰 *கட்டணம்:* ${fareLKR}\n\n⚡ உங்களுக்கான ரைடர் நியமிக்கப்பட்டு உங்களை விரைவில் தொடர்புகொள்வார் (Call செய்வார்)!`;
  }
  return `✅ *ඔබගේ කෙටි ගමන (Short Trip) තහවුරු කරන ලදී!*\n\n🏷️ *Order ID:* *${orderCode}*\n🛵 *වාහනය:* ${vehicleName}\n📍 *ආරම්භක ස්ථානය (Pickup):*\n${pickupDisplay}\n🏁 *ගමනාන්තය (Drop-off):*\n${dropoffDisplay}\n🛣️ *දුර:* ${distanceText}\n💰 *ගාස්තුව:* ${fareLKR}\n\n⚡ ළඟම සිටින Rider මහතා ඔබව සම්බන්ධ කරගනු ඇත (Call කරනු ඇත)!`;
}

export function getVehicleLocalizedName(vehicleKey: string = "", lang: SupportedLanguage = "en"): string {
  const vk = (vehicleKey || "").toLowerCase();
  if (vk.includes("motor") || vk.includes("bike")) {
    if (lang === "en") return "Motorbike 🏍️";
    return "යතුරුපැදිය (Motorbike) 🏍️";
  }
  if (vk.includes("three") || vk.includes("tuk") || vk.includes("wheeler") || vk.includes("ත්‍රිරෝද")) {
    if (lang === "en") return "Three-wheeler 🛺";
    return "ත්‍රිරෝද රථය (Three-wheeler) 🛺";
  }
  if (vk.includes("van") || vk.includes("kdh") || vk.includes("වෑන්")) {
    if (lang === "en") return "Van 🚐";
    return "වෑන් (Van) 🚐";
  }
  if (vk.includes("lorry") || vk.includes("truck") || vk.includes("ලොරි")) {
    if (lang === "en") return "Lorry 🚚";
    return "ලොරි (Lorry) 🚚";
  }
  if (vk.includes("bus") || vk.includes("බස්")) {
    if (lang === "en") return "Bus 🚌";
    return "බස් (Bus) 🚌";
  }
  if (vk.includes("car") || vk.includes("කාර්")) {
    if (lang === "en") return "Car 🚗";
    return "කාර් (Car) 🚗";
  }
  return vehicleKey;
}

export function getBookingSummaryCard(data: any, lang: SupportedLanguage, isDelivery = false): string {
  const isScheduled = data.booking_type === "schedule" && data.scheduled_time;
  const pickup = formatLocationLinkForCustomer(data.pickup_address || data.pickup_text, data.pickup_coords);
  const dropoff = formatLocationLinkForCustomer(data.dropoff_address || data.dropoff_text, data.dropoff_coords);

  const baseVehicleName = getVehicleLocalizedName(data.vehicle_key || data.vehicle_name || "car", lang);
  const vehicleText = data.vehicle_model?.name
    ? `${baseVehicleName} (${data.vehicle_model.name})`
    : baseVehicleName;

  const districtLine = data.district_village || data.district
    ? `🏘️ *${lang === "en" ? "District & Village" : "දිස්ත්‍රික්කය සහ නගරය"}:* ${data.district_village || data.district}\n`
    : "";

  const totalFare = Number(data.total_fare || 0);
  const extraKmRate = Number(data.per_km_rate) > 0 ? Math.round(Number(data.per_km_rate)) : 120;

  let routeBlockEn = `📍 *Pickup Location:*\n${pickup}\n🏁 *Drop-off Location:*\n${dropoff}\n`;
  let routeBlockSi = `📍 *ආරම්භක ස්ථානය (Pickup):*\n${pickup}\n🏁 *ගමනාන්තය (Drop-off):*\n${dropoff}\n`;
  if (data.is_multi_stop && Array.isArray(data.route_legs) && data.route_legs.length > 0) {
    const legLines = data.route_legs.map((l: any, i: number) =>
      l.isReturnLeg || l.is_return_leg
        ? `   ↩️ Return: ${l.from} → ${l.to} (${l.distanceKm ?? l.distance_km} km)`
        : `   ${i + 1}. ${l.from} → ${l.to} (${l.distanceKm ?? l.distance_km} km)`
    ).join("\n");
    routeBlockEn = `📍 *Pickup:* ${data.pickup_text || pickup}\n🗺️ *Multi-Stop Route (${(data.stops || []).length} Stops):*\n${legLines}\n`;
    routeBlockSi = `📍 *ආරම්භක ස්ථානය:* ${data.pickup_text || pickup}\n🗺️ *බහු-නැවතුම් ගමන් මාර්ගය (${(data.stops || []).length} Stops):*\n${legLines}\n`;
  }

  const paxLineEn = data.pax ? `👥 *Passengers:* ${data.pax}\n` : "";
  const paxLineSi = data.pax ? `👥 *මගීන් සංඛ්‍යාව:* ${data.pax}\n` : "";
  const acLineEn = data.is_ac === true ? `❄️ *A/C:* Yes (A/C)\n` : data.is_non_ac === true ? `💨 *A/C:* Non-A/C\n` : "";
  const acLineSi = data.is_ac === true ? `❄️ *වායුසමීකරණය:* A/C\n` : data.is_non_ac === true ? `💨 *වායුසමීකරණය:* Non-A/C\n` : "";
  const returnLineEn = data.return_date ? `📅 *Return / Duration:* ${data.return_date}\n` : "";
  const returnLineSi = data.return_date ? `📅 *ආපසු එන දිනය / දින ගණන:* ${data.return_date}\n` : "";

  if (lang === "en") {
    const timingHeader = isScheduled ? `📅 *Long Distance Trip (Schedule):* ${data.scheduled_time}\n` : `⚡ *Short Distance Trip (Short Trip)*\n`;
    const extraKmLine = isDelivery ? "" : `➕ *Extra KM Rate:* 1 KM = LKR ${extraKmRate.toLocaleString("en-US", { minimumFractionDigits: 2 })}\n`;
    const disclaimer = isDelivery ? "" : `\n──────────────────────\n💡 *Note:* Through this, you can get a rough idea of your trip fare. Our team will send you the exact fare via WhatsApp based on your trip distance, including special discounts.\n\n⚠️ *Important Notice:*\n• The fare stated here is only for the vehicle according to the distance between the cities you provided. If the vehicle is driven beyond the package distance at the destination, Extra KM charges will be applied at the rate above.\n• Expressway toll ticket charges are not included and must be paid by the passenger.\n• If waiting exceeds 1 hour, additional waiting charges apply from the 2nd hour.\n\n👉 *If you agree, please type Yes to confirm.*`;
    return `📋 *Booking Summary*\n━━━━━━━━━━━━━━━━━━━━\n${timingHeader}${returnLineEn}👤 *Name:* ${data.customer_name}\n📱 *Contact:* ${data.customer_phone}\n🚗 *Vehicle:* ${vehicleText}\n${paxLineEn}${acLineEn}${districtLine}${routeBlockEn}${isDelivery ? `📦 *Items:* ${data.delivery_items}\n` : `🔄 *Trip Type:* ${data.trip_type === "round_trip" ? "Round Trip (Up & Down)" : "One-Way"}\n`}🛣️ *Distance:* ${data.distance_text}\n💰 *Total Fare:* LKR ${totalFare.toLocaleString("en-US", { minimumFractionDigits: 2 })}\n${extraKmLine}${disclaimer}\n━━━━━━━━━━━━━━━━━━━━`;
  }

  const timingHeader = isScheduled ? `📅 *දුර ගමනක් (Schedule):* ${data.scheduled_time}\n` : `⚡ *ලග ගමනක් (Short Trip)*\n`;
  const extraKmLine = isDelivery ? "" : `➕ *අමතර කි.මී. (Extra KM) ගාස්තුව:* 1 KM = LKR ${extraKmRate.toLocaleString("en-US", { minimumFractionDigits: 2 })}\n`;
  const disclaimer = isDelivery ? "" : `\n──────────────────────\n💡 *සටහන:* ඔබට මෙමඟින් ඔබගේ ගමන් ගාස්තු පිළිබඳව දළ අදහසක් ලබාගත හැක. අපගේ කණ්ඩායම විසින් නිවැරදි ගමන් ගාස්තුව ඔබගේ ගමනට ඇති දුර අනුව විශේෂ වට්ටම්ද ඇතුළුව WhatsApp මගින් එවනු ඇත.\n\n⚠️ *සැලකිය යුතුයි:*\n• මෙහි සදහන් වන්නේ ඔබ ලබාදුන් නගර අතර දුර සදහා වාහනයට අදාල මුදල පමනක් වන අතර පැකේජයේ දුරට වඩා දුරක් ගමනාන්තයේදී වාහනය දාවනයවී ඇත්නම් එම දුරට Extra KM ගාස්තු අයකෙරේ.\n• අධිවේගී මාර්ග (Expressway) භාවිතා කරන්නේ නම්, ටිකට්පත් ගාස්තු මගියා විසින් දැරිය යුතුය.\n• පැය 1කට වඩා රැඳී සිටින්නේ නම්, දෙවන පැයේ සිට අමතර පොරොත්තු ගාස්තු (Waiting Charges) අය කෙරේ.\n\n👉 *එකගනම් Yes ලෙස ටයිප් කර අනුමත කරන්න.*`;
  return `📋 *වෙන්කිරීමේ විස්තරය (Booking Summary)*\n━━━━━━━━━━━━━━━━━━━━\n${timingHeader}${returnLineSi}👤 *නම:* ${data.customer_name}\n📱 *දුරකථන:* ${data.customer_phone}\n🚗 *වාහනය:* ${vehicleText}\n${paxLineSi}${acLineSi}${districtLine}${routeBlockSi}${isDelivery ? `📦 *භාණ්ඩ:* ${data.delivery_items}\n` : `🔄 *ගමන් වර්ගය:* ${data.trip_type === "round_trip" ? "යාමට සහ ඒමට (Round Trip)" : "යාමට පමණක් (One-Way)"}\n`}🛣️ *දුර:* ${data.distance_text}\n💰 *ගාස්තුව:* LKR ${totalFare.toLocaleString("en-US", { minimumFractionDigits: 2 })}\n${extraKmLine}${disclaimer}\n━━━━━━━━━━━━━━━━━━━━`;
}

export function getBookingSuccessMessage(orderCode: string, lang: SupportedLanguage, category: string = ""): string {
  const code = (orderCode || "").toUpperCase();
  const cat = (category || "").toLowerCase();
  const isRent = cat.includes("rent") || code.startsWith("RNT");
  const isDelivery = cat.includes("delivery") || code.startsWith("DEL");

  if (isRent) {
    if (lang === "en") {
      return `✅ *Your booking has been successfully confirmed!*\n\n🏷️ *Order Code:* *${orderCode}*\n\nOur agent will contact you shortly with the vehicle photos and pricing details.\n• To return to Main Menu at any time, type *Menu*\n• To cancel, type *Cancel*\n\nThank you! We are very glad you chose our service. 🚗`;
    }
    return `✅ *ඔබගේ Booking එක සාර්ථකව තහවුරු කරන ලදී!*\n\n🏷️ *Order Code:* *${orderCode}*\n\nඅපගේ නියෝජිතයෙකු (Agent) ඉක්මනින් ඔබව සම්බන්ධ කරගෙන, වාහනයේ ඡායාරූප සහ මිල ගණන් පිළිබඳ විස්තර ලබා දෙනු ඇත.\n• මුල් මෙනුවට යාමට *Menu* ලෙස Type කරන්න.\n• Cancel කිරීමට අවශ්‍ය නම් *Cancel* ලෙස Type කරන්න.\n\nස්තූතියි! අපගේ සේවාව තෝරා ගැනීම පිළිබඳව ඉතාමත් සතුටුයි. 🚗`;
  }

  if (isDelivery) {
    if (lang === "en") {
      return `✅ *Your delivery order has been successfully confirmed!*\n\n🏷️ *Order Code:* *${orderCode}*\n\nOur delivery driver will contact you shortly.\n• To return to Main Menu, type *Menu*\n• To cancel, type *Cancel*\n\nThank you for choosing Central Delivery! 📦`;
    }
    return `✅ *ඔබගේ Delivery ඇණවුම සාර්ථකව තහවුරු කරන ලදී!*\n\n🏷️ *Order Code:* *${orderCode}*\n\nඅපගේ ඩිලිවරි රියදුරු ඔබව ඉක්මනින් සම්බන්ධ කරගනු ඇත.\n• මුල් මෙනුවට යාමට *Menu* ලෙස Type කරන්න.\n• Cancel කිරීමට අවශ්‍ය නම් *Cancel* ලෙස Type කරන්න.\n\nස්තූතියි! 📦`;
  }

  if (lang === "en") {
    return `✅ *Your booking has been successfully confirmed!*\n\n🏷️ *Order Code:* *${orderCode}*\n\nOur driver/provider will contact you shortly.\n• To return to Main Menu at any time, type *Menu*\n• To cancel, type *Cancel*\n\nThank you for choosing Central Cabs & Services! 🚕`;
  }
  return `✅ *ඔබගේ Booking එක සාර්ථකව තහවුරු කරන ලදී!*\n\n🏷️ *Order Code:* *${orderCode}*\n\nළඟම සිටින රියදුරු මහතා ඔබව ඉක්මනින් සම්බන්ධ කරගනු ඇත.\n• මුල් මෙනුවට යාමට ඕනෑම වේලාවක *Menu* ලෙස Type කරන්න.\n• ගමන Cancel කිරීමට අවශ්‍ය නම් *Cancel* ලෙස Type කරන්න.\n\nස්තූතියි! අපගේ සේවාව තෝරා ගැනීම පිළිබඳව ඉතාමත් සතුටුයි. 🚕`;
}

export function getCancellationSuccessMessage(orderCode: string, lang: SupportedLanguage): string {
  if (lang === "en") {
    return `✅ Your booking (*${orderCode || ""}*) has been successfully cancelled.`;
  }
  return `✅ ඔබගේ Order එක (*${orderCode || ""}*) සාර්ථකව Cancel කරන ලදී.`;
}
