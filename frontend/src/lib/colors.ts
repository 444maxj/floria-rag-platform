// Document color palette (index → Tailwind-compatible values)
export const DOC_COLORS = [
  { bg: "#eb5757", text: "#fff", label: "coral" },
  { bg: "#4f8ef7", text: "#fff", label: "blue" },
  { bg: "#f7c948", text: "#000", label: "gold" },
  { bg: "#4ecb71", text: "#000", label: "lime" },
  { bg: "#c084fc", text: "#fff", label: "purple" },
  { bg: "#fb923c", text: "#fff", label: "orange" },
  { bg: "#38bdf8", text: "#000", label: "sky" },
  { bg: "#f472b6", text: "#fff", label: "pink" },
];

export function colorOf(index: number) {
  return DOC_COLORS[index % DOC_COLORS.length];
}
