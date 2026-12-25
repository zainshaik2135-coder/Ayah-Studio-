import React from "react";
import { BookOpen, Calendar, ChevronRight, ClipboardList, FileText, LayoutDashboard, LogOut, MessageSquare, Trophy, X, LayoutGrid } from "lucide-react";
import { Logo } from "../Logo";
import { C, body, head } from "../theme";
import { inOut, out, p } from "../timeline";
import { Avatar, Box } from "../ui/Shell";
import { PARENT } from "./engine";

export const O = "#F0831E";
export const press = (t: number, at: number) => p(t, at - 0.05, at) - p(t, at + 0.03, at + 0.22);
export const rise = (t: number, at: number, dy = 22, d = 0.5): React.CSSProperties => { const k = p(t, at, at + d, out); return { opacity: Math.min(1, k * 1.7), translate: `0px ${(1 - k) * dy}px` }; };

export const StatusBar: React.FC<{ light?: boolean }> = ({ light }) => {
  const c = light ? "#fff" : "#111";
  return (
    <Box x={0} y={0} w={390} h={44} style={{ fontFamily: body, color: c, zIndex: 40 }}>
      <Box x={34} y={15} style={{ fontWeight: 600, fontSize: 15 }}>9:41</Box>
      <svg width="68" height="14" viewBox="0 0 68 14" style={{ position: "absolute", right: 24, top: 17 }} fill={c}>
        <rect x="0" y="8" width="3" height="5" rx="1" /><rect x="5" y="5.5" width="3" height="7.5" rx="1" /><rect x="10" y="3" width="3" height="10" rx="1" /><rect x="15" y="0.5" width="3" height="12.5" rx="1" />
        <path d="M31 3.2c2.6 0 5 1 6.8 2.7l1.2-1.3A11.6 11.6 0 0031 1.4c-3.1 0-5.9 1.2-8 3.200l1.2 1.300A9.8 9.8 0 0131 3.200zM31 7.100c1.5 0 2.9.6 4 1.600l1.2-1.300A7.6 7.6 0 0031 5.300c-2 0-3.8.8-5.2 2.100L27 8.700c1.1-1 2.5-1.6 4-1.600zM31 9.300c-.9 0-1.8.4-2.4 1L31 13l2.4-2.700c-.6-.6-1.5-1-2.4-1z" />
        <rect x="44" y="1" width="20" height="11" rx="3" fill="none" stroke={c} opacity=".5" /><rect x="45.6" y="2.6" width="15" height="7.8" rx="1.7" /><rect x="65.3" y="4.5" width="1.6" height="4" rx=".8" opacity=".5" />
      </svg>
    </Box>
  );
};
export const Header: React.FC = () => (
  <Box x={0} y={44} w={390} h={57} style={{ background: "#fff", borderBottom: `1px solid ${C.line}`, fontFamily: body, zIndex: 20 }}>
    <Box x={12} y={9} w={81} h={39} style={{ border: "2px solid #111", borderRadius: 8, background: "#fff", display: "grid", placeItems: "center", fontWeight: 700, fontSize: 12.5, letterSpacing: 1.2, color: "#111" }}>MENU</Box>
    <Box x={136} y={16} w={30} h={24} style={{ background: C.cream }}><Logo w={30} /></Box>
    <Box x={173} y={18} style={{ fontWeight: 600, fontSize: 14, color: C.ink }}>ALNOOR</Box>
    <Box x={237} y={18} style={{ background: "#FFE9D5", color: O, borderRadius: 20, fontSize: 11, fontWeight: 600, padding: "3px 9px" }}>Parent</Box>
    <Box x={346} y={14} w={30} h={30} style={{ borderRadius: 30, background: "#E9EEE4", color: C.green, display: "grid", placeItems: "center", fontSize: 13, fontWeight: 500 }}>A</Box>
  </Box>
);
const TABS = [["Dashboard", LayoutDashboard], ["Messages", MessageSquare], ["Diary", ClipboardList], ["Invoices", FileText], ["More", LayoutGrid]] as const;
export const BottomNav: React.FC<{ on: number }> = ({ on }) => (
  <Box x={0} y={768} w={390} h={76} style={{ background: "#fff", borderRadius: "16px 16px 0 0", boxShadow: "0 -4px 18px rgba(15,23,42,.08)", fontFamily: body, zIndex: 20 }}>
    {TABS.map(([n, I], i) => (
      <Box key={n} x={i * 78} y={9} w={78} style={{ textAlign: "center", color: i === on ? O : "#94A3B8", fontSize: 10.5, fontWeight: 600 }}>
        <div style={{ width: 42, height: 28, borderRadius: 14, margin: "0 auto 3px", background: i === on ? "#FEF1E4" : "transparent", display: "grid", placeItems: "center" }}><I size={19} strokeWidth={1.8} /></div>{n}
      </Box>
    ))}
    <Box x={128} y={67} w={134} h={4.5} style={{ background: "#111", borderRadius: 4 }} />
  </Box>
);
/** Page frame: header, bottom tabs and a scrolling body. y = 0 is just under the header. */
export const Page: React.FC<{ tab: number; scroll?: number; children: React.ReactNode }> = ({ tab, scroll = 0, children }) => (
  <Box x={0} y={0} w={390} h={844} style={{ background: C.page, fontFamily: body, overflow: "hidden" }}>
    <Box x={0} y={101} w={390} h={743} style={{ overflow: "hidden" }}><Box x={0} y={-scroll} w={390} h={2600}>{children}</Box></Box>
    <StatusBar /><Box x={0} y={0} w={390} h={44} style={{ background: "#fff", zIndex: 19 }} /><Header /><BottomNav on={tab} />
  </Box>
);
export const H1: React.FC<{ icon?: React.ReactNode; a: string; b: string }> = ({ icon, a, b }) => (
  <Box x={16} y={18} w={360}><div style={{ display: "flex", gap: 8, alignItems: "center", fontFamily: head, fontWeight: 700, fontSize: 23, letterSpacing: "-.02em", color: C.ink }}>{icon}{a}</div><div style={{ fontSize: 13, color: C.mute, marginTop: 5, lineHeight: "18px" }}>{b}</div></Box>
);
export const Green: React.FC<{ h: number; children: React.ReactNode }> = ({ h, children }) => (
  <Box x={16} y={16} w={358} h={h} style={{ background: C.green, borderRadius: 24, overflow: "hidden", color: "#fff" }}>
    <Box x={256} y={-62} w={160} h={160} style={{ borderRadius: 200, background: "rgba(255,255,255,.07)" }} /><Box x={-50} y={h - 60} w={130} h={130} style={{ borderRadius: 200, background: "rgba(255,255,255,.07)" }} />{children}
  </Box>
);

export const MENU = [["Dashboard", LayoutDashboard], ["Messages", MessageSquare], ["Daily Reports", ClipboardList], ["Quran", BookOpen], ["Attendance", Calendar], ["Leaderboard", Trophy], ["Invoices", FileText], ["Browse Courses", BookOpen]] as const;
export const Drawer: React.FC<{ t: number; at: number }> = ({ t, at }) => {
  const k = p(t, at, at + 0.45, inOut);
  if (k <= 0) return null;
  return (<>
    <Box x={0} y={0} w={390} h={844} style={{ background: "rgba(0,0,0,.5)", opacity: k, zIndex: 30 }} />
    <Box x={-262 * (1 - k)} y={0} w={262} h={844} style={{ background: "#fff", zIndex: 31, fontFamily: body }}>
      <Box x={18} y={58} w={44} h={35} style={{ background: C.cream }}><Logo w={44} /></Box>
      <Box x={70} y={55} style={{ fontFamily: head, fontWeight: 700, fontSize: 16.5, color: C.ink }}>ALNOOR</Box><Box x={70} y={78} style={{ fontSize: 12, fontWeight: 500, color: O }}>Parent Portal</Box>
      <Box x={224} y={64}><X size={18} color="#555" /></Box><Box x={0} y={112} w={262} h={1} style={{ background: C.line }} />
      {MENU.map(([n, I], i) => {
        const a = at + 0.28 + i * 0.07, glow = p(t, at + 0.75 + i * 0.2, at + 0.85 + i * 0.2) - p(t, at + 0.95 + i * 0.2, at + 1.2 + i * 0.2);
        return <Box key={n} x={14} y={128 + i * 44} w={234} h={40} style={{ ...rise(t, a, 0, 0.35), translate: `${(1 - p(t, a, a + 0.35)) * -26}px 0px`, borderRadius: 11, background: i === 0 ? C.tint : `rgba(254,241,228,${Math.max(0, glow)})`, color: i === 0 ? C.green : glow > 0.3 ? O : "#475569", display: "flex", alignItems: "center", gap: 12, paddingLeft: 12, fontSize: 14.5, fontWeight: 500 }}><I size={19} strokeWidth={1.8} />{n}{i === 0 && <ChevronRight size={15} style={{ marginLeft: "auto", marginRight: 12 }} />}</Box>;
      })}
      <Box x={14} y={752} w={234} h={58} style={{ background: "#F8FAFC", borderRadius: 12, display: "flex", alignItems: "center", gap: 11, paddingLeft: 11 }}><Avatar n={PARENT.name} size={37} bg="#E4E9DF" /><div><div style={{ fontSize: 13.5, fontWeight: 500, color: C.ink }}>{PARENT.name}</div><div style={{ fontSize: 11.5, color: C.mute, marginTop: 2 }}>{PARENT.email}</div></div><LogOut size={15} color="#94A3B8" style={{ marginLeft: "auto", marginRight: 14 }} /></Box>
    </Box>
  </>);
};
export const MoreSheet: React.FC<{ t: number; at: number; end: number }> = ({ t, at, end }) => {
  const k = p(t, at, at + 0.35, inOut) - p(t, end, end + 0.25, inOut);
  if (k <= 0) return null;
  return (<>
    <Box x={0} y={0} w={390} h={844} style={{ background: "rgba(0,0,0,.6)", opacity: k, zIndex: 30 }} />
    <Box x={0} y={844 - 246 * k} w={390} h={260} style={{ background: "#fff", borderRadius: "18px 18px 0 0", zIndex: 31, fontFamily: body }}>
      <Box x={16} y={18} style={{ fontFamily: head, fontWeight: 600, fontSize: 16, color: C.ink }}>More</Box><Box x={350} y={14} w={26} h={26} style={{ border: "1.500px solid #333", borderRadius: 7, display: "grid", placeItems: "center" }}><X size={15} /></Box>
      {([["Quran", BookOpen], ["Attendance", Calendar], ["Leaderboard", Trophy], ["Browse Courses", BookOpen]] as const).map(([n, I], i) => <Box key={n} x={16 + (i % 3) * 121} y={54 + Math.floor(i / 3) * 84} w={115} h={76} style={{ background: i === 0 && t > end - 0.08 ? "#FEF1E4" : "#F8FAFC", borderRadius: 12, textAlign: "center", fontSize: 12, fontWeight: 500, color: C.text }}><div style={{ width: 34, height: 34, borderRadius: 34, background: "#fff", color: O, display: "grid", placeItems: "center", margin: "10px auto 5px" }}><I size={17} /></div>{n}</Box>)}
    </Box>
  </>);
};
