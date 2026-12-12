// ASHA Awaaz — P1 orchestrator.
// Flow: capture (Wispr) -> structure (Claude/Haiku, mock-first) -> confirm &
// correct (voice) -> queue locally. No datastore, no dashboard (deferred).
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import MicCapture from "./components/MicCapture";
import VisitNoteConfirm from "./components/VisitNoteConfirm";
import CohortPicker from "./components/CohortPicker";
import HelpButton from "./components/HelpButton";
import ProgressStrip from "./components/ProgressStrip";
import ReferralStatus from "./components/ReferralStatus";
import { VisitNote, VisitLanguage, Cohort } from "./lib/schema";
import { structureTranscript } from "./lib/client";
import { enqueue, pendingCount, isOnline, drain } from "./lib/queue";
import { speak, readBackSentence, stopSpeaking } from "./lib/voice";

type Stage = "picker" | "capture" | "structuring" | "confirm" | "saved";

export default function AshaAwaazApp() {
  const [stage, setStage] = useState<Stage>("picker");
  const [cohort, setCohort] = useState<Cohort>("pregnant");
  const [note, setNote] = useState<VisitNote | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [mode, setMode] = useState<"mock" | "live">("mock");
  const [error, setError] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);
  const [keyNotSet, setKeyNotSet] = useState(false);
  const [speakingNote, setSpeakingNote] = useState(false);

  // Which services are configured. Without an AI key the app still runs on
  // built-in demo samples, and says so instead of failing.
  useEffect(() => {
    let active = true;
    fetch("/api/status", { cache: "no-store" })
      .then((r) => r.json())
      .then((s: { structuring?: string }) => {
        if (!active) return;
        setMode(s.structuring === "live" ? "live" : "mock");
        setKeyNotSet(s.structuring !== "live");
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Network awareness + queue drain on reconnect.
  useEffect(() => {
    const sync = () => {
      const up = isOnline();
      setOnline(up);
      setPending(pendingCount());
      if (up) drain().then(() => setPending(pendingCount()));
    };
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  function pickCohort(c: Cohort) {
    setCohort(c);
    setError(null);
    setStage("capture");
  }

  async function handleStructure(args: {
    transcript: string;
    language: VisitLanguage;
    mockSampleId?: string;
    audioUrl?: string;
  }) {
    setError(null);
    setStage("structuring");
    // audioUrl is a client-only blob: URL — strip it before sending the rest
    // of args to the structuring API, which has no use for it.
    const { audioUrl: clipUrl, ...structureArgs } = args;
    try {
      const { visitNote, mode } = await structureTranscript({ ...structureArgs, cohort });
      setNote(visitNote);
      setMode(mode);
      setAudioUrl(clipUrl ?? null);
      setStage("confirm");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
      setStage("capture");
    }
  }

  function handleConfirm() {
    if (!note) return;
    const confirmed: VisitNote = {
      ...note,
      status: { confirmed_by_asha: true },
    };
    enqueue(confirmed);
    setNote(confirmed);
    setPending(pendingCount());
    if (online) drain().then(() => setPending(pendingCount()));
    setStage("saved");
  }

  // "फिर से बोलें" — re-capture for the SAME beneficiary cohort.
  function reset() {
    stopSpeaking();
    setNote(null);
    // This app now owns the clip's object URL (see useVoiceCapture) — free it
    // here, the moment we're actually done with it, instead of on an
    // unrelated component's unmount.
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioUrl(null);
    setError(null);
    setStage("capture");
  }

  // "+ New visit" — new beneficiary, choose who it's for again.
  function startNew() {
    stopSpeaking();
    setNote(null);
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioUrl(null);
    setError(null);
    setStage("picker");
  }

  return (
    <div className="aa-root">
      <div className="aa-shell">
        <div className="aa-topbar">
          <div>
            <Link href="/" className="aa-wordmark" style={{ textDecoration: "none" }}>
              ASHA <span>Awaaz</span>
            </Link>
            <div className="aa-tagline">Speak, don’t write · बोलिए, लिखना नहीं</div>
          </div>
          <div className="aa-row">
            <HelpButton
              step={stage === "picker" ? 0 : stage === "capture" ? 1 : stage === "saved" ? 3 : 2}
            />
            <span className="aa-chip" data-mode={mode}>
              <span className="aa-dot" />
              {mode === "mock" ? "Demo" : "Live"}
            </span>
            {!online && (
              <span className="aa-chip" data-net="offline">
                <span className="aa-dot" />
                Offline
              </span>
            )}
          </div>
        </div>

        {keyNotSet && (stage === "picker" || stage === "capture") && (
          <p className="aa-keynote" role="status">
            AI key not set, so demo samples are on. To structure your own
            speech, set <code>ANTHROPIC_API_KEY</code> (see README).
          </p>
        )}

        <ProgressStrip
          current={
            stage === "picker" ? 0 : stage === "capture" ? 1 : stage === "saved" ? 3 : 2
          }
        />

        {stage === "picker" && <CohortPicker onPick={pickCohort} />}
        {stage === "picker" && <ReferralStatus />}

        {stage === "capture" && (
          <>
            <button
              type="button"
              className="aa-btn aa-btn-sm"
              data-variant="ghost"
              style={{ alignSelf: "flex-start", marginBottom: 4 }}
              onClick={startNew}
            >
              ← Change who
            </button>
            <MicCapture
              cohort={cohort}
              demoFirst={keyNotSet}
              onStructure={handleStructure}
              busy={false}
            />
            {error && <p className="aa-error">{error}</p>}
          </>
        )}

        {stage === "structuring" && (
          <div className="aa-card">
            <h1 className="aa-h1">Understanding…</h1>
            <p className="aa-sub">Structuring the visit note. One moment.</p>
          </div>
        )}

        {stage === "confirm" && note && (
          <>
            <button
              type="button"
              className="aa-btn aa-btn-sm"
              data-variant="ghost"
              style={{ alignSelf: "flex-start", marginBottom: 4 }}
              onClick={reset}
            >
              ← Back
            </button>
            <VisitNoteConfirm
              note={note}
              audioUrl={audioUrl}
              onChange={setNote}
              onConfirm={handleConfirm}
              onRestart={reset}
            />
          </>
        )}

        {stage === "saved" && note && (
          <div className="aa-card">
            <div className="aa-success-ring" aria-hidden="true">
              ✓
            </div>
            <h1 className="aa-h1" style={{ textAlign: "center" }}>
              {online ? "Visit saved" : "Visit queued"}
            </h1>
            <p className="aa-sub" style={{ textAlign: "center" }}>
              {online
                ? "Visit saved. PHC record updated."
                : "It will be sent on its own when the network is back."}
              {!online && pending > 0 && ` (${pending} waiting)`}
            </p>
            <button
              type="button"
              className="aa-btn"
              data-variant="ghost"
              onClick={() =>
                speak(readBackSentence(note), {
                  onStart: () => setSpeakingNote(true),
                  onEnd: () => setSpeakingNote(false),
                })
              }
            >
              {speakingNote ? (
                <span className="aa-wave" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </span>
              ) : (
                "🔊"
              )}{" "}
              Listen again
            </button>
            <button type="button" className="aa-btn" onClick={startNew}>
              + New visit
            </button>
          </div>
        )}

        <p className="aa-footer">
          ASHA Awaaz · a technoelogy.com build · voice-first visit logging for
          India&apos;s ASHA workers.
          <br />
          Synthetic data only · structured record is the source of truth.
          <br />
          <a href="/dashboard" style={{ color: "var(--aa-brand-ink)" }}>
            PHC Dashboard →
          </a>
        </p>
      </div>
    </div>
  );
}
