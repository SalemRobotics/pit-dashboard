"use client";

import { useState } from "react";
import { TagInput } from "@/components/tag-input";
import { PARTS_LIMITS, type PartsTags, type Question } from "@/lib/types";
import { inputClass, labelClass, textareaClass } from "./ui";

const chipClass =
  "flex min-h-10 cursor-pointer items-center gap-2 rounded-control border border-line-strong bg-surface px-3.5 text-sm text-ink shadow-xs transition hover:bg-surface-hover has-[:checked]:border-accent has-[:checked]:bg-accent-soft has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring";

function Required() {
  return <span className="ml-1.5 font-normal text-ink-3">Required</span>;
}

function RadioGroup({
  q,
  options,
  onChange,
}: {
  q: Question;
  options: string[];
  onChange?: (value: string) => void;
}) {
  return (
    <fieldset>
      <legend className={labelClass}>
        {q.label}
        {q.required && <Required />}
      </legend>
      <div className="flex flex-wrap gap-2">
        {options.map((opt, i) => (
          <label key={opt} htmlFor={`q_${q.id}_${i}`} className={chipClass}>
            <input
              type="radio"
              id={`q_${q.id}_${i}`}
              name={`q_${q.id}`}
              value={opt}
              required={q.required}
              className="size-4 accent-accent"
              onChange={(e) => onChange?.(e.target.value)}
            />
            {opt}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** The field for a single non-"parts" question. "parts" questions are rendered by PartsField below. */
function QuestionField({
  q,
  onChoiceChange,
}: {
  q: Question;
  onChoiceChange?: (value: string) => void;
}) {
  const id = `q_${q.id}`;
  const label = (
    <>
      {q.label}
      {q.required && <Required />}
    </>
  );
  if (q.type === "yesno") return <RadioGroup q={q} options={["Yes", "No"]} />;
  if (q.type === "choice") {
    if (q.options.length <= 6) return <RadioGroup q={q} options={q.options} onChange={onChoiceChange} />;
    return (
      <div>
        <label htmlFor={id} className={labelClass}>
          {label}
        </label>
        <select
          id={id}
          name={id}
          required={q.required}
          defaultValue=""
          className={inputClass}
          onChange={(e) => onChoiceChange?.(e.target.value)}
        >
          <option value="" disabled={q.required}>
            Choose one
          </option>
          {q.options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </div>
    );
  }
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      {q.type === "longtext" ? (
        <textarea id={id} name={id} required={q.required} rows={4} className={textareaClass} />
      ) : (
        <input id={id} name={id} type="text" required={q.required} className={inputClass} />
      )}
    </div>
  );
}

/**
 * A "parts" question: hidden until the choice question it's linked to has an answer, then shows a
 * tag input scoped to that answer. Remounted (via the caller's `key`) whenever the linked value
 * changes, so switching e.g. subsystems starts the tag list fresh instead of keeping stale tags.
 */
function PartsField({ q, linkedValue, partsTags }: { q: Question; linkedValue: string; partsTags: PartsTags }) {
  const id = `q_${q.id}`;
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {q.label}
        {q.required && <Required />}
      </label>
      <TagInput
        name={id}
        suggestions={partsTags[q.linkedQuestionId!]?.[linkedValue] ?? []}
        maxTags={PARTS_LIMITS.maxTags}
        maxTagLength={PARTS_LIMITS.maxTagLength}
        placeholder="Type to search or add a part"
      />
    </div>
  );
}

/** One field per question (names `q_<id>`), plus the optional name field. */
export function SurveyFields({ questions, partsTags }: { questions: Question[]; partsTags: PartsTags }) {
  // Tracks the live-selected value of every "choice" question, so a "parts" question linked to one
  // can show/hide itself and scope its suggestions as soon as its answer changes.
  const [linkedValues, setLinkedValues] = useState<Record<string, string>>({});

  return (
    <div className="space-y-5">
      {questions.map((q) => {
        if (q.type === "parts") {
          const linkedValue = q.linkedQuestionId ? linkedValues[q.linkedQuestionId] ?? "" : "";
          if (!linkedValue) return null;
          return <PartsField key={`${q.id}-${linkedValue}`} q={q} linkedValue={linkedValue} partsTags={partsTags} />;
        }
        return (
          <QuestionField
            key={q.id}
            q={q}
            onChoiceChange={(value) => setLinkedValues((prev) => ({ ...prev, [q.id]: value }))}
          />
        );
      })}
      <div>
        <label htmlFor="submittedBy" className={labelClass}>
          Your name
          <Required />
        </label>
        <input
          id="submittedBy"
          name="submittedBy"
          type="text"
          autoComplete="name"
          required
          maxLength={80}
          className={inputClass}
        />
      </div>
    </div>
  );
}
