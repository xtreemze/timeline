interface MarkedField {
  readonly control: HTMLElement;
  readonly describedBy: string | null;
  readonly clear: () => void;
}

const marked = new WeakMap<HTMLElement, MarkedField>();

function unmark(message: HTMLElement): void {
  const field = marked.get(message);
  if (!field) return;
  marked.delete(message);
  field.control.removeEventListener("input", field.clear);
  field.control.removeEventListener("change", field.clear);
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
  if (!(text && control)) return;
  const describedBy = control.getAttribute("aria-describedby");
  const clear = () => setFormError(message);
  marked.set(message, { control, describedBy, clear });
  control.setAttribute("aria-invalid", "true");
  control.setAttribute("aria-describedby", [message.id, describedBy].filter(Boolean).join(" "));
  control.addEventListener("input", clear);
  control.addEventListener("change", clear);
  control.focus();
}
