interface MarkedField {
  readonly control: HTMLElement;
  readonly describedBy: string | null;
  readonly clear: () => void;
}

/** What a person's change to a field fires; `daterangechange` comes from the date picker. */
const CHANGE_EVENTS = ["input", "change", "daterangechange"] as const;

const marked = new WeakMap<HTMLElement, MarkedField>();

function unmark(message: HTMLElement): void {
  const field = marked.get(message);
  if (!field) return;
  marked.delete(message);
  for (const type of CHANGE_EVENTS) field.control.removeEventListener(type, field.clear);
  field.control.removeAttribute("aria-invalid");
  if (field.describedBy === null) field.control.removeAttribute("aria-describedby");
  else field.control.setAttribute("aria-describedby", field.describedBy);
}

/**
 * Shows a form's error message, or hides it when `text` is empty. With `control`, the field at
 * fault is focused, marked invalid and described by the message until the person changes it.
 */
export function setFormError(message: HTMLElement, text = "", control?: HTMLElement): void {
  unmark(message);
  message.textContent = text;
  message.hidden = !text;
  if (!text) return;
  message.scrollIntoView?.({ block: "nearest" });
  if (!control) return;
  const describedBy = control.getAttribute("aria-describedby");
  const clear = () => setFormError(message);
  marked.set(message, { control, describedBy, clear });
  control.setAttribute("aria-invalid", "true");
  control.setAttribute("aria-describedby", [message.id, describedBy].filter(Boolean).join(" "));
  for (const type of CHANGE_EVENTS) control.addEventListener(type, clear);
  control.focus();
}
