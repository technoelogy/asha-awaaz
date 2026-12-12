// ASHA Awaaz — confirm-and-correct screen (voice read-back + targeted re-ask).
//
// The record is spoken back to her in Hindi. Only fields the structuring pass
// marked "unclear" are flagged for correction, and she is asked about ONE
// field at a time — never a restart (brief's core failure-mode rule).
// Corrections are EXPLICIT (pick / re-speak), never a silent re-guess.
// Cohort-aware: the field list and the danger block follow note.cohort.
"use client";

import { useMemo, useRef, useState } from "react";
import ContinuityCheck from "./ContinuityCheck";
import {
  VisitNote,
  FieldName,
  DangerSignStatus,
  fieldsForCohort,
  isFieldSet,
  dangerSignNames,
  dangerSignStatus,
  setDangerSign,
  presentDangerSigns,
  AGE_YEARS_MIN,
  AGE_YEARS_MAX,
  GESTATIONAL_WEEK_MIN,
  GESTATIONAL_WEEK_MAX,
  REMARKS_MAX,
} from "../lib/schema";
import {
  speak,
  askFieldSentence,
  speechSupported,
  fieldValueEn,
  FIELD_LABEL_EN,
  DANGER_LABEL_EN,
} from "../lib/voice";

interface Props {
  note: VisitNote;
  // Her own recorded clip, if this visit used the Sarvam engine (Chrome's
  // built-in speech-to-text never gives us the raw audio — see useVoiceCapture).
  audioUrl?: string | null;
  onChange: (note: VisitNote) => void;
  onConfirm: () => void;
  onRestart: () => void;
}

// Pick-button options (value -> Hindi label) for the coded fields. name / age /
// gestational_week are free input (handled separately); follow_up is boolean.
const FIELD_OPTIONS: Partial<Record<FieldName, { value: string; label: string }[]>> = {
  bp_status: [
    { value: "normal", label: "Normal" },
    { value: "high", label: "High" },
    { value: "low", label: "Low" },
    { value: "not_measured", label: "Not measured" },
  ],
  iron_compliance: [
    { value: "taking", label: "Taking" },
    { value: "not_taking", label: "Not taking" },
    { value: "partial", label: "Sometimes" },
  ],
  in_school: [
    { value: "studying", label: "In school" },
    { value: "dropped_out", label: "Dropped out" },
  ],
  periods_started: [
    { value: "yes", label: "Yes" },
    { value: "no", label: "No" },
  ],
  period_pattern: [
    { value: "regular", label: "Regular" },
    { value: "irregular", label: "Irregular" },
    { value: "very_heavy", label: "Very heavy" },
  ],
  menstrual_hygiene: [
    { value: "sanitary_pad", label: "Sanitary pad" },
    { value: "cloth", label: "Cloth" },
    { value: "other", label: "Other" },
  ],
  ifa_compliance: [
    { value: "taking", label: "Taking" },
    { value: "not_taking", label: "Not taking" },
    { value: "partial", label: "Sometimes" },
  ],
  albendazole: [
    { value: "taken", label: "Taken" },
    { value: "not_taken", label: "Not taken" },
  ],
  pallor: [
    { value: "present", label: "Yes" },
    { value: "absent", label: "No" },
  ],
  nutrition: [
    { value: "normal", label: "Normal" },
    { value: "thin", label: "Thin" },
    { value: "not_measured", label: "Not measured" },
  ],
  marriage_pressure: [
    { value: "present", label: "Yes" },
    { value: "absent", label: "No" },
  ],
};

// Write a chosen value into its storage location. Returns false on invalid.
function writeField(n: VisitNote, field: FieldName, value: string): boolean {
  switch (field) {
    case "name":
      n.beneficiary.name = value;
      return true;
    case "bp_status":
      n.assessment.bp_status = value as VisitNote["assessment"]["bp_status"];
      return true;
    case "iron_compliance":
      n.assessment.iron_compliance = value as VisitNote["assessment"]["iron_compliance"];
      return true;
    case "in_school":
      n.adolescent.in_school = value as VisitNote["adolescent"]["in_school"];
      return true;
    case "periods_started":
      n.adolescent.periods_started = value as VisitNote["adolescent"]["periods_started"];
      return true;
    case "period_pattern":
      n.adolescent.period_pattern = value as VisitNote["adolescent"]["period_pattern"];
      return true;
    case "menstrual_hygiene":
      n.adolescent.menstrual_hygiene = value as VisitNote["adolescent"]["menstrual_hygiene"];
      return true;
    case "ifa_compliance":
      n.adolescent.ifa_compliance = value as VisitNote["adolescent"]["ifa_compliance"];
      return true;
    case "albendazole":
      n.adolescent.albendazole = value as VisitNote["adolescent"]["albendazole"];
      return true;
    case "pallor":
      n.adolescent.pallor = value as DangerSignStatus;
      return true;
    case "nutrition":
      n.adolescent.nutrition = value as VisitNote["adolescent"]["nutrition"];
      return true;
    case "marriage_pressure":
      n.adolescent.marriage_pressure = value as DangerSignStatus;
      return true;
    case "follow_up":
      n.follow_up.needed = value === "true";
      return true;
    case "age": {
      const num = Math.round(Number(value.replace(/[^\d.]/g, "")));
      if (!Number.isFinite(num) || num < AGE_YEARS_MIN || num > AGE_YEARS_MAX)
        return false;
      n.beneficiary.age.value = num;
      return true;
    }
    case "gestational_week": {
      const num = Math.round(Number(value.replace(/[^\d.]/g, "")));
      if (
        !Number.isFinite(num) ||
        num < GESTATIONAL_WEEK_MIN ||
        num > GESTATIONAL_WEEK_MAX
      )
        return false;
      n.beneficiary.gestational_week = num;
      return true;
    }
  }
}

export default function VisitNoteConfirm({
  note,
  audioUrl,
  onChange,
  onConfirm,
  onRestart,
}: Props) {
  const fields = useMemo(() => fieldsForCohort(note.cohort), [note.cohort]);
  const uncertain = useMemo(
    () => new Set(note.uncertain_fields),
    [note.uncertain_fields],
  );
  const audioRef = useRef<HTMLAudioElement>(null);

  // Field the ASHA tapped to correct (e.g. a misheard name).
  const [editing, setEditing] = useState<FieldName | null>(null);

  // Apply an explicit correction, mark the field confirmed, recompute uncertain.
  function apply(f: FieldName, value: string | null) {
    setEditing(null);
    const next: VisitNote = structuredClone(note);
    if (value !== null && !writeField(next, f, value)) return; // invalid -> stay uncertain
    next.field_confidence[f] = "high";
    next.uncertain_fields = fieldsForCohort(next.cohort).filter(
      (x) => next.field_confidence[x] === "unclear",
    );
    onChange(next);
  }

  const remaining = note.uncertain_fields.length;
  const present = presentDangerSigns(note);
  const unclearFields = fields.filter((f) => uncertain.has(f));
  const clearFields = fields.filter((f) => !uncertain.has(f));

  return (
    <div className="aa-card aa-confirm">
      <div className="aa-row" style={{ justifyContent: "space-between" }}>
        <h1 className="aa-h1">Check: is this right?</h1>
        <div className="aa-row" style={{ gap: 8 }}>
          {audioUrl && (
            <>
              <audio
                ref={audioRef}
                src={audioUrl}
                preload="none"
                onError={() =>
                  console.error(
                    "[ASHA playback] audio element error:",
                    audioRef.current?.error,
                  )
                }
              />
              <button
                type="button"
                className="aa-btn aa-btn-sm"
                data-variant="ghost"
                onClick={() =>
                  audioRef.current
                    ?.play()
                    .catch((err) => console.error("[ASHA playback] play() failed:", err))
                }
                aria-label="Play back what she actually said, in her own voice"
              >
                ▶ Play my voice
              </button>
            </>
          )}
        </div>
      </div>
      <p className="aa-sub">
        <span className="aa-cohort-tag" data-cohort={note.cohort}>
          {note.cohort === "adolescent" ? "Adolescent (10–19)" : "Pregnant (ANC)"}
        </span>{" "}
        {remaining > 0
          ? `${remaining} ${remaining === 1 ? "thing was" : "things were"} not clear. Fix only those.`
          : "All clear. Confirm and save."}
      </p>

      {/* What the engine actually heard: lets her spot a dropped "nahi". */}
      {note.transcript?.verbatim && (
        <details className="aa-heard">
          <summary>See what was heard · सुनी गई बात</summary>
          <p dir="auto">{note.transcript.verbatim}</p>
        </details>
      )}

      {/* Danger first: the referral is the most important thing on screen. */}
      {present.length > 0 && (
        <div className="aa-refer" role="alert">
          <strong>⚠ Refer to PHC today</strong>
          <span>
            {present.map((s) => DANGER_LABEL_EN[s] ?? s).join(" · ")}
          </span>
        </div>
      )}

      {/* Cross-visit memory: "28 weeks last time, 22 now?" */}
      <ContinuityCheck note={note} onFix={(f, v) => apply(f, String(v))} />

      {/* Only unclear fields take space: one at a time, with the fixer. */}
      {unclearFields.length > 0 && (
        <ul className="aa-fieldlist">
          {unclearFields.map((f) => {
            const set = isFieldSet(note, f);
            return (
              <li key={f} className="aa-fieldrow" data-uncertain="true">
                <div style={{ flex: 1 }}>
                  <div className="aa-fl">{FIELD_LABEL_EN[f]}</div>
                  <div className="aa-fv" data-empty={!set}>
                    {set ? fieldValueEn(note, f) : "— not said —"}
                  </div>
                  <FieldFixer field={f} hasValue={set} apply={apply} />
                </div>
                <span className="aa-badge" data-c="unclear">
                  unclear
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {/* Clear fields: compact grid. Tap any cell to correct a mis-hear. */}
      <dl className="aa-grid">
        {clearFields.map((f) => {
          const set = isFieldSet(note, f);
          return (
            <div
              key={f}
              className="aa-cell"
              role="button"
              tabIndex={0}
              data-editing={editing === f}
              aria-label={`Correct ${FIELD_LABEL_EN[f]}`}
              onClick={() => setEditing(editing === f ? null : f)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") setEditing(editing === f ? null : f);
              }}
            >
              <dt>
                {FIELD_LABEL_EN[f]} <span className="aa-edit">✎</span>
              </dt>
              <dd data-empty={!set}>{set ? fieldValueEn(note, f) : "—"}</dd>
            </div>
          );
        })}
      </dl>
      {editing && !uncertain.has(editing) && (
        <div className="aa-fieldrow aa-editbox" data-uncertain="true">
          <div className="aa-fl">Correct {FIELD_LABEL_EN[editing]}</div>
          <FieldFixer
            key={editing}
            field={editing}
            hasValue={isFieldSet(note, editing)}
            apply={apply}
          />
        </div>
      )}
      <p className="aa-hint" style={{ textAlign: "left" }}>
        Something heard wrong? Tap that box to fix it.
      </p>

      <DangerSignsBlock note={note} onChange={onChange} />

      {/* Her own observations: what fits no box. Word for word, and hers to edit. */}
      <label className="aa-remarks">
        <span className="aa-fl">
          Your remarks · आपकी टिप्पणी <small>(optional)</small>
        </span>
        <textarea
          rows={3}
          maxLength={REMARKS_MAX}
          placeholder="Anything else the health centre should know: home, family, travel, how she seemed…"
          value={note.asha_remarks ?? ""}
          onChange={(e) => {
            const next: VisitNote = structuredClone(note);
            next.asha_remarks = e.target.value.trim() ? e.target.value : null;
            onChange(next);
          }}
        />
        {(note.asha_remarks?.length ?? 0) > REMARKS_MAX - 100 && (
          <small className="aa-remarks-count">
            {REMARKS_MAX - (note.asha_remarks?.length ?? 0)} characters left
          </small>
        )}
      </label>

      <p className="aa-note">
        What you did not say stays blank. Nothing is guessed.
      </p>

      {/* Sticky action bar: confirm is always one thumb-tap away. */}
      <div className="aa-actions">
        <button type="button" className="aa-btn" onClick={onConfirm}>
          ✓ Confirm and save
        </button>
        <button
          type="button"
          className="aa-btn"
          data-variant="ghost"
          onClick={onRestart}
        >
          Speak again
        </button>
      </div>
    </div>
  );
}

// --- per-field correction controls -------------------------------------
function FieldFixer({
  field,
  hasValue,
  apply,
}: {
  field: FieldName;
  hasValue: boolean;
  apply: (f: FieldName, value: string | null) => void;
}) {
  const [text, setText] = useState("");
  const [speaking, setSpeaking] = useState(false);
  const options = FIELD_OPTIONS[field];
  const isText =
    field === "name" || field === "age" || field === "gestational_week";

  return (
    <div className="aa-reask">
      <div className="aa-row">
        {hasValue && (
          <button
            type="button"
            className="aa-btn aa-btn-sm"
            onClick={() => apply(field, null)}
          >
            ✓ Correct
          </button>
        )}
        {speechSupported() && (
          <button
            type="button"
            className="aa-btn aa-btn-sm"
            data-variant="ghost"
            onClick={() =>
              speak(askFieldSentence(field), {
                onStart: () => setSpeaking(true),
                onEnd: () => setSpeaking(false),
              })
            }
            aria-label="Hear the question"
          >
            {speaking ? (
              <span className="aa-wave" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
            ) : (
              "🔊"
            )}{" "}
            Ask
          </button>
        )}
      </div>

      {options && (
        <div className="aa-row" style={{ marginTop: 8, flexWrap: "wrap" }}>
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              className="aa-btn aa-btn-sm"
              data-variant="ghost"
              onClick={() => apply(field, o.value)}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}

      {field === "follow_up" && (
        <div className="aa-row" style={{ marginTop: 8 }}>
          <button
            type="button"
            className="aa-btn aa-btn-sm"
            data-variant="ghost"
            onClick={() => apply(field, "true")}
          >
            Needed
          </button>
          <button
            type="button"
            className="aa-btn aa-btn-sm"
            data-variant="ghost"
            onClick={() => apply(field, "false")}
          >
            Not needed
          </button>
        </div>
      )}

      {isText && (
        <>
          <div className="aa-fixline">
          <input
            className="aa-transcript"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={field === "name" ? "Or type the right name…" : "Or type the number…"}
            dir="auto"
            inputMode={field === "name" ? "text" : "numeric"}
          />
          <button
            type="button"
            className="aa-btn aa-btn-sm"
            disabled={!text.trim()}
            onClick={() => {
              apply(field, text.trim());
              setText("");
            }}
          >
            Fix
          </button>
          </div>
        </>
      )}
    </div>
  );
}

// --- danger-sign screening (cohort-aware) ------------------------------
function DangerSignsBlock({
  note,
  onChange,
}: {
  note: VisitNote;
  onChange: (note: VisitNote) => void;
}) {
  const signs = dangerSignNames(note.cohort);

  function setSign(sign: string, status: DangerSignStatus) {
    const next: VisitNote = structuredClone(note);
    setDangerSign(next, sign, status);
    onChange(next);
  }
  function markAllClear() {
    const next: VisitNote = structuredClone(note);
    for (const s of signs) {
      if (dangerSignStatus(next, s) === "unclear") setDangerSign(next, s, "absent");
    }
    onChange(next);
  }

  const present = presentDangerSigns(note);
  const unclear = signs.filter((s) => dangerSignStatus(note, s) === "unclear");

  return (
    <div className="aa-danger" data-alert={present.length > 0}>
      <div className="aa-row" style={{ justifyContent: "space-between" }}>
        <strong style={{ fontSize: "0.9rem" }}>Danger signs · खतरे के संकेत</strong>
        {unclear.length > 0 && (
          <button
            type="button"
            className="aa-btn aa-btn-sm"
            data-variant="ghost"
            onClick={markAllClear}
          >
            All fine
          </button>
        )}
      </div>

      <ul className="aa-danger-list">
        {signs.map((s) => {
          const status = dangerSignStatus(note, s);
          return (
            <li key={s} className="aa-danger-row" data-status={status}>
              <span className="aa-danger-name">{DANGER_LABEL_EN[s] ?? s}</span>
              <div className="aa-seg" role="group">
                <button
                  type="button"
                  aria-pressed={status === "present"}
                  data-danger="true"
                  onClick={() => setSign(s, "present")}
                >
                  Yes
                </button>
                <button
                  type="button"
                  aria-pressed={status === "absent"}
                  onClick={() => setSign(s, "absent")}
                >
                  No
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {unclear.length > 0 && (
        <p className="aa-note" style={{ marginTop: 6 }}>
          {unclear.length} {unclear.length === 1 ? "sign was" : "signs were"} not asked. Choose Yes or No for each, or “All fine”.
        </p>
      )}
    </div>
  );
}
