'use client';

// Interval dropdown for the polling dashboard (change 001, FR-11).

/** Fixed choices, in seconds (FR-11). */
export const POLL_INTERVAL_CHOICES = [10, 30, 60, 300] as const;
/** Lowest interval allowed anywhere (FR-10, FR-11). */
export const MIN_POLL_INTERVAL_SECONDS = 5;
export const POLL_INTERVAL_STORAGE_KEY = 'email-reader.pollIntervalSeconds';

export interface IntervalOption {
  seconds: number;
  label: string;
}

const label = (s: number) => (s % 60 === 0 ? `${s / 60} min` : `${s} s`);

/** The fixed choices, plus "Default (N s)" when the server default is not one of them; in order. */
export function intervalOptions(defaultSeconds: number): IntervalOption[] {
  const options: IntervalOption[] = POLL_INTERVAL_CHOICES.map((s) => ({ seconds: s, label: label(s) }));
  if (!options.some((o) => o.seconds === defaultSeconds)) {
    options.push({ seconds: defaultSeconds, label: `Default (${defaultSeconds} s)` });
  }
  return options.sort((a, b) => a.seconds - b.seconds);
}

/** The saved interval if it is one of the options and at least 5 s; otherwise null. Never throws. */
export function readStoredInterval(options: IntervalOption[]): number | null {
  try {
    const raw = window.localStorage.getItem(POLL_INTERVAL_STORAGE_KEY);
    if (raw === null) return null;
    const seconds = Number(raw);
    const valid = seconds >= MIN_POLL_INTERVAL_SECONDS && options.some((o) => o.seconds === seconds);
    return valid ? seconds : null;
  } catch {
    return null; // storage blocked (private mode, disabled site data)
  }
}

/** Saves the chosen interval. Never throws. */
export function storeInterval(seconds: number): void {
  try {
    window.localStorage.setItem(POLL_INTERVAL_STORAGE_KEY, String(seconds));
  } catch {
    // storage blocked: the choice just lasts for this page view
  }
}

export function PollIntervalSelect({
  value,
  options,
  onChange,
}: {
  value: number;
  options: IntervalOption[];
  onChange: (seconds: number) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-sm text-gray-600">
      Check every
      <select
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="rounded border border-gray-300 bg-white px-2 py-1 text-gray-900"
      >
        {options.map((o) => (
          <option key={o.seconds} value={o.seconds}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
