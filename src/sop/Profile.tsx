import React from "react";
import { AbsoluteFill } from "remotion";
import { BookOpen, Calendar, Camera, Check, Clock, DollarSign, Globe, Play, Plus, Save, Search, Trash2, User, Users, Video, X } from "lucide-react";
import { Courses } from "../parent/Pages";
import { C, body, head } from "../theme";
import { inOut, mix, out, p } from "../timeline";
import { GoldStar } from "../ui/Pages2";
import { Box, Title, card } from "../ui/Shell";
import { Cue, build, press, typedN } from "./engine";
import { Home } from "./Points";
import { PhoneShell, Ring, Side, SopFilm, typing } from "./SopFilm";

const plan = build("profile", [
  {},
  { label: "Why your profile matters" },
  { label: "Open My Profile and add a photo", cam: [[0.2, 668, 376, 1.2, -4], [1.2, 480, 390, 1.5], [2.8, 780, 230, 1.75], [7.4, 780, 232, 1.8]], taps: [[1.5, 122, 435], [3.9, 518, 209]] },
  { label: "Fill in your basic details", cam: [[0.9, 812, 330, 1.75], [5.4, 812, 334, 1.8]], taps: [[1.2, 520, 314], [2.4, 900, 314], [4, 520, 394]] },
  { label: "Write a short bio", cam: [[1, 812, 400, 1.9], [8.6, 812, 404, 1.96]], taps: [[1.3, 540, 520]] },
  { label: "Who, languages and subjects", cam: [[1.1, 812, 350, 1.65], [7.1, 812, 354, 1.7]], taps: [[1.7, 480, 169], [2.5, 548, 169], [4.5, 489, 311], [5, 569, 311], [6.1, 518, 493], [6.6, 672, 493]] },
  { label: "Empty fields hide you from parents" },
  { label: "Add your time slots", cam: [[1, 812, 330, 1.85], [6.6, 812, 334, 1.9]], taps: [[1.4, 560, 318], [3.6, 818, 318]] },
  { label: "Save, or your changes are lost", cam: [[0.8, 812, 400, 1.75], [4.6, 812, 404, 1.8]], taps: [[1.7, 812, 404]] },
  { label: "Upload your videos", cam: [[1.1, 812, 440, 1.75], [8.6, 812, 444, 1.8]], taps: [[1.5, 1115, 302, 0]] },
  { label: "Empty or complete?" },
  { label: "Keep it complete and up to date" },
  {},
]);
const A = plan.at;
/* Page y of each block; the page scrolls under the camera. */
const scroll = (f: number) => mix(mix(mix(mix(0, 60, p(f, A(4, 0), A(4, 0.8), inOut)), 566, p(f, A(6, 0), A(6, 0.9), inOut)), 960, p(f, A(8, 0) - 0.2, A(8, 0.8), inOut)), 1160, p(f, A(10, 0), A(10, 0.9), inOut));
const BIO = "I have taught Quran for six years. I hold an ijazah in Hafs, and I teach children with patience and clear Tajweed.", SLOT = "Mon–Wed 4:30 PM";

/** Neutral drawn portrait, so no real person is shown. */
const Face: React.FC<{ s: number }> = ({ s }) => <svg width={s} height={s} viewBox="0 0 80 80" style={{ borderRadius: s, display: "block" }}><rect width="80" height="80" fill="#DCE7CF" /><path d="M10 80c0-18 13-27 30-27s30 9 30 27z" fill="#4F6D2C" /><path d="M31 48h18v10a9 9 0 01-18 0z" fill="#D9A77E" /><circle cx="40" cy="35" r="15" fill="#E6B78F" /><path d="M24.500 31c0-12 7-17 15.500-17s15.500 5 15.500 17c-5-3-10-4-15.500-4s-10.500 1-15.500 4z" fill="#fff" stroke="#D5DBCB" /><path d="M27 39c1 10 7 14 13 14s12-4 13-14c-3 5-7 6-13 6s-10-1-13-6z" fill="#4A3526" /></svg>;
const Head: React.FC<{ y: number; icon: typeof User; children: string }> = ({ y, icon: I, children }) => <Box x={24} y={y} style={{ display: "flex", gap: 8, alignItems: "center", fontFamily: head, fontWeight: 600, fontSize: 16, color: C.ink }}><I size={16} color={C.emerald} />{children}</Box>;
const Inp: React.FC<{ x: number; y: number; w: number; h?: number; label?: string; text: string; ph: string; on?: boolean }> = ({ x, y, w, h = 36, label, text, ph, on }) => (<>{label && <Box x={x} y={y - 24} style={{ fontSize: 14, fontWeight: 500, color: C.ink }}>{label}</Box>}<Box x={x} y={y} w={w} h={h} style={{ border: `1px solid ${on ? "#111" : "#DDE1E6"}`, boxShadow: on ? "0 0 0 1px #111" : "none", borderRadius: 7, background: "#fff", padding: h > 40 ? "9px 12px" : "0 12px", display: h > 40 ? "block" : "flex", alignItems: "center", fontSize: 14, lineHeight: "21px", color: text ? "#1F2937" : "#9AA2AE" }}>{text || (on ? "" : ph)}{on && <span style={{ display: "inline-block", width: 1.5, height: 16, background: "#111", marginLeft: 1, verticalAlign: "middle" }} />}</Box></>);
const Pills: React.FC<{ f: number; x: number; y: number; items: [string, number?][]; beat: number }> = ({ f, x, y, items, beat }) => <Box x={x} y={y} style={{ display: "flex", gap: 8 }}>{items.map(([l, at]) => { const on = at !== undefined && f >= A(beat, at); return <span key={l} style={{ height: 34, padding: "0 13px", borderRadius: 20, border: `1px solid ${on ? C.emerald : "#DDE1E6"}`, background: on ? C.emerald : "#fff", color: on ? "#fff" : "#475569", fontSize: 14, fontWeight: 500, display: "flex", alignItems: "center", whiteSpace: "nowrap", scale: String(1 - (at !== undefined ? press(f, A(beat, at)) : 0) * 0.08) }}>{l}</span>; })}</Box>;
const S: React.FC<{ y: number; h: number; children: React.ReactNode }> = ({ y, h, children }) => <Box x={428} y={y} w={768} h={h} style={{ ...card, border: "none", borderRadius: 12 }}>{children}</Box>;

const Page: React.FC<{ f: number }> = ({ f }) => {
  if (f < A(3, 1.5)) return <Home />;
  const T = (v: string, i: number, a: number, b: number) => v.slice(0, typedN(f, A(i, a), A(i, b), v.length)), on = (i: number, a: number, b: number) => f >= A(i, a) && f < A(i, b), photo = p(f, A(3, 4.5), A(3, 5)), saved = p(f, A(9, 1.8), A(9, 2.1)) * (1 - p(f, A(10, 0), A(10, 0.4)));
  const slot = p(f, A(8, 3.65), A(8, 4));
  return (
    <Box x={0} y={-scroll(f)} w={1336} h={2100}>
      <Title x={428} a="My Profile" b="Manage your teaching profile visible to admins and on the marketplace" />
      <Box x={428} y={112} w={768} h={142} style={{ background: "linear-gradient(120deg,#ECFDF5,#F0FDFA)", borderRadius: 12 }}>
        <Box x={24} y={30} w={80} h={80} style={{ borderRadius: 80, background: C.emerald, boxShadow: "0 0 0 4px #fff, 0 6px 16px rgba(15,23,42,.16)", color: "#fff", display: "grid", placeItems: "center", fontWeight: 700, fontSize: 32, overflow: "hidden" }}>{photo > 0 ? <div style={{ scale: String(0.6 + 0.4 * photo), opacity: photo }}><Face s={80} /></div> : "Y"}</Box>
        <Box x={76} y={83} w={28} h={28} style={{ borderRadius: 28, background: C.emerald, border: "2px solid #fff", display: "grid", placeItems: "center", scale: String(1 - press(f, A(3, 3.9)) * 0.12) }}><Camera size={14} color="#fff" /></Box>
        <Box x={122} y={30} style={{ fontFamily: head, fontWeight: 700, fontSize: 20, color: C.ink }}>Yusuf Rahman</Box><Box x={122} y={60} style={{ fontSize: 14, color: C.mute }}>yusuf@example.com</Box><Box x={122} y={92} style={{ fontSize: 12.5, color: "#94A3B8" }}>Click the camera icon to update your photo</Box>
      </Box>
      <S y={276} h={352}><Head y={22} icon={User}>Basic Information</Head>
        <Inp x={24} y={78} w={352} label="Age" ph="e.g. 28" text={T("31", 4, 1.35, 1.7)} on={on(4, 1.2, 2.4)} /><Inp x={392} y={78} w={352} label="Contact Number" ph="+1 234 567 8900" text={T("+44 7700 900150", 4, 2.5, 3.6)} on={on(4, 2.4, 4)} /><Inp x={24} y={158} w={720} label="Joined Date" ph="mm/dd/yyyy" text={T("09/01/2025", 4, 4.1, 5)} on={on(4, 4, 5.5)} />
        <Inp x={24} y={240} w={720} h={92} label="Short Bio (optional)" ph="A brief description about yourself and your teaching experience..." text={T(BIO, 5, 1.5, 6.4)} on={on(5, 1.3, 8)} /></S>
      <S y={650} h={120}><Head y={22} icon={Users}>Teaching Categories</Head><Pills f={f} x={24} y={68} beat={6} items={[["Kids", 1.7], ["Teens", 2.5], ["Adults"]]} /></S>
      <S y={792} h={160}><Head y={22} icon={Globe}>Teaching Languages</Head><Pills f={f} x={24} y={68} beat={6} items={[["English", 4.5], ["Arabic", 5], ["Urdu"], ["French"], ["Malay"], ["Bengali"]]} /><Inp x={24} y={112} w={320} h={32} ph="Add custom language..." text="" /></S>
      <S y={974} h={160}><Head y={22} icon={BookOpen}>Teaching Subjects</Head><Pills f={f} x={24} y={68} beat={6} items={[["Tajweed / Qaida", 6.1], ["Hifz (Memorization)", 6.6], ["Quran Recitation"], ["Arabic Language"]]} /><Inp x={24} y={112} w={320} h={32} ph="Add custom language..." text="" /></S>
      <S y={1156} h={176}><Head y={22} icon={Clock}>Available Time Slots</Head><Box x={24} y={52} style={{ fontSize: 13, color: "#9AA2AE" }}>Add your available class times. These will show on your public profile.</Box>
        <Box x={24} y={82} style={{ display: "flex", gap: 8 }}>{slot > 0 && <span style={{ display: "flex", gap: 7, alignItems: "center", background: "#F0FDFA", border: "1px solid #CCFBF1", color: "#0F766E", borderRadius: 8, padding: "6px 11px", fontSize: 14, scale: String(0.7 + 0.3 * slot) }}><Clock size={14} />{SLOT}<X size={13} color="#5EEAD4" /></span>}{f > A(8, 5.2) && <span style={{ display: "flex", gap: 7, alignItems: "center", background: "#F0FDFA", border: "1px solid #CCFBF1", color: "#0F766E", borderRadius: 8, padding: "6px 11px", fontSize: 14, scale: String(0.7 + 0.3 * p(f, A(8, 5.2), A(8, 5.6))) }}><Clock size={14} />Sat 10:00 AM<X size={13} color="#5EEAD4" /></span>}</Box>
        <Inp x={24} y={104 + 18} w={320} h={32} ph="e.g. Mon–Wed 10:00 AM, Sat 4:00 PM..." text={slot > 0 ? "" : T(SLOT, 8, 1.6, 3.2)} on={on(8, 1.4, 3.65)} /><Box x={352} y={122} w={77} h={32} style={{ border: "1px solid #DDE1E6", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, fontSize: 13, fontWeight: 500, scale: String(1 - press(f, A(8, 3.6)) * 0.08) }}><Plus size={14} />Add</Box></S>
      <Box x={428} y={1342} w={768} h={44} style={{ background: C.emerald, color: "#fff", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", gap: 13, fontSize: 14.5, fontWeight: 600, scale: String(1 - press(f, A(9, 1.7)) * 0.03) }}>{saved > 0.5 ? <><Check size={17} strokeWidth={3} />Saved!</> : <><Save size={16} />Save Profile</>}</Box>
      <S y={1426} h={380}><Head y={22} icon={Video}>My Videos</Head><Box x={24} y={52} style={{ fontSize: 13, color: "#9AA2AE" }}>Upload recitation, introduction, or sample class videos. These appear on your marketplace profile.</Box><Box x={630} y={18} w={114} h={33} style={{ border: "1px solid #DDE1E6", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, fontSize: 13, fontWeight: 500 }}><Plus size={14} />Add Video</Box>
        {([["Welcome to my class", "Introduction", "#EFF6FF", "#1D4ED8", 2.2], ["Surah Al-Fatihah", "Quran Recitation", "#ECFDF5", "#047857", 3.4], ["Tajweed lesson with kids", "Sample Class", "#FAF5FF", "#7E22CE", 4.6]] as [string, string, string, string, number][]).map(([a, b, bg, c, at], i) => { const k = p(f, A(10, at), A(10, at + 0.45), out); return <Box key={a} x={24} y={86 + i * 90} w={720} h={76} style={{ border: `1px solid ${C.line}`, borderRadius: 12, background: "#fff", opacity: k, translate: `0px ${(1 - k) * 24}px` }}><Box x={14} y={14} w={48} h={48} style={{ background: "#111827", borderRadius: 9, display: "grid", placeItems: "center" }}><Play size={19} color="#fff" fill="#fff" /></Box><Box x={78} y={14} style={{ fontSize: 15, fontWeight: 600, color: C.ink }}>{a}</Box><Box x={78} y={40} style={{ background: bg, color: c, borderRadius: 6, padding: "3px 8px", fontSize: 12, fontWeight: 600 }}>{b}</Box><Box x={572} y={29} style={{ fontSize: 13, color: C.mute }}>Public</Box><Box x={620} y={27} w={38} h={22} style={{ borderRadius: 22, background: "#111827" }}><Box x={18} y={2} w={18} h={18} style={{ borderRadius: 18, background: "#fff" }} /></Box><Box x={680} y={29}><Trash2 size={17} color="#F87171" /></Box></Box>; })}</S>
    </Box>
  );
};
const Marks: React.FC<{ f: number }> = ({ f }) => (<>
  <Ring f={f} a={A(3, 2.9)} b={A(3, 3.7)} x={504} y={195} w={28} h={28} r={28} /><Ring f={f} a={A(5, 6.6)} b={A(5, 8.8)} x={452} y={434} w={720} h={114} r={8} />
  <Ring f={f} a={A(9, 0.6)} b={A(9, 1.6)} x={428} y={382} w={768} h={44} r={8} /><Ring f={f} a={A(10, 6.4)} b={A(10, 8.7)} x={1018} y={372} w={98} h={248} r={12} />
</>);

/* ---------- what parents see ---------- */
const Tag: React.FC<{ c: string; bg: string; children: string }> = ({ c, bg, children }) => <span style={{ background: bg, color: c, borderRadius: 9, padding: "6px 13px", fontSize: 21, fontWeight: 600, whiteSpace: "nowrap" }}>{children}</span>;
/** Marketplace card at film size: with every detail, or as an unfinished profile looks. */
const Market: React.FC<{ full: boolean; rank?: boolean }> = ({ full, rank = true }) => (
  <div style={{ width: 660, height: 612, borderRadius: 26, background: "#fff", border: "2px solid #FCD34D", borderTop: "12px solid #F59E0B", boxSizing: "border-box", boxShadow: "0 34px 60px -34px rgba(80,55,15,.5)", padding: 34, position: "relative", fontFamily: body, ...(full ? {} : { border: "2px solid #D5DAE1", borderTop: "12px solid #B6BEC9" }) }}>
    <div style={{ display: "flex", gap: 22, alignItems: "center" }}><div style={{ width: 104, height: 104, borderRadius: 104, overflow: "hidden", background: full ? "#F59E0B" : "#64748B", color: "#fff", display: "grid", placeItems: "center", fontWeight: 700, fontSize: 46, flexShrink: 0, boxShadow: `0 0 0 4px #fff, 0 0 0 7px ${full ? "#FCD34D" : "#CBD5E1"}` }}>{full ? <Face s={104} /> : "N"}</div>
      <div><div style={{ fontFamily: head, fontWeight: 700, fontSize: 36, color: C.ink }}>{full ? "Yusuf Rahman" : "New Teacher"}</div>{full && rank && <span style={{ marginTop: 9, background: "#FFFBEB", border: "1px solid #FCD34D", color: "#B45309", borderRadius: 30, padding: "5px 16px", fontSize: 21, fontWeight: 600, display: "inline-flex", gap: 8, alignItems: "center" }}><GoldStar size={22} on />Premium</span>}</div></div>
    {full ? <><div style={{ fontSize: 23, lineHeight: "34px", color: C.mute, marginTop: 24 }}>I have taught Quran for six years. I hold an ijazah in Hafs, and I teach children with patience.</div>
      {([[Globe, ["English", "Arabic"], "#7E22CE", "#FAF5FF"], [Users, ["Kids", "Teens"], "#1D4ED8", "#EFF6FF"], [BookOpen, ["Tajweed / Qaida", "Hifz (Memorization)"], "#047857", "#ECFDF5"]] as [typeof Globe, string[], string, string][]).map(([I, l, c, bg], i) => <div key={i} style={{ display: "flex", gap: 11, alignItems: "center", marginTop: i ? 13 : 22 }}><I size={24} color="#94A3B8" />{l.map((q) => <Tag key={q} c={c} bg={bg}>{q}</Tag>)}</div>)}
      <div style={{ marginTop: 20, background: "#ECFDF5", border: "1px solid #A7F3D0", borderRadius: 13, padding: "11px 18px", display: "flex", gap: 10, alignItems: "center", fontWeight: 700, fontSize: 25, color: "#047857" }}><DollarSign size={24} />300 SAR / month</div>
      <div style={{ marginTop: 14, display: "flex", gap: 28, fontSize: 21, color: C.mute }}><span style={{ display: "flex", gap: 8, alignItems: "center" }}><Play size={20} />3 videos</span><span style={{ display: "flex", gap: 8, alignItems: "center" }}><Calendar size={20} />2 slots available</span></div></>
      : <div style={{ marginTop: 40, display: "grid", gap: 22 }}>{["No photo", "No bio", "No subjects or categories", "No videos or time slots"].map((l) => <div key={l} style={{ display: "flex", gap: 16, alignItems: "center", fontSize: 28, color: "#94A3B8", background: "#F8FAFC", borderRadius: 14, padding: "17px 22px" }}><X size={27} color="#EF4444" strokeWidth={2.6} />{l}</div>)}</div>}
  </div>
);
const Why: React.FC<{ f: number }> = ({ f }) => (<><Side f={f} a={A(2, 0)} title="Parents choose here" lines={["Browse Courses, in the parent portal", "They compare teachers side by side", "Your profile is your introduction"]} /><PhoneShell x={1230} y={66} h={940}><Courses t={mix(0, 5, p(f, A(2, 0.5), A(2, 11), (x) => x))} /></PhoneShell></>);

const LIST: [string, string[], string][] = [["Yusuf Rahman", ["Kids", "Teens", "Tajweed / Qaida"], "#F59E0B"], ["Amina Saleh", ["Kids", "Hifz (Memorization)"], "#059669"], ["New Teacher", [], "#94A3B8"], ["Omar Farid", ["Kids", "Adults", "Quran Recitation"], "#F59E0B"]];
const Filter: React.FC<{ f: number }> = ({ f }) => {
  const hit = p(f, A(7, 4.6), A(7, 4.95)), gone = p(f, A(7, 8.2), A(7, 8.9), inOut), warn = p(f, A(7, 6.6), A(7, 7.1));
  return (
    <AbsoluteFill style={{ fontFamily: body }}>
      <div style={{ position: "absolute", left: 260, top: 86, fontFamily: head, fontWeight: 700, fontSize: 70, letterSpacing: "-.03em", color: C.ink }}>How parents search</div>
      <div style={{ position: "absolute", left: 260, top: 200, width: 1400, background: "#fff", borderRadius: 24, border: `2px solid ${C.line}`, padding: "26px 34px", boxSizing: "border-box", display: "flex", gap: 20, alignItems: "center", fontSize: 28, color: "#64748B" }}><Search size={30} />Category:{["All", "Kids", "Teens", "Adults"].map((l) => { const on = l === (hit > 0.5 ? "Kids" : "All"); return <span key={l} style={{ padding: "11px 28px", borderRadius: 40, border: `2px solid ${on ? "#2563EB" : "#DDE1E6"}`, background: on ? "#2563EB" : "#fff", color: on ? "#fff" : "#475569", fontWeight: 600, scale: String(l === "Kids" ? 1 - press(f, A(7, 4.6)) * 0.1 : 1) }}>{l}</span>; })}</div>
      {LIST.map(([n, tags, c], i) => { const me = i === 2, k = p(f, A(7, 0.7) + i * 0.14, A(7, 1.3) + i * 0.14, out), y = 340 + i * 142 - (i > 2 ? gone * 142 : 0); return (
        <div key={n} style={{ position: "absolute", left: 260, top: y, width: 1400, height: 122, boxSizing: "border-box", background: "#fff", borderRadius: 22, border: `${me && warn > 0 ? 4 : 2}px solid ${me && warn > 0 ? "#EF4444" : C.line}`, display: "flex", alignItems: "center", gap: 26, padding: "0 32px", opacity: k * (me ? 1 - gone : 1), translate: `${(1 - k) * 70 + (me ? gone * 260 : 0)}px 0px` }}>
          <div style={{ width: 74, height: 74, borderRadius: 74, background: c, color: "#fff", display: "grid", placeItems: "center", fontWeight: 700, fontSize: 32 }}>{n[0]}</div><div style={{ fontFamily: head, fontWeight: 700, fontSize: 33, color: C.ink, width: 300 }}>{n}</div>
          {tags.length ? tags.map((q) => <span key={q} style={{ background: q === "Kids" && hit > 0.5 ? "#DBEAFE" : "#F1F5F9", color: q === "Kids" && hit > 0.5 ? "#1D4ED8" : "#475569", borderRadius: 12, padding: "10px 20px", fontSize: 25, fontWeight: 600 }}>{q}</span>) : <span style={{ fontSize: 26, color: "#EF4444", fontWeight: 600 }}>No category or subject chosen</span>}
        </div>); })}
    </AbsoluteFill>
  );
};
const Compare: React.FC<{ f: number }> = ({ f }) => { const a = p(f, A(11, 1.3), A(11, 1.9), out), b = p(f, A(11, 5.5), A(11, 6.2), out); return (
  <AbsoluteFill>{([[a, 190, false, "Empty profile", "#EF4444"], [b, 1070, true, "Complete profile", C.emerald]] as [number, number, boolean, string, string][]).map(([k, x, full, l, c]) => <div key={l} style={{ position: "absolute", left: x, top: 116, opacity: Math.min(1, k * 1.6), translate: `0px ${(1 - k) * 110}px` }}><div style={{ display: "flex", gap: 16, alignItems: "center", fontFamily: head, fontWeight: 700, fontSize: 50, letterSpacing: "-.02em", color: C.ink, marginBottom: 26 }}><span style={{ width: 54, height: 54, borderRadius: 54, background: c, display: "grid", placeItems: "center" }}>{full ? <Check size={32} color="#fff" strokeWidth={3.4} /> : <X size={32} color="#fff" strokeWidth={3.4} />}</span>{l}</div><Market full={full} /></div>)}</AbsoluteFill>); };
const Admin: React.FC<{ f: number }> = ({ f }) => (<><Side f={f} a={A(12, 0)} title="Admin and you" lines={["Admin sets your rank and price", "Admin makes your profile live", "You keep it complete and current"]} /><div style={{ position: "absolute", left: 1130, top: 196 }}><Market full /><Ring f={f} a={A(12, 2.1)} b={A(12, 3)} x={163} y={106} w={150} h={38} r={30} /><Ring f={f} a={A(12, 3.1)} b={A(12, 5.2)} x={36} y={427} w={588} h={56} /></div></>);

const cues: Cue[] = [[3, 1.55, "page1", 0.32], [3, 4.55, "glass", 0.2], ...typing(4, 1.35, 1.7, 2), ...typing(4, 2.5, 3.6, 13), ...typing(4, 4.1, 5, 9), ...typing(5, 1.5, 6.4, 60), [7, 4.6, "click", 0.5], [7, 8.3, "slide2", 0.36], ...typing(8, 1.6, 3.2, 14), [8, 3.7, "tap", 0.3], [8, 5.2, "tap2", 0.3], [9, 1.85, "book", 0.34], [10, 2.25, "slide1", 0.3], [10, 3.45, "slide2", 0.3], [10, 4.65, "slide3", 0.3], [11, 1.35, "slide4", 0.32], [11, 5.55, "fan", 0.32]];
export const ProfileSop: React.FC = () => <SopFilm plan={plan} title="My Profile" cues={cues} nav={(f) => 7 * p(f, A(3, 1.5), A(3, 1.8))} page={Page} marks={Marks} inserts={[{ a: A(2, 0) - 0.4, b: A(3, 0) - 0.35, el: Why }, { a: A(7, 0) - 0.1, b: A(8, 0) - 0.4, el: Filter }, { a: A(11, 0) - 0.1, b: A(12, 0) + 0.1, el: Compare }, { a: A(12, 0) - 0.05, b: A(13, 0) + 0.3, el: Admin }]} />;
export const PROFILE_LEN = plan.total;
