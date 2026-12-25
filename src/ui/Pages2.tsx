import React from "react";
import { Camera, Check, ChevronDown, ChevronLeft, ChevronRight, Clock, FileText, GraduationCap, Layers, Lightbulb, List, Save, Star, Menu, Pencil, Plus, Printer, RefreshCw, RotateCcw, Search, TrendingUp, Trophy, Underline, User, Users, BookOpen, X } from "lucide-react";
import { C, PEOPLE, RANKS, TEACHER, digits, head, quran, rankOf } from "../theme";
import { AWARD_OPEN, AWARD_PICK, RANK_START, S, inOut, p } from "../timeline";
import { Avatar, Box, Title, card, rise } from "./Shell";
import { Hero } from "./Pages1";

const press = (t: number, at: number) => p(t, at - 0.05, at) - p(t, at + 0.02, at + 0.22);
/** Al-Fatihah exactly as the portal's page view shows it, line by line. */
export const LINES = [
  "بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ ﴿١",
  "ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَـٰلَمِينَ ﴿٢",
  "ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ ﴿٣ مَـٰلِكِ يَوْمِ ٱلدِّينِ ﴿٤",
  "إِيَّاكَ نَعْبُدُ وَإِيَّاكَ نَسْتَعِينُ ﴿٥ ٱهْدِنَا",
  "ٱلصِّرَٰطَ ٱلْمُسْتَقِيمَ ﴿٦ صِرَٰطَ ٱلَّذِينَ أَنْعَمْتَ",
  "عَلَيْهِمْ غَيْرِ ٱلْمَغْضُوبِ عَلَيْهِمْ",
  "وَلَا ٱلضَّآلِّينَ ﴿٧",
];
const SURAHS = [["Al-Fatihah", "الفاتحة"], ["Al-Baqarah", "البقرة"], ["Ali 'Imran", "آل عمران"], ["An-Nisa", "النساء"], ["Al-Ma'idah", "المائدة"], ["Al-An'am", "الأنعام"]];
export const MARK_AT = 33.05;
export const Quran: React.FC<{ t: number }> = ({ t }) => {
  const mark = p(t, MARK_AT, MARK_AT + 0.4, inOut), saved = p(t, 34.45, 34.9), scroll = 190 * p(t, 31.85, 32.75, inOut);
  const pick = p(t, 31.2, 31.4) * (1 - p(t, 31.72, 31.85));
  return (
    <Box x={0} y={-scroll} w={1336} h={1000}>
      <Hero h={207}>
        <Box x={32} y={33} style={{ fontSize: 11, fontWeight: 600, letterSpacing: 1.8, opacity: 0.8 }}>QURAN</Box>
        <Box x={32} y={53} style={{ fontFamily: head, fontWeight: 700, fontSize: 30, letterSpacing: "-.02em" }}>Quran Mistakes</Box>
        <Box x={32} y={96} style={{ fontSize: 14.5, opacity: 0.85, whiteSpace: "nowrap" }}>Listen to the student recite, underline every word they stumble on, and it stays saved for review.</Box>
        {["Maryam Ali", "1. Al-Fatihah"].map((v, i) => <Box key={v} x={32 + i * 264} y={135} w={256} h={40} style={{ background: "#fff", color: C.ink, borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 12px", fontSize: 14.5, fontWeight: 500 }}>{v}<ChevronDown size={16} color="#666" /></Box>)}
      </Hero>
      <Box x={320} y={255} w={647} h={690} style={{ ...card, ...rise(t, S.quran + 0.15), overflow: "hidden" }}>
        <Box x={0} y={0} w={647} h={61} style={{ background: "#FEF8E8", borderBottom: `1px solid ${C.line}` }} />
        <Box x={16} y={14} style={{ fontFamily: head, fontWeight: 700, fontSize: 14, color: C.ink }}>1. Al-Fatihah</Box>
        <Box x={16} y={35} style={{ fontSize: 11.5, color: C.mute }}>7 ayahs · tap a word to underline a mistake</Box>
        <Box x={453} y={15} w={125} h={31} style={{ background: "#fff", border: `1px solid ${C.line}`, borderRadius: 8 }} />
        <Box x={456} y={18} w={61} h={25} style={{ background: C.green, color: "#fff", borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, fontSize: 11.5, fontWeight: 600 }}><Menu size={13} />Page</Box>
        <Box x={522} y={18} w={54} h={25} style={{ color: C.mute, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, fontSize: 11.5, fontWeight: 600 }}><List size={13} />List</Box>
        <Box x={588} y={12} style={{ fontFamily: quran, fontSize: 20, color: C.green, lineHeight: "40px" }}>الفاتحة</Box>
        <Box x={13} y={74} w={606} h={590} style={{ background: "#FFFDF5", border: "2px solid #C9D3BB", borderRadius: 10 }} />
        <Box x={35} y={100} w={562} h={59} style={{ background: "#EDEFE1", border: "1px solid #B9C5A9", borderRadius: 6, textAlign: "center", fontFamily: quran, fontSize: 20.5, lineHeight: "62px", color: C.green }}>سُورَةُ الفاتحة</Box>
        {LINES.map((l, i) => (
          <div key={l} dir="rtl" style={{ position: "absolute", left: 13, width: 606, top: 172 + i * 66.5, height: 66.5, display: "flex", justifyContent: "center", alignItems: "center", gap: 9, fontFamily: quran, fontSize: 25.6, color: "#0A0A0A" }}>
            {l.split(" ").map((w, j) => w[0] === "﴿"
              ? <span key={j} style={{ width: 18, height: 18, borderRadius: 18, border: "1px solid #A9B894", color: C.green, fontFamily: digits, fontWeight: 700, fontSize: 12, display: "grid", placeItems: "center", lineHeight: "18px", marginTop: 12 }}>{w.slice(1)}</span>
              : <span key={j} id={i === 4 && j === 1 ? "mistake" : undefined} style={{ position: "relative", lineHeight: "66px", whiteSpace: "nowrap" }}>{w}{i === 4 && j === 1 && <span style={{ position: "absolute", right: 0, bottom: 10, height: 3, width: `${mark * 100}%`, background: "#EF4444", borderRadius: 2 }} />}</span>)}
          </div>
        ))}
      </Box>
      <Box x={983} y={257} style={{ ...rise(t, S.quran + 0.25), fontFamily: head, fontWeight: 700, fontSize: 14, color: C.ink }}>Maryam Ali</Box>
      <Box x={1265} y={255} w={39} h={21} style={{ background: C.tint, color: C.green, borderRadius: 20, display: "flex", alignItems: "center", justifyContent: "center", gap: 5, fontSize: 12, fontWeight: 700, scale: String(1 + 0.25 * (saved - p(t, 34.9, 35.2))) }}><Underline size={11} />{saved > 0 ? 1 : 0}</Box>
      {pick > 0 && <Box x={616} y={211} w={288} h={318} style={{ background: "#fff", border: `1px solid ${C.line}`, borderRadius: 9, boxShadow: "0 14px 34px -10px rgba(15,23,42,.3)", opacity: pick, translate: `0px ${(1 - pick) * -10}px`, overflow: "hidden", zIndex: 5 }}>
        <Box x={8} y={8} w={270} h={38} style={{ border: "1.5px solid #111", borderRadius: 7, display: "flex", alignItems: "center", gap: 9, paddingLeft: 11, fontSize: 14.5, color: "#737B87" }}><Search size={15} />Search surah...</Box>
        {SURAHS.map(([a, b], i) => <Box key={a} x={8} y={54 + i * 40} w={270} h={40} style={{ background: i ? "#fff" : C.tint, borderRadius: 7, color: i ? C.ink : C.green, fontWeight: i ? 400 : 600, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 11px", fontSize: 14.5 }}>{i + 1}. {a}<span style={{ fontFamily: quran, fontSize: 17, color: i ? C.mute : C.green }}>{b}</span></Box>)}
      </Box>}
      {saved === 0
        ? <Box x={983} y={283} w={321} h={138} style={{ border: "1px dashed #D5DAE0", borderRadius: 16, textAlign: "center", padding: "43px 18px" }}><div style={{ fontWeight: 500, fontSize: 14.5, color: C.ink }}>No mistakes saved yet</div><div style={{ fontSize: 12, color: C.mute, marginTop: 6, lineHeight: "16px" }}>Underline a word while the student recites and it will be saved here.</div></Box>
        : <Box x={983} y={287} w={321} h={86} style={{ ...card, borderRadius: 12, padding: "11px 13px", opacity: saved, translate: `${(1 - saved) * -46}px 0px` }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: C.green }}>Al-Fatihah · Ayah 6</div>
          <div dir="rtl" style={{ fontFamily: quran, fontSize: 21, lineHeight: "46px", color: C.ink, textAlign: "left" }}>ٱلْمُسْتَقِيمَ</div>
          <X size={14} color="#94A3B8" style={{ position: "absolute", right: 14, top: 14 }} />
        </Box>}
    </Box>
  );
};

const REP = [[17, 1, 0, 0, 94], [16, 1, 0, 1, 94], [16, 1, 0, 1, 94], [16, 1, 1, 0, 94], [16, 1, 0, 0, 94], [15, 2, 0, 1, 88], [14, 4, 0, 1, 78]];
const REPN = [6, 0, 1, 3, 4, 2, 5];
export const Reports: React.FC<{ t: number }> = ({ t }) => {
  const k = p(t, S.reports + 0.35, S.reports + 1.5, inOut);
  const cards: [string, number, string, string, string, typeof Check][] = [["Avg Attendance", 91, "%", C.ink, "#D1FAE5", TrendingUp], ["Total Present", 110, "", "#16A34A", "#DCFCE7", Check], ["Total Absent", 11, "", "#DC2626", "#FEE2E2", X], ["Missed", 1, "", "#475569", "#F3F4F6", Clock], ["Compensated", 4, "", "#D97706", "#FEF3C7", RefreshCw]];
  return (<>
    <Title a="Reports" b="Monthly attendance summaries" />
    <Box x={1157} y={42} w={147} h={36} style={{ background: press(t, 40.05) > 0.3 ? "#D1FAE5" : "#fff", border: "1px solid #A7E3C9", color: "#047857", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", gap: 13, fontSize: 14, fontWeight: 500, scale: String(1 - press(t, 40.05) * 0.06) }}><Printer size={16} />Print Report</Box>
    <Box x={320} y={112} w={255} h={50} style={{ ...card, borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 14px", fontWeight: 600, fontSize: 16.5, color: C.ink }}><ChevronLeft size={17} />December 2026<ChevronRight size={17} /></Box>
    {cards.map(([l, v, u, col, bg, I], i) => (
      <Box key={l} x={320 + i * 200} y={186} w={184} h={76} style={{ ...card, borderRadius: 12, ...rise(t, S.reports + 0.1 + i * 0.07), display: "flex", alignItems: "center", gap: 12, paddingLeft: 16 }}>
        <div style={{ width: 40, height: 40, borderRadius: 10, background: bg, display: "grid", placeItems: "center" }}><I size={20} color={i ? col : C.emerald} /></div>
        <div><div style={{ fontSize: 12, color: C.mute }}>{l}</div><div style={{ fontWeight: 700, fontSize: 20, color: col, marginTop: 2, fontVariantNumeric: "tabular-nums" }}>{Math.round(v * k)}{u}</div></div>
      </Box>
    ))}
    <Box x={320} y={286} w={984} h={600} style={{ ...card, ...rise(t, S.reports + 0.3), borderRadius: 12, overflow: "hidden" }}>
      <Box x={24} y={25} style={{ display: "flex", gap: 9, alignItems: "center", fontWeight: 600, fontSize: 17.5, color: C.ink }}><FileText size={19} color={C.mute} />Student Summary</Box>
      <Box x={0} y={76} w={984} h={42} style={{ background: "#F8FAFC", borderTop: `1px solid ${C.line}`, borderBottom: `1px solid ${C.line}` }} />
      {([["Student", 8, "#64748B"], ["Present", 396, "#16A34A"], ["Absent", 487, "#DC2626"], ["Missed", 573, "#475569"], ["Comp.", 658, "#D97706"], ["Total", 738, "#475569"], ["Attendance %", 795, "#64748B"]] as [string, number, string][]).map(([l, x, c]) => <Box key={l} x={x} y={88} style={{ fontSize: 14, fontWeight: 600, color: c }}>{l}</Box>)}
      {REP.map((r, i) => {
        const s = PEOPLE[REPN[i]], b = p(t, 37.2 + i * 0.09, 38.3 + i * 0.09);
        return <Box key={s.n} x={0} y={118 + i * 53} w={984} h={53} style={{ borderBottom: `1px solid ${C.line}` }}>
          <Box x={8} y={10}><Avatar n={s.n} size={32} bg="#D1FAE5" fg="#047857" /></Box>
          <Box x={52} y={8} style={{ fontWeight: 500, fontSize: 14, color: C.ink, whiteSpace: "nowrap" }}>{s.n}<div style={{ fontSize: 12, color: C.mute, fontWeight: 400, marginTop: 2 }}>{s.time}</div></Box>
          {[[r[0], 396, "#16A34A"], [r[1], 484, "#DC2626"], [r[2], 570, "#475569"], [r[3], 654, "#D97706"], [r[0] + r[1] + r[2] + r[3], 727, "#111"]].map(([v, x, c], j) => <Box key={j} x={x as number} y={18} w={54} style={{ textAlign: "center", fontSize: 14, color: c as string }}>{v}</Box>)}
          <Box x={795} y={22} w={80} h={8} style={{ background: "#E5E7EB", borderRadius: 8, overflow: "hidden" }}><div style={{ width: `${r[4] * b}%`, height: 8, background: r[4] < 80 ? "#EAB308" : "#22C55E" }} /></Box>
          <Box x={887} y={17} style={{ fontSize: 14, fontWeight: 700, color: r[4] < 80 ? "#CA8A04" : "#16A34A" }}>{Math.round(r[4] * b)}%</Box>
        </Box>;
      })}
    </Box>
  </>);
};

export const GoldStar: React.FC<{ size: number; on: boolean; k?: number }> = ({ size, on, k = 1 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" style={{ scale: String(on ? 0.4 + 0.6 * k : 1), opacity: on ? 1 : 0.22 }}>
    <path d="M12 1.8l3.1 6.4 7 .9-5.1 4.9 1.3 7L12 17.6 5.7 21l1.3-7L1.9 9.1l7-.9z" fill={on ? "#FBBF24" : "#94A3B8"} stroke={on ? "#F59E0B" : "#94A3B8"} strokeWidth="1" strokeLinejoin="round" />
  </svg>
);
const Crown: React.FC<{ size: number; x: number; y: number }> = ({ size, x, y }) => (
  <svg width={size} height={size * 0.8} viewBox="0 0 50 40" style={{ position: "absolute", left: x, top: y }}>
    <path d="M6 33L3 11l12 9L25 4l10 16 12-9-3 22z" fill="#FBBF24" stroke="#D97706" strokeWidth="1.6" strokeLinejoin="round" /><path d="M6 33h38v4H6z" fill="#F59E0B" stroke="#D97706" strokeWidth="1.2" />
    {[[3, 10], [25, 4], [47, 10]].map(([a, b]) => <circle key={a} cx={a} cy={b} r="2.8" fill="#FDE68A" stroke="#D97706" strokeWidth="1" />)}
    <circle cx="25" cy="26" r="3.2" fill="#0E9F6E" /><circle cx="14" cy="28" r="2.2" fill="#DB2777" /><circle cx="36" cy="28" r="2.2" fill="#DB2777" />
  </svg>
);
const Medal: React.FC<{ size: number; n: number; x: number; y: number }> = ({ size, n, x, y }) => {
  const [a, b] = [["#FBBF24", "#B45309"], ["#CBD5E1", "#64748B"], ["#D98A4B", "#7C3F12"]][n - 1];
  return <svg width={size} height={size * 1.35} viewBox="0 0 30 40.5" style={{ position: "absolute", left: x, top: y, zIndex: 2 }}><path d="M7 0h6l5 15h-6z" fill="#2563EB" /><path d="M23 0h-6l-5 15h6z" fill="#DC2626" /><circle cx="15" cy="26" r="12.5" fill={a} stroke={b} strokeWidth="1.6" /><text x="15" y="31.5" textAnchor="middle" fontSize="15" fontWeight="800" fill={b}>{n}</text></svg>;
};
export const RankCard: React.FC<{ i: number; name: string; pts: number; w: number; stars?: number }> = ({ i, name, pts, w, stars = 1 }) => {
  const r = RANKS[i], u = w / 234, elite = i === 6, in50 = Math.min(50, pts - r.min), next = RANKS[i + 1];
  const sub = elite ? "#E5D8A9" : "#64748B";
  return (
    <div style={{ position: "relative", width: w, height: 310 * u, borderRadius: 24 * u, padding: 3.5 * u, boxSizing: "border-box", background: `linear-gradient(135deg, ${r.frame})`, boxShadow: `0 ${18 * u}px ${36 * u}px ${-16 * u}px rgba(60,45,15,.35)` }}>
      {elite && <Crown size={54 * u} x={w / 2 - 27 * u} y={-36 * u} />}
      {i >= 4 && <Medal size={30 * u} n={7 - i} x={w - 21 * u} y={-19 * u} />}
      <div style={{ height: "100%", borderRadius: 21 * u, background: `linear-gradient(135deg, ${r.card})`, padding: 20 * u, boxSizing: "border-box", display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center" }}>
        <div style={{ width: "100%", background: r.chip[0], border: `1px solid ${r.chip[2]}`, borderRadius: 13 * u, padding: `${3 * u}px 0 ${7 * u}px`, color: r.chip[1] }}>
          <div dir="rtl" style={{ fontFamily: quran, fontSize: 17 * u, lineHeight: `${32 * u}px` }}>{r.ar}</div>
          <div style={{ fontSize: 11 * u, fontWeight: 600, letterSpacing: 0.5 * u, textTransform: "uppercase", whiteSpace: "nowrap" }}>{r.title}</div>
        </div>
        <div style={{ fontWeight: 800, fontSize: 22 * u, lineHeight: `${27 * u}px`, height: 54 * u, marginTop: 13 * u, letterSpacing: "-.02em", color: elite ? "#FFFBEB" : C.ink, display: "grid", placeItems: "center" }}>{name}</div>
        <div style={{ fontWeight: 800, fontSize: 23 * u, marginTop: 5 * u, color: r.accent, fontVariantNumeric: "tabular-nums" }}>+{pts}<span style={{ fontSize: 12 * u, marginLeft: 4 * u, color: sub }}>pts</span></div>
        <div style={{ display: "flex", gap: 6 * u, marginTop: "auto" }}>{[0, 1, 2, 3, 4].map((s) => <GoldStar key={s} size={23 * u} on={s < Math.floor(in50 / 10) && stars * 5 > s * 0.8} k={Math.min(1, Math.max(0, stars * 5 - s * 0.8))} />)}</div>
        <div style={{ width: "100%", height: 9 * u, borderRadius: 9 * u, marginTop: 9 * u, background: elite ? "rgba(255,255,255,.2)" : "rgba(255,255,255,.75)", overflow: "hidden", flexShrink: 0 }}><div style={{ height: "100%", borderRadius: 9 * u, width: `${in50 * 2 * Math.min(1, stars)}%`, background: `linear-gradient(90deg, ${r.bar})` }} /></div>
        <div style={{ fontSize: 10.5 * u, fontWeight: 700, color: sub, marginTop: 7 * u, whiteSpace: "nowrap" }}>{next ? `${next.min - pts} pts to ${next.title}` : `Top tier — ${r.title}`}</div>
      </div>
    </div>
  );
};

export const SKILLS: [string, number, typeof Check][] = [["Beautiful recitation", 3, BookOpen], ["Memorized perfectly", 3, Trophy], ["Everything perfect", 5, Star], ["Joined on time", 2, Clock], ["Present", 2, Check], ["Active in class", 2, Lightbulb]];
const Award: React.FC<{ t: number }> = ({ t }) => {
  const m = p(t, AWARD_OPEN + 0.02, AWARD_OPEN + 0.38), got = t >= AWARD_PICK, k = p(t, AWARD_PICK, AWARD_PICK + 0.45), tier = p(t, AWARD_PICK + 0.16, AWARD_PICK + 0.5);
  if (m <= 0 || t > RANK_START + 0.2) return null;
  return (<>
    <Box x={0} y={0} w={1336} h={752} style={{ background: "rgba(0,0,0,.76)", opacity: m }} />
    <Box x={413} y={96} w={510} h={520} style={{ background: "#fff", borderRadius: 12, opacity: Math.min(1, m * 1.6), scale: String(0.93 + 0.07 * m), translate: `0px ${(1 - m) * 34}px` }}>
      <Box x={25} y={27} w={40} h={40} style={{ borderRadius: 40, background: "#22BFA0", color: "#fff", display: "grid", placeItems: "center", fontWeight: 700, fontSize: 18 }}>M</Box>
      <Box x={77} y={24} style={{ fontFamily: head, fontWeight: 600, fontSize: 18, color: C.ink }}>Maryam Ali</Box>
      <Box x={77} y={50} style={{ fontSize: 14, color: C.mute, display: "flex", gap: 8, alignItems: "center", fontVariantNumeric: "tabular-nums" }}><span><b style={{ color: got ? C.emerald : "#374151" }}>+{248 + (got ? Math.round(5 * k) : 0)}</b> total points</span><span style={{ background: got ? "#EDE9FE" : "#FEF3C7", color: got ? "#6D28D9" : "#B45309", border: `1px solid ${got ? "#DDD6FE" : "#FDE68A"}`, borderRadius: 20, padding: "2px 9px", fontSize: 10.5, fontWeight: 700 }}>{got ? "SMART" : "EXCELLENT"} STUDENT</span></Box>
      <Box x={472} y={18}><X size={17} color="#444" /></Box>
      {["Memorization + Revision", "Qaida + Memorization", "Only Quran Reading", "Only Qaida"].map((l, i) => <Box key={l} x={25 + (i % 2) * 233} y={86 + Math.floor(i / 2) * 44} w={225} h={36} style={{ border: `2px solid ${i ? "#E5E7EB" : "#FCD34D"}`, background: i ? "#fff" : "#FFFBEB", color: i ? "#6B7280" : "#B45309", borderRadius: 12, display: "flex", alignItems: "center", paddingLeft: 13, fontSize: 12.5, fontWeight: 600 }}>{l}</Box>)}
      <Box x={25} y={184} w={458} h={44} style={{ background: "#F3F4F6", borderRadius: 22 }} />
      <Box x={29} y={188} w={226} h={36} style={{ background: "#10B981", color: "#fff", borderRadius: 18, display: "flex", alignItems: "center", justifyContent: "center", gap: 7, fontWeight: 700, fontSize: 14 }}><Check size={15} strokeWidth={3} />Positive</Box>
      <Box x={255} y={188} w={226} h={36} style={{ color: "#4B5563", display: "flex", alignItems: "center", justifyContent: "center", gap: 7, fontWeight: 700, fontSize: 14 }}><X size={15} color="#EF4444" strokeWidth={3} />Needs Work</Box>
      {SKILLS.map(([l, v, I], i) => {
        const on = i === 2 && got;
        return <Box key={l} x={25 + (i % 3) * 156} y={248 + Math.floor(i / 3) * 124} w={146} h={112} style={{ borderRadius: 16, border: `2px solid ${on ? "#10B981" : "#A7F3D0"}`, background: on ? "#D1FAE5" : "#F0FDF9", textAlign: "center", scale: String(1 - (i === 2 ? press(t, AWARD_PICK) : 0) * 0.07) }}>
          <Box x={104} y={8} style={{ fontWeight: 700, fontSize: 13, color: C.emerald }}>+{v}</Box>
          <div style={{ marginTop: 24 }}>{I === Star ? <GoldStar size={32} on /> : <I size={29} color={C.emerald} strokeWidth={1.8} />}</div>
          <div style={{ marginTop: 9, fontSize: 12.5, fontWeight: 600, color: "#374151" }}>{l}</div>
        </Box>;
      })}
      {tier > 0 && <Box x={155} y={150} w={200} h={208} style={{ background: "#fff", border: "4px solid #A78BFA", borderRadius: 24, boxShadow: "0 24px 50px -14px rgba(76,29,149,.5)", textAlign: "center", opacity: Math.min(1, tier * 2), scale: String(0.6 + 0.4 * tier), zIndex: 3 }}>
        <div style={{ marginTop: 22 }}><GoldStar size={66} on /></div>
        <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: 2.4, color: "#94A3B8", marginTop: 6 }}>NEW TIER</div>
        <div dir="rtl" style={{ fontFamily: quran, fontSize: 23, lineHeight: "40px", color: "#6D28D9" }}>الطالب الذكي</div>
        <div style={{ fontSize: 14, fontWeight: 700, color: "#374151", marginTop: 4 }}>Smart Student</div>
      </Box>}
      {got && <Box x={378} y={250} style={{ fontWeight: 700, fontSize: 30, color: C.emerald, translate: `0px ${-46 * k}px`, opacity: p(t, AWARD_PICK, AWARD_PICK + 0.1) }}>+5</Box>}
    </Box>
  </>);
};

export const Points: React.FC<{ t: number }> = ({ t }) => (<>
  <Box x={320} y={32} w={984} h={132} style={{ background: `linear-gradient(100deg, #7F9A63, ${C.green} 45%, #A9762A 78%, #6E7A2B)`, borderRadius: 24, color: "#fff" }}>
    <Box x={31} y={33}><GoldStar size={38} on /></Box>
    <Box x={80} y={31} style={{ fontFamily: head, fontWeight: 700, fontSize: 29, letterSpacing: "-.02em" }}>Class Points</Box>
    <Box x={32} y={78} style={{ fontSize: 15.5, fontWeight: 600, opacity: 0.92 }}>Reward your students — watch their stars grow!</Box>
    {([[453, 128, Users, "7", "STUDENTS"], [591, 149, null, `+${Math.round(1182 * p(t, 41.0, 41.6))}`, "CLASS POINTS"], [750, 202, Trophy, "Ibrahim Khan", "TOP STUDENT"]] as [number, number, typeof Users | null, string, string][]).map(([x, w, I, v, l]) => (
      <Box key={l} x={x} y={39} w={w} h={54} style={{ background: "#FBF9F4", borderRadius: 15, color: C.ink, display: "flex", alignItems: "center", gap: 10, paddingLeft: 12 }}>
        <div style={{ width: 36, height: 36, borderRadius: 11, background: "#F4EBDC", display: "grid", placeItems: "center" }}>{I ? <I size={17} color={l === "STUDENTS" ? C.green : "#D97706"} /> : <GoldStar size={19} on />}</div>
        <div><div style={{ fontWeight: 700, fontSize: 15 }}>{v}</div><div style={{ fontSize: 10, fontWeight: 600, letterSpacing: 0.4, color: "#8492A6", marginTop: 2 }}>{l}</div></div>
      </Box>
    ))}
  </Box>
  <Box x={320} y={188} w={984} h={144} style={{ ...card, ...rise(t, S.points + 0.1) }}>
    <Box x={17} y={24} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14, fontWeight: 600, color: "#64748B" }}><Layers size={16} />COURSE GROUPS</Box>
    <Box x={847} y={16} w={119} h={32} style={{ border: "1px solid #A7E3C9", borderRadius: 20, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, fontSize: 12.5, fontWeight: 500, color: "#047857" }}><Plus size={14} />New Group</Box>
    {[["Reading", "1 students"], ["Qaida", "2 students"], ["Memorization", "4 students"]].map(([a, b], i) => <Box key={a} x={16 + i * 241} y={60} w={229} h={67} style={{ border: `1px solid ${C.line}`, borderRadius: 13, display: "flex", alignItems: "center", gap: 12, paddingLeft: 12 }}><div style={{ width: 40, height: 40, borderRadius: 11, background: "#ECFDF5", display: "grid", placeItems: "center" }}><GraduationCap size={20} color={C.emerald} /></div><div style={{ flex: 1 }}><div style={{ fontWeight: 600, fontSize: 14, color: C.ink }}>{a}</div><div style={{ fontSize: 11.5, color: "#94A3B8", marginTop: 3 }}>{b}</div></div><Pencil size={14} color="#94A3B8" style={{ marginRight: 14 }} /></Box>)}
  </Box>
  <Box x={1012} y={356} w={137} h={36} style={{ border: "1px solid #BFD3FB", borderRadius: 20, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, fontSize: 14, fontWeight: 600, color: "#2563EB" }}><Users size={16} />Bulk Points</Box>
  <Box x={1158} y={356} w={146} h={36} style={{ border: "1px solid #FBC5C5", borderRadius: 20, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, fontSize: 14, fontWeight: 600, color: "#DC2626" }}><RotateCcw size={16} />Reset Points</Box>
  <Box x={320} y={356} w={384} h={43} style={{ border: "2px solid #E0E6F0", borderRadius: 24, display: "flex", alignItems: "center", gap: 12, paddingLeft: 15, color: "#737B87", fontSize: 14.5 }}><Search size={16} />Search students...</Box>
  {PEOPLE.slice(0, 4).map((s, i) => <Box key={s.n} x={320 + i * 250} y={424} style={rise(t, S.points + 0.2 + i * 0.08)}><RankCard i={rankOf(s.pts)} name={s.n} pts={s.pts} w={234} /></Box>)}
  <Award t={t} />
</>);

const SLOT = "Mon–Wed 4:30 PM, Sat 10:00 AM";
const Pill: React.FC<{ on: boolean; k: number; children: string }> = ({ on, k, children }) => <div style={{ height: 34, padding: "0 13px", borderRadius: 20, border: `1px solid ${on ? C.emerald : "#DDE1E6"}`, background: on ? C.emerald : "#fff", color: on ? "#fff" : "#475569", fontSize: 14, fontWeight: 500, display: "flex", alignItems: "center", scale: String(1 - k * 0.08) }}>{children}</div>;
export const Profile: React.FC<{ t: number }> = ({ t }) => {
  const sec = (y: number, h: number, I: typeof User, l: string, i: number, kids: React.ReactNode) => (
    <Box x={428} y={y} w={768} h={h} style={{ ...card, border: "none", borderRadius: 12, ...rise(t, S.profile + 0.1 + i * 0.07) }}>
      <Box x={24} y={22} style={{ display: "flex", gap: 8, alignItems: "center", fontFamily: head, fontWeight: 600, fontSize: 16, color: C.ink }}><I size={16} color={C.emerald} />{l}</Box>
      <Box x={24} y={56} w={730} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{kids}</Box>
    </Box>
  );
  const pill = (l: string, at?: number) => <Pill key={l} on={at !== undefined && t > at} k={at ? press(t, at) : 0}>{l}</Pill>;
  return (<>
    <Title x={428} a="My Profile" b="Manage your teaching profile visible to admins and on the marketplace" />
    <Box x={428} y={112} w={768} h={132} style={{ background: "#ECFDF6", borderRadius: 12 }}>
      <Box x={28} y={30} w={72} h={72} style={{ borderRadius: 72, background: C.emerald, boxShadow: "0 0 0 4px #fff", color: "#fff", display: "grid", placeItems: "center", fontWeight: 700, fontSize: 31 }}>{TEACHER.name[0]}</Box>
      <Box x={78} y={78} w={26} h={26} style={{ borderRadius: 26, background: C.emerald, border: "2px solid #fff", display: "grid", placeItems: "center" }}><Camera size={12} color="#fff" /></Box>
      <Box x={120} y={24} style={{ fontFamily: head, fontWeight: 700, fontSize: 20, color: C.ink }}>{TEACHER.name}</Box>
      <Box x={120} y={54} style={{ fontSize: 14, color: C.mute }}>{TEACHER.email}</Box>
      <Box x={120} y={81} style={{ background: "#D1FAE5", color: "#047857", fontSize: 12, fontWeight: 600, padding: "4px 11px", borderRadius: 6 }}>Profile complete</Box>
    </Box>
    {sec(256, 104, Users, "Teaching Categories", 0, <>{pill("Kids", 48.6)}{pill("Teens", 48.95)}{pill("Adults")}</>)}
    {sec(366, 104, BookOpen, "Teaching Subjects", 1, <>{pill("Tajweed / Qaida", 49.3)}{pill("Hifz (Memorization)", 49.6)}{pill("Quran Recitation")}{pill("Arabic Language")}</>)}
    {sec(476, 134, Clock, "Available Time Slots", 2, <>
      <div style={{ width: "100%", fontSize: 12.5, color: "#9AA2AE", marginTop: -6 }}>Add your available class times. These will show on your public profile.</div>
      <div style={{ width: 320, height: 34, boxSizing: "border-box", border: `1px solid ${t > 50 ? "#111" : "#DDE1E6"}`, borderRadius: 7, padding: "8px 12px", fontSize: 14, color: "#222", marginTop: 5 }}>{t > 50 ? SLOT.slice(0, Math.floor(p(t, 50.02, 50.6, (x) => x) * SLOT.length)) : <span style={{ color: "#9AA2AE" }}>e.g. Mon–Wed 10:00 AM, Sat 4:00 PM...</span>}</div>
      <div style={{ width: 77, height: 34, boxSizing: "border-box", border: "1px solid #DDE1E6", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, fontSize: 13, fontWeight: 500, marginTop: 5 }}><Plus size={14} />Add</div>
    </>)}
    <Box x={428} y={624} w={768} h={44} style={{ ...rise(t, S.profile + 0.3), background: C.emerald, color: "#fff", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", gap: 14, fontSize: 14.5, fontWeight: 600, scale: String(1 - press(t, 50.85) * 0.03) }}><Save size={16} />Save Profile</Box>
  </>);
};
