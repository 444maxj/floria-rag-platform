export function initSpot(el: HTMLElement) {
  const handler = (e: MouseEvent) => {
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--spot-x", `${e.clientX - rect.left}px`);
    el.style.setProperty("--spot-y", `${e.clientY - rect.top}px`);
  };
  el.addEventListener("mousemove", handler);
  return () => el.removeEventListener("mousemove", handler);
}
