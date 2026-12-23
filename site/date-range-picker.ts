import "@ui-sdk/web/calendar";
import "@ui-sdk/web/popover";
import type { UiCalendarElement } from "@ui-sdk/web/calendar";
import type { UiPopoverElement } from "@ui-sdk/web/popover";

/**
 * A read-only field that opens a calendar for one date or a range. The UI SDK owns the calendar
 * grid, its keys and the popover; this class keeps the ISO start and end inputs in step.
 */

function pad(value: number | string): string {
  return String(value).padStart(2, "0");
}

interface ParsedDate {
  year: number;
  month: number;
  day: number;
  value: string;
}

function parseDate(value: unknown): ParsedDate | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || "").trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(0, 0, 0, 0);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return null;
  return {
    year,
    month,
    day,
    value: `${String(year).padStart(4, "0")}-${pad(month)}-${pad(day)}`,
  };
}

export function formatDisplay(start: unknown, end: unknown, mode: string): string {
  const parsedStart = parseDate(start);
  if (!parsedStart) return "";
  const date = new Date(0);
  date.setUTCFullYear(parsedStart.year, parsedStart.month - 1, parsedStart.day);
  const format = new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  if (mode !== "range" || !end || end === start) return format.format(date);

  const parsedEnd = parseDate(end);
  if (!parsedEnd) return format.format(date);
  const endDate = new Date(0);
  endDate.setUTCFullYear(parsedEnd.year, parsedEnd.month - 1, parsedEnd.day);

  if (parsedStart.year === parsedEnd.year && parsedStart.month === parsedEnd.month) {
    const monthYear = new Intl.DateTimeFormat(undefined, {
      year: "numeric",
      month: "short",
      timeZone: "UTC",
    }).format(date);
    return `${parsedStart.day}–${parsedEnd.day} ${monthYear}`;
  }
  return `${format.format(date)} – ${format.format(endDate)}`;
}

interface DateRangePickerOptions {
  input: HTMLInputElement;
  popover: UiPopoverElement;
  calendar: UiCalendarElement;
  yearInput: HTMLInputElement;
  clearButton: HTMLElement;
  startInput: HTMLInputElement;
  endInput: HTMLInputElement;
  mode?: string;
}

class DateRangePicker {
  readonly #input: HTMLInputElement;
  readonly #popover: UiPopoverElement;
  readonly #calendar: UiCalendarElement;
  readonly #yearInput: HTMLInputElement;
  readonly #startInput: HTMLInputElement;
  readonly #endInput: HTMLInputElement;
  #mode: "range" | "event";
  #start = "";
  #end = "";

  constructor(options: DateRangePickerOptions) {
    this.#input = options.input;
    this.#popover = options.popover;
    this.#calendar = options.calendar;
    this.#yearInput = options.yearInput;
    this.#startInput = options.startInput;
    this.#endInput = options.endInput;
    this.#mode = options.mode === "range" ? "range" : "event";
    this.#calendar.setAttribute("mode", this.#mode === "range" ? "range" : "single");
    this.#bind(options.clearButton);
    this.#showYear(this.#calendar.api.getMonth());
  }

  #bind(clearButton: HTMLElement): void {
    this.#input.addEventListener("click", () => this.open());
    this.#input.addEventListener("keydown", (event: KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " " || event.key === "ArrowDown") {
        event.preventDefault();
        this.open();
      }
    });
    clearButton.addEventListener("click", () => {
      this.clear();
      this.#close();
    });
    this.#yearInput.addEventListener("change", () => {
      const month = this.#calendar.api.getMonth();
      const year = Math.trunc(Number(this.#yearInput.value));
      if (year >= 1 && year <= 9999) {
        this.#calendar.api.setMonth(`${String(year).padStart(4, "0")}${month.slice(4)}`);
      }
      this.#showYear(this.#calendar.api.getMonth());
    });
    this.#calendar.addEventListener("monthchange", (event) => this.#showYear(event.detail.value));
    this.#calendar.addEventListener("anchorchange", (event) => {
      // The first press of a range already counts as its start.
      const { value, reason } = event.detail;
      if (value) this.#commit(value, "");
      else if (reason === "escape-key") this.#commitValue(this.#calendar.api.getValue());
    });
    this.#calendar.addEventListener("valuechange", (event) => {
      if (event.detail.reason !== "item-press") return;
      this.#commitValue(event.detail.value);
      this.#close();
    });
  }

  #commitValue(value: string | readonly string[] | null): void {
    if (typeof value === "string") this.#commit(value, "");
    else this.#commit(value?.[0] ?? "", value?.[1] ?? "");
  }

  #commit(start: string, end: string): void {
    this.#start = start;
    this.#end = end;
    this.#sync(true);
  }

  #close(): void {
    this.#popover.api.close();
    this.#input.focus();
  }

  #showYear(month: string): void {
    this.#yearInput.value = String(Number(month.slice(0, 4)));
  }

  /** Shows the picker's dates in the calendar, which fires no change event. */
  #show(): void {
    if (this.#mode === "range") {
      this.#calendar.value = this.#start ? [this.#start, this.#end || this.#start] : null;
    } else {
      this.#calendar.value = this.#start || null;
    }
    if (this.#start) this.#calendar.month = this.#start.slice(0, 7);
    this.#showYear(this.#calendar.api.getMonth());
  }

  setMode(mode: string): void {
    const next = mode === "range" ? "range" : "event";
    if (this.#mode === next) return;
    this.#mode = next;
    this.#calendar.setAttribute("mode", next === "range" ? "range" : "single");
    this.#input.placeholder = next === "range" ? "Choose start and end dates" : "Choose a date";
    if (next === "event") {
      this.#end = "";
      this.#sync();
    }
    this.#show();
  }

  open(): void {
    if (this.#popover.api.isOpen()) return;
    this.#show();
    void this.#popover.api.open();
  }

  setRange(start: unknown, end: unknown = ""): void {
    this.#start = parseDate(start)?.value || "";
    this.#end = this.#mode === "range" ? parseDate(end)?.value || "" : "";
    this.#sync();
    this.#show();
  }

  clear(): void {
    this.#commit("", "");
    this.#show();
  }

  #sync(dispatch = false): void {
    this.#startInput.value = this.#start;
    this.#endInput.value = this.#mode === "range" ? this.#end : "";
    this.#input.value = formatDisplay(this.#start, this.#end, this.#mode);
    this.#input.setAttribute(
      "aria-label",
      this.#input.value
        ? `${this.#mode === "range" ? "Date range" : "Date"}: ${this.#input.value}`
        : this.#mode === "range"
          ? "Choose date range"
          : "Choose date",
    );
    if (dispatch) {
      this.#startInput.dispatchEvent(new Event("change", { bubbles: true }));
      this.#endInput.dispatchEvent(new Event("change", { bubbles: true }));
      this.#input.dispatchEvent(
        new CustomEvent("daterangechange", {
          bubbles: true,
          detail: { start: this.#start, end: this.#end, mode: this.#mode },
        }),
      );
    }
  }
}

export function create(options: DateRangePickerOptions): DateRangePicker {
  return new DateRangePicker(options);
}

const TimelineDateRangePickerObj = {
  create,
  formatDisplay,
  parseDate,
} as const;

export const TimelineDateRangePicker = Object.freeze(TimelineDateRangePickerObj);
