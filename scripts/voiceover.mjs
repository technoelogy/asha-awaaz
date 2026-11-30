// ASHA Awaaz — demo video voiceover (Sarvam Bulbul v3, Indian English, female).
//
//   node scripts/voiceover.mjs                 # voice "ishita" (default)
//   node scripts/voiceover.mjs --speaker priya # try another voice
//   PACE=0.95 node scripts/voiceover.mjs       # a touch slower
//
// Reads SARVAM_API_KEY from .env.local (never printed). Writes to voiceover/:
//   01-welcome.wav … 12c-close.wav  one clip per beat (v2 training walkthrough)
//   preview.wav                  all clips on the video timeline, silence between
//   subtitles.srt                the same words, timed, for burning into the video
// Cost: about 2,000 characters ≈ ₹6 at ₹30 per 10,000 characters.

import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from "node:fs";

const env = existsSync(".env.local") ? readFileSync(".env.local", "utf8") : "";
const key = (process.env.SARVAM_API_KEY || env.match(/^SARVAM_API_KEY=(.*)$/m)?.[1] || "").trim().replace(/^["']|["']$/g, "");
if (!key) {
  console.error("No SARVAM_API_KEY found. Run this from the ASHA-Awaaz folder (where .env.local is).");
  process.exit(1);
}
const speakerArg = process.argv.indexOf("--speaker");
const SPEAKER = speakerArg > -1 ? process.argv[speakerArg + 1] : "ishita";
const PACE = Number(process.env.PACE || 1);
// --only 03-blank,12-tick  → remake just these clips, keep the rest
const onlyArg = process.argv.indexOf("--only");
const ONLY = onlyArg > -1 ? process.argv[onlyArg + 1].split(",") : null;

// start = second on the video timeline; end = when the next beat begins.
// tts = what the voice reads (spelled for speech; Indian words in Devanagari so Sarvam says them right);
// sub = what the screen shows.
const BEATS = [
  { id: "01-welcome", start: 0, end: 14,
    sub: "Welcome to ASHA Awaaz. In the next three minutes, you will learn to record a home visit just by speaking, in Hindi or Hinglish.",
    tts: "Welcome to आशा आवाज़. In the next three minutes, you will learn to record a home visit just by speaking, in Hindi or Hinglish." },
  { id: "02-why", start: 14, end: 30,
    sub: "Today, you write every visit in a register, and a danger sign can take days to reach the health centre. With ASHA Awaaz, you speak for a minute, and it reaches them the same day.",
    tts: "Today, you write every visit in a register, and a danger sign can take days to reach the health centre. With आशा आवाज़, you speak for a minute, and it reaches them the same day." },
  { id: "03-blank", start: 30, end: 42,
    sub: "The app writes only what you say. Anything you don’t say is left blank, and the app asks you. Let’s log a visit.",
    tts: "The app writes only what you say. Anything you don't say is left blank, and the app asks you. Let's log a visit." },
  { id: "04-who", start: 42, end: 54,
    sub: "Every visit has four steps, shown at the top. First, choose who you are visiting: a pregnant woman, or a girl aged ten to nineteen. Today, it is Phoolmati.",
    tts: "Every visit has four steps, shown at the top. First, choose who you are visiting: a pregnant woman, or a girl aged ten to nineteen. Today, it is फूलमती." },
  // 54–66 narration, then her own voice note plays 66–81 s (14.6 s, no TTS there).
  { id: "05-speak", start: 54, end: 66,
    sub: "The guide above the microphone shows what to say: her name, her age, the week of pregnancy, any danger sign, and anything else you noticed. Tap the microphone and speak naturally.",
    tts: "The guide above the microphone shows what to say: her name, her age, the week of pregnancy, any danger sign, and anything else you noticed. Tap the microphone and speak naturally." },
  { id: "06-heard", start: 82, end: 92,
    sub: "Read what was heard. If a word is wrong, fix it in the box. If the mic is not working, type the visit, following the same guide. Then tap check.",
    tts: "Read what was heard. If a word is wrong, fix it in the box. If the mic is not working, type the visit, following the same guide. Then tap check." },
  { id: "07-refer", start: 92, end: 108,
    sub: "You mentioned a bad headache and blurred vision. Those are danger signs, so the app tells you to refer her to the health centre today. Do not wait.",
    tts: "You mentioned a bad headache and blurred vision. Those are danger signs, so the app tells you to refer her to the health centre today. Do not wait." },
  { id: "08-memory", start: 108, end: 122,
    sub: "The app remembers her last visit. She was 28 weeks then, so 26 today looks like a slip. Check with her, then tap the right number.",
    tts: "The app remembers her last visit. She was twenty-eight weeks then, so twenty-six today looks like a slip. Check with her, then tap the right number." },
  { id: "09-ask", start: 122, end: 144,
    sub: "You did not mention her BP or her iron tablets, so they are blank, not guessed. Tap Ask to hear the question, then answer with one tap. What fits no box, like no transport to the health centre, is kept in your own words under Your remarks.",
    tts: "You did not mention her B.P. or her iron tablets, so they are blank, not guessed. Tap Ask to hear the question, then answer with one tap. What fits no box, like no transport to the health centre, is kept in your own words, under Your remarks." },
  { id: "10-save", start: 144, end: 158,
    sub: "Tap confirm and save. No signal in the village? The visit stays safe on your phone, and goes to the health centre when you are back in network.",
    tts: "Tap confirm and save. No signal in the village? The visit stays safe on your phone, and goes to the health centre when you are back in network." },
  { id: "11-referrals", start: 158, end: 176,
    sub: "Your referrals are listed here. Waiting means the health centre has not seen her yet. Red means a full day has passed: tap remind, and they get a WhatsApp message.",
    tts: "Your referrals are listed here. Waiting means the health centre has not seen her yet. Red means a full day has passed. Tap remind, and they get a WhatsApp message." },
  { id: "12a-phc", start: 176, end: 190,
    sub: "This is the health centre dashboard. The medical officer and the nurse at your Primary Health Centre see every visit from their ASHAs, and every referral that is waiting. In a pilot, only health centre staff can sign in.",
    tts: "This is the health centre dashboard. The medical officer and the nurse at your Primary Health Centre see every visit from their आशा workers, and every referral that is waiting. In a pilot, only health centre staff can sign in." },
  { id: "12b-tick", start: 190, end: 200,
    sub: "When they open her referral, they mark it seen, and a tick appears on your phone. You know she has been seen.",
    tts: "When they open her referral, they mark it seen, and a tick appears on your phone. You know she has been seen." },
  { id: "12c-close", start: 200, end: 214,
    sub: "Stuck at any step? Tap Help, and message your facilitator. That is how a household visit is recorded: choose, speak, check, save. Speak, don’t write.",
    tts: "Stuck at any step? Tap Help, and message your facilitator. That is how a household visit is recorded. Choose, speak, check, save. Speak, don't write." },
];
const TOTAL = BEATS[BEATS.length - 1].end;

// --- tiny WAV helpers (PCM 16-bit) -------------------------------------------
function parseWav(buf) {
  let off = 12, fmt = null, data = null;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4), size = buf.readUInt32LE(off + 4);
    if (id === "fmt ") fmt = { channels: buf.readUInt16LE(off + 10), rate: buf.readUInt32LE(off + 12), bits: buf.readUInt16LE(off + 22) };
    if (id === "data") data = buf.subarray(off + 8, off + 8 + size);
    off += 8 + size + (size % 2);
  }
  return { ...fmt, data };
}
function wavFile(pcm, { channels, rate, bits }) {
  const h = Buffer.alloc(44), block = channels * (bits / 8);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVE", 8);
  h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * block, 28); h.writeUInt16LE(block, 32); h.writeUInt16LE(bits, 34);
  h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
const srtTime = (s) => {
  const ms = Math.round(s * 1000), p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};

// --- generate -----------------------------------------------------------------
if (!ONLY) rmSync("voiceover", { recursive: true, force: true }); // start clean: no clips left over from an older script
mkdirSync("voiceover", { recursive: true });
console.log(`\nVoiceover · Sarvam bulbul:v3 · en-IN · speaker "${SPEAKER}" · pace ${PACE}\n`);
const clips = [];
let srt = "", n = 0, chars = 0;
for (const b of ONLY ? BEATS.filter((x) => ONLY.includes(x.id)) : BEATS) {
  const res = await fetch("https://api.sarvam.ai/text-to-speech", {
    method: "POST",
    headers: { "api-subscription-key": key, "content-type": "application/json" },
    body: JSON.stringify({ text: b.tts, target_language_code: "en-IN", speaker: SPEAKER, model: "bulbul:v3", pace: PACE }),
  });
  if (!res.ok) { console.error(`✖ ${b.id}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`); process.exit(1); }
  const body = await res.json();
  const wav = Buffer.from(body.audios.join(""), "base64");
  writeFileSync(`voiceover/${b.id}.wav`, wav);
  const w = parseWav(wav);
  const secs = w.data.length / (w.rate * w.channels * (w.bits / 8));
  const slot = b.end - b.start;
  chars += b.tts.length;
  clips.push({ ...b, w, secs });
  console.log(`${secs <= slot ? "✅" : "⚠️ "} ${b.id.padEnd(11)} ${secs.toFixed(1).padStart(5)} s of ${String(slot).padStart(2)} s slot${secs > slot ? "  ← too long: trim the line or raise PACE" : ""}`);
  srt += `${++n}\n${srtTime(b.start)} --> ${srtTime(b.start + Math.max(secs, 2))}\n${b.sub}\n\n`;
}

if (ONLY) { console.log(`\nRemade ${clips.length} clip(s): ${ONLY.join(", ")} · ${chars} characters. Now zip and send the voiceover folder.\n`); process.exit(0); }
// preview.wav: each clip placed at its start second, silence elsewhere
const fmt = clips[0].w, bytesPerSec = fmt.rate * fmt.channels * (fmt.bits / 8);
const total = Buffer.alloc(Math.ceil(TOTAL * bytesPerSec) + bytesPerSec * 10);
for (const c of clips) {
  const at = Math.floor(c.start * bytesPerSec / 2) * 2;
  c.w.data.copy(total, at, 0, Math.min(c.w.data.length, total.length - at));
}
writeFileSync("voiceover/preview.wav", wavFile(total.subarray(0, Math.ceil(TOTAL * bytesPerSec / 2) * 2), fmt));
writeFileSync("voiceover/subtitles.srt", srt);
console.log(`\n${clips.length} clips · ${chars} characters ≈ ₹${(chars / 10000 * 30).toFixed(1)} · voiceover/preview.wav (${Math.floor(TOTAL/60)}:${String(TOTAL%60).padStart(2,"0")}) · voiceover/subtitles.srt\n`);
console.log("Gap 1:06–1:22 is left silent on purpose: her real voice note plays there.\n");
