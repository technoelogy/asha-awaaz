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
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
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
  // Wispr Flow (and other OS-level dictation tools) can insert text by
  // setting the textarea's value directly and firing a native DOM 'input'
  // event — that doesn't always reach React's synthetic onChange the way a
  // real keystroke does. Without this, React's controlled value can silently
  // overwrite the injected text on the next render, making it look like
  // nothing was typed even though Flow genuinely dictated it. Listening
  // natively, straight on the DOM node, catches it either way.
  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    const onNativeInput = () => handleEdit(el.value);
    el.addEventListener("input", onNativeInput);
    return () => el.removeEventListener("input", onNativeInput);
  }, []);
  // Belt-and-braces: some OS-level dictation tools (Wispr Flow included,
  // on some systems) insert text via the accessibility tree rather than a
  // simulated keystroke — that sets the field's value without firing ANY
  // DOM event, native or synthetic, so neither onChange nor the listener
  // above ever sees it. A short poll comparing the DOM's actual value
  // against what React thinks it is catches that case too, independent of
  // whatever mechanism Flow uses to insert the text.
  const transcriptRef = useRef(transcript);
  useEffect(() => {
    transcriptRef.current = transcript;
  }, [transcript]);
  useEffect(() => {
    const id = window.setInterval(() => {
      const el = taRef.current;
      if (el && el.value !== transcriptRef.current) handleEdit(el.value);
    }, 250);
    return () => window.clearInterval(id);
  }, []);
  // Swipeable Wispr Flow / Sarvam cards, replacing the old engine toggle.
  // Wispr Flow is the default card (nothing to click — Fn is an OS-level
  // key, so this card is informational only). Sarvam is the real, working
  // tap-to-record button, reached by swiping or tapping its dot. If a
  // recording actually starts (only possible from the Sarvam card), snap
  // the slider there too, so the UI can never show "Listening…" while the
  // Wispr Flow card is on screen.
  const [activeCard, setActiveCard] = useState<"wispr" | "sarvam">("wispr");
  const [dragX, setDragX] = useState(0);
  const draggingRef = useRef(false);
  const startXRef = useRef(0);
  // Mentor feedback (finale, in person): don't make the user tap the Wispr
  // Flow card before pressing Fn — auto-focus the transcript box as soon as
  // that card is showing (including on first load, since it's the default),
  // so Fn works the instant someone lands on the page.
  useEffect(() => {
    if (activeCard === "wispr") taRef.current?.focus();
  }, [activeCard]);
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
      : "Tap to speak";

  // Recording only ever starts from the Sarvam card — if it's live, force
  // the slider there so "Listening…" can never be hidden behind the Wispr
  // Flow card.
  useEffect(() => {
    if (recording || transcribing) setActiveCard("sarvam");
  }, [recording, transcribing]);

  function onSliderPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    draggingRef.current = true;
    startXRef.current = e.clientX;
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function onSliderPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!draggingRef.current) return;
    setDragX(e.clientX - startXRef.current);
  }
  function onSliderPointerUp() {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    const THRESHOLD = 50;
    if (dragX <= -THRESHOLD && activeCard === "wispr") setActiveCard("sarvam");
    else if (dragX >= THRESHOLD && activeCard === "sarvam") setActiveCard("wispr");
    setDragX(0);
  }

  const sliderBase = activeCard === "wispr" ? 0 : -50;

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

      {/* Swipeable: Wispr Flow (default, informational — Fn is an OS-level
          key, nothing here to click) and Sarvam (the real tap-to-record
          button). Dots below are the tap-to-jump fallback if a swipe
          doesn't register. */}
      <div
        className="aa-slider"
        onPointerDown={onSliderPointerDown}
        onPointerMove={onSliderPointerMove}
        onPointerUp={onSliderPointerUp}
        onPointerCancel={onSliderPointerUp}
      >
        <div
          className="aa-slider-track"
          style={{
            transform: `translateX(calc(${sliderBase}% + ${dragX}px))`,
            transition: draggingRef.current ? "none" : "transform 0.25s ease",
          }}
        >
          <div className="aa-slide">
            <button
              type="button"
              className="aa-mic aa-mic-static"
              onClick={() => taRef.current?.focus()}
            >
              <span className="aa-mic-ring" aria-hidden="true">
                <svg width="34" height="34" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                  <rect width="24" height="24" rx="6" fill="#DCD3FB" />
                  <path d="M5 7L9 17L12 10L15 17L19 7" stroke="#4B3AA6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
                </svg>
              </span>
              <span className="aa-mic-label">Hit Fn to speak into Wispr Flow</span>
              <span className="aa-mic-hint">Tap here, then press Fn</span>
            </button>
          </div>
          <div className="aa-slide">
            <button
              type="button"
              className="aa-mic"
              data-recording={recording}
              onClick={handleMicTap}
              aria-pressed={recording}
              disabled={transcribing}
            >
              <span className="aa-mic-ring" aria-hidden="true">
                {recording ? "■" : transcribing ? "…" : "🎙"}
              </span>
              <span className="aa-mic-label">{micLabel}</span>
              <span className="aa-mic-hint">
                {SOURCE_HINT[voice.source] ?? SOURCE_HINT.wispr}
              </span>
            </button>
          </div>
        </div>
      </div>
      <div className="aa-slide-dots" role="tablist" aria-label="voice input method">
        <button
          type="button"
          className="aa-dot"
          data-active={activeCard === "wispr"}
          aria-label="Wispr Flow, via Fn"
          onClick={() => setActiveCard("wispr")}
        />
        <button
          type="button"
          className="aa-dot"
          data-active={activeCard === "sarvam"}
          aria-label="Sarvam, tap to speak"
          onClick={() => setActiveCard("sarvam")}
        />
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
