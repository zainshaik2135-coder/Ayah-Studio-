import React from "react";
import { BookOpen, Calendar, Check, CheckSquare, ChevronDown, ChevronLeft, ChevronRight, ClipboardCheck, Clock, EllipsisVertical, ImagePlus, Info, MessageSquare, Mic, Phone, Play, Plus, RefreshCw, Save, Bell, Search, Send, Users, X, Palmtree } from "lucide-react";
import { C, PEOPLE, RANKS, TEACHER, body, head, quran, rankOf } from "../theme";
import { REPLY, REPLY_T, S, inOut, mix, p, typed } from "../timeline";
import { Avatar, Box, Title, card, rise } from "./Shell";

export const Hero: React.FC<{ h: number; children: React.ReactNode }> = ({ h, children }) => (
  <Box x={320} y={32} w={984} h={h} style={{ background: C.green, borderRadius: 24, overflow: "hidden", color: "#fff" }}>
    <Box x={838} y={-82} w={194} h={194} style={{ borderRadius: 200, background: "rgba(255,255,255,.07)" }} />
    <Box x={-60} y={h - 66} w={180} h={180} style={{ borderRadius: 200, background: "rgba(255,255,255,.07)" }} />
    {children}
  </Box>
);
const btn = (k: number) => String(1 - k * 0.06);
const press = (t: number, at: number) => p(t, at - 0.05, at) - p(t, at + 0.02, at + 0.22);

export const Dashboard: React.FC<{ t: number }> = ({ t }) => {
  const a = S.dashboard + 0.65;
  const q: [string, string, typeof Users, boolean][] = [["Messages", "Chat with parents", MessageSquare, false], ["Daily Diary", "Log each student's progress", Users, true], ["Mark Attendance", "Take today's attendance", Calendar, false]];
  return (<>
    <Hero h={247}>
      <Box x={32} y={33} style={{ fontSize: 11, fontWeight: 600, letterSpacing: 1.8, opacity: 0.8 }}>ASSALAMU ALAIKUM</Box>
      <Box x={32} y={53} style={{ fontFamily: head, fontWeight: 700, fontSize: 30, letterSpacing: "-.02em" }}>{TEACHER.name}</Box>
      <Box x={32} y={96} style={{ fontSize: 14, opacity: 0.85 }}>ALNOOR QURAN ACADEMY ATTENDANCE</Box>
      <Box x={774} y={32} w={177} h={52} style={{ background: "rgba(255,255,255,.12)", borderRadius: 12, display: "flex", alignItems: "center", gap: 13, paddingLeft: 16 }}>
        <Clock size={19} /><div><div style={{ fontFamily: head, fontSize: 14, fontWeight: 600 }}>Friday</div><div style={{ fontSize: 12, opacity: 0.8 }}>December 25, 2026</div></div>
      </Box>
      {[["TOTAL STUDENTS", String(Math.round(7 * p(t, 9.9, 10.9, inOut)))], ["TODAY'S DATE", "Fri, Dec 25"]].map(([l, v], i) => (
        <Box key={l} x={32 + i * 468} y={139} w={452} h={76} style={{ background: "rgba(255,255,255,.1)", border: "1px solid rgba(255,255,255,.12)", borderRadius: 16, padding: "13px 16px" }}>
          <div style={{ fontSize: 11, fontWeight: 500, letterSpacing: 0.3, opacity: 0.8 }}>{l}</div>
          <div style={{ fontFamily: head, fontWeight: 700, fontSize: i ? 18 : 23, marginTop: i ? 7 : 4 }}>{v}</div>
        </Box>
      ))}
    </Hero>
    <Box x={320} y={313} style={{ ...rise(t, a), fontFamily: head, fontWeight: 700, fontSize: 18, color: C.ink }}>Quick Actions</Box>
    {q.map(([n, d, I, o], i) => (
      <Box key={n} x={320 + i * 333} y={355} w={318} h={90} style={{ ...card, ...rise(t, a + 0.08 + i * 0.07), display: "flex", alignItems: "center", gap: 16, paddingLeft: 20 }}>
        <div style={{ width: 48, height: 48, borderRadius: 12, background: o ? "#FFF1E3" : C.tint, display: "grid", placeItems: "center" }}><I size={23} color={o ? "#F0831E" : C.green} strokeWidth={1.9} /></div>
        <div style={{ flex: 1 }}><div style={{ fontFamily: head, fontWeight: 600, fontSize: 16, color: C.ink }}>{n}</div><div style={{ fontSize: 13.5, color: C.mute, marginTop: 4, whiteSpace: "nowrap" }}>{d}</div></div>
        <ChevronRight size={17} color="#CBD5E1" style={{ marginRight: 20 }} />
      </Box>
    ))}
    <Box x={320} y={484} style={{ ...rise(t, a + 0.25), fontFamily: head, fontWeight: 700, fontSize: 18, color: C.ink }}>Recent Students</Box>
    <Box x={1179} y={477} w={125} h={32} style={{ ...rise(t, a + 0.25), border: "1px solid #C9D2BF", background: "#fff", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, fontSize: 12.5, fontWeight: 500, color: C.green }}><Plus size={14} />Add Student</Box>
    {PEOPLE.slice(0, 3).map((s, i) => (
      <Box key={s.n} x={320} y={525 + i * 84} w={984} h={72} style={{ ...card, border: "none", ...rise(t, a + 0.32 + i * 0.07), display: "flex", alignItems: "center", gap: 12, paddingLeft: 16, fontSize: 16, fontWeight: 500, color: C.ink }}><Avatar n={s.n} />{s.n}</Box>
    ))}
  </>);
};

const Bubble: React.FC<{ t: number; at: number; me?: boolean; y: number; w: number; h: number; time: string; children: React.ReactNode }> = ({ t, at, me, y, w, h, time, children }) => {
  const k = p(t, at, at + 0.4);
  return (
    <Box x={me ? 1284 - w : 686} y={y} w={w} h={h} style={{ background: me ? C.green : "#fff", color: me ? "#fff" : C.ink, border: me ? "none" : `1px solid ${C.line}`, borderRadius: 16, borderBottomRightRadius: me ? 5 : 16, borderBottomLeftRadius: me ? 16 : 5, padding: "11px 14px", fontSize: 14.5, lineHeight: "20px", opacity: p(t, at, at + 0.12), scale: String(0.7 + 0.3 * k), transformOrigin: me ? "100% 100%" : "0% 100%" }}>
      {children}<div style={{ position: "absolute", right: 13, bottom: 8, fontSize: 10.5, opacity: 0.65 }}>{time}</div>
    </Box>
  );
};

export const Messages: React.FC<{ t: number }> = ({ t }) => {
  const open = t > 14.75, n = typed(t, REPLY_T, REPLY.length), sent = t > 17.02;
  const up = 0;
  return (<>
    <Title a="Messages" b="Chat with the parents of your students." />
    <Box x={320} y={100} w={330} h={628} style={{ ...card, overflow: "hidden" }}>
      <Box x={12} y={12} w={304} h={37} style={{ border: `1px solid #DDE1E6`, borderRadius: 7, display: "flex", alignItems: "center", gap: 10, paddingLeft: 12, color: "#737B87", fontSize: 14.5 }}><Search size={16} />Search student...</Box>
      <Box x={0} y={61} w={330} h={1} style={{ background: C.line }} />
      {PEOPLE.map((s, i) => {
        const r = RANKS[rankOf(s.pts)], on = i === 1 && open, dark = rankOf(s.pts) === 6;
        return (
          <Box key={s.n} x={9} y={71 + i * 66 + 0} w={311} h={61} style={{ ...rise(t, S.messages + 0.1 + i * 0.05), background: `linear-gradient(135deg, ${r.card})`, border: `1px solid ${r.frame.split(",")[0]}`, borderRadius: 13, display: "flex", alignItems: "center", gap: 12, paddingLeft: 12, boxShadow: on ? "0 0 0 2px #fff, 0 0 0 4px #5B6472" : "none" }}>
            <div style={{ width: 36, height: 36, borderRadius: 36, background: `linear-gradient(135deg, ${r.bar})`, display: "grid", placeItems: "center", color: "#fff", fontWeight: 700, fontSize: 15 }}>{s.n[0]}</div>
            <div><div style={{ fontWeight: 600, fontSize: 14, color: r.accent }}>{s.n}</div><div style={{ fontSize: 12, color: dark ? "#E8D9A8" : C.mute, marginTop: 2 }}>{i === 1 ? (sent ? REPLY : "Voice note") : ["See you at 4:30", "", "JazakAllah khair", "Homework is done", "Class moved to 7:15", "Thank you", "Running five minutes late"][i]}</div></div>
          </Box>
        );
      })}
    </Box>
    {!open && <Box x={666} y={100} w={638} h={628} style={{ border: "1px dashed #DDE1E6", borderRadius: 16, display: "grid", placeItems: "center" }}><div style={{ textAlign: "center", color: "#9AA2AE", fontSize: 14.5 }}><MessageSquare size={42} /><div style={{ marginTop: 14 }}>Pick a student to open the conversation.</div></div></Box>}
    {open && <>
      <Box x={666} y={100} w={638} h={628} style={{ ...card, ...rise(t, 14.75, 0.35, 10), background: "#F8F9FB", overflow: "hidden" }}>
        <Box x={0} y={0} w={638} h={66} style={{ background: "#fff", borderBottom: `1px solid ${C.line}` }}>
          <Box x={17} y={14} style={{ fontFamily: head, fontWeight: 700, fontSize: 15.5, color: C.ink }}>Maryam Ali</Box>
          <Box x={17} y={37} style={{ fontSize: 12, color: C.mute }}>Parent: Ali Hassan</Box>
          <Box x={553} y={24} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13, fontWeight: 500, color: "#4B5563" }}><CheckSquare size={16} />Select</Box>
        </Box>
        <Box x={0} y={563} w={638} h={65} style={{ background: "#fff", borderTop: `1px solid ${C.line}` }}>
          {[ImagePlus, Mic].map((I, i) => <Box key={i} x={13 + i * 44} y={14} w={36} h={36} style={{ border: "1px solid #DDE1E6", borderRadius: 8, display: "grid", placeItems: "center" }}><I size={17} color="#111" /></Box>)}
          <Box x={101} y={12} w={479} h={40} style={{ border: `1px solid ${t > 15.6 && !sent ? "#8A929E" : "#DDE1E6"}`, borderRadius: 12, display: "flex", alignItems: "center", paddingLeft: 13, fontSize: 14.5, color: n && !sent ? C.ink : "#9AA2AE" }}>{n && !sent ? REPLY.slice(0, n) : "Write a message…"}</Box>
          <Box x={588} y={14} w={36} h={36} style={{ background: C.green, opacity: n && !sent ? 1 : 0.5, borderRadius: 8, display: "grid", placeItems: "center", scale: btn(press(t, 17)) }}><Send size={16} color="#fff" /></Box>
        </Box>
      </Box>
      <Box x={0} y={0} style={{ translate: `0px ${up}px` }}>
        <Bubble t={t} at={14.85} y={184} w={330} h={58} time="17:02">Assalamu alaikum. How was today's class?</Bubble>
        <Bubble t={t} at={15.05} me y={254} w={236} h={190} time="17:40">
          <div style={{ position: "absolute", inset: 6, bottom: 28, borderRadius: 11, background: "#FFFBEF", border: "1px solid #E9DFC4", overflow: "hidden" }}>
            {["ا ب ت ث", "ج ح خ د", "ذ ر ز س"].map((l, i) => <div key={l} dir="rtl" style={{ position: "absolute", top: 1 + i * 47, left: 0, right: 0, height: 46, textAlign: "center", fontFamily: quran, fontSize: 25, lineHeight: "50px", wordSpacing: 13, color: "#26301B", borderBottom: "1px solid #EFE6CC" }}>{l}</div>)}
          </div>
        </Bubble>
        <Bubble t={t} at={15.3} me y={456} w={300} h={64} time="0:14">
          <div style={{ display: "flex", alignItems: "center", gap: 11, marginTop: 2 }}>
            <div style={{ width: 34, height: 34, borderRadius: 34, background: "#fff", display: "grid", placeItems: "center" }}><Play size={15} fill={C.green} color={C.green} /></div>
            <div style={{ display: "flex", alignItems: "center", gap: 2.6, height: 30 }}>{Array.from({ length: 38 }).map((_, i) => <div key={i} style={{ width: 2.6, borderRadius: 2, height: 5 + Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.43)) * 22, background: "#fff", opacity: i / 38 < p(t, 15.7, 18.6, (x) => x) ? 1 : 0.45 }} />)}</div>
          </div>
        </Bubble>
        {sent && <Bubble t={t} at={17.02} me y={532} w={292} h={58} time="17:41">{REPLY}</Bubble>}
      </Box>
    </>}
  </>);
};

const Chip: React.FC<{ x: number; y: number; w: number; label: string; on?: boolean; icon?: React.ReactNode; amber?: boolean; k?: number }> = ({ x, y, w, label, on, icon, amber, k = 0 }) => (
  <Box x={x} y={y} w={w} h={30} style={{ border: `1px solid ${on ? (amber ? "#F59E0B" : "#34D399") : "#DDE1E6"}`, background: on ? (amber ? "#FEF3C7" : "#D1FAE5") : "#fff", color: on ? (amber ? "#92400E" : "#047857") : "#475569", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", gap: 7, fontSize: 13, fontWeight: 500, whiteSpace: "nowrap", scale: btn(k) }}>{icon}{label}</Box>
);
export const ST = { P: ["#22C55E", Check, "Present"], A: ["#EF4444", X, "Absent"], M: ["#4B5563", Clock, "Missed by Teacher"], C: ["#F59E0B", RefreshCw, "Compensated"], H: ["#0EA5E9", Palmtree, "Holiday"] } as const;
const Sq: React.FC<{ k: keyof typeof ST; s?: number }> = ({ k, s = 16 }) => { const I = ST[k][1]; return <span style={{ width: s, height: s, borderRadius: 4, background: ST[k][0], display: "inline-grid", placeItems: "center" }}><I size={s * 0.7} color="#fff" strokeWidth={2.6} /></span>; };

export const Students: React.FC<{ t: number }> = ({ t }) => {
  const m = p(t, 20.0, 20.4), done = p(t, 24.2, 24.5);
  return (<>
    <Title a="My Students" b="Manage your students" />
    <Box x={1157} y={42} w={147} h={36} style={{ background: C.green, color: "#fff", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", gap: 14, fontSize: 14, fontWeight: 600 }}><Plus size={16} />Add Student</Box>
    <Box x={320} y={112} w={984} h={37} style={{ border: "1px solid #DDE1E6", borderRadius: 7, display: "flex", alignItems: "center", gap: 12, paddingLeft: 12, color: "#737B87", fontSize: 14.5 }}><Search size={16} />Search students...</Box>
    {PEOPLE.map((s, i) => (
      <Box key={s.n} x={320} y={172 + i * 92} w={984} h={80} style={{ ...card, border: "none", ...rise(t, S.students + 0.08 + i * 0.06), display: "flex", alignItems: "center", gap: 16, paddingLeft: 16 }}>
        <Avatar n={s.n} size={48} />
        <div style={{ flex: 1 }}><div style={{ fontFamily: head, fontWeight: 600, fontSize: 16, color: C.ink }}>{s.n}</div>
          <div style={{ display: "flex", gap: 16, fontSize: 14, color: C.mute, marginTop: 6 }}><span style={{ display: "flex", gap: 5, alignItems: "center" }}><Clock size={13} />{s.time}</span><span style={{ display: "flex", gap: 5, alignItems: "center" }}><Phone size={13} />{s.tel}</span></div></div>
        <div style={{ width: 116, height: 32, border: "1px solid #C9D2BF", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", gap: 11, fontSize: 12.5, fontWeight: 500, color: C.green, scale: btn(i === 1 ? press(t, 20) : 0) }}><BookOpen size={16} />Daily Diary</div>
        <EllipsisVertical size={18} color="#111" style={{ margin: "0 25px 0 9px" }} />
      </Box>
    ))}
    {m > 0 && <>
      <Box x={0} y={0} w={1336} h={752} style={{ background: "rgba(0,0,0,.76)", opacity: m, left: -0 }} />
      <Box x={284} y={52} w={768} h={646} style={{ background: "#fff", borderRadius: 12, overflow: "hidden", opacity: Math.min(1, m * 1.6), scale: String(0.93 + 0.07 * m), translate: `0px ${(1 - m) * 34}px` }}>
        <Box x={13} y={14} w={28} h={28} style={{ background: "#D1FAE5", borderRadius: 7, display: "grid", placeItems: "center" }}><BookOpen size={16} color={C.emerald} /></Box>
        <Box x={49} y={10} style={{ fontFamily: head, fontWeight: 600, fontSize: 14.5, color: C.ink }}>Daily Diary</Box>
        <Box x={49} y={32} style={{ fontSize: 12, color: C.mute }}>Maryam Ali · Friday, 25 Dec 2026</Box>
        <Box x={735} y={17}><X size={17} color="#444" /></Box>
        <Box x={0} y={57} w={768} h={1} style={{ background: C.line }} />
        <Box x={13} y={70} w={742} h={176} style={{ border: `1px solid ${C.line}`, borderRadius: 10 }} />
        <Box x={25} y={81} style={{ display: "flex", gap: 7, alignItems: "center", fontSize: 12, color: "#64748B", letterSpacing: 0.4 }}><Calendar size={14} color={C.emerald} />SESSION</Box>
        <Box x={25} y={108} style={{ fontSize: 11.5, color: C.mute }}>Date</Box><Box x={382} y={108} style={{ fontSize: 11.5, color: C.mute }}>Attendance</Box>
        <Box x={25} y={126} w={345} h={37} style={{ border: "1px solid #DDE1E6", borderRadius: 7, padding: "9px 13px", fontSize: 14.5, color: "#222" }}>12/25/2026</Box>
        <Chip x={382} y={126} w={98} label="Present" on icon={<Sq k="P" />} /><Chip x={488} y={126} w={92} label="Absent" icon={<Sq k="A" />} />
        <Chip x={382} y={162} w={164} label="Missed by Teacher" icon={<Sq k="M" />} /><Chip x={554} y={162} w={134} label="Compensated" icon={<Sq k="C" />} /><Chip x={382} y={198} w={96} label="Holiday" icon={<Sq k="H" />} />
        <Box x={13} y={258} w={742} h={106} style={{ border: "1px solid #A7F3D0", background: "#F0FDF9", borderRadius: 10 }} />
        <Box x={25} y={274} style={{ display: "flex", gap: 7, alignItems: "center", fontFamily: head, fontSize: 13.5, fontWeight: 600, color: C.ink }}><BookOpen size={14} color={C.emerald} />What Was Done Today</Box>
        <Chip x={25} y={311} w={102} label="New Lesson" on={t > 21.25} k={press(t, 21.25)} /><Chip x={135} y={311} w={104} label="Old Revision" /><Chip x={247} y={311} w={182} label="Qaida / Reading Practice" /><Chip x={437} y={311} w={134} label="Quran Recitation" /><Chip x={579} y={311} w={76} label="Custom" />
        <Box x={13} y={376} w={742} h={176} style={{ border: "1px solid #FCD34D", background: "#FFFCF2", borderRadius: 10 }} />
        <Box x={25} y={384} style={{ display: "flex", gap: 7, alignItems: "center", fontFamily: head, fontSize: 13.5, fontWeight: 600, color: "#B45309" }}><ClipboardCheck size={14} />Homework Given</Box>
        <Chip x={25} y={414} w={190} label="Repeat yesterday's lesson" /><Chip x={223} y={414} w={162} label="Memorize new lesson" amber on={t > 22.5} k={press(t, 22.5)} /><Chip x={393} y={414} w={80} label="Revision" /><Chip x={481} y={414} w={132} label="Reading Practice" />
        <Box x={25} y={458} style={{ fontSize: 11.5, color: C.mute }}>Additional notes</Box>
        <Box x={25} y={478} w={718} h={37} style={{ border: "1px solid #E8DFC5", borderRadius: 7, padding: "9px 13px", fontSize: 14, color: t > 22.8 ? "#222" : "#8B8F97", background: "#FFFEFA" }}>{t > 22.8 ? "Listen to the recitation twice before Monday".slice(0, Math.floor(p(t, 22.8, 23.7, (x) => x) * 44)) : ""}</Box>
        <Box x={0} y={570} w={768} h={76} style={{ background: "#fff", borderTop: `1px solid ${C.line}` }} />
        <Box x={432} y={579} w={124} h={36} style={{ border: "1px solid #DDE1E6", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", gap: 12, fontSize: 13.5, fontWeight: 500, color: "#333" }}><Save size={16} />Save Report</Box>
        <Box x={566} y={579} w={186} h={36} style={{ background: C.emerald, borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", gap: 12, fontSize: 13.5, fontWeight: 600, color: "#fff", whiteSpace: "nowrap", scale: btn(press(t, 24.2)) }}>
          <span style={{ display: "inline-block", rotate: `${Math.sin((t - 24.2) * 34) * 22 * done * (1 - p(t, 24.3, 25.1))}deg` }}><Bell size={16} /></span>Save &amp; Notify Parent
        </Box>
      </Box>
    </>}
  </>);
};

const DAYS = ["Tue", "Wed", "Thu", "Fri", "Sat", "Sun", "Mon"];
const ROWS = ["PPPPHHPPPAPHHPPCPPHHPPPP", "PPAPHHPPPPPHHPPPPPHHPPMP", "PAPPHHPPCPPHHPAPPPHHPPPP", "PPPPHHPAPPPHHPPPPPHHPCPP", "PPPMHHPPPPPHHPPPAPHHPPPP", "APPPHHPPPPPHHCPPPPHHPPPA", "PPPPHHPPAPPHHPPPPPHHPPPP"];
const W = 56.7;
export const Attendance: React.FC<{ t: number }> = ({ t }) => {
  const scroll = mix(mix(0, 738, p(t, 26.1, 27.0, inOut)), 1162, p(t, 28.35, 29.7, inOut));
  const dd = p(t, 27.05, 27.25) * (1 - p(t, 27.62, 27.72)), set = t > 27.6;
  return (<>
    <Title a="Attendance Register" b="Mark and track student attendance" />
    <Box x={320} y={112} w={255} h={50} style={{ ...card, borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 14px", fontWeight: 600, fontSize: 16.5, color: C.ink }}><ChevronLeft size={17} />December 2026<ChevronRight size={17} /></Box>
    <Box x={320} y={186} w={984} h={62} style={{ ...card, borderRadius: 12, display: "flex", alignItems: "center", gap: 16, padding: "0 16px", fontSize: 14.5, color: "#4B5563" }}>
      {(Object.keys(ST) as (keyof typeof ST)[]).map((k) => <span key={k} style={{ display: "flex", alignItems: "center", gap: 8 }}><span style={{ width: 28, height: 28, borderRadius: 8, background: ST[k][0], color: "#fff", display: "grid", placeItems: "center", fontWeight: 700, fontSize: 12 }}>{k}</span>{ST[k][2]}</span>)}
      <span style={{ marginLeft: "auto", display: "flex", gap: 8, fontSize: 12.5, color: C.mute }}><Info size={15} />Select from dropdown to mark</span>
    </Box>
    <Box x={320} y={272} w={984} h={462} style={{ ...card, borderRadius: 12, overflow: "hidden" }}>
      <Box x={0} y={0} w={984} h={61} style={{ background: "#F8FAFC", borderBottom: `1px solid ${C.line}` }} />
      <Box x={300} y={0} w={684} h={462} style={{ overflow: "hidden" }}>
        <Box x={-scroll} y={0}>
          {Array.from({ length: 31 }).map((_, d) => <Box key={d} x={d * W} y={13} w={W} style={{ textAlign: "center", fontSize: 12.5, color: C.mute }}>{DAYS[d % 7]}<div style={{ color: d === 24 ? C.green : C.ink, fontWeight: 600, fontSize: 14, marginTop: 3 }}>{d + 1}</div></Box>)}
          <Box x={31 * W} y={22} w={88} style={{ textAlign: "center", fontSize: 14, fontWeight: 600, color: C.ink }}>Stats</Box>
          {ROWS.map((r, i) => <React.Fragment key={i}>
            {Array.from({ length: 31 }).map((_, d) => {
              const k = (d === 24 && i === 0 && set ? "P" : r[d]) as keyof typeof ST | undefined;
              const at = S.attendance + 0.15 + (d % 13) * 0.035 + i * 0.05;
              const e = d === 24 && i === 0 && set ? p(t, 27.6, 27.95) : p(t, at, at + 0.35);
              return <Box key={d} x={d * W + 4} y={71 + i * 56} w={W - 8} h={36} style={{ borderRadius: 7, background: k ? ST[k][0] : "#F3F4F6", color: k ? "#fff" : "#9CA3AF", display: "flex", alignItems: "center", justifyContent: "center", gap: 4, fontSize: 12, fontWeight: 700, scale: String(0.55 + 0.45 * e), opacity: Math.min(1, e * 2) }}>{k ?? "-"}<ChevronDown size={13} opacity={0.6} /></Box>;
            })}
            <Box x={31 * W + 4} y={69 + i * 56} w={84} style={{ textAlign: "center" }}><div style={{ fontWeight: 700, fontSize: 15, color: i === 5 ? "#CA8A04" : "#16A34A" }}>{[94, 94, 88, 94, 94, 78, 94][i]}%</div><div style={{ fontSize: 11, color: C.mute }}>{[16, 16, 15, 16, 16, 14, 17][i]}P <span style={{ color: "#EF4444" }}>{[1, 1, 2, 1, 1, 2, 1][i]}A</span></div></Box>
          </React.Fragment>)}
        </Box>
      </Box>
      <Box x={0} y={0} w={300} h={462} style={{ borderRight: `1px solid ${C.line}` }}>
        <Box x={16} y={21} style={{ fontWeight: 600, fontSize: 14, color: "#475569" }}>Student</Box>
        {PEOPLE.map((s, i) => <Box key={s.n} x={0} y={61 + i * 56} w={300} h={56} style={{ background: i % 2 ? "#FAFAFA" : "#fff", display: "flex", alignItems: "center", gap: 12, paddingLeft: 16, fontSize: 14.5, fontWeight: 500, color: C.ink }}><Avatar n={s.n} size={32} bg="#D1FAE5" fg="#047857" />{s.n}</Box>)}
      </Box>
    </Box>
    {dd > 0 && <Box x={1106} y={386} w={198} h={202} style={{ background: "#fff", borderRadius: 9, border: `1px solid ${C.line}`, boxShadow: "0 12px 30px -8px rgba(15,23,42,.28)", opacity: dd, scale: String(0.94 + dd * 0.06), transformOrigin: "90% 0%", padding: 4, fontSize: 14, color: "#1F2937" }}>
      <div style={{ height: 32, borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 9px", color: C.mute, background: t < 27.35 ? "#F3F4F6" : "#fff" }}>Not marked<Check size={15} color="#111" /></div>
      {(Object.keys(ST) as (keyof typeof ST)[]).map((k) => <div key={k} style={{ height: 32, borderRadius: 6, display: "flex", alignItems: "center", gap: 8, paddingLeft: 9, background: k === "P" && t >= 27.35 ? "#F3F4F6" : "transparent" }}><Sq k={k} />{ST[k][2]}</div>)}
    </Box>}
  </>);
};
export const font = body;
