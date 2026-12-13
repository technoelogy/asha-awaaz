// ASHA Awaaz — voice capture.
//
// The mic button records real audio and fills the transcript field. Where the
// transcript actually comes from is one swappable setting (useVoiceCapture):
//   browser — in-browser speech-to-text (works today, Chrome)
//   wispr   — record -> POST /api/transcribe -> Wispr REST (the production socket)
//   mock    — canned transcript (bulletproof demos)
// The textarea stays editable (she/he can fix a mis-hear by hand) and the demo
// sample chips still work. Nothing downstream of the transcript changes.
"use client";

import { checkTranscript } from "../lib/inputCheck";
import { useEffect, useRef, useState } from "react";
import { VisitLanguage, Cohort } from "../lib/schema";
import { MOCK_SAMPLES } from "../lib/mockData";
import { useVoiceCapture } from "../lib/useVoiceCapture";

interface Props {
  cohort: Cohort;
  // No AI key: put demo samples first so the main action never looks dead.
  demoFirst?: boolean;
  onStructure: (args: {
    transcript: string;
    language: VisitLanguage;
    mockSampleId?: string;
    audioUrl?: string;
  }) => void;
  busy: boolean;
}

function fmt(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const SOURCE_HINT: Record<string, string> = {
  browser: "Speak · Chrome writes it down",
  wispr: "Speak in Hindi or Hinglish with Wispr",
  sarvam: "Sarvam · Indian-language engine · up to 30 s",
  mock: "Demo mode · pick a sample below",
};

const GUIDE: Record<Cohort, string[]> = {
  pregnant: [
    "Name",
    "Age",
    "Week of pregnancy",
    "BP",
    "Iron tablets",
    "Danger signs: headache, blurred vision, swelling, bleeding, baby moving less",
    "Anything else you noticed",
  ],
  adolescent: [
    "Name",
    "Age",
    "School",
    "Periods, pad or cloth",
    "Blue iron tablet",
    "Deworming tablet",
    "Weakness, pallor, heavy bleeding",
    "Anything else you noticed",
  ],
};

const TRANSCRIPT_PLACEHOLDER: Record<Cohort, string> = {
  pregnant: "Example: Sunita Devi, 24 saal, 28 hafte, BP normal, iron goli le rahi hai…",
  adolescent: "Example: Anjali, 15 saal, school jaati hai, periods shuru ho gaye hain, pad use karti hai, blue iron goli le rahi hai…",
};

export default function MicCapture({
  cohort,
  demoFirst = false,
  onStructure,
  busy,
}: Props) {
  const [transcript, setTranscript] = useState("");
  const [language, setLanguage] = useState<VisitLanguage>("hi-en");
  const [sampleId, setSampleId] = useState<string | undefined>(undefined);
  const [inputError, setInputError] = useState<string | null>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  // Sarvam takes ≤30 s per request; the hook auto-stops and hands back the text.
  const voice = useVoiceCapture(language, (text) => {
    if (text) {
      setTranscript((prev) => (prev ? `${prev} ${text}` : text));
      setSampleId(undefined);
    }
  });
  // Switch to Sarvam as soon as the server confirms it has a key for it.
  // No toggle is shown — Sarvam is the only engine offered for the demo.
  useEffect(() => {
    let active = true;
    fetch("/api/status", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { speech?: { sarvam?: boolean } }) => {
        if (!active) return;
        const ready = !!d.speech?.sarvam;
        if (ready) voice.setSource("sarvam");
      })
      .catch(() => {});
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount
  }, []);

  // Only show demo samples for the cohort being logged.
  const samples = MOCK_SAMPLES.filter((s) => s.cohort === cohort);

  const recording = voice.status === "recording";
  const transcribing = voice.status === "transcribing";
  const capped = voice.source === "sarvam";

  async function handleMicTap() {
    if (recording) {
      try {
        const text = await voice.stop();
        if (text) {
          setTranscript((prev) => (prev ? `${prev} ${text}` : text));
          setSampleId(undefined); // live capture -> structure as free text
        }
      } catch {
        /* error surfaced via voice.error */
      }
    } else if (voice.status === "idle" || voice.status === "error") {
      if (voice.source === "mock") {
        taRef.current?.focus(); // nothing to record; nudge toward samples/typing
        return;
      }
      try {
        await voice.start();
      } catch {
        /* error surfaced via voice.error */
      }
    }
  }

  function handleSample(id: string, text: string) {
    setTranscript(text);
    setSampleId(id);
    setInputError(null);
  }

  function handleEdit(v: string) {
    setTranscript(v);
    setSampleId(undefined);
    setInputError(null);
  }

  // Block keyboard mash / noise before the AI is called (samples skip this).
  function submit() {
    const text = transcript.trim();
    if (!sampleId) {
      const verdict = checkTranscript(text);
      if (!verdict.ok) {
        setInputError(verdict.message);
        return;
      }
    }
    setInputError(null);
    // A demo sample has no real clip behind it, even if a live recording
    // happened earlier in this same session — never attach stale audio.
    onStructure({
      transcript: text,
      language,
      mockSampleId: sampleId,
      audioUrl: sampleId ? undefined : (voice.audioUrl ?? undefined),
    });
  }

  const canStructure = transcript.trim().length > 0 && !busy && !transcribing;

  const micLabel = recording
    ? `Listening… ${fmt(voice.elapsedMs)}${capped ? " / 0:29" : ""} · tap to stop`
    : transcribing
      ? "Understanding…"
      : "Hit Fn to speak into Wispr Flow";

  const samplesBlock = (
    <div className="aa-samples" data-first={demoFirst}>
      <div className="aa-samples-head">
        {demoFirst
          ? "Tap a sample to try (made-up visits, for trying the app)"
          : "Demo samples · made-up visits, not for real use"}
      </div>
      {samples.map((s) => (
        <button
          key={s.id}
          type="button"
          className="aa-sample"
          data-picked={sampleId === s.id}
          onClick={() => handleSample(s.id, s.transcript)}
        >
          {s.label}
          <small>{s.transcript}</small>
        </button>
      ))}
    </div>
  );

  return (
    <div className="aa-card">
      <h1 className="aa-h1">Log the visit</h1>
      <p className="aa-sub">Just speak. You can also type below. · बस बोलिए।</p>

      {/* Speaking guide: her script when the mic works, her template when it doesn't. */}
      <div className="aa-guide" aria-label="What to say">
        <div className="aa-guide-head">Say these, in any order:</div>
        <ol className="aa-guide-list">
          {GUIDE[cohort].map((g) => (
            <li key={g}>{g}</li>
          ))}
        </ol>
      </div>

      {demoFirst && samplesBlock}

      <button
        type="button"
        className="aa-mic"
        data-recording={recording}
        onClick={handleMicTap}
        aria-pressed={recording}
        disabled={transcribing}
      >
        <span className="aa-mic-ring" aria-hidden="true">
          {recording ? (
            "■"
          ) : transcribing ? (
            "…"
          ) : (
            <svg width="34" height="34" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
              <rect width="24" height="24" rx="6" fill="#DCD3FB" />
              <path d="M5 7L9 17L12 10L15 17L19 7" stroke="#4B3AA6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </svg>
          )}
        </span>
        <span className="aa-mic-label">{micLabel}</span>
        <span className="aa-mic-hint">
          {SOURCE_HINT[voice.source] ?? SOURCE_HINT.wispr}
        </span>
      </button>

      {/* Neither pill is a real toggle — both are informational, not wired
          to anything. Wispr Flow is marked primary (via the Fn key on the
          mic card above); Sarvam is marked fallback (what actually runs
          when you tap the mic instead). Sarvam is NOT shown disabled —
          it's the one proven, working path, so graying it out as if
          broken would misstate what the app does (Wispr API access was
          confirmed not provided for this hackathon — see finale tracker
          §8; Wispr Flow here means the desktop dictation app via Fn, not
          an API integration). Chrome itself stays in code as a silent
          fallback only, never shown as a choice. */}
      <div className="aa-row aa-engine">
        <span className="aa-field-label" style={{ margin: 0 }}>Engine</span>
        <div className="aa-seg" role="group" aria-label="speech engine">
          <button
            type="button"
            aria-pressed="true"
            tabIndex={-1}
            style={{ cursor: "default" }}
            title="Primary — hold Fn above to dictate through Wispr Flow"
          >
            Wispr Flow
          </button>
          <button
            type="button"
            aria-pressed="false"
            tabIndex={-1}
            style={{ cursor: "default" }}
            title="Fallback — runs automatically when you tap the mic instead of Fn"
          >
            Sarvam
          </button>
        </div>
      </div>

      {voice.error && <p className="aa-error">{voice.error}</p>}

      <div className="aa-field-label">What was heard (transcript)</div>
      <textarea
        ref={taRef}
        className="aa-transcript"
        value={transcript}
        onChange={(e) => handleEdit(e.target.value)}
        placeholder={TRANSCRIPT_PLACEHOLDER[cohort]}
        dir="auto"
      />

      <div className="aa-row" style={{ marginTop: 12 }}>
        <span className="aa-field-label" style={{ margin: 0 }}>Language</span>
        <div className="aa-seg" role="group" aria-label="language">
          <button
            type="button"
            aria-pressed={language === "hi"}
            onClick={() => setLanguage("hi")}
          >
            Hindi
          </button>
          <button
            type="button"
            aria-pressed={language === "hi-en"}
            onClick={() => setLanguage("hi-en")}
          >
            Hinglish
          </button>
        </div>
      </div>

      <button
        type="button"
        className="aa-btn"
        disabled={!canStructure}
        onClick={submit}
      >
        {busy ? "Understanding…" : "Check what was heard →"}
      </button>
      {inputError && (
        <p className="aa-error" role="alert">
          {inputError}
        </p>
      )}
      {!canStructure && !busy && (
        <p className="aa-hint">
          {demoFirst
            ? "Pick a sample above to turn this on."
            : "Speak first, or pick a sample below."}
        </p>
      )}

      {!demoFirst && samplesBlock}
    </div>
  );
}
