// ASHA Awaaz — "who is this visit for?" picker.
//
// On a household visit the ASHA worker meets different people — a pregnant
// woman, an adolescent girl, a new mother. Each is a SEPARATE record with its
// own question set. She picks who this visit is for BEFORE speaking, so
// structuring, validation and the confirm screen all run cohort-aware.
"use client";

import Link from "next/link";
import { Cohort } from "../lib/schema";

interface Props {
  onPick: (cohort: Cohort) => void;
}

interface Option {
  cohort: Cohort | null; // null = roadmap (coming soon)
  slug?: string; // preview page under /next
  emoji: string;
  title: string; // Hindi
  sub: string; // who / what
}

const OPTIONS: Option[] = [
  { cohort: "pregnant", emoji: "🤰", title: "Pregnant woman", sub: "गर्भवती महिला · ANC check" },
  { cohort: "adolescent", emoji: "👧", title: "Adolescent girl (10–19)", sub: "किशोरी · anaemia, RKSK / WIFS" },
  { cohort: null, slug: "ncd", emoji: "👩", title: "Women 30+", sub: "NCD screening" },
  { cohort: null, slug: "pnc", emoji: "🤱", title: "New mother", sub: "Postnatal care" },
  { cohort: null, slug: "hbyc", emoji: "🧒", title: "Child under 5", sub: "Growth" },
];

export default function CohortPicker({ onPick }: Props) {
  return (
    <div className="aa-card">
      <h1 className="aa-h1">Who is this visit for?</h1>
      <p className="aa-sub">
        Each person gets her own record. · यह विज़िट किसके लिए?
      </p>

      <div className="aa-cohorts">
        {OPTIONS.filter((o) => o.cohort !== null).map((o) => (
          <button
            key={o.title}
            type="button"
            className="aa-cohort"
            data-live="true"
            onClick={() => o.cohort && onPick(o.cohort)}
          >
            <span className="aa-cohort-emoji" aria-hidden="true">
              {o.emoji}
            </span>
            <span className="aa-cohort-text">
              <span className="aa-cohort-title">{o.title}</span>
              <span className="aa-cohort-sub">{o.sub}</span>
            </span>
            <span className="aa-cohort-go" aria-hidden="true">›</span>
          </button>
        ))}
      </div>

      <div className="aa-soon">
        <span className="aa-soon-label">Coming soon · जल्द</span>
        {OPTIONS.filter((o) => o.cohort === null).map((o) => (
          <Link key={o.title} href={`/next/${o.slug}`} className="aa-soon-chip aa-soon-link">
            {o.emoji} {o.title} <span className="aa-soon-sub">· {o.sub}</span> ›
          </Link>
        ))}
      </div>
    </div>
  );
}
