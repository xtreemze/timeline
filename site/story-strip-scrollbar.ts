/**
 * A colored overview of the existing display-view scroller. The nav's native
 * scrollLeft remains the sole scroll position; this track only projects it
 * and forwards direct manipulation to the nav.
 */
export function bindStoryStripScrollbar(rail: HTMLElement, track: HTMLElement): () => void {
  const segmentHost = track.querySelector<HTMLElement>(".story-strip-scroll-segments");
  if (!segmentHost) return () => {};
  const segments = segmentHost;

  let groups: HTMLElement[] = [];
  let frame = 0;
  let geometryDirty = true;
  let rtl = false;
  let drag: { pointerId: number; offset: number } | null = null;

  const maxScroll = () => Math.max(0, rail.scrollWidth - rail.clientWidth);
  const position = () =>
    Math.min(maxScroll(), Math.max(0, rtl ? -rail.scrollLeft : rail.scrollLeft));
  const setPosition = (value: number) => {
    rail.scrollLeft = (rtl ? -1 : 1) * Math.max(0, Math.min(maxScroll(), value));
  };

  function updateThumb() {
    const total = rail.scrollWidth;
    const viewport = rail.clientWidth;
    const max = maxScroll();
    const scroll = position();
    track.style.setProperty("--scroll-thumb-start", `${total ? (scroll / total) * 100 : 0}%`);
    track.style.setProperty(
      "--scroll-thumb-size",
      `${total ? Math.min(1, viewport / total) * 100 : 100}%`,
    );
    track.setAttribute("aria-valuenow", String(max ? Math.round((scroll / max) * 100) : 0));
    track.setAttribute("aria-disabled", String(max === 0));
    track.tabIndex = max > 0 ? 0 : -1;
  }

  function updateSegments() {
    rtl = getComputedStyle(rail).direction === "rtl";
    track.dir = rtl ? "rtl" : "ltr";
    if (!rail.clientWidth || !groups.length) return;
    const boxes = groups.map((group) => {
      const box = group.getBoundingClientRect();
      return {
        label: group.getAttribute("aria-label") ?? "Guide",
        start: rtl ? -box.right : box.left,
        end: rtl ? -box.left : box.right,
      };
    });
    const firstBox = boxes[0];
    const lastBox = boxes.at(-1);
    if (!firstBox || !lastBox) return;
    const first = firstBox.start;
    const last = lastBox.end;
    const width = last - first;
    if (width <= 0) return;
    // The gap between two adjacent groups belongs half to each, so all of the
    // real content extent is represented; no arbitrary equal-size categories.
    segments.replaceChildren(
      ...boxes.map((box, index) => {
        const previous = boxes[index - 1];
        const next = boxes[index + 1];
        const start = previous ? (previous.end + box.start) / 2 : first;
        const end = next ? (box.end + next.start) / 2 : last;
        const segment = document.createElement("span");
        segment.className = "story-strip-scroll-segment";
        segment.dataset.section = box.label;
        segment.style.setProperty("--segment-width", `${((end - start) / width) * 100}%`);
        return segment;
      }),
    );
  }

  function schedule(geometry = false) {
    geometryDirty ||= geometry;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (geometryDirty) {
        geometryDirty = false;
        updateSegments();
      }
      updateThumb();
    });
  }

  const resize = new ResizeObserver(() => schedule(true));
  resize.observe(rail);
  function observeGroups() {
    for (const group of groups) resize.unobserve(group);
    groups = [...rail.querySelectorAll<HTMLElement>(":scope > .story-strip-group")];
    for (const group of groups) resize.observe(group);
    schedule(true);
  }
  observeGroups();
  const mutations = new MutationObserver((records) => {
    if (records.some((record) => record.type === "childList")) observeGroups();
    else schedule(true);
  });
  mutations.observe(rail, {
    childList: true,
    attributes: true,
    attributeFilter: ["hidden", "dir"],
  });
  mutations.observe(document.documentElement, { attributes: true, attributeFilter: ["dir"] });

  const scroll = () => schedule();
  rail.addEventListener("scroll", scroll, { passive: true });

  function pointerPosition(event: PointerEvent): number {
    const box = track.getBoundingClientRect();
    const offset = rtl ? box.right - event.clientX : event.clientX - box.left;
    return box.width ? (offset / box.width) * rail.scrollWidth : 0;
  }

  function pointerDown(event: PointerEvent) {
    if (!maxScroll() || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    track.focus({ preventScroll: true });
    const target = pointerPosition(event);
    const start = position();
    const viewport = rail.clientWidth;
    const offset = target >= start && target <= start + viewport ? target - start : viewport / 2;
    drag = { pointerId: event.pointerId, offset };
    track.setPointerCapture(event.pointerId);
    setPosition(target - offset);
  }

  function pointerMove(event: PointerEvent) {
    if (drag?.pointerId !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    setPosition(pointerPosition(event) - drag.offset);
  }

  function pointerEnd(event: PointerEvent) {
    if (drag?.pointerId !== event.pointerId) return;
    drag = null;
  }

  function keyDown(event: KeyboardEvent) {
    if (!maxScroll()) return;
    const step = Math.max(24, rail.clientWidth / 10);
    const value = position();
    let next: number;
    switch (event.key) {
      case "Home":
        next = 0;
        break;
      case "End":
        next = maxScroll();
        break;
      case "ArrowLeft":
        next = value + (rtl ? step : -step);
        break;
      case "ArrowRight":
        next = value + (rtl ? -step : step);
        break;
      case "PageUp":
        next = value - rail.clientWidth;
        break;
      case "PageDown":
        next = value + rail.clientWidth;
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    setPosition(next);
  }

  track.addEventListener("pointerdown", pointerDown);
  track.addEventListener("pointermove", pointerMove);
  track.addEventListener("pointerup", pointerEnd);
  track.addEventListener("pointercancel", pointerEnd);
  track.addEventListener("lostpointercapture", pointerEnd);
  track.addEventListener("keydown", keyDown);
  return () => {
    resize.disconnect();
    mutations.disconnect();
    cancelAnimationFrame(frame);
    rail.removeEventListener("scroll", scroll);
    track.removeEventListener("pointerdown", pointerDown);
    track.removeEventListener("pointermove", pointerMove);
    track.removeEventListener("pointerup", pointerEnd);
    track.removeEventListener("pointercancel", pointerEnd);
    track.removeEventListener("lostpointercapture", pointerEnd);
    track.removeEventListener("keydown", keyDown);
  };
}
