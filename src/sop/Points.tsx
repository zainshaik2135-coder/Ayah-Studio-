import React from "react";
import { AbsoluteFill } from "remotion";
import { ArrowLeft, Check, GraduationCap, Layers, Pencil, Plus, RotateCcw, Search, Square, SquareCheck, ThumbsDown, TimerOff, Trophy, Users, VolumeX, X, Zap } from "lucide-react";
import { Leaderboard } from "../parent/Pages";
import { C, PEOPLE, RANKS, body, head, quran, rankOf } from "../theme";
import { inOut, mix, out, p } from "../timeline";
import { GoldStar, RankCard, SKILLS } from "../ui/Pages2";
import { Box, card, rise } from "../ui/Shell";
import { Cue, build, press } from "./engine";
import { PhoneShell, Ring, Side, SopFilm } from "./SopFilm";

/* Screen positions of the pop-ups: student, bulk, reset. */
const D1 = 165, BY = 142, RY = 296;
const plan = build("points", [
  {},
  { label: "Open Points from the menu", cam: [[0.2, 195, 422, 1.98, -5], [1, 195, 400, 2.25], [2.9, 195, 330, 2.6], [10.4, 195, 334, 2.66]], taps: [[0.85, 52, 72], [1.75, 130, 412]] },
  { label: "Read the student cards", cam: [[1.1, 235, 350, 3.1], [9.6, 235, 354, 3.2]] },
  { label: "Tap a student's card", cam: [[1.2, 195, 400, 2.5], [3.5, 195, 330, 2.62]], taps: [[2.3, 288, 300]] },
  { label: "Choose the course category", cam: [[1, 195, 330, 2.66], [4.5, 195, 332, 2.68], [5.8, 195, 420, 2.62], [9, 195, 420, 2.66]], taps: [[4.7, 107, D1 + 104]] },
  { label: "Give points for a skill", cam: [[1, 195, 430, 2.7], [11.6, 195, 426, 2.74]], taps: [[1.1, 109, D1 + 206], [2.6, 313, D1 + 300]] },
  { label: "Needs Work takes points away", cam: [[1, 195, 425, 2.68]], taps: [[0.9, 281, D1 + 206], [6.1, 362, D1 + 20]] },
  { label: "Fifty points for each new rank" },
  { label: "Bulk Points for several students", cam: [[0.6, 195, 400, 2.4], [3.4, 195, 420, 2.68], [7.4, 195, 420, 2.72]], taps: [[2.8, 151, 223], [4.2, 90, BY + 152], [4.6, 90, BY + 210], [5, 90, BY + 268], [6.4, 324, BY + 206]] },
  { label: "Course Groups count separately", cam: [[1, 195, 380, 2.66], [3.4, 195, 400, 2.5], [8.4, 195, 400, 2.56]], taps: [[2.6, 110, 261]] },
  { label: "Reset Points cannot be undone", cam: [[1.1, 195, 400, 2.5], [3, 195, 420, 2.68], [8, 195, 420, 2.72]], taps: [[2, 301, 223], [6.9, 195, RY + 209]] },
  { label: "Parents see it too" },
  {},
]);
const A = plan.at;
const got = (f: number) => (f >= A(6, 2.6) ? 5 : 0), bulk = (f: number) => f > A(9, 6.4), group = (f: number) => f > A(10, 2.7) && f < A(11, 0);
/** The page scrolls to what is explained; a group opens at its own top. */
const scroll = (f: number) => (group(f) ? 0 : f > A(11, 0) ? 400 : mix(mix(mix(0, 540, p(f, A(3, 0), A(3, 0.95), inOut)), 400, p(f, A(9, 0) - 0.3, A(9, 0.7), inOut)), 200, p(f, A(10, 0), A(10, 0.9), inOut)));
const pill = (c: string, b: string): React.CSSProperties => ({ border: `1px solid ${b}`, background: "#fff", borderRadius: 20, display: "flex", alignItems: "center", justifyContent: "center", gap: 9, fontSize: 14, fontWeight: 600, color: c });

const Page: React.FC<{ f: number }> = ({ f }) => {
  const g = group(f), pts = (n: string, q: number) => (g ? { "Maryam Ali": 35, "Bilal Ahmed": 20, "Safiya Omar": 10 }[n] ?? 0 : q + (n === "Maryam Ali" ? got(f) : 0) + (bulk(f) && ["Ibrahim Khan", "Maryam Ali", "Bilal Ahmed"].includes(n) ? 5 : 0));
  const list = (g ? PEOPLE.filter((q) => ["Maryam Ali", "Bilal Ahmed", "Safiya Omar"].includes(q.n)) : PEOPLE), top = g ? 56 : 16, s = g ? A(10, 2.75) : A(2, 1.9), row = g ? 306 : 504;
  return (<>
    {g && <><Box x={18} y={22} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14.5, fontWeight: 600, color: "#64748B" }}><ArrowLeft size={16} />All students</Box><Box x={260} y={14} w={114} h={32} style={{ ...pill("#047857", "#A7E3C9"), fontSize: 12.5 }}><Pencil size={14} />Edit group</Box></>}
    <Box x={16} y={top} w={358} h={234} style={{ background: `linear-gradient(120deg, #7F9A63, ${C.green} 45%, #A9762A 88%, #6E7A2B)`, borderRadius: 26, color: "#fff" }}>
      <Box x={20} y={20}><GoldStar size={34} on /></Box><Box x={64} y={19} style={{ fontFamily: head, fontWeight: 700, fontSize: 27, letterSpacing: "-.02em" }}>{g ? "Hifz class" : "Class Points"}</Box><Box x={20} y={63} style={{ fontSize: 13.5, fontWeight: 600, opacity: 0.92, whiteSpace: "nowrap" }}>{g ? "Points for this course group only" : "Reward your students — watch their stars grow!"}</Box>
      {([[20, 98, 140, Users, g ? "3" : "7", "STUDENTS"], [172, 98, 162, null, `+${g ? 65 : 1182 + got(f) + (bulk(f) ? 15 : 0)}`, "CLASS POINTS"], [20, 164, 200, Trophy, g ? "Maryam Ali" : "Ibrahim Khan", "TOP STUDENT"]] as [number, number, number, typeof Users | null, string, string][]).map(([x, y, w, I, v, l]) => <Box key={l} x={x} y={y} w={w} h={54} style={{ background: "#FBF9F4", borderRadius: 15, color: C.ink, display: "flex", alignItems: "center", gap: 10, paddingLeft: 11 }}><div style={{ width: 36, height: 36, borderRadius: 11, background: "#F4EBDC", display: "grid", placeItems: "center" }}>{I ? <I size={17} color={l === "STUDENTS" ? C.green : "#D97706"} /> : <GoldStar size={19} on />}</div><div><div style={{ fontWeight: 700, fontSize: 15 }}>{v}</div><div style={{ fontSize: 10, fontWeight: 600, letterSpacing: 0.4, color: "#8492A6", marginTop: 2 }}>{l}</div></div></Box>)}
    </Box>
    {!g && <Box x={16} y={266} w={358} h={222} style={{ ...card, ...rise(f, s + 0.1) }}>
      <Box x={16} y={24} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13.5, fontWeight: 600, color: "#64748B" }}><Layers size={16} />COURSE GROUPS</Box><Box x={223} y={16} w={119} h={32} style={{ ...pill("#047857", "#A7E3C9"), fontSize: 12.5 }}><Plus size={14} />New Group</Box>
      {[["Hifz class", "3 students"], ["Reading only", "1 students"], ["Qaida only", "2 students"]].map(([a, b], i) => <Box key={a} x={16 + (i % 2) * 167} y={62 + Math.floor(i / 2) * 78} w={159} h={67} style={{ border: `1px solid ${i === 0 && f > A(10, 2.3) && f < A(10, 3) ? "#34D399" : C.line}`, borderRadius: 13, display: "flex", alignItems: "center", gap: 9, paddingLeft: 10, scale: String(1 - (i ? 0 : press(f, A(10, 2.6))) * 0.05) }}><div style={{ width: 38, height: 38, borderRadius: 11, background: "#ECFDF5", display: "grid", placeItems: "center", flexShrink: 0 }}><GraduationCap size={19} color={C.emerald} /></div><div><div style={{ fontWeight: 600, fontSize: 13, color: C.ink, whiteSpace: "nowrap" }}>{a}</div><div style={{ fontSize: 11, color: "#94A3B8", marginTop: 3 }}>{b}</div></div></Box>)}
    </Box>}
    <Box x={g ? 237 : 83} y={row} w={137} h={36} style={{ ...pill("#2563EB", "#BFD3FB"), scale: String(1 - press(f, A(9, 2.8)) * 0.06) }}><Users size={16} />Bulk Points</Box>
    {!g && <Box x={228} y={row} w={146} h={36} style={{ ...pill("#DC2626", "#FBC5C5"), scale: String(1 - press(f, A(11, 2)) * 0.06) }}><RotateCcw size={16} />Reset Points</Box>}
    <Box x={16} y={row + 52} w={358} h={43} style={{ border: "2px solid #E0E6F0", background: "#fff", borderRadius: 24, display: "flex", alignItems: "center", gap: 12, paddingLeft: 15, color: "#737B87", fontSize: 14.5 }}><Search size={16} />Search students...</Box>
    {list.map((q, i) => { const v = pts(q.n, q.pts); return <Box key={q.n + g} x={16 + (i % 2) * 187} y={row + 111 + Math.floor(i / 2) * 252} style={{ ...rise(f, s + 0.2 + i * 0.06), scale: String(1 - (i === 1 && !g ? press(f, A(4, 2.3)) : 0) * 0.03) }}><RankCard i={rankOf(v)} name={q.n} pts={v} w={171} /></Box>; })}
  </>);
};

const BAD: [string, number, typeof X][] = [["Not memorized", 3, X], ["Joined late", 2, TimerOff], ["Bad behaviour", 1, ThumbsDown], ["No video or audio", 2, VolumeX]];
const CATS = ["Memorization + Revision", "Qaida + Memorization", "Only Quran Reading", "Only Qaida"];
const open1 = [A(4, 2.35), A(7, 6.1)], open2 = [A(9, 2.85), A(9, 6.95)], open3 = [A(11, 2.05), A(11, 6.95)];
const pop = (f: number, [a, b]: number[]) => p(f, a, a + 0.35) * (1 - p(f, b, b + 0.22, inOut));
const dim = (f: number) => Math.max(pop(f, open1), pop(f, open2), pop(f, open3));
const shell = (k: number): React.CSSProperties => ({ background: "#fff", borderRadius: 0, opacity: Math.min(1, k * 1.6), scale: String(0.93 + 0.07 * k), translate: `0px ${(1 - k) * 34}px`, overflow: "hidden" });
const Tabs: React.FC<{ x: number; y: number; w: number; bad: number }> = ({ x, y, w, bad }) => (
  <Box x={x} y={y} w={w} h={44} style={{ background: "#F3F4F6", borderRadius: 22 }}><Box x={4 + bad * (w / 2 - 4)} y={4} w={w / 2 - 4} h={36} style={{ background: bad > 0.5 ? "#EF4444" : "#10B981", borderRadius: 18 }} />
    {["Positive", "Needs Work"].map((l, i) => <Box key={l} x={i * (w / 2)} y={0} w={w / 2} h={44} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: w < 200 ? 3 : 7, fontWeight: 700, fontSize: w < 200 ? 10.5 : 14, whiteSpace: "nowrap", color: (i === 0) === bad < 0.5 ? "#fff" : "#4B5563" }}>{i ? <X size={w < 200 ? 11 : 15} strokeWidth={3} color={bad > 0.5 ? "#fff" : "#EF4444"} /> : <Check size={w < 200 ? 11 : 15} strokeWidth={3} />}{l}</Box>)}</Box>
);
const Modal: React.FC<{ f: number }> = ({ f }) => {
  const a = pop(f, open1), b = pop(f, open2), c = pop(f, open3), cat = f >= A(5, 4.7), bad = p(f, A(7, 0.9), A(7, 1.2), inOut), hit = f >= A(6, 2.6), k = p(f, A(6, 2.6), A(6, 3.05)), tier = p(f, A(6, 2.8), A(6, 3.2)) * (1 - p(f, A(6, 4.3), A(6, 4.7), inOut));
  const ticks = [4.2, 4.6, 5].map((s) => f >= A(9, s)), n = ticks.filter(Boolean).length;
  return (<>
    {a > 0 && <Box x={0} y={D1} w={390} h={cat ? 510 : 262} style={shell(a)}>
      <Box x={24} y={27} w={40} h={40} style={{ borderRadius: 40, background: "#22BFA0", color: "#fff", display: "grid", placeItems: "center", fontWeight: 700, fontSize: 18 }}>M</Box><Box x={77} y={24} style={{ fontFamily: head, fontWeight: 600, fontSize: 18, color: C.ink }}>Maryam Ali</Box>
      <Box x={77} y={50} style={{ fontSize: 13.5, color: C.mute, display: "flex", gap: 7, alignItems: "center", whiteSpace: "nowrap" }}><span><b style={{ color: hit ? C.emerald : "#374151" }}>+{248 + (hit ? Math.round(5 * k) : 0)}</b> total points</span><span style={{ background: hit ? "#EDE9FE" : "#FEF3C7", color: hit ? "#6D28D9" : "#B45309", borderRadius: 20, padding: "3px 9px", fontSize: 10, fontWeight: 700 }}>{hit ? "SMART" : "EXCELLENT"} STUDENT</span></Box><Box x={353} y={12}><X size={17} color="#444" /></Box>
      {CATS.map((l, i) => { const on = cat && i === 0; return <Box key={l} x={24 + (i % 2) * 175} y={86 + Math.floor(i / 2) * 44} w={167} h={36} style={{ border: `2px solid ${on ? "#FCD34D" : "#E5E7EB"}`, background: on ? "#FFFBEB" : "#fff", color: on ? "#B45309" : "#6B7280", borderRadius: 12, display: "flex", alignItems: "center", paddingLeft: 9, whiteSpace: "nowrap", fontSize: 11.5, fontWeight: 600, scale: String(1 - (i ? 0 : press(f, A(5, 4.7))) * 0.05) }}>{l}</Box>; })}
      {!cat && <Box x={34} y={196} w={322} style={{ textAlign: "center", fontSize: 13.5, color: "#9CA3AF" }}>Pick a category for Maryam Ali to see the points they can earn.</Box>}
      {cat && <><Tabs x={24} y={184} w={342} bad={bad} />
        {bad < 0.5 ? SKILLS.map(([l, v, I], i) => { const on = i === 2 && hit; return <Box key={l} x={24 + (i % 3) * 118} y={244 + Math.floor(i / 3) * 124} w={106} h={112} style={{ ...rise(f, A(5, 4.75) + i * 0.05, 0.4, 16), borderRadius: 16, border: `2px solid ${on ? "#10B981" : "#A7F3D0"}`, background: on ? "#D1FAE5" : "#F0FDF9", textAlign: "center", scale: String(1 - (i === 2 ? press(f, A(6, 2.6)) : 0) * 0.07) }}><Box x={76} y={7} style={{ fontWeight: 700, fontSize: 13, color: C.emerald }}>+{v}</Box><div style={{ marginTop: 24 }}>{i === 2 ? <GoldStar size={32} on /> : <I size={29} color={C.emerald} strokeWidth={1.8} />}</div><div style={{ marginTop: 7, padding: "0 6px", lineHeight: "15px", fontSize: 12, fontWeight: 600, color: "#374151" }}>{l}</div></Box>; })
          : BAD.map(([l, v, I], i) => <Box key={l} x={24 + (i % 3) * 118} y={244 + Math.floor(i / 3) * 124} w={106} h={112} style={{ ...rise(f, A(7, 1.05) + i * 0.05, 0.4, 16), borderRadius: 16, border: "2px solid #FECACA", background: "#FEF2F2", textAlign: "center" }}><Box x={78} y={7} style={{ fontWeight: 700, fontSize: 13, color: "#DC2626" }}>-{v}</Box><div style={{ marginTop: 26 }}><I size={27} color="#DC2626" strokeWidth={1.8} /></div><div style={{ marginTop: 8, padding: "0 6px", lineHeight: "15px", fontSize: 12, fontWeight: 600, color: "#374151" }}>{l}</div></Box>)}</>}
      {tier > 0 && <Box x={95} y={150} w={200} h={208} style={{ background: "#fff", border: "4px solid #A78BFA", borderRadius: 24, boxShadow: "0 24px 50px -14px rgba(76,29,149,.5)", textAlign: "center", opacity: Math.min(1, tier * 2), scale: String(0.6 + 0.4 * tier), zIndex: 3 }}><div style={{ marginTop: 22 }}><GoldStar size={66} on /></div><div style={{ fontSize: 11, fontWeight: 700, letterSpacing: 2.4, color: "#94A3B8", marginTop: 6 }}>NEW TIER</div><div dir="rtl" style={{ fontFamily: quran, fontSize: 23, lineHeight: "40px", color: "#6D28D9" }}>الطالب الذكي</div><div style={{ fontSize: 14, fontWeight: 700, color: "#374151", marginTop: 4 }}>Smart Student</div></Box>}
    </Box>}
    {b > 0 && <Box x={16} y={BY} w={358} h={560} style={{ ...shell(b), borderRadius: 16 }}>
      <Box x={18} y={20} style={{ display: "flex", gap: 8, alignItems: "center", fontFamily: head, fontWeight: 700, fontSize: 17, whiteSpace: "nowrap", color: C.ink }}><Zap size={18} color="#F59E0B" />Bulk Points Assignment</Box><Box x={18} y={48} style={{ fontSize: 13.5, color: C.mute }}>Select students, then choose a skill</Box><Box x={324} y={22}><X size={19} color="#555" /></Box><Box x={0} y={82} w={358} h={1} style={{ background: C.line }} /><Box x={179} y={82} w={1} h={478} style={{ background: C.line }} />
      <Box x={12} y={99} style={{ fontSize: 12.5, fontWeight: 600, color: "#374151" }}>{n} selected</Box><Box x={95} y={99} style={{ display: "flex", gap: 4, alignItems: "center", whiteSpace: "nowrap", fontSize: 12, fontWeight: 500, color: C.emerald }}><Square size={14} />Select All</Box>
      {PEOPLE.map((q, i) => { const on = ticks[i] ?? false; return <Box key={q.n} x={6} y={126 + i * 58} w={167} h={52} style={{ borderRadius: 12, background: on ? "#ECFDF5" : "#fff", border: `1px solid ${on ? "#A7F3D0" : "transparent"}`, display: "flex", alignItems: "center", gap: 7, paddingLeft: 7, whiteSpace: "nowrap", fontSize: 12.5, fontWeight: 500, color: "#1F2937" }}>{on ? <SquareCheck size={17} color={C.emerald} /> : <Square size={17} color="#D1D5DB" />}<div style={{ width: 28, height: 28, flexShrink: 0, borderRadius: 32, background: "linear-gradient(135deg,#34D399,#14B8A6)", color: "#fff", display: "grid", placeItems: "center", fontWeight: 700, fontSize: 14 }}>{q.n[0]}</div>{q.n}</Box>; })}
      <Tabs x={185} y={94} w={168} bad={0} />
      {([["BEAUTIFUL RECITATION", 3], ["STAR POINT", 5], ["MEMORIZED PERFECTLY", 3], ["ACTIVE IN CLASS", 2], ["JOINED ON TIME", 2], ["PRESENT", 2]] as [string, number][]).map(([l, v], i) => <Box key={l} x={188 + (i % 2) * 83} y={152 + Math.floor(i / 2) * 118} w={77} h={108} style={{ borderRadius: 12, border: "2px solid #D1FAE5", background: i === 1 && f >= A(9, 6.4) ? "#A7F3D0" : "#ECFDF5", opacity: n ? 1 : 0.4, textAlign: "center", scale: String(1 - (i === 1 ? press(f, A(9, 6.4)) : 0) * 0.07) }}><Box x={51} y={5} style={{ fontWeight: 700, fontSize: 12.5, color: C.emerald }}>+{v}</Box><div style={{ marginTop: 20 }}><GoldStar size={30} on /></div><div style={{ marginTop: 5, fontSize: 9.5, lineHeight: "12px", fontWeight: 600, color: "#374151" }}>{l}</div></Box>)}
    </Box>}
    {c > 0 && <Box x={0} y={RY} w={390} h={252} style={shell(c)}><Box x={24} y={26} w={342} style={{ fontFamily: head, fontWeight: 700, fontSize: 19, textAlign: "center", color: C.ink }}>Reset All Points?</Box><Box x={24} y={58} w={342} style={{ fontSize: 14.5, lineHeight: "21px", textAlign: "center", color: C.mute }}>This will reset all points for all your students to 0. This action cannot be undone.</Box><Box x={24} y={140} w={342} h={40} style={{ background: "#DC2626", color: "#fff", borderRadius: 8, display: "grid", placeItems: "center", fontSize: 14, fontWeight: 600 }}>Yes, Reset All</Box><Box x={24} y={189} w={342} h={40} style={{ border: "1px solid #DDE1E6", borderRadius: 8, display: "grid", placeItems: "center", fontSize: 14, fontWeight: 500, color: C.ink, background: f >= A(11, 6.8) ? "#F3F4F6" : "#fff" }}>Cancel</Box></Box>}
  </>);
};

const Marks: React.FC<{ f: number }> = ({ f }) => (<>
  <Ring f={f} a={A(2, 5)} b={A(2, 6.6)} x={36} y={215} w={140} h={54} /><Ring f={f} a={A(2, 6.9)} b={A(2, 8.1)} x={188} y={215} w={162} h={54} /><Ring f={f} a={A(2, 8.4)} b={A(2, 10)} x={36} y={281} w={200} h={54} />
  <Ring f={f} a={A(3, 3.1)} b={A(3, 4.4)} x={220} y={193} w={137} h={37} r={10} /><Ring f={f} a={A(3, 4.7)} b={A(3, 5.9)} x={246} y={288} w={84} h={22} r={8} /><Ring f={f} a={A(3, 6.2)} b={A(3, 9.3)} x={219} y={366} w={139} h={22} r={8} />
  <Ring f={f} a={A(5, 0.9)} b={A(5, 4.3)} x={24} y={D1 + 86} w={342} h={80} /><Ring f={f} a={A(5, 6.9)} b={A(5, 9.2)} x={24} y={D1 + 244} w={342} h={236} />
  <Ring f={f} a={A(6, 4.8)} b={A(6, 8.2)} x={333} y={D1 + 250} w={26} h={20} r={8} />
  <Ring f={f} a={A(10, 0.7)} b={A(10, 2.2)} x={28} y={223} w={334} h={150} /><Ring f={f} a={A(10, 5)} b={A(10, 8.2)} x={34} y={218} w={236} h={22} r={8} />
</>);

/** Seven ranks, one more every fifty points. */
const Row: React.FC<{ f: number }> = ({ f }) => (
  <AbsoluteFill style={{ fontFamily: body }}>
    <div style={{ position: "absolute", left: 0, right: 0, top: 232, textAlign: "center", fontFamily: head, fontWeight: 700, fontSize: 70, letterSpacing: "-.03em", color: C.ink }}>+50 points <span style={{ color: C.orange }}>=</span> one rank up</div>
    {RANKS.map((r, i) => { const k = p(f, A(8, 0.7) + i * 0.42, A(8, 1.3) + i * 0.42, out), dark = i === 6; return <div key={r.title} style={{ position: "absolute", left: 70, top: 1666 - i * 218, width: 940, height: 190, borderRadius: 38, padding: 6, boxSizing: "border-box", background: `linear-gradient(120deg, ${r.frame})`, opacity: Math.min(1, k * 1.6), translate: `0px ${(1 - k) * 90}px` }}>
      <div style={{ height: "100%", borderRadius: 32, background: `linear-gradient(120deg, ${r.card})`, display: "flex", alignItems: "center", padding: "0 44px" }}><div style={{ flex: 1 }}><div style={{ fontFamily: head, fontWeight: 700, fontSize: 48, letterSpacing: "-.02em", color: dark ? "#FFFBEB" : C.ink }}>{r.title}</div><div dir="rtl" style={{ fontFamily: quran, fontSize: 34, lineHeight: "62px", textAlign: "left", color: r.accent }}>{r.ar}</div></div><div style={{ fontWeight: 800, fontSize: 76, color: r.accent, fontVariantNumeric: "tabular-nums" }}>{r.min}{dark && "+"}</div></div></div>; })}
  </AbsoluteFill>
);
const Parents: React.FC<{ f: number }> = ({ f }) => (<><Side f={f} a={A(12, 0)} title="What parents see" lines={["Their child's rank and points", "Their place in the class", "The seven ranks to aim for"]} /><PhoneShell><Leaderboard t={(f - A(12, 0.4)) * 0.62} /></PhoneShell></>);

const cues: Cue[] = [[2, 0.9, "cloth2", 0.2], [2, 1.85, "page1", 0.32], [4, 2.38, "paper", 0.32], [5, 4.8, "fan", 0.28], [6, 2.65, "coins", 0.34], [6, 2.85, "glass", 0.24], [7, 1, "slide1", 0.32], ...[0, 1, 2, 3, 4, 5, 6].map((i): Cue => [8, 0.72 + i * 0.42, `slide${1 + (i % 4)}`, 0.3]), [9, 2.88, "paper", 0.32], [9, 6.45, "coins", 0.36], [10, 2.7, "page2", 0.32], [11, 2.08, "paper", 0.32]];
export const PointsSop: React.FC = () => <SopFilm plan={plan} title="Points" cues={cues} menu={{ open: A(2, 0.85), pick: A(2, 1.75), item: 6 }} scroll={scroll} page={Page} modal={Modal} dim={dim} marks={Marks} inserts={[{ a: A(8, 0), b: A(9, 0) - 0.3, el: Row }, { a: A(12, 0), b: A(13, 0) + 0.3, el: Parents }]} />;
export const POINTS_LEN = plan.total;
