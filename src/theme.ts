import { loadFont as inter } from "@remotion/google-fonts/Inter";
import { loadFont as jakarta } from "@remotion/google-fonts/PlusJakartaSans";
import { loadFont as amiri } from "@remotion/google-fonts/AmiriQuran";
import { loadFont as arabicSans } from "@remotion/google-fonts/NotoSansArabic";
export const digits = arabicSans("normal", { weights: ["700"], subsets: ["arabic"] }).fontFamily;
import { loadFont as outfit } from "@remotion/google-fonts/Outfit";
export const logoFont = outfit("normal", { weights: ["600"], subsets: ["latin"] }).fontFamily;
export const body = inter("normal", { weights: ["400", "500", "600", "700", "800"], subsets: ["latin"] }).fontFamily;
export const head = jakarta("normal", { weights: ["500", "600", "700", "800"], subsets: ["latin"] }).fontFamily;
export const quran = amiri("normal", { weights: ["400"], subsets: ["arabic", "latin"] }).fontFamily;
export const C = {
  green: "#4F6D2C", cream: "#FFF5E8", orange: "#FF9500", ink: "#0F172A", text: "#334155", mute: "#6B7280",
  line: "#E8EAED", page: "#FCFCFC", tint: "#ECEFE9", emerald: "#059669",
};
/** Invented people: no real student appears in the film. Phone numbers are from Ofcom's drama range. */
export const TEACHER = { name: "Yusuf Rahman", email: "yusuf@example.com" };
export const PEOPLE = [
  { n: "Ibrahim Khan", time: "4:30 PM", tel: "+44 7700 900142", pts: 312 },
  { n: "Maryam Ali", time: "5:00 PM", tel: "+44 7700 900187", pts: 248 },
  { n: "Bilal Ahmed", time: "5:45 PM", tel: "+44 7700 900123", pts: 224 },
  { n: "Aisha Yasin", time: "6:30 PM", tel: "+44 7700 900165", pts: 171 },
  { n: "Hamza Malik", time: "7:15 PM", tel: "+44 7700 900109", pts: 126 },
  { n: "Safiya Omar", time: "8:00 PM", tel: "+44 7700 900178", pts: 73 },
  { n: "Umar Siddiqui", time: "8:30 PM", tel: "+44 7700 900134", pts: 28 },
];
/** The portal's seven ranks: titles, thresholds and colours as defined in the portal. */
export const RANKS = [
  { min: 0, ar: "طالب", title: "Student", card: "#f8fafc,#ffffff,#f1f5f9", frame: "#cbd5e1,#e2e8f0,#cbd5e1", accent: "#475569", bar: "#cbd5e1,#64748b", chip: ["#f1f5f9", "#334155", "#e2e8f0"] },
  { min: 50, ar: "الطالب المجتهد", title: "Hardworking Student", card: "#ecfdf5,#f0fdf4,#d1fae5", frame: "#6ee7b7,#86efac,#34d399", accent: "#059669", bar: "#34d399,#22c55e", chip: ["#d1fae5", "#047857", "#a7f3d0"] },
  { min: 100, ar: "الطالب الجيد", title: "Good Student", card: "#f0f9ff,#eff6ff,#e0f2fe", frame: "#7dd3fc,#93c5fd,#60a5fa", accent: "#2563eb", bar: "#38bdf8,#3b82f6", chip: ["#e0f2fe", "#0369a1", "#bae6fd"] },
  { min: 150, ar: "الطالب المميز", title: "Great Student", card: "#fce7f3,#fff1f2,#bae6fd", frame: "#f9a8d4,#f5d0fe,#7dd3fc", accent: "#db2777", bar: "#f472b6,#fda4af,#38bdf8", chip: ["#fce7f3", "#be185d", "#fbcfe8"] },
  { min: 200, ar: "الطالب المبدع", title: "Excellent Student", card: "#fde68a,#fef9c3,#fcd34d", frame: "#fcd34d,#fef08a,#fbbf24", accent: "#d97706", bar: "#fbbf24,#fde047,#f59e0b", chip: ["#fef3c7", "#b45309", "#fde68a"] },
  { min: 250, ar: "الطالب الذكي", title: "Smart Student", card: "#ddd6fe,#f5f0ff,#efc4fb", frame: "#a78bfa,#c084fc,#e879f9", accent: "#6d28d9", bar: "#8b5cf6,#c084fc,#e879f9", chip: ["#ede9fe", "#6d28d9", "#ddd6fe"] },
  { min: 300, ar: "الطالب الأسطوري", title: "Elite Student", card: "#6b5a2a,#1b1830 34%,#3b1d45 66%,#5a4a2c", frame: "#fbbf24,#fde047,#f59e0b", accent: "#fcd34d", bar: "#fbbf24,#fde047,#f59e0b", chip: ["#0f172a", "#fcd34d", "#fbbf24"] },
];
export const rankOf = (pts: number) => RANKS.filter((r) => pts >= r.min).length - 1;
