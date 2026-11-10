"use client";

import { PlusCircle, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { PARTS_LIMITS } from "@/lib/types";

type Option = { type: "suggestion" | "new"; value: string };

/**
 * A combobox-style multi-tag input: type to search previously-used suggestions (scoped by the
 * caller, e.g. to one subsystem) or type a new value and add it as a tag. Posts as a single
 * hidden JSON-array input named `name`, same shape `submitSurvey` expects for a "parts" question.
 */
export function TagInput({
  name,
  suggestions,
  defaultValue,
  placeholder,
  disabled = false,
  maxTags = PARTS_LIMITS.maxTags,
  maxTagLength = PARTS_LIMITS.maxTagLength,
}: {
  name: string;
  suggestions: string[];
  defaultValue?: string[];
  placeholder?: string;
  disabled?: boolean;
  maxTags?: number;
  maxTagLength?: number;
}) {
  const [tags, setTags] = useState<string[]>(defaultValue ?? []);
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);
  const [suppressPopover, setSuppressPopover] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const uid = useId();

  const atMaxTags = tags.length >= maxTags;
  const normalizedTags = new Set(tags.map((t) => t.toLowerCase()));
  const trimmedText = text.trim();

  const filteredSuggestions = suggestions.filter(
    (s) => !normalizedTags.has(s.toLowerCase()) && s.toLowerCase().includes(trimmedText.toLowerCase()),
  );
  const exactExists =
    trimmedText !== "" &&
    (normalizedTags.has(trimmedText.toLowerCase()) ||
      suggestions.some((s) => s.toLowerCase() === trimmedText.toLowerCase()));
  const showAddNew = trimmedText !== "" && !exactExists;

  const options: Option[] = [
    ...filteredSuggestions.map((value): Option => ({ type: "suggestion", value })),
    ...(showAddNew ? [{ type: "new", value: trimmedText } as Option] : []),
  ];
  const showPopover = focused && !suppressPopover && !atMaxTags && options.length > 0;

  const listboxId = `${uid}-listbox`;
  const optionId = (i: number) => `${uid}-option-${i}`;

  function addTag(raw: string) {
    if (atMaxTags || disabled) return;
    const trimmed = raw.trim().slice(0, maxTagLength);
    if (!trimmed) return;
    if (normalizedTags.has(trimmed.toLowerCase())) {
      setText("");
      setActiveIndex(-1);
      return;
    }
    setTags((prev) => [...prev, trimmed]);
    setText("");
    setActiveIndex(-1);
    setSuppressPopover(false);
  }

  function removeTag(value: string) {
    if (disabled) return;
    setTags((prev) => prev.filter((t) => t !== value));
    inputRef.current?.focus();
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      if (!options.length) return;
      e.preventDefault();
      setSuppressPopover(false);
      setActiveIndex((i) => (i + 1) % options.length);
    } else if (e.key === "ArrowUp") {
      if (!options.length) return;
      e.preventDefault();
      setSuppressPopover(false);
      setActiveIndex((i) => (i <= 0 ? options.length - 1 : i - 1));
    } else if (e.key === "Enter") {
      if (activeIndex >= 0 && options[activeIndex]) {
        e.preventDefault();
        addTag(options[activeIndex].value);
      } else if (trimmedText) {
        e.preventDefault();
        addTag(trimmedText);
      }
    } else if (e.key === ",") {
      if (trimmedText) {
        e.preventDefault();
        addTag(trimmedText);
      }
    } else if (e.key === "Backspace") {
      if (text === "" && tags.length > 0) {
        setTags((prev) => prev.slice(0, -1));
      }
    } else if (e.key === "Escape") {
      if (showPopover) {
        e.preventDefault();
        setSuppressPopover(true);
      }
    }
  }

  return (
    <div className="relative">
      <div
        className={`flex min-h-9 w-full flex-wrap items-center gap-1.5 rounded-control border border-line-strong bg-surface px-2 py-1 text-sm text-ink shadow-xs focus-within:border-accent focus-within:ring-[3px] focus-within:ring-accent/25 ${disabled ? "opacity-50" : ""}`}
      >
        {tags.map((tag) => (
          <span
            key={tag}
            className="inline-flex h-7 items-center gap-1 rounded-full bg-accent-soft pl-2.5 pr-1 text-sm text-accent-ink"
          >
            {tag}
            <button
              type="button"
              className="grid size-5 shrink-0 place-items-center rounded-full hover:bg-accent/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              aria-label={`Remove tag "${tag}"`}
              disabled={disabled}
              onClick={() => removeTag(tag)}
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={showPopover}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={activeIndex >= 0 ? optionId(activeIndex) : undefined}
          className="min-w-24 flex-1 border-0 bg-transparent p-1 text-sm text-ink placeholder:text-ink-3 focus:outline-none"
          value={text}
          placeholder={tags.length === 0 ? placeholder : undefined}
          disabled={disabled || atMaxTags}
          onChange={(e) => {
            setText(e.target.value);
            setSuppressPopover(false);
            setActiveIndex(-1);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={onKeyDown}
        />
      </div>

      {showPopover && (
        <ul
          id={listboxId}
          role="listbox"
          className="absolute z-10 mt-1 max-h-48 w-full animate-pop-in overflow-y-auto rounded-control border border-line bg-surface shadow-pop"
        >
          {options.map((opt, i) => (
            <li key={`${opt.type}-${opt.value}`} role="option" id={optionId(i)} aria-selected={activeIndex === i}>
              <button
                type="button"
                className={`flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-surface-hover ${activeIndex === i ? "bg-accent-soft" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => addTag(opt.value)}
              >
                {opt.type === "new" ? (
                  <>
                    <PlusCircle className="size-4 shrink-0 text-ink-3" aria-hidden />
                    Add &ldquo;{opt.value}&rdquo;
                  </>
                ) : (
                  opt.value
                )}
              </button>
            </li>
          ))}
        </ul>
      )}

      {atMaxTags && <p className="mt-1.5 text-[13px] text-ink-3">Up to {maxTags} parts.</p>}

      <input type="hidden" name={name} value={JSON.stringify(tags)} />
    </div>
  );
}
