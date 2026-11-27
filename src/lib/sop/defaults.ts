/**
 * Starting SOPs ("What to do if…"). Created for a property the first time anyone opens the
 * SOP library; from then on the Owner edits them in Admin → SOPs. They are deliberately
 * generic: the Owner should adjust names, numbers and rules to the property.
 *
 * callWho: `role` resolves to that person's phone from the staff list (MANAGER / OWNER_ADMIN)
 * or to the guest's phone when the SOP is opened from a booking (GUEST); `phone` is fixed.
 * actions: what the app offers as buttons (see ACTIONS in src/lib/sop/actions.ts).
 */
export type CallWho = { label: string; labelHi?: string; role?: "MANAGER" | "OWNER_ADMIN" | "GUEST"; phone?: string };
export type SopSeed = {
  key: string; titleEn: string; titleHi: string; stepsEn: string[]; stepsHi: string[];
  callWho: CallWho[]; actions: string[]; roles: ("HOUSEKEEPING" | "KITCHEN" | "MANAGER")[];
};

const MANAGER: CallWho = { label: "Manager", labelHi: "मैनेजर", role: "MANAGER" };
const OWNER: CallWho = { label: "Owner", labelHi: "मालिक", role: "OWNER_ADMIN" };
const GUEST: CallWho = { label: "Guest", labelHi: "मेहमान", role: "GUEST" };

export const DEFAULT_SOPS: SopSeed[] = [
  {
    key: "guest-early", titleEn: "Guest arrives early", titleHi: "मेहमान जल्दी आ गए",
    stepsEn: [
      "Greet them, offer water and a seat in the common area.",
      "Check if their home is ready (Rooms). If it is, you may check them in.",
      "If it is not ready, tell them the check-in time and how long cleaning will take. Store luggage if they want.",
      "Early check-in may be charged: ask the manager before promising anything.",
      "Note the arrival time in the check-in screen.",
    ],
    stepsHi: [
      "स्वागत करें, पानी दें और बैठने की जगह दिखाएँ।",
      "देखें कि उनका कमरा तैयार है या नहीं (Rooms)। तैयार हो तो चेक-इन कर सकते हैं।",
      "तैयार न हो तो चेक-इन का समय और सफ़ाई में लगने वाला समय बताएँ। चाहें तो सामान रखवा लें।",
      "जल्दी चेक-इन का पैसा लग सकता है: कुछ भी वादा करने से पहले मैनेजर से पूछें।",
      "चेक-इन स्क्रीन में आने का समय लिखें।",
    ],
    callWho: [MANAGER, GUEST], actions: ["checkin", "alert-manager"], roles: ["HOUSEKEEPING", "MANAGER"],
  },
  {
    key: "guest-late", titleEn: "Guest arrives late (or hasn't arrived)", titleHi: "मेहमान देर से आ रहे हैं / नहीं पहुँचे",
    stepsEn: [
      "Call the guest (button below) and ask for their new arrival time.",
      "If they are coming late at night, keep the gate light on and your phone with you.",
      "Tell the kitchen if dinner should be held or packed.",
      "If you can't reach them two hours after the expected time, tell the manager.",
    ],
    stepsHi: [
      "मेहमान को फ़ोन करें (नीचे बटन) और नया पहुँचने का समय पूछें।",
      "रात को देर से आ रहे हों तो गेट की लाइट जलाकर रखें और फ़ोन अपने पास रखें।",
      "किचन को बताएँ कि खाना रोककर रखना है या पैक करना है।",
      "तय समय के दो घंटे बाद भी बात न हो पाए तो मैनेजर को बताएँ।",
    ],
    callWho: [GUEST, MANAGER], actions: ["alert-manager"], roles: ["HOUSEKEEPING", "MANAGER", "KITCHEN"],
  },
  {
    key: "headcount", titleEn: "More or fewer guests than booked", titleHi: "बुकिंग से ज़्यादा या कम मेहमान",
    stepsEn: [
      "Count everyone politely at check-in, including children.",
      "Enter the actual number in the check-in screen. The app works out the extra-guest charge and tells the manager.",
      "Never allow more people than the home's maximum. Call the manager if they insist.",
      "If fewer guests came, enter that too: the kitchen is told. Refunds are the manager's decision.",
      "Collect the extra charge now, or tell the guest it will be on the final bill.",
    ],
    stepsHi: [
      "चेक-इन पर बच्चों समेत सबको विनम्रता से गिनें।",
      "चेक-इन स्क्रीन में असली संख्या डालें। ऐप ज़्यादा मेहमानों का चार्ज खुद जोड़ देगा और मैनेजर को बताएगा।",
      "कमरे की अधिकतम संख्या से ज़्यादा लोगों को कभी न ठहराएँ। ज़िद करें तो मैनेजर को फ़ोन करें।",
      "कम मेहमान आए हों तो वह भी डालें: किचन को पता चल जाएगा। पैसे वापसी का फ़ैसला मैनेजर करेंगे।",
      "ज़्यादा का पैसा अभी लें, या बताएँ कि यह आख़िरी बिल में जुड़ेगा।",
    ],
    callWho: [MANAGER], actions: ["headcount", "payment"], roles: ["HOUSEKEEPING", "MANAGER"],
  },
  {
    key: "balance-unpaid", titleEn: "Balance not paid", titleHi: "बाकी पैसा नहीं दिया",
    stepsEn: [
      "Show the guest the amount to collect on the check-in screen.",
      "Take cash or UPI. For UPI, check the money has arrived and type the UTR number.",
      "Record it in the app straight away. Give cash to the manager at closing.",
      "If they can't pay now, don't argue: call the manager, who decides whether to check them in.",
    ],
    stepsHi: [
      "चेक-इन स्क्रीन पर लेने वाली रकम मेहमान को दिखाएँ।",
      "नकद या UPI लें। UPI में पैसा आया है यह देखें और UTR नंबर लिखें।",
      "तुरंत ऐप में दर्ज करें। नकद शाम को मैनेजर को दें।",
      "अभी न दे पाएँ तो बहस न करें: मैनेजर को फ़ोन करें, चेक-इन का फ़ैसला वही करेंगे।",
    ],
    callWho: [MANAGER], actions: ["payment", "alert-manager"], roles: ["HOUSEKEEPING", "MANAGER"],
  },
  {
    key: "extras-on-the-spot", titleEn: "Guest wants extra meals or add-ons", titleHi: "मेहमान को अतिरिक्त खाना या ऐड-ऑन चाहिए",
    stepsEn: [
      "Check with the kitchen that they can make it, and by when.",
      "Add it in the app (Extras) so the price comes from the list and it goes on the bill.",
      "Extra meals: enter how many people; the kitchen gets an alert.",
      "Tell the guest the price before confirming.",
    ],
    stepsHi: [
      "किचन से पूछें कि बन सकता है या नहीं, और कब तक।",
      "ऐप में (Extras) जोड़ें ताकि दाम लिस्ट से आए और बिल में जुड़े।",
      "अतिरिक्त खाना: कितने लोग, यह डालें; किचन को अलर्ट जाएगा।",
      "पक्का करने से पहले मेहमान को दाम बताएँ।",
    ],
    callWho: [MANAGER], actions: ["extra"], roles: ["HOUSEKEEPING", "KITCHEN", "MANAGER"],
  },
  {
    key: "early-checkout", titleEn: "Guest leaves early", titleHi: "मेहमान जल्दी जा रहे हैं",
    stepsEn: [
      "Do the normal check-out: inspection, damages, deposit.",
      "Unused nights are not refunded unless the manager says so.",
      "Tell the kitchen to cancel the remaining meals (checking out does this).",
      "Tell the manager the reason, if the guest gave one.",
    ],
    stepsHi: [
      "सामान्य चेक-आउट करें: जाँच, नुकसान, डिपॉज़िट।",
      "बचे हुए दिनों का पैसा वापस नहीं होता, जब तक मैनेजर न कहें।",
      "बचा हुआ खाना रद्द हो जाता है (चेक-आउट करने से)।",
      "मेहमान ने कारण बताया हो तो मैनेजर को बताएँ।",
    ],
    callWho: [MANAGER], actions: ["checkout", "alert-manager"], roles: ["HOUSEKEEPING", "MANAGER"],
  },
  {
    key: "damage", titleEn: "Something is damaged", titleHi: "कुछ टूट-फूट हुई है",
    stepsEn: [
      "Make it safe first (broken glass, water, wiring).",
      "Take clear photos before moving anything.",
      "Report it in the app with the photos and an estimated cost.",
      "Tell the guest calmly; the cost can come out of the security deposit at check-out.",
      "If it needs a repair person, tell the manager.",
    ],
    stepsHi: [
      "पहले जगह सुरक्षित करें (टूटा काँच, पानी, बिजली के तार)।",
      "कुछ भी हटाने से पहले साफ़ फ़ोटो लें।",
      "फ़ोटो और अंदाज़न ख़र्च के साथ ऐप में दर्ज करें।",
      "मेहमान को शांति से बताएँ; ख़र्च चेक-आउट पर डिपॉज़िट से कट सकता है।",
      "मरम्मत वाले की ज़रूरत हो तो मैनेजर को बताएँ।",
    ],
    callWho: [MANAGER], actions: ["incident:DAMAGE"], roles: ["HOUSEKEEPING", "MANAGER"],
  },
  {
    key: "noise-rules", titleEn: "Noise or house-rule violation", titleHi: "शोर या घर के नियम तोड़ना",
    stepsEn: [
      "Speak politely to the guest who booked; remind them of the house rule.",
      "Never argue or touch anyone. If it continues, call the manager.",
      "Record what happened and the time in the app.",
      "If anyone is unsafe, call the police (112).",
    ],
    stepsHi: [
      "बुकिंग करने वाले मेहमान से विनम्रता से बात करें; घर का नियम याद दिलाएँ।",
      "कभी बहस न करें, किसी को हाथ न लगाएँ। न रुके तो मैनेजर को फ़ोन करें।",
      "क्या हुआ और कब, ऐप में दर्ज करें।",
      "किसी की सुरक्षा ख़तरे में हो तो पुलिस (112) को फ़ोन करें।",
    ],
    callWho: [MANAGER, { label: "Police", labelHi: "पुलिस", phone: "112" }], actions: ["incident:NOISE_RULES"], roles: ["HOUSEKEEPING", "KITCHEN", "MANAGER"],
  },
  {
    key: "power-water", titleEn: "Power or water outage", titleHi: "बिजली या पानी बंद",
    stepsEn: [
      "Check the main switch / MCB and the generator or inverter.",
      "For water, check the tank level and the motor switch.",
      "Tell guests what happened and how long it may take. Give torches or candles if needed.",
      "Record it in the app. Call the manager if it isn't fixed in 30 minutes.",
    ],
    stepsHi: [
      "मेन स्विच / MCB और जनरेटर या इन्वर्टर देखें।",
      "पानी के लिए टंकी का लेवल और मोटर का स्विच देखें।",
      "मेहमानों को बताएँ क्या हुआ और कितना समय लगेगा। ज़रूरत हो तो टॉर्च या मोमबत्ती दें।",
      "ऐप में दर्ज करें। 30 मिनट में ठीक न हो तो मैनेजर को फ़ोन करें।",
    ],
    callWho: [MANAGER], actions: ["incident:POWER", "incident:WATER"], roles: ["HOUSEKEEPING", "KITCHEN", "MANAGER"],
  },
  {
    key: "medical", titleEn: "Medical emergency", titleHi: "मेडिकल इमरजेंसी",
    stepsEn: [
      "Call an ambulance (108) at once if someone is unconscious, not breathing well, bleeding heavily or has chest pain.",
      "Stay with the person. Don't give medicine unless they already take it.",
      "Call the manager and the guest's family member on the booking.",
      "Keep the gate open and the road clear for the ambulance.",
      "Record what happened in the app afterwards.",
    ],
    stepsHi: [
      "कोई बेहोश हो, साँस ठीक न ले रहा हो, ज़्यादा ख़ून बह रहा हो या सीने में दर्द हो तो तुरंत एम्बुलेंस (108) बुलाएँ।",
      "उस व्यक्ति के साथ रहें। दवा न दें, जब तक वह पहले से न लेते हों।",
      "मैनेजर और बुकिंग वाले मेहमान को फ़ोन करें।",
      "एम्बुलेंस के लिए गेट खुला और रास्ता साफ़ रखें।",
      "बाद में ऐप में दर्ज करें कि क्या हुआ।",
    ],
    callWho: [{ label: "Ambulance", labelHi: "एम्बुलेंस", phone: "108" }, MANAGER, OWNER, GUEST], actions: ["incident:MEDICAL"], roles: ["HOUSEKEEPING", "KITCHEN", "MANAGER"],
  },
  {
    key: "same-day-cancel", titleEn: "Same-day cancellation or no-show", titleHi: "उसी दिन रद्द या मेहमान नहीं आए",
    stepsEn: [
      "If the guest calls to cancel, tell them the manager will confirm what happens to their money. Don't promise a refund.",
      "If nobody arrives, call the guest twice, an hour apart.",
      "Tell the manager. Only the manager marks the booking as cancelled or no-show.",
      "Tell the kitchen to stop cooking for this booking.",
    ],
    stepsHi: [
      "मेहमान रद्द करने के लिए फ़ोन करें तो बताएँ कि पैसे के बारे में मैनेजर बताएँगे। पैसे वापसी का वादा न करें।",
      "कोई न आए तो मेहमान को एक घंटे के अंतर पर दो बार फ़ोन करें।",
      "मैनेजर को बताएँ। रद्द या नो-शो सिर्फ़ मैनेजर करेंगे।",
      "किचन को इस बुकिंग का खाना बंद करने को कहें।",
    ],
    callWho: [GUEST, MANAGER], actions: ["alert-manager"], roles: ["HOUSEKEEPING", "KITCHEN", "MANAGER"],
  },
];
