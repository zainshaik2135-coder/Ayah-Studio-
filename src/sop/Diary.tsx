import React from "react";
import { Bell, BookOpen, Calendar, Check, ClipboardCheck, Clock, EllipsisVertical, MessageSquare, Phone, Plus, Save, Search, X } from "lucide-react";
import { Diary as ParentDiary } from "../parent/Pages";
import { C, PEOPLE, head } from "../theme";
import { inOut, p } from "../timeline";
import { H1 } from "../parent/Ui";
import { ST } from "../ui/Pages1";
import { Avatar, Box, card, rise } from "../ui/Shell";
import { Cue, build, press, typedN } from "./engine";
import { PhoneShell, Ring, Side, SopFilm, typing } from "./SopFilm";

/* The pop-up fills the phone's width from y = 34; its body starts 50 px lower and scrolls. */
const MY = 34, TOP = MY + 50, NOW = 212;
const plan = build("diary", [
  {},
  { label: "Open the student's Daily Diary", cam: [[0.2, 195, 422, 1.98, -5], [0.7, 195, 390, 2.25], [2.4, 195, 390, 2.55], [5.6, 195, 330, 2.62]], taps: [[0.55, 52, 72], [1.25, 130, 236], [4.4, 276, 440]] },
  { label: "Date and attendance", cam: [[0.8, 195, 300, 2.68], [6.8, 195, 303, 2.74]], taps: [[3.2, 62, TOP + 139]] },
  { label: "Your register updates itself", cam: [[0.9, 195, 410, 2.5], [6.2, 195, 414, 2.56]] },
  { label: "What you covered in class", cam: [[1, 195, 440, 2.62], [7.4, 195, 446, 2.66]], taps: [[3, 69, 351], [6, 174, 351]] },
  { label: "New lesson: rating and ayahs", cam: [[0.9, 195, 420, 2.72], [7.9, 195, 424, 2.76]], taps: [[2.3, 74, 272], [4.5, 130, 331], [6, 90, 388], [6.8, 90, 445]] },
  { label: "Old revision: rating and surahs", cam: [[0.9, 195, 420, 2.72], [6.8, 195, 424, 2.76]], taps: [[2.2, 69, 322], [4.4, 130, 381], [5.5, 130, 438]] },
  { label: "Homework with clear details", cam: [[1.1, 195, 450, 2.66], [8.3, 195, 454, 2.7]], taps: [[1.8, 102, 495], [3.1, 130, 411], [4.4, 90, 468], [5.1, 90, 525]] },
  { label: "Notes for parents and feedback", cam: [[1, 195, 545, 2.7], [7.5, 195, 549, 2.74]], taps: [[1.7, 150, 597], [4.2, 150, 692]] },
  { label: "Save and Notify Parent", cam: [[0.9, 195, 580, 2.7], [8, 195, 584, 2.76]], taps: [[7.4, 288, 783]] },
  { label: "Correct it the same day", cam: [[0.5, 195, 400, 2.4], [2.2, 195, 400, 2.55], [3.4, 195, 420, 2.6], [6.2, 195, 520, 2.6]], taps: [[2.4, 276, 440], [4.6, 149, 272], [6.4, 288, 783]] },
  { label: "Parents read every report" },
  {},
]);
const A = plan.at;
const OPEN = A(2, 4.45), SAVE = A(10, 7.45), RE = A(11, 2.45), SAVE2 = A(11, 6.45);
const shown = (f: number) => Math.max(p(f, OPEN, OPEN + 0.38) * (1 - p(f, SAVE, SAVE + 0.25, inOut)), p(f, RE, RE + 0.38) * (1 - p(f, SAVE2, SAVE2 + 0.25, inOut)));
/** Attendance register shown while the voice explains that it fills itself. */
const register = (f: number) => p(f, A(4, 0.1), A(4, 0.6), inOut) * (1 - p(f, A(5, 0) - 0.1, A(5, 0.4), inOut));

const Page: React.FC<{ f: number }> = ({ f }) => (<>
  <H1 a="My Students" b="Manage your students" />
  <Box x={16} y={82} w={358} h={38} style={{ background: C.green, color: "#fff", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", gap: 12, fontSize: 14, fontWeight: 600 }}><Plus size={16} />Add Student</Box>
  <Box x={16} y={136} w={358} h={37} style={{ border: "1px solid #DDE1E6", borderRadius: 7, display: "flex", alignItems: "center", gap: 12, paddingLeft: 12, color: "#737B87", fontSize: 14.5 }}><Search size={16} />Search students...</Box>
  {PEOPLE.map((s, i) => <Box key={s.n} x={16} y={189 + i * 104} w={358} h={92} style={{ ...card, border: "none", ...rise(f, A(2, 1.35) + i * 0.06), display: "flex", alignItems: "center", gap: 12, paddingLeft: 14 }}><Avatar n={s.n} size={46} /><div style={{ flex: 1, whiteSpace: "nowrap" }}><div style={{ fontFamily: head, fontWeight: 600, fontSize: 16, color: C.ink }}>{s.n}</div><div style={{ fontSize: 12.5, color: C.mute, marginTop: 5, display: "flex", gap: 5, alignItems: "center" }}><Clock size={12} />{s.time}</div><div style={{ fontSize: 12.5, color: C.mute, marginTop: 4, display: "flex", gap: 5, alignItems: "center" }}><Phone size={12} />{s.tel}</div></div><div style={{ width: 104, height: 32, border: "1px solid #C9D2BF", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, fontSize: 12.5, fontWeight: 500, color: C.green, whiteSpace: "nowrap", scale: String(1 - (i === 1 ? Math.max(press(f, A(2, 4.4)), press(f, A(11, 2.4))) : 0) * 0.06) }}><BookOpen size={15} />Daily Diary</div><EllipsisVertical size={18} color="#111" style={{ margin: "0 14px 0 0" }} /></Box>)}
</>);

const Chip: React.FC<{ on: boolean; tone?: "green" | "amber" | "blue"; k?: number; sm?: boolean; children: React.ReactNode }> = ({ on, tone = "green", k = 0, sm, children }) => { const [bg, c, b] = { green: ["#D1FAE5", "#047857", "#34D399"], amber: ["#FEF3C7", "#92400E", "#F59E0B"], blue: ["#DBEAFE", "#1D4ED8", "#60A5FA"] }[tone]; return <span style={{ height: 30, padding: sm ? "0 8px" : "0 11px", borderRadius: 7, border: `1px solid ${on ? b : "#DDE1E6"}`, background: on ? bg : "#fff", color: on ? c : "#475569", fontSize: sm ? 12.5 : 13, fontWeight: 500, display: "inline-flex", alignItems: "center", gap: sm ? 6 : 7, whiteSpace: "nowrap", scale: String(1 - k * 0.07) }}>{children}</span>; };
const Fld: React.FC<{ x: number; y: number; w: number; label: string; ph: string; text: string; on?: boolean }> = ({ x, y, w, label, ph, text, on }) => (<><Box x={x} y={y} style={{ fontSize: 11.5, fontWeight: 500, color: "#6B7280" }}>{label}</Box><Box x={x} y={y + 18} w={w} h={34} style={{ border: `1px solid ${on ? "#111" : "#DDE1E6"}`, borderRadius: 7, background: "#fff", display: "flex", alignItems: "center", paddingLeft: 11, fontSize: 13.5, color: text ? "#1F2937" : "#A3A9B4", whiteSpace: "nowrap", overflow: "hidden" }}>{text || (on ? "" : ph)}{on && <span style={{ width: 1.5, height: 16, background: "#111", marginLeft: 1 }} />}</Box></>);
const Sec: React.FC<{ y: number; h: number; icon: React.ReactNode; title: string; c: string; bg: string; bd: string; children: React.ReactNode }> = ({ y, h, icon, title, c, bg, bd, children }) => <Box x={12} y={y} w={366} h={h} style={{ background: bg, border: bd, borderRadius: 10 }}><Box x={12} y={11} style={{ display: "flex", gap: 7, alignItems: "center", fontFamily: head, fontSize: 13.5, fontWeight: 600, color: c }}>{icon}{title}</Box>{children}</Box>;

const LESSON = ["New Lesson", "Old Revision", "Qaida / Reading Practice", "Quran Recitation", "Custom"], HW = ["Repeat yesterday's lesson", "Memorize new lesson", "Revision", "Reading Practice"];
const N1 = "Listen to the recitation twice before class", N2 = "Beautiful voice. Needs more focus on Madd rules.";
const Modal: React.FC<{ f: number }> = ({ f }) => {
  const m = shown(f);
  if (m <= 0) return null;
  const again = f > SAVE + 0.3, on = (i: number, s: number) => again || f >= A(i, s), text = (v: string, i: number, a: number, b: number) => (again ? v : v.slice(0, typedN(f, A(i, a), A(i, b), v.length))), typed = (i: number, a: number, b: number) => !again && f >= A(i, a) && f < A(i, b);
  const s1 = on(5, 3), s2 = on(5, 6), hw = on(8, 1.8), rate = again && f >= A(11, 4.6) ? 1 : 0;
  /* Section heights grow as lessons and homework open, as they do in the portal. */
  const g1 = again ? 1 : p(f, A(5, 3.02), A(5, 3.4), inOut), g2 = again ? 1 : p(f, A(5, 6.02), A(5, 6.4), inOut), g3 = again ? 1 : p(f, A(8, 1.82), A(8, 2.2), inOut), done = 156 + 280 * g1 + 223 * g2, hy = NOW + done + 10, hh = 220 + 216 * g3;
  const go = (i: number, a: number, b: number) => p(f, A(i, a), A(i, b), inOut);
  const s = again ? 250 : 120 * go(5, 6.2, 7) + 130 * go(6, 0.1, 1) + 230 * go(7, 0.1, 1) + 82 * go(8, 0.1, 1) + 213 * go(8, 1.95, 2.8);
  const status = again || f >= A(3, 3.2);
  return (
    <Box x={0} y={MY} w={390} h={776} style={{ background: "#fff", overflow: "hidden", opacity: Math.min(1, m * 1.6), scale: String(0.94 + 0.06 * m), translate: `0px ${(1 - m) * 30}px` }}>
      <Box x={0} y={50} w={390} h={673} style={{ overflow: "hidden", background: "#FBFCFC" }}><Box x={0} y={-s} w={390} h={1600}>
        <Sec y={12} h={190} icon={<Calendar size={14} color={C.emerald} />} title="Session" c="#64748B" bg="#fff" bd={`1px solid ${C.line}`}>
          <Fld x={10} y={36} w={346} label="Date" ph="" text="12/25/2026" />
          <Box x={10} y={95} style={{ fontSize: 11.5, fontWeight: 500, color: "#6B7280" }}>Attendance</Box>
          <Box x={10} y={113} w={346} style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>{(["P", "A", "M", "C", "H"] as const).map((k) => { const I = ST[k][1]; return <Chip sm key={k} on={k === "P" && status} k={k === "P" ? press(f, A(3, 3.2)) : 0}><span style={{ width: 16, height: 16, borderRadius: 4, background: ST[k][0], display: "grid", placeItems: "center" }}><I size={11} color="#fff" strokeWidth={2.6} /></span>{ST[k][2]}</Chip>; })}</Box>
        </Sec>
        <Sec y={NOW} h={done} icon={<BookOpen size={14} color={C.emerald} />} title="What Was Done Today" c={C.ink} bg="#F3FDF8" bd="1px solid #111827">
          <Box x={10} y={40} w={346} style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>{LESSON.map((l, i) => <Chip key={l} on={(i === 0 && s1) || (i === 1 && s2)} k={i === 0 ? press(f, A(5, 3)) : i === 1 ? press(f, A(5, 6)) : 0}>{l}</Chip>)}</Box>
          {([[s1, 156, "New Lesson", ["Excellent", "Good", "Needs Improvement"], 3.05], [s2, 436, "Old Revision", ["Strong", "Average", "Weak"], 6.05]] as [boolean, number, string, string[], number][]).map(([show, y, l, r, a], j) => show && <Box key={l} x={10} y={y} w={346} h={j ? 213 * g2 : 270 * g1} style={{ ...(again ? {} : rise(f, A(5, a), 0.45, 20)), background: "#fff", border: "1px solid #A7F3D0", borderRadius: 9, overflow: "hidden" }}>
            <Box x={0} y={0} w={346} h={30} style={{ background: C.emerald, color: "#fff", fontSize: 13.5, fontWeight: 600, padding: "6px 12px" }}>{l}</Box><Box x={12} y={38} style={{ fontSize: 11.5, fontWeight: 500, color: "#6B7280" }}>How it went</Box>
            <Box x={12} y={55} style={{ display: "flex", gap: 7 }}>{r.map((q, i) => <Chip key={q} tone="blue" on={j ? i === 0 && on(7, 2.2) : i === rate && on(6, 2.3)} k={j ? (i ? 0 : press(f, A(7, 2.2))) : i === 0 ? press(f, A(6, 2.3)) : i === 1 ? press(f, A(11, 4.6)) : 0}>{q}</Chip>)}</Box>
            {j ? <><Fld x={12} y={94} w={322} label="Surah from" ph="e.g. Al-Fatiha" text={text("Ad-Duha", 7, 4.5, 5.2)} on={typed(7, 4.4, 5.5)} /><Fld x={12} y={151} w={322} label="Surah to" ph="e.g. An-Nas" text={text("An-Nas", 7, 5.6, 6.3)} on={typed(7, 5.5, 6.6)} /></>
              : <><Fld x={12} y={94} w={322} label="Surah name" ph="e.g. Al-Baqarah" text={text("An-Naba", 6, 4.6, 5.4)} on={typed(6, 4.5, 6)} /><Fld x={12} y={151} w={322} label="Ayah from" ph="1" text={text("1", 6, 6.1, 6.4)} on={typed(6, 6, 6.8)} /><Fld x={12} y={208} w={322} label="Ayah to" ph="10" text={text("10", 6, 6.9, 7.3)} on={typed(6, 6.8, 7.7)} /></>}
          </Box>)}
        </Sec>
        <Sec y={hy} h={hh} icon={<ClipboardCheck size={14} />} title="Homework Given" c="#B45309" bg="#FFFCF2" bd="1px solid #FCD34D">
          {HW.map((l, i) => <Box key={l} x={i === 2 ? (hw ? 195 : 168) : 10} y={[40, 77, 77, 114][i]}><Chip tone="amber" on={i === 1 && hw} k={i === 1 ? press(f, A(8, 1.8)) : 0}>{i === 1 && hw && <Check size={13} strokeWidth={3} />}{l}</Chip></Box>)}
          {hw && <Box x={10} y={156} w={346} h={206 * g3} style={{ overflow: "hidden", ...(again ? {} : rise(f, A(8, 1.85), 0.45, 18)), background: "#fff", border: "1px solid #FDE68A", borderRadius: 8 }}><Box x={11} y={9} style={{ fontSize: 11.5, fontWeight: 600, letterSpacing: 0.6, color: "#B45309" }}>LESSON DETAILS</Box><Fld x={11} y={30} w={322} label="Surah name" ph="e.g. Al-Baqarah" text={text("An-Naba", 8, 3.2, 4)} on={typed(8, 3.1, 4.4)} /><Fld x={11} y={87} w={322} label="Ayah from" ph="1" text={text("11", 8, 4.5, 4.85)} on={typed(8, 4.4, 5.1)} /><Fld x={11} y={144} w={322} label="Ayah to" ph="10" text={text("20", 8, 5.2, 5.6)} on={typed(8, 5.1, 6.1)} /></Box>}
          <Fld x={10} y={156 + 216 * g3} w={346} label="Additional notes" ph="e.g. Listen to the recitation twice before..." text={text(N1, 9, 1.8, 3.7)} on={typed(9, 1.7, 4.1)} />
        </Sec>
        <Sec y={hy + hh + 10} h={112} icon={<MessageSquare size={14} color="#475569" />} title="Teacher's Note (optional)" c="#475569" bg="#fff" bd={`1px solid ${C.line}`}>
          <Box x={10} y={38} w={346} h={60} style={{ border: `1px solid ${typed(9, 4.2, 8) ? "#111" : "#DDE1E6"}`, borderRadius: 7, padding: "9px 11px", fontSize: 13.5, lineHeight: "19px", color: on(9, 4.3) ? "#1F2937" : "#A3A9B4" }}>{on(9, 4.3) ? text(N2, 9, 4.3, 7.3) : "e.g. Needs more focus on Madd rules..."}</Box>
        </Sec>
      </Box></Box>
      <Box x={0} y={0} w={390} h={50} style={{ background: "#F9FAFB", borderBottom: `1px solid ${C.line}` }}><Box x={13} y={10} w={30} h={30} style={{ background: "#D1FAE5", borderRadius: 7, display: "grid", placeItems: "center" }}><BookOpen size={17} color={C.emerald} /></Box><Box x={52} y={7} style={{ fontFamily: head, fontWeight: 600, fontSize: 14.5, color: C.ink }}>Daily Diary</Box><Box x={52} y={28} style={{ fontSize: 12, color: C.mute }}>Maryam Ali · Friday, 25 Dec 2026</Box><Box x={359} y={16}><X size={17} color="#444" /></Box></Box>
      <Box x={0} y={723} w={390} h={53} style={{ background: "#fff", borderTop: `1px solid ${C.line}` }} />
      <Box x={12} y={731} w={179} h={36} style={{ border: "1px solid #DDE1E6", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", gap: 11, fontSize: 13.5, fontWeight: 500, color: "#333" }}><Save size={16} />Save Report</Box>
      <Box x={199} y={731} w={179} h={36} style={{ background: C.emerald, borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, fontSize: 13, fontWeight: 600, color: "#fff", whiteSpace: "nowrap", scale: String(1 - Math.max(press(f, A(10, 7.4)), press(f, A(11, 6.4))) * 0.05) }}><Bell size={16} />Save &amp; Notify Parent</Box>
    </Box>
  );
};

const WD = ["Mon", "Tue", "Wed", "Thu", "Fri"];
const Register: React.FC<{ f: number }> = ({ f }) => {
  const k = register(f), set = p(f, A(4, 1.4), A(4, 1.8));
  return k <= 0 ? null : (
    <Box x={12} y={430 + (1 - k) * 420} w={366} h={236} style={{ background: "#fff", borderRadius: 14, boxShadow: "0 30px 70px -20px rgba(15,23,42,.6)", overflow: "hidden", zIndex: 30 }}>
      <Box x={20} y={16} style={{ fontFamily: head, fontWeight: 700, fontSize: 16, color: C.ink }}>Attendance Register</Box><Box x={226} y={19} w={124} style={{ textAlign: "right", fontSize: 13, color: C.mute }}>December 2026</Box>
      <Box x={0} y={50} w={366} h={48} style={{ background: "#F8FAFC", borderTop: `1px solid ${C.line}`, borderBottom: `1px solid ${C.line}` }} />
      {WD.map((d, i) => <Box key={d} x={98 + i * 52} y={57} w={52} style={{ textAlign: "center", fontSize: 12, color: C.mute }}>{d}<div style={{ fontWeight: 600, fontSize: 14, color: i === 4 ? C.green : C.ink }}>{21 + i}</div></Box>)}
      {["Ibrahim Khan", "Maryam Ali"].map((n, r) => <React.Fragment key={n}><Box x={14} y={109 + r * 58} style={{ display: "flex", height: 38, alignItems: "center", fontSize: 13, fontWeight: 600, color: C.ink, whiteSpace: "nowrap" }}>{n}</Box>
        {WD.map((d, i) => { const on = i < 4 || (r === 1 && set > 0); return <Box key={d} x={102 + i * 52} y={109 + r * 58} w={44} h={38} style={{ borderRadius: 8, background: on ? "#22C55E" : "#F3F4F6", color: on ? "#fff" : "#9CA3AF", display: "grid", placeItems: "center", fontWeight: 700, fontSize: 14, scale: String(i === 4 && r === 1 && on ? 0.5 + 0.5 * set : 1) }}>{on ? "P" : "-"}</Box>; })}</React.Fragment>)}
    </Box>
  );
};
const Marks: React.FC<{ f: number }> = ({ f }) => (<>
  <Register f={f} /><Ring f={f} a={A(4, 2)} b={A(4, 5.9)} x={322} y={539 + 58} w={44} h={38} r={8} />
  <Ring f={f} a={A(2, 2.6)} b={A(2, 4)} x={16} y={394} w={358} h={92} />
  <Ring f={f} a={A(3, 0.5)} b={A(3, 2)} x={22} y={TOP + 46} w={346} h={54} r={7} /><Ring f={f} a={A(3, 3.7)} b={A(3, 6.7)} x={22} y={TOP + 106} w={346} h={88} r={8} />
  <Ring f={f} a={A(10, 0.5)} b={A(10, 3.2)} x={12} y={MY + 731} w={179} h={36} r={7} /><Ring f={f} a={A(10, 3.6)} b={A(10, 6.8)} x={199} y={MY + 731} w={179} h={36} r={7} />
</>);
const Parents: React.FC<{ f: number }> = ({ f }) => (<><Side f={f} a={A(12, 0)} title="What parents see" lines={["The lesson and how it went", "The homework to practise", "Your note about their child"]} /><PhoneShell><ParentDiary t={(f - A(12, 0.3)) * 0.85} /></PhoneShell></>);
const cues: Cue[] = [[2, 0.6, "cloth2", 0.2], [2, 1.35, "page1", 0.32], [2, 4.5, "paper", 0.32], [4, 0.15, "cloth2", 0.15], [4, 1.45, "tap2", 0.4], [5, 3.1, "slide1", 0.28], [5, 6.1, "slide2", 0.28], ...typing(6, 4.6, 5.4, 7), ...typing(6, 6.1, 6.4, 1), ...typing(6, 6.9, 7.3, 2), ...typing(7, 4.5, 5.2, 7), ...typing(7, 5.6, 6.3, 6), [8, 1.9, "slide3", 0.28], ...typing(8, 3.2, 4, 7), ...typing(8, 4.5, 4.85, 2), ...typing(8, 5.2, 5.6, 2), ...typing(9, 1.8, 3.7, 40), ...typing(9, 4.3, 7.3, 44), [10, 7.5, "book", 0.34], [11, 2.5, "paper", 0.32], [11, 6.5, "book", 0.34]];
export const DiarySop: React.FC = () => <SopFilm plan={plan} title="Daily Diary" cues={cues} menu={{ open: A(2, 0.55), pick: A(2, 1.25), item: 2 }} tab={1} page={Page} modal={Modal} dim={shown} marks={Marks} inserts={[{ a: A(12, 0), b: A(13, 0) + 0.3, el: Parents }]} />;
export const DIARY_LEN = plan.total;
