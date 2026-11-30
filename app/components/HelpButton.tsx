"use client";

// "Stuck?" help, solved at the doorstep. First the three fixes that cover
// most problems, so she rarely needs anyone. If she still needs a person,
// one tap opens WhatsApp to her ASHA Facilitator (1 per ~20 ASHAs under NHM)
// with the screen and time already filled in. No patient details are sent.
// Click-to-chat, same as "Remind the PHC": no API, no cost, any phone.

import { useState } from "react";

const STEP_NAME = ["Who", "Speak", "Check", "Save"];

const FIXES: { q: string; a: string }[] = [
  {
    q: "🎙 The mic is not working",
    a: "Type the visit in the box under the mic, using the guide (name, age, week…). Then tap Check.",
  },
  {
    q: "📶 No signal",
    a: "Keep going and tap Confirm and save. The visit stays on your phone and goes to the PHC when signal comes back.",
  },
  {
    q: "✎ A word was heard wrong",
    a: "On the Check screen, tap that box and fix it, or tap Speak again.",
  },
];

export function helpMessage(step: number, now = new Date()): string {
  const when = now.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  return [
    "ASHA Awaaz: I need help.",
    `Screen: step ${step + 1} (${STEP_NAME[step] ?? "?"})`,
    `Time: ${when}`,
    "Problem: ",
  ].join("\n");
}

export default function HelpButton({ step }: { step: number }) {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState<number | null>(null);

  return (
    <>
      <button
        type="button"
        className="aa-help-btn"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
      >
        ? Help
      </button>
      {open && (
        <div className="aa-help-backdrop" onClick={() => setOpen(false)}>
          <div
            className="aa-help"
            role="dialog"
            aria-label="Help"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="aa-row" style={{ justifyContent: "space-between" }}>
              <h2 className="aa-help-title">Stuck? · मदद</h2>
              <button
                type="button"
                className="aa-help-x"
                onClick={() => setOpen(false)}
                aria-label="Close help"
              >
                ✕
              </button>
            </div>
            <p className="aa-help-sub">Try these first:</p>
            <ul className="aa-help-list">
              {FIXES.map((f, i) => (
                <li key={f.q}>
                  <button
                    type="button"
                    aria-expanded={shown === i}
                    onClick={() => setShown(shown === i ? null : i)}
                  >
                    {f.q}
                  </button>
                  {shown === i && <p>{f.a}</p>}
                </li>
              ))}
            </ul>
            <a
              className="aa-btn aa-help-wa"
              href={`https://wa.me/?text=${encodeURIComponent(helpMessage(step))}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              💬 Message my facilitator
            </a>
            <p className="aa-help-foot">
              Opens WhatsApp with the screen and time filled in. Add your problem
              and send it to your ASHA Facilitator. No patient details are shared.
            </p>
          </div>
        </div>
      )}
    </>
  );
}
