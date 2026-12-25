import React from "react";
import { Easing } from "remotion";
import { Calendar, ChevronRight, FileText, LayoutDashboard, LayoutGrid, Users, X } from "lucide-react";
import { Lattice, Logo } from "../Logo";
import { StatusBar } from "../parent/Ui";
import { C, TEACHER, head } from "../theme";
import { mix, p } from "../timeline";
import { Avatar, Box, NAV } from "../ui/Shell";

export type Tap = { f: number; x: number; y: number };
export const Wide: React.FC<{ x?: number; y: number }> = ({ x = 0, y }) => <div style={{ position: "absolute", left: -420, top: 0 }}><Lattice h={3000} x={x} y={y} /></div>;
/** Touch dot: fades in before a tap, glides between close ones, and lifts away. */
export const Finger: React.FC<{ taps: Tap[]; f: number; z: number }> = ({ taps, f, z }) => {
  const q = taps, hide = 0, n = q.findIndex((x) => x.f > f), b = n < 0 ? null : q[n], a = n > 0 ? q[n - 1] : n < 0 ? q[q.length - 1] : null;
  const near = Math.max(b ? p(f, b.f - 0.55, b.f - 0.28) : 0, a ? 1 - p(f, a.f + 0.25, a.f + 0.48) : 0) * (1 - hide);
  if (near <= 0 || (!a && !b)) return null;
  const gap = a && b ? b.f - a.f : 9, glide = gap < 1.25, k = glide ? p(f, a!.f + 0.1, b!.f - 0.06, Easing.bezier(0.5, 0, 0.2, 1)) : 0;
  const still = a && f - a.f < 0.5 ? a : b ?? a!, x = glide ? mix(a!.x, b!.x, k) : still.x, y = glide ? mix(a!.y, b!.y, k) : still.y;
  const c = q.filter((s) => f >= s.f - 0.08 && f < s.f + 0.5).pop(), down = c ? p(f, c.f - 0.08, c.f) - p(f, c.f + 0.04, c.f + 0.22) : 0, ring = c ? p(f, c.f, c.f + 0.45) : 0, u = 2.3 / z;
  return (
    <div style={{ position: "absolute", left: x, top: y, opacity: near, zIndex: 60 }}>
      {ring > 0 && ring < 1 && <div style={{ position: "absolute", left: -32 * u, top: -32 * u, width: 64 * u, height: 64 * u, boxSizing: "border-box", borderRadius: "50%", border: `${2.6 * u}px solid ${C.orange}`, scale: String(0.4 + ring * 0.75), opacity: 1 - ring }} />}
      <div style={{ position: "absolute", left: -15 * u, top: -15 * u, width: 30 * u, height: 30 * u, borderRadius: "50%", background: "rgba(30,30,30,.34)", border: `${2 * u}px solid rgba(255,255,255,.92)`, boxSizing: "border-box", boxShadow: "0 3px 10px rgba(0,0,0,.28)", scale: String(1 - down * 0.24) }} />
    </div>
  );
};

/* ---------- the teachers portal on a phone ---------- */
export const Bar: React.FC = () => (<>
  <Box x={0} y={0} w={390} h={101} style={{ background: "#fff", borderBottom: `1px solid ${C.line}`, zIndex: 19 }} /><StatusBar />
  <Box x={12} y={53} w={81} h={39} style={{ border: "2px solid #111", borderRadius: 8, background: "#fff", display: "grid", placeItems: "center", fontWeight: 700, fontSize: 12.5, letterSpacing: 1.2, color: "#111", zIndex: 20 }}>MENU</Box>
  <Box x={150} y={60} w={30} h={24} style={{ background: C.cream, zIndex: 20 }}><Logo w={30} /></Box><Box x={188} y={63} style={{ fontWeight: 600, fontSize: 14, color: C.ink, zIndex: 20 }}>ALNOOR</Box>
  <Box x={346} y={58} w={30} h={30} style={{ borderRadius: 30, background: "#E9EEE4", color: C.green, display: "grid", placeItems: "center", fontSize: 13, fontWeight: 500, zIndex: 20 }}>Y</Box>
</>);
const TABS = [["Dashboard", LayoutDashboard], ["Students", Users], ["Attendance", Calendar], ["Reports", FileText], ["More", LayoutGrid]] as const;
export const Tabs: React.FC<{ on: number }> = ({ on }) => (
  <Box x={0} y={768} w={390} h={76} style={{ background: "#fff", borderRadius: "16px 16px 0 0", boxShadow: "0 -4px 18px rgba(15,23,42,.08)", zIndex: 20 }}>
    {TABS.map(([n, I], i) => <Box key={n} x={i * 78} y={9} w={78} style={{ textAlign: "center", color: i === on ? C.green : "#94A3B8", fontSize: 10.5, fontWeight: 600 }}><div style={{ width: 42, height: 28, borderRadius: 14, margin: "0 auto 3px", background: i === on ? C.tint : "transparent", display: "grid", placeItems: "center" }}><I size={19} strokeWidth={1.8} /></div>{n}</Box>)}
    <Box x={128} y={67} w={134} h={4.5} style={{ background: "#111", borderRadius: 4 }} />
  </Box>
);
/** Slide-out menu; an entry sits at y = 148 + 44 * index. */
export const Drawer: React.FC<{ k: number; on: number; pick: number; hot: number }> = ({ k, on, pick, hot }) => k <= 0 ? null : (<>
  <Box x={0} y={0} w={390} h={844} style={{ background: "rgba(0,0,0,.5)", opacity: k, zIndex: 30 }} />
  <Box x={-288 * (1 - k)} y={0} w={288} h={844} style={{ background: "#fff", zIndex: 31 }}>
    <Box x={22} y={57} w={44} h={35} style={{ background: C.cream }}><Logo w={44} /></Box><Box x={76} y={55} style={{ fontFamily: head, fontWeight: 700, fontSize: 16.5, color: C.ink }}>ALNOOR</Box><Box x={76} y={78} style={{ fontSize: 12, color: C.mute }}>Attendance</Box><Box x={250} y={64}><X size={18} color="#555" /></Box><Box x={0} y={112} w={288} h={1} style={{ background: C.line }} />
    {NAV.map(([n, I], i) => { const g = i === pick ? hot : 0, me = i === on && hot < 0.3; return <Box key={n} x={16} y={128 + i * 44} w={256} h={40} style={{ borderRadius: 12, background: g > 0.02 ? `rgba(255,214,153,${g})` : me ? C.tint : "transparent", color: g > 0.3 ? "#B45309" : me ? C.green : "#475569", display: "flex", alignItems: "center", gap: 12, paddingLeft: 12, fontSize: 14.5, fontWeight: g > 0.3 ? 700 : 500 }}><I size={20} strokeWidth={1.8} />{n}{(me || g > 0.3) && <ChevronRight size={15} style={{ marginLeft: "auto", marginRight: 12 }} />}</Box>; })}
    <Box x={16} y={752} w={256} h={58} style={{ background: "#F8FAFC", borderRadius: 12, display: "flex", alignItems: "center", gap: 11, paddingLeft: 11 }}><Avatar n={TEACHER.name} size={37} bg="#E4E9DF" /><div><div style={{ fontSize: 13.5, fontWeight: 500, color: C.ink }}>{TEACHER.name}</div><div style={{ fontSize: 11.5, color: C.mute, marginTop: 2 }}>{TEACHER.email}</div></div></Box>
  </Box>
</>);
