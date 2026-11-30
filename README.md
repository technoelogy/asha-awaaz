# ASHA Awaaz

**Swasth Nari, Sashakt Bharat.** Voice-first visit logging for India's ASHA workers.

An ASHA worker speaks a home-visit note in Hindi, Hinglish or Bhojpuri-accented
Hindi. The app turns it into a structured record, reads it back for her to
confirm by ear, flags danger signs for a PHC referral, and shows the visit on
a PHC dashboard. She never fills an English form.

Built for the Scaler × Wispr **Build for Bharat** hackathon · Theme: **Healthcare access**.

| | |
|---|---|
| ▶ **Video walkthrough** (3 min) | https://youtu.be/assUCXM8HaA |
| **Live app** | https://asha-awaaz.vercel.app/visit |
| **PHC dashboard** | https://asha-awaaz.vercel.app/dashboard |

## Start it (one command, no keys needed)

```bash
docker compose up --build
```

Open **http://localhost:3000** (home page) or go straight to the app at **http://localhost:3000/visit**.

Without any keys the app runs fully on built-in demo samples and shows an
"AI key not set" note. Nothing breaks.

Without Docker: `npm install && npm run dev`.

## Try the core flow (about 1 minute)

1. Open **/visit** (or tap **Try the live demo** on the home page), then tap **Pregnant woman**.
2. Under *Demo samples*, tap **Bhojpuri accent · HIGH-RISK**.
3. Tap **Check what was heard →**. The structured record appears.
4. See the red banner: severe headache + blurred vision → **Refer to PHC today**.
5. Tap **🔊 Listen** to hear the Hindi read-back. Tap **✓ Confirm and save**.
6. Open **PHC Dashboard** (footer link) to see the visit flagged.

Also try **Adolescent girl (10–19)** → *HIGH-RISK · severe anaemia* for the adolescent-girl flow.

## Optional: go live

Set any of these before `docker compose up` (shell or a `.env` file):

None are required. With no keys, every screen runs on built-in demo samples.

| Variable | Required? | Enables | Where to get it |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | Optional | Live AI structuring of your own speech | console.anthropic.com → API keys |
| `ASHA_MODEL` | Optional | Model choice (default `claude-haiku-4-5`) | — |
| `SUPABASE_URL` | Optional | Saved visits persist (run `supabase-schema.sql` first) | Supabase → Project Settings → API (full URL or project ref) |
| `SUPABASE_SERVICE_KEY` | Optional, with the URL | Server-side database writes; never sent to the browser | Supabase → Project Settings → API keys (secret key) |
| `SARVAM_API_KEY` | Optional | Sarvam speech-to-text (Saaras v3, Hindi/Hinglish) for phones without browser speech, plus `scripts/voiceover.mjs` | dashboard.sarvam.ai → API keys |

Copy `.env.example` to `.env.local` (for `npm run dev`) or `.env` (for Docker). Never commit either file.

Check what is live: `curl http://localhost:3000/api/status`.

Voice capture uses the browser's speech recognition (Chrome) by default, on
`localhost` or HTTPS. Without it, the app switches to Sarvam when the key is set.

## How it works

```
Voice (Hindi / Hinglish)
  → structuring (Claude Haiku, temperature 0)
  → in-code validator (never-guess guardrail)
  → visit-note JSON (single source of truth)
  → voice read-back + confirm-and-correct
  → save → PHC dashboard
```

**Never-guess guardrail.** If something wasn't said, the field stays blank and
is asked again. Values that don't fit the allowed options or ranges become
blank too. The model structures speech; it never fills in clinical values.

## Project layout

- `app/lib/schema.ts` — visit-note schema (pregnant + adolescent cohorts)
- `app/lib/validator.ts` — guardrails applied to model output
- `app/lib/structurePrompt.ts` — structuring prompts per cohort
- `app/components/` — cohort picker, mic capture, confirm screen
- `app/api/` — structure, visits, status, transcribe routes
- `app/page.tsx` — home page (story, data, full system map)
- `app/visit/` — the ASHA app
- `app/dashboard/` — PHC dashboard
- `docs/` — manifesto and build handbook

Synthetic data only. No real patient data.
