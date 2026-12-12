// ASHA Awaaz — voice capture hook.
//
// The transcript has ONE source today and a different one at the hackathon.
// This hook makes that a single swappable setting so nothing downstream cares.
//
//   NEXT_PUBLIC_VOICE_SOURCE =
//     "browser" (default) — real speech-to-text in-browser (Chrome Web Speech
//                           API). Works TODAY, no Wispr, no key. Dev/testing.
//     "wispr"             — record audio -> POST /api/transcribe -> Wispr REST.
//                           The production socket. Flip to this when the key clears.
//     "mock"              — no mic; returns a canned transcript. Bulletproof demos.
//
// If unset and the browser has no Web Speech API, it falls back to "mock".
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { VisitLanguage } from "./schema";
import { getMockSample } from "./mockData";

export type VoiceSource = "browser" | "wispr" | "sarvam" | "mock";

// Sarvam sync REST accepts ≤30 s; stop a little before.
export const SARVAM_MAX_MS = 29_000;
export type CaptureStatus = "idle" | "recording" | "transcribing" | "error";

// --- minimal Web Speech API typings (not in standard lib.dom everywhere) ---
interface SpeechRecognitionAlt { transcript: string }
interface SpeechRecognitionResultLike { 0: SpeechRecognitionAlt; isFinal: boolean }
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: { length: number; [i: number]: SpeechRecognitionResultLike };
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognition(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function hasBrowserSpeech(): boolean {
  return getSpeechRecognition() !== null;
}

function envVoiceSource(): VoiceSource | null {
  const env = process.env.NEXT_PUBLIC_VOICE_SOURCE as VoiceSource | undefined;
  return env === "browser" || env === "wispr" || env === "mock" ? env : null;
}

// Deterministic for SSR: the env value, else "browser". The real
// browser-capability probe runs AFTER mount (in the hook) so the first client
// render matches the server render — no hydration mismatch.
export function resolveVoiceSource(): VoiceSource {
  return envVoiceSource() ?? "browser";
}

export interface VoiceCapture {
  source: VoiceSource;
  setSource: (s: VoiceSource) => void;
  status: CaptureStatus;
  elapsedMs: number;
  error: string | null;
  // A playable URL for her own last recording. Only "sarvam"/"wispr" actually
  // record audio — "browser" (Chrome's built-in speech-to-text) never exposes
  // the raw sound to us, only transcribed text, so this stays null there.
  audioUrl: string | null;
  start: () => Promise<void>;
  stop: () => Promise<string>; // resolves with the transcript
  cancel: () => void;
}

export function useVoiceCapture(
  language: VisitLanguage,
  onAutoStop?: (text: string) => void,
): VoiceCapture {
  // Deterministic on server and client (env value, else "browser") so there is
  // no hydration mismatch. A browser without speech support gets a clear "use
  // Chrome" error at start() time rather than being silently downgraded.
  const [source, setSource] = useState<VoiceSource>(() => resolveVoiceSource());
  const [status, setStatus] = useState<CaptureStatus>("idle");
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);

  // refs for the active capture session
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const finalTextRef = useRef("");
  const interimTextRef = useRef("");
  const mediaRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  // True once stop()/cancel() has been asked for — stops onerror from
  // restarting a recognizer she actually meant to end.
  const stoppingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAtRef = useRef(0);
  // Refs read from the timer callback (never during render).
  const sourceRef = useRef<VoiceSource>("browser");
  const stopRef = useRef<(() => Promise<string>) | null>(null);
  const onAutoStopRef = useRef(onAutoStop);
  const autoStoppingRef = useRef(false);
  useEffect(() => {
    sourceRef.current = source;
  }, [source]);
  useEffect(() => {
    onAutoStopRef.current = onAutoStop;
  });

  const stopTimer = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
  }, []);

  const startTimer = useCallback(() => {
    startedAtRef.current = Date.now();
    setElapsedMs(0);
    stopTimer();
    timerRef.current = setInterval(() => {
      const ms = Date.now() - startedAtRef.current;
      setElapsedMs(ms);
      if (sourceRef.current === "sarvam" && ms >= SARVAM_MAX_MS && !autoStoppingRef.current) {
        autoStoppingRef.current = true;
        stopRef.current?.()
          .then((t) => onAutoStopRef.current?.(t))
          .catch(() => {})
          .finally(() => {
            autoStoppingRef.current = false;
          });
      }
    }, 200);
  }, [stopTimer]);

  const releaseStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  // Swap in a new playable URL for the last recording, freeing the old one
  // (object URLs are never garbage-collected on their own — each holds its
  // blob in memory until revoked).
  const setAudio = useCallback((url: string | null) => {
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    audioUrlRef.current = url;
    setAudioUrl(url);
  }, []);

  useEffect(() => {
    // cleanup on unmount
    return () => {
      stopTimer();
      recognitionRef.current?.abort();
      releaseStream();
      // Do NOT revoke audioUrlRef.current here. This hook's owning component
      // (the Speak screen) unmounts as soon as structuring succeeds and the
      // app moves to Check — but the clip's object URL has just been handed
      // up to the app for playback there. Revoking it on this unmount killed
      // every "Play my voice" before it ever reached the Check screen.
      // The app (AshaAwaazApp) now owns revocation once it's actually done
      // with the clip (reset / new visit).
    };
  }, [stopTimer, releaseStream]);

  const start = useCallback(async () => {
    setError(null);
    finalTextRef.current = "";
    interimTextRef.current = "";
    chunksRef.current = [];
    stoppingRef.current = false;
    // TEMP debug: confirms which engine actually recorded, so "no playback
    // button" can be checked against real data instead of guessed at.
    console.log("[ASHA capture] starting recording with engine:", source);

    try {
      if (source === "browser") {
        const Ctor = getSpeechRecognition();
        if (!Ctor) throw new Error("no_speech_recognition");
        const rec = new Ctor();
        rec.lang = "hi-IN"; // Hindi + Hinglish both recognise best under hi-IN
        rec.continuous = true;
        rec.interimResults = true;
        rec.onresult = (e) => {
          let interim = "";
          for (let i = e.resultIndex; i < e.results.length; i++) {
            const r = e.results[i];
            if (r.isFinal) finalTextRef.current += r[0].transcript + " ";
            else interim += r[0].transcript;
          }
          interimTextRef.current = interim;
        };
        rec.onerror = (e) => {
          const code = e.error;
          // Chrome can silently end recognition after a short pause —
          // a breath, thinking about what to say next, checking the baby —
          // even with continuous:true. Left alone, the mic icon keeps
          // showing "Listening…" while Chrome has actually stopped
          // hearing her. Restart it transparently so a pause never drops
          // the rest of what she says, instead of surfacing Chrome's
          // internal error code as if something broke.
          if (!stoppingRef.current && (code === "no-speech" || code === "aborted")) {
            try {
              rec.start();
            } catch {
              /* already starting/stopping — next tick will settle it */
            }
            return;
          }
          setStatus("error");
          setError(
            code === "not-allowed" || code === "service-not-allowed"
              ? "माइक की अनुमति नहीं मिली।"
              : code === "audio-capture"
                ? "माइक नहीं मिला।"
                : code === "network"
                  ? "नेटवर्क की समस्या — दोबारा कोशिश करें।"
                  : "आवाज़ नहीं समझ पाई — दोबारा बोलिए।",
          );
        };
        recognitionRef.current = rec;
        rec.start();
      } else if (source === "wispr" || source === "sarvam") {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = stream;
        const mr = new MediaRecorder(stream);
        mr.ondataavailable = (e) => {
          if (e.data.size > 0) chunksRef.current.push(e.data);
        };
        mediaRef.current = mr;
        mr.start();
      }
      // "mock": nothing to start.
      setStatus("recording");
      startTimer();
    } catch (e) {
      stopTimer();
      releaseStream();
      setStatus("error");
      const name = e instanceof Error ? e.message : "";
      setError(
        name === "no_speech_recognition"
          ? "इस ब्राउज़र में आवाज़ पहचान नहीं है — Chrome पर खोलें।"
          : name === "NotAllowedError" || /denied|permission/i.test(name)
            ? "माइक की अनुमति नहीं मिली।"
            : "माइक शुरू नहीं हो पाया।",
      );
      throw e;
    }
  }, [source, startTimer, stopTimer, releaseStream]);

  const stop = useCallback(async (): Promise<string> => {
    stoppingRef.current = true;
    stopTimer();
    setStatus("transcribing");
    try {
      if (source === "browser") {
        const rec = recognitionRef.current;
        // Final text plus any trailing words Chrome had not finalised yet
        // (a quick tap on stop used to drop the last sentence).
        const collect = () =>
          `${finalTextRef.current} ${interimTextRef.current}`.replace(/\s+/g, " ").trim();
        const text = await new Promise<string>((resolve) => {
          if (!rec) return resolve("");
          rec.onend = () => resolve(collect());
          rec.stop();
          // safety: resolve even if onend never fires
          setTimeout(() => resolve(collect()), 1500);
        });
        recognitionRef.current = null;
        setStatus("idle");
        return text;
      }

      if (source === "wispr" || source === "sarvam") {
        const mr = mediaRef.current;
        const blob = await new Promise<Blob>((resolve) => {
          if (!mr) return resolve(new Blob());
          mr.onstop = () =>
            resolve(new Blob(chunksRef.current, { type: mr.mimeType || "audio/webm" }));
          mr.stop();
        });
        releaseStream();
        mediaRef.current = null;
        // Keep the real clip playable regardless of what the transcription
        // call does next — she may want to hear it even if transcribing
        // fails, and a corrected transcript shouldn't lose her own words.
        // TEMP debug: confirms the clip was actually captured before we
        // chase the Confirm screen for not showing a playback button.
        console.log("[ASHA capture] recorded clip size (bytes):", blob.size);
        if (blob.size > 0) setAudio(URL.createObjectURL(blob));
        const res = await fetch("/api/transcribe", {
          method: "POST",
          headers: {
            "content-type": blob.type || "audio/webm",
            "x-lang": language,
            "x-engine": source,
          },
          body: blob,
        });
        if (!res.ok) throw new Error(`transcribe ${res.status}`);
        const data = (await res.json()) as { transcript?: string };
        setStatus("idle");
        return (data.transcript || "").trim();
      }

      // mock
      const sample = getMockSample();
      setStatus("idle");
      return sample.transcript;
    } catch (e) {
      setStatus("error");
      setError("आवाज़ को समझा नहीं जा सका।");
      releaseStream();
      throw e;
    }
  }, [source, language, stopTimer, releaseStream, setAudio]);

  useEffect(() => {
    stopRef.current = stop;
  }, [stop]);

  const cancel = useCallback(() => {
    stoppingRef.current = true;
    stopTimer();
    recognitionRef.current?.abort();
    recognitionRef.current = null;
    mediaRef.current?.stop();
    mediaRef.current = null;
    releaseStream();
    setStatus("idle");
    setElapsedMs(0);
  }, [stopTimer, releaseStream]);

  return { source, setSource, status, elapsedMs, error, audioUrl, start, stop, cancel };
}
