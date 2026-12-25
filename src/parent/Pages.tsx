import React from "react";
import { BookOpen, Calendar, Check, CheckSquare, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ClipboardCheck, Clock, FileText, Globe, ImagePlus, List, Menu, MessageSquare, Mic, Pencil, Play, Search, Send, Trophy, Underline, Users, ArrowLeft, DollarSign } from "lucide-react";
import { Logo } from "../Logo";
import { C, PEOPLE, RANKS, digits, head, quran } from "../theme";
import { inOut, mix, out, p } from "../timeline";
import { ST } from "../ui/Pages1";
import { GoldStar, LINES } from "../ui/Pages2";
import { Avatar, Box, card } from "../ui/Shell";
import { ASK, CHILD, PARENT, typedN } from "./engine";
import { Drawer, Green, H1, MoreSheet, O, Page, press, rise } from "./Ui";

export const HERO = { x: 16, y: 117, w: 358, h: 172, r: 24 };
export const Dash: React.FC<{ t: number; still?: boolean }> = ({ t }) => (<>
  <Page tab={0}>
    <Green h={172}>
      <Box x={20} y={24} style={{ fontSize: 11, fontWeight: 600, letterSpacing: 1.8, opacity: 0.8 }}>ASSALAMU ALAIKUM</Box>
      <Box x={20} y={43} style={{ fontFamily: head, fontWeight: 700, fontSize: 24, letterSpacing: "-.02em", display: "flex", gap: 9, alignItems: "center" }}>{PARENT.name}<span style={{ width: 24, height: 24, borderRadius: 24, background: O, display: "grid", placeItems: "center" }}><Pencil size={12} /></span></Box>
      <Box x={20} y={82} style={{ fontSize: 13.5, opacity: 0.88 }}>Welcome to your Parent Dashboard</Box>
      <Box x={20} y={116} style={{ background: O, borderRadius: 20, padding: "7px 14px 7px 12px", display: "flex", gap: 8, alignItems: "center", fontSize: 13, fontWeight: 600 }}><Calendar size={15} />Friday, 25 December 2026</Box>
    </Green>
    <Box x={16} y={210} style={{ fontFamily: head, fontWeight: 600, fontSize: 17, color: C.ink }}>My Children</Box>
    <Box x={16} y={242} w={358} h={54} style={{ ...card, borderRadius: 12, display: "flex", alignItems: "center", paddingLeft: 18, fontWeight: 700, fontSize: 15.5, letterSpacing: 0.3, color: C.ink }}>{CHILD.toUpperCase()}</Box>
    <Box x={16} y={316} w={358} h={330} style={{ background: C.green, borderRadius: 24, overflow: "hidden", color: "#fff" }}>
      <Box x={18} y={20} style={{ display: "flex", gap: 8, alignItems: "center", fontFamily: head, fontWeight: 700, fontSize: 17 }}><Trophy size={18} color="#F9B260" />ACADEMY ACHIEVEMENTS</Box>
      <Box x={18} y={48} style={{ fontSize: 12.5, opacity: 0.88 }}>Celebrating our students' proud moments</Box>
      {["1st place", "2nd place", "3rd place"].map((l, i) => (
        <Box key={l} x={18 + i * 178} y={82} w={164} h={222} style={{ background: "#FFF9EC", borderRadius: 14, border: "2px solid #EBD9AE", textAlign: "center", color: "#7A5A1E" }}>
          <div style={{ marginTop: 20, fontFamily: head, fontWeight: 700, fontSize: 14, lineHeight: "18px" }}>QURANIC VOICE<br />SPOTLIGHT</div>
          <div style={{ margin: "18px auto 12px", width: 74, height: 74, borderRadius: 74, background: "#F6E7C2", display: "grid", placeItems: "center" }}><Trophy size={36} color={["#D99A1C", "#8E9AAB", "#B8753A"][i]} /></div><div style={{ fontWeight: 700, fontSize: 13.5 }}>{l}</div>
        </Box>
      ))}
    </Box>
  </Page>
  <Drawer t={t} at={1.4} />
</>);

const Bub: React.FC<{ t: number; at: number; me?: boolean; y: number; w: number; h: number; time: string; children: React.ReactNode }> = ({ t, at, me, y, w, h, time, children }) => (
  <Box x={me ? 346 - w : 12} y={y} w={w} h={h} style={{ background: me ? C.green : "#fff", color: me ? "#fff" : C.ink, border: me ? "none" : `1px solid ${C.line}`, borderRadius: 16, borderBottomRightRadius: me ? 5 : 16, borderBottomLeftRadius: me ? 16 : 5, padding: "10px 13px", fontSize: 14, lineHeight: "19px", opacity: p(t, at, at + 0.12), scale: String(0.72 + 0.28 * p(t, at, at + 0.4)), transformOrigin: me ? "100% 100%" : "0 100%" }}>{children}<div style={{ position: "absolute", right: 12, bottom: 7, fontSize: 10, opacity: 0.65 }}>{time}</div></Box>
);
export const Messages: React.FC<{ t: number }> = ({ t }) => {
  const n = typedN(t, 1.1, 1.65, ASK.length), sent = t > 1.77;
  return (
    <Page tab={1}>
      <H1 a="Messages" b="Chat with your child's teacher." />
      <Box x={16} y={82} w={358} h={582} style={{ ...card, background: "#F8F9FB", overflow: "hidden" }}>
        <Box x={0} y={0} w={358} h={58} style={{ background: "#fff", borderBottom: `1px solid ${C.line}` }}><Box x={14} y={20}><ArrowLeft size={18} color="#475569" /></Box><Box x={46} y={10} style={{ fontFamily: head, fontWeight: 700, fontSize: 15, color: C.ink }}>{CHILD}</Box><Box x={46} y={32} style={{ fontSize: 12, color: C.mute }}>Teacher: Yusuf Rahman</Box><Box x={278} y={20} style={{ display: "flex", gap: 6, fontSize: 12.5, fontWeight: 500, color: "#4B5563", alignItems: "center" }}><CheckSquare size={16} />Select</Box></Box>
        <Bub t={t} at={0.35} y={76} w={264} h={72} time="16:30">Assalamu alaikum. Class starts at 5:00 today, in sha Allah.</Bub>
        <Bub t={t} at={0.5} me y={160} w={198} h={54} time="16:34">JazakAllah khair, ustadh.</Bub>
        {sent && <Bub t={t} at={1.78} me y={228} w={206} h={54} time="17:38">{ASK}</Bub>}
        <Bub t={t} at={2.3} y={296} w={274} h={72} time="17:41">Maryam read beautifully today. Here is her recitation.</Bub>
        <Bub t={t} at={2.7} y={382} w={286} h={62} time="0:14"><div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 2 }}><div style={{ width: 34, height: 34, borderRadius: 34, background: C.green, display: "grid", placeItems: "center" }}><Play size={15} fill="#fff" color="#fff" /></div><div style={{ display: "flex", alignItems: "center", gap: 2.6, height: 30 }}>{Array.from({ length: 34 }).map((_, i) => <div key={i} style={{ width: 2.6, borderRadius: 2, height: 5 + Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.43)) * 21, background: C.green, opacity: i / 34 < p(t, 3, 4.6, (x) => x) ? 1 : 0.3 }} />)}</div></div></Bub>
        <Box x={0} y={524} w={358} h={58} style={{ background: "#fff", borderTop: `1px solid ${C.line}` }}>
          {[ImagePlus, Mic].map((I, i) => <Box key={i} x={9 + i * 41} y={11} w={36} h={36} style={{ border: "1px solid #DDE1E6", borderRadius: 8, display: "grid", placeItems: "center" }}><I size={17} color="#111" /></Box>)}
          <Box x={92} y={9} w={212} h={40} style={{ border: `1px solid ${t > 1.05 && !sent ? "#8A929E" : "#DDE1E6"}`, borderRadius: 12, display: "flex", alignItems: "center", paddingLeft: 12, fontSize: 14, color: n && !sent ? C.ink : "#9AA2AE", whiteSpace: "nowrap" }}>{n && !sent ? ASK.slice(0, n) : "Write a message…"}</Box>
          <Box x={312} y={11} w={36} h={36} style={{ background: C.green, opacity: n && !sent ? 1 : 0.5, borderRadius: 8, display: "grid", placeItems: "center", scale: String(1 - press(t, 1.75) * 0.1) }}><Send size={16} color="#fff" /></Box>
        </Box>
      </Box>
    </Page>
  );
};

const Sec: React.FC<{ y: number; h: number; icon: React.ReactNode; title: string; c: string; bg: string; bd: string; st?: React.CSSProperties; children: React.ReactNode }> = ({ y, h, icon, title, c, bg, bd, st, children }) => <Box x={12} y={y} w={334} h={h} style={{ background: bg, border: bd, borderRadius: 13, padding: "12px 13px", ...st }}><div style={{ display: "flex", gap: 7, alignItems: "center", fontFamily: head, fontWeight: 700, fontSize: 14.5, color: c }}>{icon}{title}</div>{children}</Box>;
export const Diary: React.FC<{ t: number }> = ({ t }) => {
  const sel = t > 1.36, scroll = 356 * p(t, 1.65, 2.55, inOut);
  return (
    <Page tab={2} scroll={scroll}>
      <H1 icon={<BookOpen size={22} color={C.emerald} />} a="Daily Diary" b="Tap a date to see what was done and the homework given" />
      <Box x={16} y={92} w={358} h={384} style={{ ...card, border: "none" }}>
        <Box x={16} y={14} w={30} h={30} style={{ border: "1px solid #111", borderRadius: 8, display: "grid", placeItems: "center" }}><ChevronLeft size={16} /></Box><Box x={312} y={14} w={30} h={30} style={{ border: "1px solid #111", borderRadius: 8, display: "grid", placeItems: "center" }}><ChevronRight size={16} /></Box>
        <Box x={60} y={19} w={238} style={{ textAlign: "center", fontWeight: 700, fontSize: 15.5, color: C.ink }}>December 2026</Box>
        {["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"].map((d, i) => <Box key={d} x={16 + i * 46.6} y={56} w={46.6} style={{ textAlign: "center", fontSize: 10.5, fontWeight: 600, color: "#9CA3AF" }}>{d}</Box>)}
        {Array.from({ length: 35 }).map((_, i) => {
          const d = i, inM = d >= 1 && d <= 31, lab = inM ? d : d < 1 ? 30 : d - 31, wd = i % 7, rep = inM && d < 25 && wd !== 5 && wd !== 6, hw = rep && d % 3 !== 1, on = d === 24 && sel;
          return <Box key={i} x={18 + wd * 46.6} y={78 + Math.floor(i / 7) * 48} w={42.6} h={44} style={{ ...rise(t, 0.12 + i * 0.012, 8, 0.3), borderRadius: 9, border: `1px solid ${on ? C.emerald : rep ? "#A7F3D0" : "transparent"}`, background: on ? C.emerald : rep ? "#ECFDF5" : "transparent", color: on ? "#fff" : rep ? "#065F46" : inM ? "#374151" : "#D1D5DB", fontWeight: rep ? 600 : 400, textAlign: "center", fontSize: 14, paddingTop: 10, scale: String(d === 24 ? 1 - press(t, 1.35) * 0.1 : 1) }}>
            {lab}<div style={{ position: "absolute", bottom: 5, left: 0, right: 0, display: "flex", gap: 3, justifyContent: "center" }}>{rep && <i style={{ width: 6, height: 6, borderRadius: 6, background: on ? "#fff" : "#10B981" }} />}{hw && <i style={{ width: 6, height: 6, borderRadius: 6, background: on ? "#FDE68A" : "#F59E0B" }} />}</div></Box>;
        })}
        <Box x={16} y={336} style={{ display: "flex", gap: 18, fontSize: 12, color: C.mute, alignItems: "center" }}><span style={{ display: "flex", gap: 6, alignItems: "center" }}><i style={{ width: 7, height: 7, borderRadius: 7, background: "#10B981" }} />Report</span><span style={{ display: "flex", gap: 6, alignItems: "center" }}><i style={{ width: 7, height: 7, borderRadius: 7, background: "#F59E0B" }} />Homework given</span></Box>
      </Box>
      {sel && <>
        <Box x={16} y={492} w={358} style={{ ...rise(t, 1.4), borderBottom: "1px solid #111", paddingBottom: 5, fontWeight: 600, fontSize: 14, color: C.ink }}>Thursday, 24 December 2026</Box>
        <Box x={16} y={530} w={358} h={490} style={{ ...rise(t, 1.5, 40, 0.6), background: "#fff", border: "1px solid #111827", borderRadius: 13, overflow: "hidden" }}>
          <Box x={0} y={0} w={358} h={88} style={{ background: "linear-gradient(90deg,#D1FAE5,#ECFDF5 60%,#F0FDFA)", borderBottom: "1px solid #111827" }}>
            <Box x={14} y={18} w={52} h={52} style={{ borderRadius: 15, background: "linear-gradient(135deg,#34D399,#0D9488)", display: "grid", placeItems: "center" }}><BookOpen size={25} color="#fff" /></Box>
            <Box x={78} y={24} style={{ fontWeight: 700, fontSize: 15, color: C.ink }}>Thu, Dec 24 2026</Box><Box x={78} y={48} style={{ fontSize: 13, fontWeight: 600, color: "#047857" }}>New Lesson</Box>
            <Box x={226} y={30} style={{ background: "#10B981", color: "#fff", borderRadius: 20, padding: "5px 12px", fontSize: 13, fontWeight: 700 }}>Present</Box><Box x={312} y={28} w={32} h={32} style={{ borderRadius: 32, background: "#fff", border: "1px solid #A7F3D0", display: "grid", placeItems: "center" }}><ChevronUp size={18} color="#047857" /></Box>
          </Box>
          <Sec y={100} h={108} icon={<BookOpen size={16} color={C.emerald} />} title="What Was Done Today" c={C.ink} bg="#F3FDF8" bd="2px solid #111827" st={rise(t, 1.75)}><div style={{ marginTop: 11, background: "#fff", border: "1px solid #D1FAE5", borderRadius: 9, padding: "10px 12px", display: "flex", justifyContent: "space-between", fontSize: 14, fontWeight: 600, color: C.ink }}>New Lesson<span style={{ color: "#047857" }}>Excellent</span></div></Sec>
          <Sec y={220} h={142} icon={<ClipboardCheck size={16} color="#D97706" />} title="Homework Given" c="#B45309" bg="#FFFCF2" bd="1px solid #FDE68A" st={rise(t, 1.95)}><div style={{ marginTop: 11, display: "inline-flex", gap: 7, alignItems: "center", background: "#FEF3C7", color: "#92400E", borderRadius: 8, padding: "7px 11px", fontSize: 13, fontWeight: 600 }}><Check size={14} strokeWidth={3} />Memorize new lesson</div><div style={{ marginTop: 9, fontSize: 12, color: "#A97A3A" }}>Additional notes</div><div style={{ marginTop: 3, fontSize: 13, color: "#374151" }}>Listen to the recitation twice before Monday</div></Sec>
          <Sec y={374} h={96} icon={<MessageSquare size={16} color="#475569" />} title="Teacher's Note" c={C.ink} bg="#fff" bd={`1px solid ${C.line}`} st={rise(t, 2.2)}><div style={{ marginTop: 10, fontSize: 13.5, fontStyle: "italic", color: "#374151", lineHeight: "19px" }}>"Lovely focus today. Keep practising the Madd rules."</div></Sec>
        </Box>
      </>}
      <MoreSheet t={t} at={99} end={100} />
    </Page>
  );
};

export const QuranPage: React.FC<{ t: number }> = ({ t }) => {
  const scroll = mix(196 * p(t, 1.2, 2.1, inOut), 452, p(t, 3.75, 4.5, inOut)), k = p(t, 2.3, 2.8, inOut), glow = p(t, 2.9, 3.15) * (0.75 + 0.25 * Math.sin(t * 7));
  return (
    <Page tab={4} scroll={scroll}>
      <Green h={188}>
        <Box x={20} y={24} style={{ fontSize: 11, fontWeight: 600, letterSpacing: 1.8, opacity: 0.8 }}>QURAN</Box><Box x={20} y={42} style={{ fontFamily: head, fontWeight: 700, fontSize: 25, letterSpacing: "-.02em" }}>Quran Mistakes</Box>
        <Box x={20} y={80} w={316} style={{ fontSize: 13.5, lineHeight: "19px", opacity: 0.88 }}>Every word your teacher underlined during recitation, kept for practice at home.</Box>
        <Box x={18} y={130} w={322} h={41} style={{ background: "#fff", borderRadius: 12, color: C.ink, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 13px", fontSize: 14.5, fontWeight: 500 }}>1. Al-Fatihah<ChevronDown size={16} color="#666" /></Box>
      </Green>
      <Box x={16} y={218} w={358} h={532} style={{ ...card, overflow: "hidden" }}>
        <Box x={0} y={0} w={358} h={58} style={{ background: "#FEF8E8", borderBottom: `1px solid ${C.line}` }} /><Box x={14} y={11} style={{ fontFamily: head, fontWeight: 700, fontSize: 14, color: C.ink }}>1. Al-Fatihah</Box><Box x={14} y={32} style={{ fontSize: 11.5, color: C.mute }}>7 ayahs</Box>
        <Box x={168} y={14} w={62} h={29} style={{ background: C.green, color: "#fff", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, fontSize: 11.5, fontWeight: 600 }}><Menu size={13} />Page</Box><Box x={234} y={14} w={54} h={29} style={{ color: C.mute, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, fontSize: 11.5, fontWeight: 600 }}><List size={13} />List</Box>
        <Box x={302} y={10} style={{ fontFamily: quran, fontSize: 18, lineHeight: "38px", color: C.green }}>الفاتحة</Box>
        <Box x={9} y={68} w={340} h={452} style={{ background: "#FFFDF5", border: "2px solid #C9D3BB", borderRadius: 10 }} />
        <Box x={22} y={82} w={314} h={44} style={{ background: "#EDEFE1", border: "1px solid #B9C5A9", borderRadius: 6, textAlign: "center", fontFamily: quran, fontSize: 18, lineHeight: "46px", color: C.green }}>سُورَةُ الفاتحة</Box>
        {LINES.map((l, i) => <div key={l} dir="rtl" style={{ position: "absolute", left: 9, width: 340, top: 134 + i * 53, height: 53, display: "flex", justifyContent: "center", alignItems: "center", gap: 6.5, fontFamily: quran, fontSize: 20.5, color: "#0A0A0A" }}>
          {l.split(" ").map((w, j) => w[0] === "﴿" ? <span key={j} style={{ width: 16, height: 16, borderRadius: 16, border: "1px solid #A9B894", color: C.green, fontFamily: digits, fontWeight: 700, fontSize: 10.5, display: "grid", placeItems: "center", lineHeight: "16px", marginTop: 9 }}>{w.slice(1)}</span>
            : <span key={j} style={{ position: "relative", lineHeight: "53px", whiteSpace: "nowrap" }}>{i === 4 && j === 1 && <><span style={{ position: "absolute", inset: "8px -3px 5px -3px", borderRadius: 5, background: "#FDE7D0", opacity: glow }} /><span style={{ position: "absolute", right: 0, bottom: 7, height: 2.6, width: `${k * 100}%`, background: "#EF4444", borderRadius: 2 }} /></>}<span style={{ position: "relative" }}>{w}</span></span>)}
        </div>)}
      </Box>
      <Box x={16} y={770} style={{ fontFamily: head, fontWeight: 700, fontSize: 15, color: C.ink }}>{CHILD}</Box><Box x={332} y={768} w={42} h={23} style={{ background: C.tint, color: C.green, borderRadius: 20, display: "flex", alignItems: "center", justifyContent: "center", gap: 5, fontSize: 12.5, fontWeight: 700 }}><Underline size={12} />1</Box>
      <Box x={16} y={802} w={358} h={86} style={{ ...card, borderRadius: 12, padding: "11px 14px" }}><div style={{ fontSize: 12.5, fontWeight: 700, color: C.green }}>Al-Fatihah · Ayah 6</div><div dir="rtl" style={{ fontFamily: quran, fontSize: 21, lineHeight: "46px", color: C.ink, textAlign: "left" }}>ٱلْمُسْتَقِيمَ</div></Box>
    </Page>
  );
};

const DAYS = "PPPPHHPPPPPHHPPPCPHHPPPPP".split(""), WD = ["Tue", "Wed", "Thu", "Fri", "Sat", "Sun", "Mon"];
export const AttendancePage: React.FC<{ t: number }> = ({ t }) => {
  const k = p(t, 0.5, 1.4, inOut), sx = 25 * 44 + 78 - 214, scroll = 30 * p(t, 1.6, 2.4, inOut);
  const tiles: [string, number, string, string][] = [["Present", 18, "#D1FAE5", "#047857"], ["Absent", 0, "#FEE2E2", "#B91C1C"], ["Teacher Absent", 0, "#FEF3C7", "#B45309"], ["Compensated", 1, "#CCFBF1", "#0F766E"], ["Holiday", 6, "#E0F2FE", "#0369A1"]];
  return (
    <Page tab={4} scroll={scroll}>
      <H1 icon={<Calendar size={22} color={C.emerald} />} a="Attendance" b="Track your children's class attendance" />
      <Box x={16} y={92} style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 13.5, fontWeight: 500, color: C.mute }}>Filter by month:<span style={{ border: "1px solid #DDE1E6", borderRadius: 9, background: "#fff", padding: "8px 11px", display: "flex", gap: 8, alignItems: "center", color: C.ink, fontSize: 13.5 }}>December 2026<ChevronDown size={14} /></span><span style={{ fontSize: 11.5, color: "#9CA3AF" }}>25 records</span></Box>
      {tiles.map(([l, v, bg, c], i) => <Box key={l} x={16 + (i % 2) * 184} y={144 + Math.floor(i / 2) * 78} w={174} h={68} style={{ ...rise(t, 0.35 + i * 0.07), background: bg, color: c, borderRadius: 13, textAlign: "center", paddingTop: 11 }}><div style={{ fontWeight: 800, fontSize: 22, fontVariantNumeric: "tabular-nums" }}>{Math.round(v * k)}</div><div style={{ fontSize: 11.5, fontWeight: 600, marginTop: 2 }}>{l}</div></Box>)}
      <Box x={16} y={384} w={358} style={{ display: "flex", flexWrap: "wrap", gap: "8px 13px", fontSize: 12, fontWeight: 500, color: "#4B5563" }}>{([["Present", ST.P[0]], ["Absent", ST.A[0]], ["Teacher Absent", ST.M[0]], ["Compensated", ST.C[0]], ["Holiday", ST.H[0]]] as const).map(([l, c]) => <span key={l} style={{ display: "flex", gap: 6, alignItems: "center" }}><i style={{ width: 15, height: 15, borderRadius: 4, background: c }} />{l}</span>)}</Box>
      <Box x={16} y={442} w={358} h={120} style={{ ...card, borderRadius: 13, overflow: "hidden" }}>
        <Box x={0} y={0} w={358} h={52} style={{ background: "#F8FAFC", borderBottom: `1px solid ${C.line}` }} />
        <Box x={144 - sx * p(t, 2.45, 3.4, inOut)} y={0}>{DAYS.map((d, i) => <React.Fragment key={i}><Box x={i * 44} y={9} w={44} style={{ textAlign: "center", fontSize: 11, color: C.mute }}>{WD[i % 7]}<div style={{ fontWeight: 600, fontSize: 13.5, color: C.ink, marginTop: 1 }}>{i + 1}</div></Box><Box x={i * 44 + 3} y={65} w={38} h={40} style={{ borderRadius: 7, background: ST[d as "P"][0], color: "#fff", display: "grid", placeItems: "center", fontWeight: 700, fontSize: 13, scale: String(0.5 + 0.5 * p(t, 1.7 + i * 0.03, 2 + i * 0.03)) }}>{d}</Box></React.Fragment>)}
          <Box x={25 * 44} y={18} w={74} style={{ textAlign: "center", fontSize: 13, fontWeight: 600 }}>Stats</Box><Box x={25 * 44} y={66} w={74} style={{ textAlign: "center" }}><div style={{ fontWeight: 800, fontSize: 16, color: "#16A34A" }}>100%</div><div style={{ fontSize: 11, color: "#16A34A" }}>18P <span style={{ color: "#DC2626" }}>0A</span></div></Box></Box>
        <Box x={0} y={0} w={142} h={120} style={{ background: "#fff", borderRight: `1px solid ${C.line}` }}><Box x={0} y={0} w={141} h={52} style={{ background: "#F8FAFC", borderBottom: `1px solid ${C.line}`, padding: "18px 14px", fontSize: 13, fontWeight: 600, color: "#475569" }}>Student</Box><Box x={10} y={68} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13.5, fontWeight: 500, color: C.ink, whiteSpace: "nowrap" }}><Avatar n={CHILD} size={32} bg="#D1FAE5" fg="#047857" />{CHILD}</Box></Box>
      </Box>
    </Page>
  );
};

const PTS = PEOPLE.map((q) => (q.n === CHILD ? { ...q, pts: 253 } : q)).sort((a, b) => b.pts - a.pts);
export const Leaderboard: React.FC<{ t: number }> = ({ t }) => {
  const r = RANKS[5], scroll = mix(356 * p(t, 1.75, 2.45, inOut), 842, p(t, 2.95, 3.65, inOut)), n = Math.round(253 * p(t, 0.4, 1.4, inOut));
  return (
    <Page tab={4} scroll={scroll}>
      <H1 icon={<Trophy size={22} color="#F59E0B" />} a="Leaderboard" b="See how your child ranks among classmates and the whole academy" />
      <Box x={16} y={106} style={{ fontSize: 13, fontWeight: 600, letterSpacing: 0.7, color: "#64748B" }}>MY CHILD'S TIER</Box>
      <Box x={16} y={131} w={358} h={222} style={{ ...rise(t, 0.2), borderRadius: 24, padding: 3.5, background: `linear-gradient(135deg, ${r.frame})`, boxShadow: "0 16px 34px -16px rgba(109,40,217,.45)" }}><div style={{ height: 215, borderRadius: 21, background: `linear-gradient(135deg, ${r.card})`, textAlign: "center", padding: "14px 16px", boxSizing: "border-box" }}>
        <div style={{ background: r.chip[0], border: `1px solid ${r.chip[2]}`, color: r.chip[1], borderRadius: 13, padding: "2px 0 7px" }}><div dir="rtl" style={{ fontFamily: quran, fontSize: 18, lineHeight: "32px" }}>{r.ar}</div><div style={{ fontSize: 11.5, fontWeight: 600, letterSpacing: 0.5 }}>SMART STUDENT</div></div>
        <div style={{ fontWeight: 800, fontSize: 21, marginTop: 11, color: C.ink }}>{CHILD}</div><div style={{ fontWeight: 800, fontSize: 24, marginTop: 3, color: r.accent, fontVariantNumeric: "tabular-nums" }}>+{n}<span style={{ fontSize: 12, marginLeft: 4, color: "#64748B" }}>pts</span></div>
        <div style={{ height: 9, borderRadius: 9, background: "rgba(255,255,255,.8)", marginTop: 13, overflow: "hidden" }}><div style={{ height: 9, borderRadius: 9, width: `${8 * p(t, 0.8, 1.5)}%`, background: `linear-gradient(90deg, ${r.bar})` }} /></div><div style={{ fontSize: 11, fontWeight: 700, color: "#64748B", marginTop: 7 }}>47 pts to Elite Student</div></div></Box>
      <Box x={16} y={371} style={{ fontSize: 13, fontWeight: 600, letterSpacing: 0.7, color: "#64748B" }}>HOW THE TIERS WORK</Box><Box x={16} y={392} w={350} style={{ fontSize: 12, color: C.mute }}>Every 50 points moves your child up one tier.</Box>
      {RANKS.map((q, i) => { const dark = i === 6, me = i === 5; return <Box key={q.title} x={16 + (i % 2) * 188} y={418 + Math.floor(i / 2) * 98} w={170} h={82} style={{ ...rise(t, 1.55 + i * 0.07, 24), borderRadius: 13, border: `1px solid ${q.frame.split(",")[0]}`, boxShadow: me ? "0 0 0 2.5px #111827" : "none", background: `linear-gradient(135deg, ${q.card})`, textAlign: "center" }}><div dir="rtl" style={{ fontFamily: quran, fontSize: 14, lineHeight: "30px", color: dark ? "#FFFBEB" : C.ink, marginTop: 3 }}>{q.ar}</div><div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 0.4, textTransform: "uppercase", color: q.accent }}>{q.title}</div><div style={{ fontSize: 10.5, fontWeight: 600, color: dark ? "#E5D8A9" : "#64748B", marginTop: 3 }}>{i < 6 ? `${q.min}–${RANKS[i + 1].min - 1} pts` : "300+ pts"}{me && <b style={{ color: "#111" }}> · YOUR CHILD</b>}</div></Box>; })}
      <Box x={16} y={818} w={358} h={104} style={{ background: "linear-gradient(135deg,#FFFBEB,#FFF7ED)", borderRadius: 14 }}>{([["Class Rank", "#2", C.emerald, "of 7"], ["Academy Rank", "#5", "#D97706", "of 64"]] as const).map(([a, b, c, d], i) => <Box key={a} x={14 + i * 168} y={12} w={162} h={80} style={{ background: "#fff", borderRadius: 13, textAlign: "center", paddingTop: 9 }}><div style={{ fontSize: 11.5, color: "#9CA3AF" }}>{a}</div><div style={{ fontWeight: 800, fontSize: 24, color: c, lineHeight: "31px" }}>{b}</div><div style={{ fontSize: 10.5, color: "#9CA3AF" }}>{d}</div></Box>)}</Box>
      <Box x={16} y={940} w={358} h={560} style={{ background: "#F6FDF9", border: "2px solid #A7F3D0", borderRadius: 14, overflow: "hidden" }}>
        <Box x={0} y={0} w={358} h={72} style={{ background: "linear-gradient(90deg,#10B981,#16A34A)", color: "#fff" }}><Box x={16} y={15} w={42} h={42} style={{ borderRadius: 12, background: "rgba(255,255,255,.25)", display: "grid", placeItems: "center" }}><Users size={22} /></Box><Box x={70} y={15} style={{ fontFamily: head, fontWeight: 800, fontSize: 19 }}>Class Leaderboard</Box><Box x={70} y={42} style={{ fontSize: 12 }}>Your child's classmates</Box></Box>
        {[1, 0, 2].map((j, c) => { const s = PTS[j], h = [112, 80, 62][j] * p(t, 3.35 + (2 - j) * 0.12, 3.95 + (2 - j) * 0.12, out); return <React.Fragment key={s.n}><Box x={14 + c * 111} y={262 - h} w={104} h={h} style={{ borderRadius: "12px 12px 0 0", background: ["linear-gradient(#FCD34D,#F59E0B)", "linear-gradient(#E2E8F0,#94A3B8)", "linear-gradient(#FED7AA,#FB923C)"][j], textAlign: "center", color: "#fff", fontWeight: 800, fontSize: 21, paddingTop: 8, overflow: "hidden" }}>{j + 1}</Box><Box x={8 + c * 111} y={262 - h - 40} w={116} style={{ textAlign: "center", fontWeight: 700, fontSize: 12, color: C.ink, whiteSpace: "nowrap" }}>{s.n}<div style={{ fontSize: 11.5, fontWeight: 600, color: "#64748B", marginTop: 2 }}>+{s.pts} pts</div></Box></React.Fragment>; })}
        {PTS.slice(0, 5).map((s, i) => <Box key={s.n} x={14} y={276 + i * 50} w={326} h={43} style={{ ...rise(t, 3.6 + i * 0.07), background: s.n === CHILD ? "#D1FAE5" : "#fff", border: `1px solid ${s.n === CHILD ? "#34D399" : C.line}`, borderRadius: 11, display: "flex", alignItems: "center", padding: "0 13px", fontSize: 14, fontWeight: 600, color: C.ink }}><span style={{ width: 34, color: "#94A3B8", fontWeight: 700 }}>#{i + 1}</span>{s.n}{s.n === CHILD && <span style={{ fontSize: 10.5, marginLeft: 8, background: C.emerald, color: "#fff", borderRadius: 10, padding: "2px 7px" }}>Your child</span>}<span style={{ marginLeft: "auto", display: "flex", gap: 5, alignItems: "center", color: "#047857", fontWeight: 800 }}><GoldStar size={15} on />+{s.pts}</span></Box>)}
      </Box>
    </Page>
  );
};

const Inv: React.FC<{ y: number; paid: boolean; no: string; m: string; st: React.CSSProperties }> = ({ y, paid, no, m, st }) => (
  <Box x={16} y={y} w={358} h={360} style={{ ...st, background: "#fff", border: "1px solid #E5E7EB", borderRadius: 13, overflow: "hidden", boxShadow: "0 2px 6px rgba(15,23,42,.06)" }}>
    <Box x={18} y={19} style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 11, fontWeight: 800, letterSpacing: 2.3, color: "#9CA3AF" }}>INVOICE<span style={{ background: paid ? "#D1FAE5" : "#DBEAFE", color: paid ? "#047857" : "#1D4ED8", border: `1px solid ${paid ? "#A7F3D0" : "#BFDBFE"}`, borderRadius: 6, padding: "4px 10px", letterSpacing: 1.2 }}>{paid ? "PAID" : "SENT"}</span></Box>
    <Box x={18} y={52} style={{ fontWeight: 800, fontSize: 20, letterSpacing: 0.4, color: C.ink }}>{CHILD.toUpperCase()}</Box><Box x={18} y={79} style={{ fontSize: 14, fontWeight: 600, color: C.mute }}>{m} 2026</Box>
    <Box x={18} y={109} style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: 1.4, color: "#9CA3AF" }}>{paid ? "TOTAL PAID" : "AMOUNT DUE"}</Box><Box x={18} y={124} style={{ fontWeight: 800, fontSize: 31, color: C.ink }}>300.00 <span style={{ fontSize: 14, color: "#9CA3AF" }}>SAR</span></Box>
    <Box x={0} y={176} w={358} h={102} style={{ background: "#F9FAFB", borderTop: `1px solid ${C.line}`, borderBottom: `1px solid ${C.line}` }}>{[["INVOICE NO.", no], ["ISSUED", `${m.slice(0, 3)} 1, 2026`], ["PAYMENT DUE", `${m.slice(0, 3)} 7, 2026`], ["MONTH(S)", m]].map(([a, b], i) => <Box key={a} x={18 + (i % 2) * 168} y={13 + Math.floor(i / 2) * 43}><div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.2, color: "#9CA3AF" }}>{a}</div><div style={{ fontSize: 14, fontWeight: 700, color: C.ink, marginTop: 2 }}>{b}</div></Box>)}</Box>
    <Box x={18} y={294} w={322}><div style={{ fontSize: 14, fontWeight: 700, color: C.ink }}>Quran classes, Premium plan</div><div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, color: C.mute, marginTop: 5 }}><span>300.00 × 1</span><b style={{ color: C.ink }}>300.00 SAR</b></div></Box>
  </Box>
);
export const Invoices: React.FC<{ t: number }> = ({ t }) => (
  <Page tab={3} scroll={150 * p(t, 2.1, 3.3, inOut)}><H1 icon={<FileText size={22} color={C.emerald} />} a="Invoices" b="View and manage your payment invoices" /><Inv y={90} paid no="#1042" m="December" st={rise(t, 0.2, 36, 0.6)} /><Inv y={466} paid no="#1031" m="November" st={rise(t, 0.35, 36, 0.6)} /></Page>
);

const PLANS: [string, string, string, string[]][] = [["Standard", "Affordable & Reliable", "#475569", ["2+ years of experience", "Proper Tajweed", "Homework and progress on app"]], ["Premium", "Everything in Standard, PLUS", "#F59E0B", ["3+ years of experience", "Priority WhatsApp support", "Strong Tajweed and Qiraat"]], ["Exceptional", "Everything in Premium, PLUS", "#059669", ["5+ years of experience", "Extremely detailed Tajweed", "Free workshops and live sessions"]]];
const Tag: React.FC<{ c: string; bg: string; children: string }> = ({ c, bg, children }) => <span style={{ background: bg, color: c, borderRadius: 7, padding: "4px 9px", fontSize: 12, fontWeight: 600 }}>{children}</span>;
const TAGS = [[Globe, ["English", "Arabic"], "#7E22CE", "#FAF5FF"], [Users, ["Kids", "Teens"], "#1D4ED8", "#EFF6FF"], [BookOpen, ["Tajweed / Qaida", "Hifz (Memorization)"], "#047857", "#ECFDF5"]] as const;
const Prem = () => <span style={{ background: "#FFFBEB", border: "1px solid #FCD34D", color: "#B45309", borderRadius: 20, padding: "3px 10px", fontSize: 12, fontWeight: 600, display: "inline-flex", gap: 5, alignItems: "center" }}><GoldStar size={13} on />Premium</span>;
export const Courses: React.FC<{ t: number }> = ({ t }) => {
  if (t < 3.28) return (
    <Page tab={4} scroll={mix(0, 787, p(t, 0.95, 2.85, inOut))}>
      <Box x={0} y={0} w={390} h={256} style={{ background: "linear-gradient(120deg,#065F46,#0F766E)", color: "#fff", textAlign: "center" }}><Box x={166} y={22} w={58}><Logo w={58} /></Box><Box x={20} y={82} w={350} style={{ fontFamily: head, fontWeight: 700, fontSize: 25, lineHeight: "31px", letterSpacing: "-.02em" }}>Find Your Perfect<br />Quran Teacher</Box><Box x={30} y={152} w={330} style={{ fontSize: 13.5, lineHeight: "19px", color: "#D1FAE5" }}>Browse our verified, certified teachers and book your first class today.</Box><Box x={24} y={200} w={342} h={42} style={{ background: "#fff", borderRadius: 12, display: "flex", gap: 10, alignItems: "center", paddingLeft: 14, color: "#737B87", fontSize: 14.5 }}><Search size={17} />Search by teacher name...</Box></Box>
      <Box x={16} y={280} w={358} style={{ textAlign: "center", fontFamily: head, fontWeight: 700, fontSize: 20, color: C.ink }}>Choose Your Plan</Box>
      {PLANS.map(([n, d, c, l], i) => <Box key={n} x={20} y={322 + i * 212} w={350} h={196} style={{ background: "#fff", border: `1.5px solid ${c}`, borderRadius: 16, overflow: "hidden" }}><Box x={0} y={0} w={350} h={86} style={{ background: c, color: "#fff", textAlign: "center", paddingTop: 19 }}><div style={{ fontFamily: head, fontWeight: 700, fontSize: 19 }}>{n}</div><div style={{ fontSize: 13, marginTop: 5, opacity: 0.92 }}>{d}</div>{i === 1 && <Box x={252} y={9} style={{ background: "#fff", color: "#B45309", borderRadius: 20, padding: "3px 9px", fontSize: 10.5, fontWeight: 700 }}>Most Popular</Box>}</Box>{l.map((q, j) => <Box key={q} x={18} y={100 + j * 29} style={{ display: "flex", gap: 9, alignItems: "center", fontSize: 13.5, color: "#374151" }}><span style={{ width: 18, height: 18, borderRadius: 18, background: "#D1FAE5", display: "grid", placeItems: "center" }}><Check size={11} color="#047857" strokeWidth={3.5} /></span>{q}</Box>)}</Box>)}
      <Box x={16} y={976} style={{ fontSize: 13.5, color: C.mute }}>Teachers available</Box>
      <Box x={16} y={1004} w={358} h={330} style={{ background: "#fff", border: "1.5px solid #FCD34D", borderTop: "6px solid #F59E0B", borderRadius: 14 }}>
        <Box x={16} y={18} w={50} h={50} style={{ borderRadius: 50, background: "#F59E0B", boxShadow: "0 0 0 2px #fff,0 0 0 4px #FCD34D", color: "#fff", display: "grid", placeItems: "center", fontWeight: 700, fontSize: 20 }}>Y</Box><Box x={80} y={17} style={{ fontFamily: head, fontWeight: 700, fontSize: 16.5, color: C.ink }}>Yusuf Rahman</Box><Box x={80} y={43}><Prem /></Box>
        {TAGS.map(([I, l, c, bg], i) => <Box key={i} x={18} y={88 + i * 33} style={{ display: "flex", gap: 7, alignItems: "center", whiteSpace: "nowrap" }}><I size={15} color="#94A3B8" />{l.map((q) => <Tag key={q} c={c} bg={bg}>{q}</Tag>)}</Box>)}
        <Box x={16} y={194} w={323} h={38} style={{ background: "#ECFDF5", border: "1px solid #A7F3D0", borderRadius: 8, display: "flex", gap: 8, alignItems: "center", paddingLeft: 12, fontWeight: 700, fontSize: 14.5, color: "#047857" }}><DollarSign size={15} />300 SAR / month</Box><Box x={16} y={244} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12.5, color: C.mute }}><Calendar size={14} />3 slots available</Box>
        <Box x={16} y={278} w={323} h={40} style={{ background: "#F59E0B", color: "#fff", borderRadius: 8, display: "grid", placeItems: "center", fontWeight: 600, fontSize: 14.5, scale: String(1 - press(t, 3.15) * 0.04) }}>View Profile & Book</Box>
      </Box>
    </Page>
  );
  const s = 248 * p(t, 4.1, 4.85, inOut), k = p(t, 3.28, 3.6);
  const sec = (y: number, I: typeof Globe, l: string, c: string, kids: React.ReactNode, h = 86) => <Box key={l} x={16} y={y} w={358} h={h} style={{ ...card, border: "none", borderRadius: 13, padding: "14px 16px" }}><div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14.5, fontWeight: 500, color: C.ink }}><I size={16} color={c} />{l}</div><div style={{ display: "flex", gap: 7, flexWrap: "wrap", marginTop: 11 }}>{kids}</div></Box>;
  return (
    <Box x={0} y={0} w={390} h={844} style={{ background: "#F8FAFC", overflow: "hidden", opacity: Math.min(1, k * 2), translate: `0px ${(1 - k) * 30}px` }}>
      <Box x={0} y={-s} w={390} h={1400}>
        <Box x={0} y={0} w={390} h={318} style={{ background: "linear-gradient(100deg,#B45309,#CA8A04)", color: "#fff" }}><Box x={16} y={62} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}><ArrowLeft size={16} />Back to Marketplace</Box><Box x={16} y={98} w={78} h={78} style={{ borderRadius: 78, background: "#F59E0B", border: "3px solid rgba(255,255,255,.55)", display: "grid", placeItems: "center", fontWeight: 700, fontSize: 31 }}>Y</Box><Box x={16} y={190} style={{ fontFamily: head, fontWeight: 700, fontSize: 25, display: "flex", gap: 11, alignItems: "center" }}>Yusuf Rahman<Prem /></Box><Box x={16} y={231} w={350} style={{ fontSize: 14, lineHeight: "20px", opacity: 0.92 }}>Patient teacher with a focus on correct Tajweed and confident recitation.</Box><Box x={16} y={283} style={{ fontSize: 13, opacity: 0.8 }}>Member since 2025</Box></Box>
        {sec(334, Globe, "Languages", "#9333EA", TAGS[0][1].map((q) => <Tag key={q} c="#7E22CE" bg="#FAF5FF">{q}</Tag>))}{sec(432, Users, "Teaches", "#2563EB", TAGS[1][1].map((q) => <Tag key={q} c="#1D4ED8" bg="#EFF6FF">{q}</Tag>))}{sec(530, BookOpen, "Subjects", "#059669", TAGS[2][1].map((q) => <Tag key={q} c="#047857" bg="#ECFDF5">{q}</Tag>))}
        {sec(628, Calendar, "Available Time Slots", "#059669", ["4:30 to 5:00 pm", "5:00 to 5:30 pm", "6:30 to 7:00 pm"].map((q) => <span key={q} style={{ border: "1px solid #A7F3D0", background: "#ECFDF5", color: "#047857", borderRadius: 8, padding: "7px 11px", fontSize: 13, fontWeight: 500, display: "flex", gap: 6, alignItems: "center" }}><Clock size={14} />{q}</span>), 132)}
        <Box x={16} y={776} w={358} h={184} style={{ background: "#fff", border: "1.5px solid #FCD34D", borderRadius: 14, textAlign: "center" }}><Box x={20} y={26} w={318} style={{ fontFamily: head, fontWeight: 700, fontSize: 18, color: C.ink }}>Ready to start learning?</Box><Box x={26} y={60} w={306} style={{ fontSize: 13.5, lineHeight: "20px", color: C.mute }}>Submit a booking request and our admin team will confirm your schedule.</Box><Box x={104} y={119} w={150} h={42} style={{ background: "#F59E0B", color: "#fff", borderRadius: 8, display: "grid", placeItems: "center", fontWeight: 600, fontSize: 14.5, scale: String(1 - press(t, 5.25) * 0.06) }}>Book a Class</Box></Box>
      </Box><Box x={0} y={0} w={390} h={46} style={{ background: "#B45309" }} />
    </Box>
  );
};
