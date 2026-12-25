import React from "react";
import { AbsoluteFill } from "remotion";
import { ArrowLeft, Check, GraduationCap, Layers, Pencil, Plus, RotateCcw, Search, Square, SquareCheck, ThumbsDown, TimerOff, Trophy, Users, VolumeX, X, Zap } from "lucide-react";
import { Leaderboard } from "../parent/Pages";
import { C, PEOPLE, RANKS, body, head, quran, rankOf } from "../theme";
import { inOut, out, p } from "../timeline";
import { GoldStar, RankCard, SKILLS } from "../ui/Pages2";
import { Box, card, rise } from "../ui/Shell";
import { Cue, build, press } from "./engine";
import { PhoneShell, Ring, Side, SopFilm } from "./SopFilm";

const plan = build("points", [
  {},
  { label: "Open Points from the menu", cam: [[0.2, 668, 376, 1.2, -4], [1.5, 480, 360, 1.5], [2.9, 760, 240, 1.62], [10.4, 800, 235, 1.68]], taps: [[1.75, 106, 391]] },
  { label: "Read the student cards", cam: [[1.1, 690, 590, 2], [9.6, 700, 588, 2.08]] },
  { label: "Click a student's card", cam: [[1.2, 760, 520, 1.6], [3.5, 668, 262, 2]], taps: [[2.3, 690, 560]] },
  { label: "Choose the course category", cam: [[1, 668, 262, 2.12], [4.5, 668, 266, 2.14], [5.8, 668, 372, 1.8], [9, 668, 372, 1.84]], taps: [[4.7, 555, 200]] },
  { label: "Give points for a skill", cam: [[1, 668, 400, 1.95], [11.6, 668, 396, 2]], taps: [[1.1, 555, 302], [2.6, 836, 414]] },
  { label: "Needs Work takes points away", cam: [[1, 668, 395, 1.95]], taps: [[0.9, 781, 302], [6.1, 881, 114]] },
  { label: "Fifty points for each new rank" },
  { label: "Bulk Points for several students", cam: [[0.4, 800, 390, 1.45], [3.4, 668, 370, 1.6], [7.4, 668, 372, 1.64]], taps: [[2.8, 1080, 374], [4.2, 480, 232], [4.6, 480, 290], [5, 480, 348], [6.4, 905, 262]] },
  { label: "Course Groups count separately", cam: [[1, 700, 290, 1.85], [3.4, 720, 300, 1.6], [8.4, 740, 310, 1.64]], taps: [[2.6, 930, 282]] },
  { label: "Reset Points cannot be undone", cam: [[1.1, 1000, 400, 1.75], [3, 668, 376, 1.95], [8, 668, 376, 2]], taps: [[2, 1231, 374], [6.9, 688, 438]] },
  { label: "Parents see it too" },
  {},
]);
const A = plan.at;
const got = (f: number) => (f >= A(6, 2.6) ? 5 : 0), group = (f: number) => f > A(10, 2.7) && f < A(11, 0.2);

const Page: React.FC<{ f: number }> = ({ f }) => {
  const t = A(2, 1.75), g = group(f), pts = (n: string, q: number) => (g ? { "Maryam Ali": 35, "Bilal Ahmed": 20, "Safiya Omar": 10 }[n] ?? 0 : q + (n === "Maryam Ali" ? got(f) : 0) + (f > A(9, 6.4) && ["Ibrahim Khan", "Maryam Ali", "Bilal Ahmed"].includes(n) ? 5 : 0));
  if (f < t) return <Home />;
  const list = (g ? PEOPLE.filter((q) => ["Maryam Ali", "Bilal Ahmed", "Safiya Omar"].includes(q.n)) : PEOPLE).slice(0, 4), dy = g ? 48 : 0, s = g ? A(10, 2.75) : t;
  return (<>
    {g && <><Box x={320} y={36} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14.5, fontWeight: 600, color: "#64748B" }}><ArrowLeft size={16} />All students</Box><Box x={1190} y={32} w={114} h={32} style={{ border: "1px solid #A7E3C9", borderRadius: 20, display: "flex", alignItems: "center", justifyContent: "center", gap: 9, fontSize: 12.5, fontWeight: 500, color: "#047857" }}><Pencil size={14} />Edit group</Box></>}
    <Box x={320} y={32 + dy} w={984} h={132} style={{ background: `linear-gradient(100deg, #7F9A63, ${C.green} 45%, #A9762A 78%, #6E7A2B)`, borderRadius: 24, color: "#fff" }}>
      <Box x={31} y={33}><GoldStar size={38} on /></Box><Box x={80} y={31} style={{ fontFamily: head, fontWeight: 700, fontSize: 29, letterSpacing: "-.02em" }}>{g ? "Hifz class" : "Class Points"}</Box><Box x={32} y={78} style={{ fontSize: 15.5, fontWeight: 600, opacity: 0.92 }}>{g ? "Points for this course group only" : "Reward your students — watch their stars grow!"}</Box>
      {([[453, 128, Users, g ? "3" : "7", "STUDENTS"], [591, 149, null, `+${g ? 65 : 1182 + got(f) + (f > A(9, 6.4) ? 15 : 0)}`, "CLASS POINTS"], [750, 202, Trophy, g ? "Maryam Ali" : "Ibrahim Khan", "TOP STUDENT"]] as [number, number, typeof Users | null, string, string][]).map(([x, w, I, v, l]) => <Box key={l} x={x} y={39} w={w} h={54} style={{ background: "#FBF9F4", borderRadius: 15, color: C.ink, display: "flex", alignItems: "center", gap: 10, paddingLeft: 12 }}><div style={{ width: 36, height: 36, borderRadius: 11, background: "#F4EBDC", display: "grid", placeItems: "center" }}>{I ? <I size={17} color={l === "STUDENTS" ? C.green : "#D97706"} /> : <GoldStar size={19} on />}</div><div><div style={{ fontWeight: 700, fontSize: 15 }}>{v}</div><div style={{ fontSize: 10, fontWeight: 600, letterSpacing: 0.4, color: "#8492A6", marginTop: 2 }}>{l}</div></div></Box>)}
    </Box>
    {!g && <Box x={320} y={188} w={984} h={144} style={{ ...card, ...rise(f, t + 0.1) }}>
      <Box x={17} y={24} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14, fontWeight: 600, color: "#64748B" }}><Layers size={16} />COURSE GROUPS</Box><Box x={847} y={16} w={119} h={32} style={{ border: "1px solid #A7E3C9", borderRadius: 20, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, fontSize: 12.5, fontWeight: 500, color: "#047857" }}><Plus size={14} />New Group</Box>
      {[["Reading only", "1 students"], ["Qaida only", "2 students"], ["Hifz class", "3 students"]].map(([a, b], i) => <Box key={a} x={16 + i * 241} y={60} w={229} h={67} style={{ border: `1px solid ${i === 2 && f > A(10, 2.3) && f < A(10, 3) ? "#34D399" : C.line}`, borderRadius: 13, display: "flex", alignItems: "center", gap: 12, paddingLeft: 12 }}><div style={{ width: 40, height: 40, borderRadius: 11, background: "#ECFDF5", display: "grid", placeItems: "center" }}><GraduationCap size={20} color={C.emerald} /></div><div style={{ flex: 1 }}><div style={{ fontWeight: 600, fontSize: 14, color: C.ink }}>{a}</div><div style={{ fontSize: 11.5, color: "#94A3B8", marginTop: 3 }}>{b}</div></div><Pencil size={14} color="#94A3B8" style={{ marginRight: 14 }} /></Box>)}
    </Box>}
    <Box x={g ? 1167 : 1012} y={g ? 236 : 356} w={137} h={36} style={{ border: "1px solid #BFD3FB", background: "#fff", borderRadius: 20, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, fontSize: 14, fontWeight: 600, color: "#2563EB", scale: String(1 - press(f, A(9, 2.8)) * 0.06) }}><Users size={16} />Bulk Points</Box>
    {!g && <Box x={1158} y={356} w={146} h={36} style={{ border: "1px solid #FBC5C5", background: "#fff", borderRadius: 20, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, fontSize: 14, fontWeight: 600, color: "#DC2626", scale: String(1 - press(f, A(11, 2)) * 0.06) }}><RotateCcw size={16} />Reset Points</Box>}
    <Box x={320} y={g ? 236 : 356} w={384} h={43} style={{ border: "2px solid #E0E6F0", background: "#fff", borderRadius: 24, display: "flex", alignItems: "center", gap: 12, paddingLeft: 15, color: "#737B87", fontSize: 14.5 }}><Search size={16} />Search students...</Box>
    {list.map((q, i) => { const v = pts(q.n, q.pts); return <Box key={q.n + g} x={320 + i * 250} y={g ? 316 : 424} style={{ ...rise(f, s + 0.2 + i * 0.08), scale: String(1 - (i === 1 ? press(f, A(4, 2.3)) : 0) * 0.03) }}><RankCard i={rankOf(v)} name={q.n} pts={v} w={234} /></Box>; })}
  </>);
};
/** The dashboard, only for the first click. */
export const Home: React.FC = () => (<>
  <Box x={320} y={32} w={984} h={247} style={{ background: C.green, borderRadius: 24, color: "#fff", overflow: "hidden" }}><Box x={838} y={-82} w={194} h={194} style={{ borderRadius: 200, background: "rgba(255,255,255,.07)" }} /><Box x={32} y={33} style={{ fontSize: 11, fontWeight: 600, letterSpacing: 1.8, opacity: 0.8 }}>ASSALAMU ALAIKUM</Box><Box x={32} y={53} style={{ fontFamily: head, fontWeight: 700, fontSize: 30, letterSpacing: "-.02em" }}>Yusuf Rahman</Box><Box x={32} y={96} style={{ fontSize: 14, opacity: 0.85 }}>ALNOOR QURAN ACADEMY ATTENDANCE</Box>
    {[["TOTAL STUDENTS", "7"], ["TODAY'S DATE", "Fri, Dec 25"]].map(([l, v], i) => <Box key={l} x={32 + i * 468} y={139} w={452} h={76} style={{ background: "rgba(255,255,255,.1)", border: "1px solid rgba(255,255,255,.12)", borderRadius: 16, padding: "13px 16px" }}><div style={{ fontSize: 11, opacity: 0.8 }}>{l}</div><div style={{ fontFamily: head, fontWeight: 700, fontSize: 20, marginTop: 6 }}>{v}</div></Box>)}</Box>
  <Box x={320} y={313} style={{ fontFamily: head, fontWeight: 700, fontSize: 18, color: C.ink }}>Recent Students</Box>
  {PEOPLE.slice(0, 5).map((q, i) => <Box key={q.n} x={320} y={352 + i * 82} w={984} h={70} style={{ ...card, border: "none", display: "flex", alignItems: "center", gap: 14, paddingLeft: 18, fontSize: 16, fontWeight: 500, color: C.ink }}><div style={{ width: 40, height: 40, borderRadius: 40, background: C.tint, color: C.green, display: "grid", placeItems: "center", fontWeight: 600 }}>{q.n[0]}</div>{q.n}</Box>)}
</>);

const BAD: [string, number, typeof X][] = [["Not memorized", 3, X], ["Joined late", 2, TimerOff], ["Bad behaviour", 1, ThumbsDown], ["No video or audio", 2, VolumeX]];
const CATS = ["Memorization + Revision", "Qaida + Memorization", "Only Quran Reading", "Only Qaida"];
const open1 = [A(4, 2.35), A(7, 6.1)], open2 = [A(9, 2.85), A(9, 6.95)], open3 = [A(11, 2.05), A(11, 6.95)];
const pop = (f: number, [a, b]: number[]) => p(f, a, a + 0.35) * (1 - p(f, b, b + 0.22, inOut));
const dim = (f: number) => Math.max(pop(f, open1), pop(f, open2), pop(f, open3));
const shell = (k: number): React.CSSProperties => ({ background: "#fff", borderRadius: 13, opacity: Math.min(1, k * 1.6), scale: String(0.93 + 0.07 * k), translate: `0px ${(1 - k) * 34}px`, overflow: "hidden" });
const Tabs: React.FC<{ x: number; y: number; w: number; bad: number }> = ({ x, y, w, bad }) => (
  <Box x={x} y={y} w={w} h={44} style={{ background: "#F3F4F6", borderRadius: 22 }}><Box x={4 + bad * (w / 2 - 4)} y={4} w={w / 2 - 4} h={36} style={{ background: bad > 0.5 ? "#EF4444" : "#10B981", borderRadius: 18 }} />
    {["Positive", "Needs Work"].map((l, i) => <Box key={l} x={i * (w / 2)} y={0} w={w / 2} h={44} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 7, fontWeight: 700, fontSize: 14, color: (i === 0) === bad < 0.5 ? "#fff" : "#4B5563" }}>{i ? <X size={15} strokeWidth={3} color={bad > 0.5 ? "#fff" : "#EF4444"} /> : <Check size={15} strokeWidth={3} />}{l}</Box>)}</Box>
);
const Modal: React.FC<{ f: number }> = ({ f }) => {
  const a = pop(f, open1), b = pop(f, open2), c = pop(f, open3), cat = f >= A(5, 4.7), bad = p(f, A(7, 0.9), A(7, 1.2), inOut), hit = f >= A(6, 2.6), k = p(f, A(6, 2.6), A(6, 3.05)), tier = p(f, A(6, 2.8), A(6, 3.2)) * (1 - p(f, A(6, 4.3), A(6, 4.7), inOut));
  const ticks = [4.2, 4.6, 5].map((s) => f >= A(9, s)), n = ticks.filter(Boolean).length;
  return (<>
    {a > 0 && <Box x={413} y={96} w={510} h={cat ? 520 : 262} style={shell(a)}>
      <Box x={25} y={27} w={40} h={40} style={{ borderRadius: 40, background: "#22BFA0", color: "#fff", display: "grid", placeItems: "center", fontWeight: 700, fontSize: 18 }}>M</Box><Box x={77} y={24} style={{ fontFamily: head, fontWeight: 600, fontSize: 18, color: C.ink }}>Maryam Ali</Box>
      <Box x={77} y={50} style={{ fontSize: 14, color: C.mute, display: "flex", gap: 8, alignItems: "center" }}><span><b style={{ color: hit ? C.emerald : "#374151" }}>+{248 + (hit ? Math.round(5 * k) : 0)}</b> total points</span><span style={{ background: hit ? "#EDE9FE" : "#FEF3C7", color: hit ? "#6D28D9" : "#B45309", borderRadius: 20, padding: "3px 10px", fontSize: 10.5, fontWeight: 700 }}>{hit ? "SMART" : "EXCELLENT"} STUDENT</span></Box><Box x={460} y={10}><X size={17} color="#444" /></Box>
      {CATS.map((l, i) => { const on = cat && i === 0; return <Box key={l} x={25 + (i % 2) * 233} y={86 + Math.floor(i / 2) * 44} w={225} h={36} style={{ border: `2px solid ${on ? "#FCD34D" : "#E5E7EB"}`, background: on ? "#FFFBEB" : "#fff", color: on ? "#B45309" : "#6B7280", borderRadius: 12, display: "flex", alignItems: "center", paddingLeft: 13, fontSize: 12.5, fontWeight: 600, scale: String(1 - (i ? 0 : press(f, A(5, 4.7))) * 0.05) }}>{l}</Box>; })}
      {!cat && <Box x={25} y={204} w={460} style={{ textAlign: "center", fontSize: 13.5, color: "#9CA3AF" }}>Pick a category for Maryam Ali to see the points they can earn.</Box>}
      {cat && <><Tabs x={25} y={184} w={458} bad={bad} />
        {bad < 0.5 ? SKILLS.map(([l, v, I], i) => { const on = i === 2 && hit; return <Box key={l} x={25 + (i % 3) * 156} y={248 + Math.floor(i / 3) * 124} w={146} h={112} style={{ ...rise(f, A(5, 4.75) + i * 0.05, 0.4, 16), borderRadius: 16, border: `2px solid ${on ? "#10B981" : "#A7F3D0"}`, background: on ? "#D1FAE5" : "#F0FDF9", textAlign: "center", scale: String(1 - (i === 2 ? press(f, A(6, 2.6)) : 0) * 0.07) }}><Box x={104} y={8} style={{ fontWeight: 700, fontSize: 13, color: C.emerald }}>+{v}</Box><div style={{ marginTop: 24 }}>{i === 2 ? <GoldStar size={32} on /> : <I size={29} color={C.emerald} strokeWidth={1.8} />}</div><div style={{ marginTop: 9, fontSize: 12.5, fontWeight: 600, color: "#374151" }}>{l}</div></Box>; })
          : BAD.map(([l, v, I], i) => <Box key={l} x={25 + (i % 3) * 156} y={248 + Math.floor(i / 3) * 124} w={146} h={112} style={{ ...rise(f, A(7, 1.05) + i * 0.05, 0.4, 16), borderRadius: 16, border: "2px solid #FECACA", background: "#FEF2F2", textAlign: "center" }}><Box x={108} y={8} style={{ fontWeight: 700, fontSize: 13, color: "#DC2626" }}>-{v}</Box><div style={{ marginTop: 26 }}><I size={27} color="#DC2626" strokeWidth={1.8} /></div><div style={{ marginTop: 10, fontSize: 12.5, fontWeight: 600, color: "#374151" }}>{l}</div></Box>)}</>}
      {tier > 0 && <Box x={155} y={150} w={200} h={208} style={{ background: "#fff", border: "4px solid #A78BFA", borderRadius: 24, boxShadow: "0 24px 50px -14px rgba(76,29,149,.5)", textAlign: "center", opacity: Math.min(1, tier * 2), scale: String(0.6 + 0.4 * tier), zIndex: 3 }}><div style={{ marginTop: 22 }}><GoldStar size={66} on /></div><div style={{ fontSize: 11, fontWeight: 700, letterSpacing: 2.4, color: "#94A3B8", marginTop: 6 }}>NEW TIER</div><div dir="rtl" style={{ fontFamily: quran, fontSize: 23, lineHeight: "40px", color: "#6D28D9" }}>الطالب الذكي</div><div style={{ fontSize: 14, fontWeight: 700, color: "#374151", marginTop: 4 }}>Smart Student</div></Box>}
    </Box>}
    {b > 0 && <Box x={332} y={80} w={672} h={580} style={shell(b)}>
      <Box x={24} y={20} style={{ display: "flex", gap: 9, alignItems: "center", fontFamily: head, fontWeight: 700, fontSize: 18, color: C.ink }}><Zap size={19} color="#F59E0B" />Bulk Points Assignment</Box><Box x={24} y={48} style={{ fontSize: 14, color: C.mute }}>Select students, then choose a skill</Box><Box x={624} y={32}><X size={19} color="#555" /></Box><Box x={0} y={82} w={672} h={1} style={{ background: C.line }} /><Box x={336} y={82} w={1} h={498} style={{ background: C.line }} />
      <Box x={16} y={98} style={{ fontSize: 14, fontWeight: 600, color: "#374151" }}>{n} selected</Box><Box x={248} y={98} style={{ display: "flex", gap: 5, alignItems: "center", fontSize: 12.5, fontWeight: 500, color: C.emerald }}><Square size={14} />Select All</Box>
      {PEOPLE.map((q, i) => { const on = ticks[i] ?? false; return <Box key={q.n} x={8} y={126 + i * 58} w={320} h={52} style={{ borderRadius: 12, background: on ? "#ECFDF5" : "#fff", border: `1px solid ${on ? "#A7F3D0" : "transparent"}`, display: "flex", alignItems: "center", gap: 12, paddingLeft: 13, fontSize: 14, fontWeight: 500, color: "#1F2937" }}>{on ? <SquareCheck size={17} color={C.emerald} /> : <Square size={17} color="#D1D5DB" />}<div style={{ width: 32, height: 32, borderRadius: 32, background: "linear-gradient(135deg,#34D399,#14B8A6)", color: "#fff", display: "grid", placeItems: "center", fontWeight: 700, fontSize: 14 }}>{q.n[0]}</div>{q.n}</Box>; })}
      <Tabs x={352} y={94} w={304} bad={0} />
      {([["BEAUTIFUL RECITATION", 3], ["STAR POINT", 5], ["MEMORIZED PERFECTLY", 3], ["ACTIVE IN CLASS", 2], ["JOINED ON TIME", 2], ["PRESENT", 2]] as [string, number][]).map(([l, v], i) => <Box key={l} x={348 + (i % 2) * 156} y={152 + Math.floor(i / 2) * 114} w={148} h={104} style={{ borderRadius: 12, border: "2px solid #D1FAE5", background: i === 1 && f >= A(9, 6.4) ? "#A7F3D0" : "#ECFDF5", opacity: n ? 1 : 0.4, textAlign: "center", scale: String(1 - (i === 1 ? press(f, A(9, 6.4)) : 0) * 0.07) }}><Box x={112} y={7} style={{ fontWeight: 700, fontSize: 12.5, color: C.emerald }}>+{v}</Box><div style={{ marginTop: 20 }}><GoldStar size={30} on /></div><div style={{ marginTop: 6, fontSize: 11.5, fontWeight: 500, color: "#374151" }}>{l}</div></Box>)}
    </Box>}
    {c > 0 && <Box x={428} y={276} w={480} h={196} style={shell(c)}><Box x={26} y={26} style={{ fontFamily: head, fontWeight: 700, fontSize: 19, color: C.ink }}>Reset All Points?</Box><Box x={26} y={60} w={428} style={{ fontSize: 14.5, lineHeight: "21px", color: C.mute }}>This will reset all points for all your students to 0. This action cannot be undone.</Box><Box x={214} y={140} w={92} h={38} style={{ border: "1px solid #DDE1E6", borderRadius: 8, display: "grid", placeItems: "center", fontSize: 14, fontWeight: 500, color: C.ink, background: f >= A(11, 6.8) ? "#F3F4F6" : "#fff" }}>Cancel</Box><Box x={316} y={140} w={138} h={38} style={{ background: "#DC2626", color: "#fff", borderRadius: 8, display: "grid", placeItems: "center", fontSize: 14, fontWeight: 600 }}>Yes, Reset All</Box></Box>}
  </>);
};

const Marks: React.FC<{ f: number }> = ({ f }) => (<>
  <Ring f={f} a={A(2, 5)} b={A(2, 6.6)} x={773} y={71} w={128} h={54} /><Ring f={f} a={A(2, 6.9)} b={A(2, 8.1)} x={911} y={71} w={149} h={54} /><Ring f={f} a={A(2, 8.4)} b={A(2, 10)} x={1070} y={71} w={202} h={54} />
  <Ring f={f} a={A(3, 3.1)} b={A(3, 4.4)} x={594} y={447} w={186} h={50} /><Ring f={f} a={A(3, 4.7)} b={A(3, 5.9)} x={630} y={577} w={114} h={30} /><Ring f={f} a={A(3, 6.2)} b={A(3, 9.3)} x={592} y={684} w={190} h={30} />
  <Ring f={f} a={A(5, 0.9)} b={A(5, 4.3)} x={438} y={182} w={458} h={80} /><Ring f={f} a={A(5, 6.9)} b={A(5, 9.2)} x={438} y={344} w={458} h={236} />
  <Ring f={f} a={A(6, 4.8)} b={A(6, 8.2)} x={852} y={352} w={26} h={20} r={8} />
  <Ring f={f} a={A(10, 0.7)} b={A(10, 2.2)} x={336} y={204} w={710} h={112} /><Ring f={f} a={A(10, 5)} b={A(10, 8.2)} x={350} y={154} w={258} h={26} r={8} />
</>);

/** Seven ranks in a row: one more every fifty points. */
const Row: React.FC<{ f: number }> = ({ f }) => (
  <AbsoluteFill style={{ fontFamily: body }}>
    <div style={{ position: "absolute", left: 0, right: 0, top: 120, textAlign: "center", fontFamily: head, fontWeight: 700, fontSize: 84, letterSpacing: "-.03em", color: C.ink }}>+50 points <span style={{ color: C.orange }}>=</span> one rank up</div>
    {RANKS.map((r, i) => { const k = p(f, A(8, 0.7) + i * 0.42, A(8, 1.3) + i * 0.42, out); return <div key={r.title} style={{ position: "absolute", left: 60 + i * 258, top: 330, opacity: Math.min(1, k * 1.6), translate: `0px ${(1 - k) * 90}px` }}><RankCard i={i} name={r.title.replace(" Student", "")} pts={r.min} w={248} /><div style={{ textAlign: "center", marginTop: 26, fontWeight: 800, fontSize: 56, color: i === 6 ? "#B45309" : r.accent }}>{r.min}{i === 6 && "+"}</div></div>; })}
  </AbsoluteFill>
);
const Parents: React.FC<{ f: number }> = ({ f }) => (<><Side f={f} a={A(12, 0)} title="What parents see" lines={["Their child's rank and points", "Their place in the class", "The seven ranks to aim for"]} /><PhoneShell x={1230} y={66} h={940}><Leaderboard t={(f - A(12, 0.4)) * 0.62} /></PhoneShell></>);

const cues: Cue[] = [[2, 1.8, "page1", 0.32], [4, 2.38, "paper", 0.32], [5, 4.8, "fan", 0.28], [6, 2.65, "coins", 0.34], [6, 2.85, "glass", 0.24], [7, 1, "slide1", 0.32], ...[0, 1, 2, 3, 4, 5, 6].map((i): Cue => [8, 0.72 + i * 0.42, `slide${1 + (i % 4)}`, 0.3]), [9, 2.88, "paper", 0.32], [9, 6.45, "coins", 0.36], [10, 2.7, "page2", 0.32], [11, 2.08, "paper", 0.32]];
export const PointsSop: React.FC = () => <SopFilm plan={plan} title="Points" cues={cues} nav={(f) => 6 * p(f, A(2, 1.75), A(2, 2.05))} page={Page} modal={Modal} dim={dim} marks={Marks} inserts={[{ a: A(8, 0), b: A(9, 0) - 0.3, el: Row }, { a: A(12, 0), b: A(13, 0) + 0.3, el: Parents }]} />;
export const POINTS_LEN = plan.total;
