import { ReusableEditRequestSheetElement } from "./reusable/edit-request-sheet.ts";

if (!customElements.get("luum-edit-request-sheet")) {
  customElements.define(
    "luum-edit-request-sheet",
    class extends ReusableEditRequestSheetElement {},
  );
}
