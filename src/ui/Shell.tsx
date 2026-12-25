import React from "react";
import { BookOpen, Calendar, ChevronRight, CircleUserRound, FileText, LayoutDashboard, LogOut, MessageSquare, Star, Users } from "lucide-react";
import { Logo } from "../Logo";
import { C, TEACHER, body, head } from "../theme";
import { S, mix, out, p } from "../timeline";

export const NAV = [
  ["Dashboard", LayoutDashboard, S.dashboard], ["Messages", MessageSquare, S.messages], ["Students", Users, S.students],
  ["Attendance", Calendar, S.attendance], ["Quran", BookOpen, S.quran], ["Reports", FileText, S.reports],
  ["Points", Star, S.points], ["My Profile", CircleUserRound, S.profile],
] as const;

export const Box: React.FC<{ x: number; y: number; w?: number | string; h?: number | string; style?: React.CSSProperties; children?: React.ReactNode }> = ({ x, y, w, h, style, children }) => (
  <div style={{ position: "absolute", left: x, top: y, width: w, height: h, boxSizing: "border-box", ...style }}>{children}</div>
);
export const Avatar: React.FC<{ n: string; size?: number; bg?: string; fg?: string }> = ({ n, size = 40, bg = C.tint, fg = C.green }) => (
  <div style={{ width: size, height: size, borderRadius: size, background: bg, color: fg, display: "grid", placeItems: "center", fontWeight: 600, fontSize: size * 0.4, flexShrink: 0 }}>{n[0]}</div>
);
export const card: React.CSSProperties = { background: "#fff", border: `1px solid ${C.line}`, borderRadius: 16, boxShadow: "0 1px 3px rgba(15,23,42,.05)" };
export const Title: React.FC<{ a: string; b: string; x?: number }> = ({ a, b, x = 320 }) => (
  <Box x={x} y={34}>
    <div style={{ fontFamily: head, fontWeight: 700, fontSize: 24, color: C.ink, letterSpacing: "-.01em", whiteSpace: "nowrap" }}>{a}</div>
    <div style={{ fontSize: 14.5, color: C.mute, marginTop: 5, whiteSpace: "nowrap" }}>{b}</div>
  </Box>
);
/** Staggered entrance used by every page. */
export const rise = (t: number, at: number, d = 0.55, dy = 26): React.CSSProperties => {
  const k = p(t, at, at + d, out);
  return { opacity: Math.min(1, k * 1.6), translate: `0px ${(1 - k) * dy}px` };
};

/** `pos` places the highlight directly (0 = Dashboard); otherwise it follows the teachers' film. */
export const Sidebar: React.FC<{ t: number; pos?: number }> = ({ t, pos }) => {
  let idx = 0;
  NAV.forEach((n, i) => { if (t >= n[2]) idx = i; });
  if (pos !== undefined) idx = Math.round(pos);
  const y = pos !== undefined ? pos * 44 : mix(NAV[Math.max(0, idx - 1)][2] === NAV[idx][2] ? idx : idx - 1, idx, p(t, NAV[idx][2], NAV[idx][2] + 0.28)) * 44;
  return (
    <Box x={0} y={0} w={288} h={752} style={{ background: "#fff", borderRight: `1px solid ${C.line}`, fontFamily: body }}>
      <Box x={24} y={27} w={40} h={33} style={{ background: C.cream, overflow: "hidden" }}><Logo w={40} /></Box>
      <Box x={76} y={25} style={{ fontFamily: head, fontWeight: 700, fontSize: 16.5, color: C.ink }}>ALNOOR</Box>
      <Box x={76} y={48} style={{ fontSize: 12, color: C.mute }}>Attendance</Box>
      <Box x={0} y={88} w={288} h={1} style={{ background: C.line }} />
      <Box x={16} y={105 + y} w={255} h={40} style={{ background: C.tint, borderRadius: 12 }} />
      <Box x={244} y={118 + y}><ChevronRight size={14} color={C.green} /></Box>
      {NAV.map(([n, I], i) => (
        <Box key={n} x={28} y={105 + i * 44} h={40} style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 14, fontWeight: 500, color: i === idx ? C.green : "#475569", whiteSpace: "nowrap" }}>
          <I size={20} strokeWidth={1.8} />{n}
        </Box>
      ))}
      <Box x={0} y={655} w={288} h={1} style={{ background: C.line }} />
      <Box x={16} y={672} w={255} h={64} style={{ background: "#F8FAFC", borderRadius: 12, display: "flex", alignItems: "center", gap: 12, padding: "0 12px" }}>
        <Avatar n={TEACHER.name} bg="#E4E9DF" />
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 13.5, fontWeight: 500, color: C.ink }}>{TEACHER.name}</div>
          <div style={{ fontSize: 12, color: C.mute, marginTop: 2 }}>{TEACHER.email}</div>
        </div>
        <LogOut size={15} color="#94A3B8" />
      </Box>
    </Box>
  );
};
