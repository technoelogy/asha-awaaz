// One key for the same name in Hindi script or English letters.
// Chrome may hear "फूलमती" today; she typed "Phoolmati" last week. Both must
// find the same woman. We map Devanagari to rough Latin sounds, then keep only
// the consonant skeleton: फूलमती → "phoolmati" → "plmt"; Phoolmati → "plmt".
// Loose on purpose: it only decides whether to ASK about a past visit or group
// referrals; it never changes a record. A pilot would match on the RCH ID.

const DEV: Record<string, string> = {
  क: "k", ख: "k", ग: "g", घ: "g", ङ: "n", च: "c", छ: "c", ज: "j", झ: "j", ञ: "n",
  ट: "t", ठ: "t", ड: "d", ढ: "d", ण: "n", त: "t", थ: "t", द: "d", ध: "d", न: "n",
  प: "p", फ: "p", ब: "b", भ: "b", म: "m", य: "y", र: "r", ल: "l", ळ: "l", व: "v",
  श: "s", ष: "s", स: "s", ह: "", क़: "k", ख़: "k", ग़: "g", ज़: "j", ड़: "r", ढ़: "r", फ़: "p",
  "ं": "n", "ँ": "n",
};

export function nameKey(name: string | null | undefined): string {
  const s = (name ?? "").normalize("NFC").trim().toLowerCase();
  if (!s) return "";
  let latin = "";
  for (const ch of s) latin += ch in DEV ? DEV[ch] : ch;
  return latin
    .replace(/ph/g, "p").replace(/kh|q/g, "k").replace(/gh/g, "g").replace(/ch/g, "c")
    .replace(/jh|z/g, "j").replace(/th/g, "t").replace(/dh/g, "d").replace(/bh/g, "b")
    .replace(/sh/g, "s").replace(/w/g, "v")
    .replace(/[^a-z]/g, "")      // drops Devanagari vowel signs, spaces, dots
    .replace(/[aeiouyh]/g, "")   // consonant skeleton
    .replace(/(.)\1+/g, "$1");   // "mm" → "m"
}
