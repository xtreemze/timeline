import type { UiDialogElement } from "@ui-sdk/web/dialog";

const addressKey = "lum:hosted-workspace-address:v1";

export function normalizeHostedWorkspace(raw: string): string | null {
  const value = raw.trim();
  // Check raw syntax first: URL parsing would otherwise normalize dot segments
  // and accept an empty query, fragment, or userinfo as if absent.
  if (!/^https:\/\/[^\s\\/?#@%]+(?:\/|\/hosted\/)?$/i.test(value)) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (url.pathname === "/" || url.pathname === "/hosted/")
      ? `${url.origin}/hosted/`
      : null;
  } catch {
    return null;
  }
}

export function wireHostedAccount(
  closeProjectMenu: () => void,
  returnFocus: () => void,
  getStorage: () => Storage | null,
) {
  const group = document.querySelector<HTMLElement>("#hosted-account-group");
  const opener = document.querySelector<HTMLButtonElement>("#hosted-account-open");
  const dialog = document.querySelector<UiDialogElement>("#hosted-account");
  const form = document.querySelector<HTMLFormElement>("#hosted-account-form");
  const address = document.querySelector<HTMLInputElement>("#hosted-account-address");
  const remember = document.querySelector<HTMLInputElement>("#hosted-account-remember");
  const error = document.querySelector<HTMLElement>("#hosted-account-error");
  const forget = document.querySelector<HTMLButtonElement>("#hosted-account-forget");
  const close = document.querySelector<HTMLButtonElement>("#hosted-account-close");
  if (!(group && opener && dialog && form && address && remember && error && forget && close)) {
    return;
  }
  const save = (value: string | null) => {
    try {
      if (value) getStorage()?.setItem(addressKey, value);
      else getStorage()?.removeItem(addressKey);
    } catch {
      // Storage access is optional and never prevents opening the workspace.
    }
  };
  const clearError = () => {
    error.hidden = true;
    address.removeAttribute("aria-invalid");
  };

  group.hidden = false;
  opener.addEventListener("click", () => {
    let saved: string | null = null;
    try {
      saved = normalizeHostedWorkspace(getStorage()?.getItem(addressKey) ?? "");
    } catch {
      // Treat blocked storage as no saved workspace.
    }
    address.value = saved ?? "";
    remember.checked = Boolean(saved);
    forget.hidden = !saved;
    clearError();
    closeProjectMenu();
    dialog.open = true;
  });
  address.addEventListener("input", clearError);
  const closeDialog = () => {
    dialog.open = false;
    returnFocus();
  };
  close.addEventListener("click", closeDialog);
  // Escape, a press outside or Android's back gesture closed it.
  dialog.addEventListener("openchangecomplete", (event) => {
    if (!event.detail.value) returnFocus();
  });
  forget.addEventListener("click", () => {
    save(null);
    address.value = "";
    remember.checked = false;
    forget.hidden = true;
    clearError();
    address.focus({ preventScroll: true });
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const url = normalizeHostedWorkspace(address.value);
    if (!url) {
      error.hidden = false;
      address.setAttribute("aria-invalid", "true");
      address.focus({ preventScroll: true });
      return;
    }
    save(remember.checked ? url : null);
    window.open(url, "_blank", "noopener,noreferrer");
    closeDialog();
  });
}
