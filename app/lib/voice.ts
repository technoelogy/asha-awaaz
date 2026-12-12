// ASHA Awaaz — voice read-back helpers (the "voice confirm" layer).
//
// The ASHA worker never reads a screen under pressure — the confirmed note is
// spoken back to her in Hindi so she can verify by ear. Uses the browser
// SpeechSynthesis API (hi-IN voice when available). Guarded for SSR + for
// browsers without a Hindi voice (falls back to default voice).
"use client";

import {
  VisitNote,
  FieldName,
  fieldsForCohort,
  dangerSignNames,
  dangerSignStatus,
} from "./schema";

export function speechSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

// Some TTS voices don't treat ":", "—", "," or a mid-sentence "?" as a pause
// — they read the character name aloud instead ("colon", "comma", "question
// mark"). The one mark that's read as a pause across every voice we've hit so
// far is "।", the Devanagari full stop already used between fields below —
// so every other separator collapses to that, instead of to Western
// punctuation a given voice might spell out by name.
function ttsSafe(text: string): string {
  return text
    .replace(/:/g, "।")
    .replace(/—/g, "।")
    .replace(/,/g, "।")
    .replace(/\?(?!\s*$)/g, "।")
    .replace(/।+/g, "।");
}

// The Web Speech API exposes no gender field on a voice — only a name, which
// varies by OS/browser. We match known male voice names across Chrome/Edge/
// Windows/Android Hindi packs and exclude them, so the read-back never picks
// a male voice. Known female names are preferred when present, but any
// non-male-named Hindi voice is accepted over falling back to "no match."
const MALE_VOICE_NAME = /madhur|hemant|ravi|rishi|prabhat|male/i;
const FEMALE_VOICE_NAME = /swara|heera|lekha|kalpana|female/i;

// Chrome loads its voice list asynchronously in the background — right after
// a page load (or hard refresh), getVoices() can return an EMPTY array for a
// short window before the real list is ready. Every earlier fix here patched
// the name-matching logic, but if the list is empty there's nothing to match,
// and Chrome silently falls back to its system default voice (English, often
// male) — which is exactly the "still male" bug reported after a refresh.
// This caches the list once it loads and refreshes it on the browser's own
// "voiceschanged" event, so a call made before that event still gets voices
// as soon as they're ready instead of guessing with nothing.
let cachedVoices: SpeechSynthesisVoice[] = [];
let voicesListenerAttached = false;

function ensureVoicesLoading(): void {
  if (!speechSupported()) return;
  cachedVoices = window.speechSynthesis.getVoices();
  if (!voicesListenerAttached) {
    voicesListenerAttached = true;
    window.speechSynthesis.onvoiceschanged = () => {
      cachedVoices = window.speechSynthesis.getVoices();
    };
  }
}
if (typeof window !== "undefined") ensureVoicesLoading();

function pickHindiVoice(): SpeechSynthesisVoice | null {
  if (!speechSupported()) return null;
  const voices = cachedVoices.length ? cachedVoices : window.speechSynthesis.getVoices();
  const hindi = voices.filter(
    (v) => v.lang === "hi-IN" || v.lang?.startsWith("hi"),
  );
  const notMale = hindi.filter((v) => !MALE_VOICE_NAME.test(v.name));
  return (
    notMale.find((v) => FEMALE_VOICE_NAME.test(v.name)) ||
    notMale[0] ||
    hindi[0] ||
    null
  );
}

export type SpeakCallbacks = { onStart?: () => void; onEnd?: () => void };

function fireSpeak(text: string, cb?: SpeakCallbacks): void {
  // Chrome has a known bug where speak() called in the same tick right after
  // cancel() can be silently dropped — no error, no sound, utterance just
  // never starts. Only cancel when something is actually in progress, and
  // fire the new utterance a tick later so Chrome's internal queue has time
  // to clear first.
  const wasBusy = window.speechSynthesis.speaking || window.speechSynthesis.pending;
  if (wasBusy) window.speechSynthesis.cancel();
  setTimeout(
    () => {
      const u = new SpeechSynthesisUtterance(ttsSafe(text));
      const voice = pickHindiVoice();
      // TEMP debug: confirms at the moment of speaking which voice actually
      // fired, and how many Hindi voices were known about at that moment, so
      // a reported "still male" (or "nothing audible") can be checked against
      // real data. Remove once the voice choice is confirmed fixed.
      console.log(
        "[ASHA voice] speaking with:",
        voice?.name,
        voice?.lang,
        "| local:",
        voice?.localService,
        "| voices known:",
        cachedVoices.length,
      );
      if (voice) u.voice = voice;
      u.lang = "hi-IN";
      u.rate = 0.95;
      u.onstart = () => cb?.onStart?.();
      u.onend = () => cb?.onEnd?.();
      u.onerror = (e) => {
        console.error("[ASHA voice] speechSynthesis error:", e.error);
        cb?.onEnd?.();
      };
      window.speechSynthesis.speak(u);
    },
    wasBusy ? 50 : 0,
  );
}

// cb, when given, fires onStart the instant audio actually begins and onEnd
// when it stops (success, error, or interruption) — lets a caller show a
// "she's speaking now" indicator instead of a silent button tap that gives
// no sign anything happened.
export function speak(text: string, cb?: SpeakCallbacks): void {
  if (!speechSupported() || !text) return;
  ensureVoicesLoading();
  if (cachedVoices.length > 0) {
    fireSpeak(text, cb);
    return;
  }
  // Voices not loaded yet — wait for them (or give up after 600ms, so a
  // browser that never fires voiceschanged doesn't go silent) instead of
  // speaking immediately with nothing to pick from.
  let fired = false;
  const onReady = () => {
    if (fired) return;
    fired = true;
    cachedVoices = window.speechSynthesis.getVoices();
    fireSpeak(text, cb);
  };
  window.speechSynthesis.addEventListener("voiceschanged", onReady, { once: true });
  setTimeout(onReady, 600);
}

export function stopSpeaking(): void {
  if (speechSupported()) window.speechSynthesis.cancel();
}

// --- field labels (Hindi + English) — every field, both cohorts -----------

const FIELD_LABEL_HI: Record<FieldName, string> = {
  name: "नाम",
  age: "उम्र",
  gestational_week: "गर्भावस्था सप्ताह",
  bp_status: "बी पी",
  iron_compliance: "आयरन की गोली",
  in_school: "स्कूल",
  periods_started: "माहवारी शुरू",
  period_pattern: "माहवारी कैसी",
  menstrual_hygiene: "पैड / कपड़ा",
  ifa_compliance: "आयरन (ब्लू गोली)",
  albendazole: "कृमि की दवा",
  pallor: "पीलापन / कमज़ोरी",
  nutrition: "पोषण",
  marriage_pressure: "शादी का दबाव",
  follow_up: "फ़ॉलो अप",
};

export const FIELD_LABEL_EN: Record<FieldName, string> = {
  name: "Name",
  age: "Age",
  gestational_week: "Gestational week",
  bp_status: "BP",
  iron_compliance: "Iron tablets",
  in_school: "In school",
  periods_started: "Periods started",
  period_pattern: "Period pattern",
  menstrual_hygiene: "Menstrual hygiene",
  ifa_compliance: "IFA (blue tablet)",
  albendazole: "Deworming",
  pallor: "Pallor / weakness",
  nutrition: "Nutrition",
  marriage_pressure: "Marriage pressure",
  follow_up: "Follow-up",
};

// Hindi value phrasing per field (for display + read-back). Returns a short
// human phrase, or "नहीं बताया" when unset.
export function fieldValueHi(note: VisitNote, field: FieldName): string {
  const UNSET = "नहीं बताया";
  const a = note.adolescent;
  switch (field) {
    case "name":
      return note.beneficiary.name ?? UNSET;
    case "age":
      return note.beneficiary.age.value != null
        ? `${note.beneficiary.age.value} साल`
        : UNSET;
    case "gestational_week":
      return note.beneficiary.gestational_week != null
        ? `${note.beneficiary.gestational_week} सप्ताह`
        : UNSET;
    case "bp_status":
      return note.assessment.bp_status
        ? { normal: "सामान्य", high: "ज़्यादा", low: "कम", not_measured: "नहीं नापा" }[
            note.assessment.bp_status
          ]
        : UNSET;
    case "iron_compliance":
      return note.assessment.iron_compliance
        ? { taking: "ले रही है", not_taking: "नहीं ले रही", partial: "कभी-कभी" }[
            note.assessment.iron_compliance
          ]
        : UNSET;
    case "in_school":
      return a.in_school
        ? { studying: "स्कूल जाती है", dropped_out: "स्कूल छूट गया" }[a.in_school]
        : UNSET;
    case "periods_started":
      return a.periods_started
        ? { yes: "हाँ", no: "नहीं" }[a.periods_started]
        : UNSET;
    case "period_pattern":
      return a.period_pattern
        ? { regular: "नियमित", irregular: "अनियमित", very_heavy: "बहुत ज़्यादा" }[
            a.period_pattern
          ]
        : UNSET;
    case "menstrual_hygiene":
      return a.menstrual_hygiene
        ? { sanitary_pad: "सैनिटरी पैड", cloth: "कपड़ा", other: "अन्य" }[
            a.menstrual_hygiene
          ]
        : UNSET;
    case "ifa_compliance":
      return a.ifa_compliance
        ? { taking: "ले रही है", not_taking: "नहीं ले रही", partial: "कभी-कभी" }[
            a.ifa_compliance
          ]
        : UNSET;
    case "albendazole":
      return a.albendazole
        ? { taken: "ली है", not_taken: "नहीं ली" }[a.albendazole]
        : UNSET;
    case "pallor":
      return a.pallor === "present" ? "है" : a.pallor === "absent" ? "नहीं" : UNSET;
    case "nutrition":
      return a.nutrition
        ? { normal: "ठीक", thin: "दुबली", not_measured: "नहीं नापा" }[a.nutrition]
        : UNSET;
    case "marriage_pressure":
      return a.marriage_pressure === "present"
        ? "है"
        : a.marriage_pressure === "absent"
          ? "नहीं"
          : UNSET;
    case "follow_up":
      return note.follow_up.needed == null
        ? UNSET
        : note.follow_up.needed
          ? "ज़रूरी है"
          : "ज़रूरी नहीं";
  }
}

// English value phrasing per field, for on-screen display (the spoken
// read-back stays Hindi). Returns "Not said" when unset.
export function fieldValueEn(note: VisitNote, field: FieldName): string {
  const UNSET = "Not said";
  const a = note.adolescent;
  switch (field) {
    case "name":
      return note.beneficiary.name ?? UNSET;
    case "age":
      return note.beneficiary.age.value != null ? `${note.beneficiary.age.value} years` : UNSET;
    case "gestational_week":
      return note.beneficiary.gestational_week != null ? `Week ${note.beneficiary.gestational_week}` : UNSET;
    case "bp_status":
      return note.assessment.bp_status
        ? { normal: "Normal", high: "High", low: "Low", not_measured: "Not measured" }[note.assessment.bp_status]
        : UNSET;
    case "iron_compliance":
      return note.assessment.iron_compliance
        ? { taking: "Taking", not_taking: "Not taking", partial: "Sometimes" }[note.assessment.iron_compliance]
        : UNSET;
    case "in_school":
      return a.in_school ? { studying: "In school", dropped_out: "Dropped out" }[a.in_school] : UNSET;
    case "periods_started":
      return a.periods_started ? { yes: "Yes", no: "No" }[a.periods_started] : UNSET;
    case "period_pattern":
      return a.period_pattern
        ? { regular: "Regular", irregular: "Irregular", very_heavy: "Very heavy" }[a.period_pattern]
        : UNSET;
    case "menstrual_hygiene":
      return a.menstrual_hygiene
        ? { sanitary_pad: "Sanitary pad", cloth: "Cloth", other: "Other" }[a.menstrual_hygiene]
        : UNSET;
    case "ifa_compliance":
      return a.ifa_compliance
        ? { taking: "Taking", not_taking: "Not taking", partial: "Sometimes" }[a.ifa_compliance]
        : UNSET;
    case "albendazole":
      return a.albendazole ? { taken: "Taken", not_taken: "Not taken" }[a.albendazole] : UNSET;
    case "pallor":
      return a.pallor === "present" ? "Yes" : a.pallor === "absent" ? "No" : UNSET;
    case "nutrition":
      return a.nutrition ? { normal: "Normal", thin: "Thin", not_measured: "Not measured" }[a.nutrition] : UNSET;
    case "marriage_pressure":
      return a.marriage_pressure === "present" ? "Yes" : a.marriage_pressure === "absent" ? "No" : UNSET;
    case "follow_up":
      return note.follow_up.needed == null ? UNSET : note.follow_up.needed ? "Needed" : "Not needed";
  }
}

// English labels for danger signs, both cohorts (on-screen; Hindi stays for audio).
export const DANGER_LABEL_EN: Record<string, string> = {
  severe_headache: "Severe headache",
  blurred_vision: "Blurred vision",
  swelling: "Swelling of hands/face",
  bleeding: "Bleeding",
  reduced_fetal_movement: "Baby moving less",
  severe_pallor: "Severe pallor",
  breathlessness: "Breathlessness",
  heavy_bleeding: "Heavy bleeding",
};

// Hindi labels for danger signs, both cohorts.
export const DANGER_LABEL_HI: Record<string, string> = {
  // pregnant (HRP)
  severe_headache: "तेज़ सिरदर्द",
  blurred_vision: "धुंधला दिखना",
  swelling: "हाथ/मुँह सूजन",
  bleeding: "खून आना",
  reduced_fetal_movement: "बच्चे की हलचल कम",
  // adolescent (severe anaemia / bleeding)
  severe_pallor: "बहुत पीलापन",
  breathlessness: "साँस फूलना",
  heavy_bleeding: "ज़्यादा रक्तस्राव",
};

// Full spoken read-back of the whole note, in Hindi. Present danger signs are
// spoken last, flagged as khatra (danger), so she confirms them by ear.
export function readBackSentence(note: VisitNote): string {
  // "Label है Value" (label IS value) reads as a real sentence, not a bare
  // label-then-number pair — two numbers in a row ("age... 25... week...
  // 24...") is genuinely hard to tell apart by ear with only a pause between
  // them, so every field gets a verb linking its label to its value.
  const parts = fieldsForCohort(note.cohort).map(
    (f) => `${FIELD_LABEL_HI[f]} है ${fieldValueHi(note, f)}`,
  );
  const present = dangerSignNames(note.cohort)
    .filter((s) => dangerSignStatus(note, s) === "present")
    .map((s) => DANGER_LABEL_HI[s] ?? s);
  if (present.length) {
    parts.push(`खतरे के संकेत हैं: ${present.join(", ")}`);
  }
  return parts.join("। ") + "।";
}

// Spoken question for a single unclear field (targeted re-ask, no restart).
export function askFieldSentence(field: FieldName): string {
  const q: Record<FieldName, string> = {
    name: "मरीज़ का नाम दोबारा बोलिए।",
    age: "उम्र दोबारा बोलिए।",
    gestational_week: "गर्भावस्था कौन सा सप्ताह है, दोबारा बोलिए।",
    bp_status: "बी पी कैसा था — सामान्य, ज़्यादा, या कम? दोबारा बोलिए।",
    iron_compliance: "आयरन की गोली ले रही है या नहीं? दोबारा बोलिए।",
    in_school: "स्कूल जाती है या छूट गया? दोबारा बोलिए।",
    periods_started: "माहवारी शुरू हुई है या नहीं? दोबारा बोलिए।",
    period_pattern: "माहवारी कैसी है — नियमित, अनियमित, या बहुत ज़्यादा? दोबारा बोलिए।",
    menstrual_hygiene: "पैड इस्तेमाल करती है या कपड़ा? दोबारा बोलिए।",
    ifa_compliance: "ब्लू आयरन गोली ले रही है या नहीं? दोबारा बोलिए।",
    albendazole: "कृमि की दवा ली है या नहीं? दोबारा बोलिए।",
    pallor: "पीलापन या कमज़ोरी है या नहीं? दोबारा बोलिए।",
    nutrition: "पोषण कैसा है — ठीक या दुबली? दोबारा बोलिए।",
    marriage_pressure: "शादी का कोई दबाव है या नहीं? दोबारा बोलिए।",
    follow_up: "फ़ॉलो अप ज़रूरी है या नहीं? दोबारा बोलिए।",
  };
  return q[field];
}
