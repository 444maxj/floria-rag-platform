// Iridescent palette (index → colors matching goal UI)
export const DOC_COLORS = [
  { bg: "#9ff3ff", text: "#14122a", label: "cyan" },
  { bg: "#ffc2f0", text: "#14122a", label: "pink" },
  { bg: "#b7a4ff", text: "#14122a", label: "violet" },
  { bg: "#fff3b0", text: "#14122a", label: "gold" },
  { bg: "#7ef7c9", text: "#14122a", label: "mint" },
  { bg: "#ffb88c", text: "#14122a", label: "peach" },
];

export function colorOf(index: number) {
  return DOC_COLORS[index % DOC_COLORS.length];
}
