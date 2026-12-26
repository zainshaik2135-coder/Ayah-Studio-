import React from "react";
import { Img, staticFile } from "remotion";
import { body } from "./fonts";
import { CUSTOMER as U } from "./styles";
import { both, C, go } from "./timeline";

/** Seconds after the phone has come. */
export const TAP = { open: 1, choose: 2.1, rights: 3.2, send: 4 };
const SENT = 4.15, FULL = 5.8, THERE = 6.15;
const Tap: React.FC<{ p: number; at: number }> = ({ p, at }) => { const o = go(p, at - 0.28, 0.2) * (1 - go(p, at + 0.08, 0.25)); return <span style={{ position: "absolute", left: "50%", top: "50%", width: 46, height: 46, margin: -23, borderRadius: 23, background: "#F4F4F5", opacity: o * 0.42, scale: String(go(p, at - 0.28, 0.28, 1.5, 1) - go(p, at - 0.03, 0.08, 0, 0.16) + go(p, at + 0.08, 0.2, 0, 0.3)) }} />; };
const Btn: React.FC<{ children: React.ReactNode; main?: boolean; off?: boolean; p: number; tap?: number }> = ({ children, main, off, p, tap }) =>
  <div style={{ position: "relative", minHeight: 42, borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, fontSize: 14, fontWeight: 600, background: off ? "#1E1E23" : main ? (tap && p > tap - 0.03 && p < tap + 0.12 ? "#598367" : C.accent) : C.fill, color: off ? "#5C5C66" : C.text }}>{children}{tap ? <Tap p={p} at={tap} /> : null}</div>;
const Icon: React.FC<{ d: string; s?: number; c?: string }> = ({ d, s = 18, c = C.text }) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
const Field: React.FC<{ label: string; tall?: boolean; hint?: string; children?: React.ReactNode }> = ({ label, tall, hint, children }) => <div style={{ display: "grid", gap: 5, fontSize: 13 }}><span>{label}</span><div style={{ minHeight: tall ? 88 : 44, borderRadius: 10, background: C.fill, padding: "10px", boxSizing: "border-box", fontSize: 16, lineHeight: 1.45, color: children ? C.text : C.muted }}>{children ?? hint}</div></div>;
const Tick: React.FC<{ on: boolean; p: number; tap?: number; children: React.ReactNode }> = ({ on, p, tap, children }) => <div style={{ display: "grid", gridTemplateColumns: "22px 1fr", gap: 10, fontSize: 13, lineHeight: 1.45 }}><span style={{ position: "relative", width: 20, height: 20, borderRadius: 4, background: on ? C.accent : "#3B3B42", display: "grid", placeItems: "center" }}>{on ? <Icon d="M4.5 12.5 9.5 17.5 19.5 7" s={15} /> : null}{tap ? <Tap p={p} at={tap} /> : null}</span><span>{children}</span></div>;
const Card: React.FC<{ children: React.ReactNode }> = ({ children }) => <div style={{ display: "grid", gap: 12, padding: 18, borderRadius: 14, background: C.surface }}>{children}</div>;

/** The client portal as it is (web/portal), 390 px wide, drawn at the size asked. p = its own seconds. */
export const Portal: React.FC<{ w: number; p: number }> = ({ w, p }) => {
  const chosen = p > TAP.choose + 0.12, ticked = p > TAP.rights, page = p < TAP.open + 0.12 ? "home" : p < SENT ? "new" : "sent", part = go(p, SENT + 0.15, FULL - SENT - 0.15, 0, 1, both), there = p > THERE;
  const come = page === "home" ? 1 : page === "new" ? go(p, TAP.open + 0.12, 0.25) : go(p, SENT, 0.25);
  return <div style={{ width: 390, transformOrigin: "0 0", scale: String(w / 390), fontFamily: body, color: C.text, fontSize: 14, padding: "58px 16px 0", boxSizing: "border-box", display: "grid", gap: 14 }}>
    <div style={{ display: "flex", alignItems: "center", gap: 10, fontWeight: 600, fontSize: 13, letterSpacing: 2, minHeight: 36 }}><Img src={staticFile("mark.svg")} style={{ width: 24, height: 30 }} />AYAH STUDIO</div>
    <div style={{ display: "grid", gap: 14, opacity: come }}>
      {page === "new" ? <Card>
        <div style={{ fontSize: 20, fontWeight: 600 }}>Send a recitation</div>
        <div style={{ display: "grid", gap: 10, padding: "22px 16px", borderRadius: 12, background: C.raised, textAlign: "center", color: C.soft }}><Btn p={p} tap={TAP.choose}><Icon d="M3.8 4H20.2V20H3.8ZM3.8 8.5H20.2M10 11 15.5 14.2 10 17.4Z" />Choose a video or sound</Btn>{chosen ? `${U.file} · ${U.long} · ${U.size}` : "or drop it here. Up to 5 minutes and 500 MB."}</div>
        {chosen ? <><Field label="Name">{U.title}</Field><Field label="Anything we should know? (optional)" tall hint="For example: which translation, or a word to look at" />
          <Tick on={ticked} p={p} tap={TAP.rights}>I have the right to use this recitation and video, and I agree to the <span style={{ color: C.head, textDecoration: "underline" }}>terms and privacy policy</span>.</Tick>
          <Tick on={false} p={p}>You may use the sound to improve our caption tool. (optional)</Tick></> : null}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}><Btn p={p}>Cancel</Btn><Btn p={p} main off={!ticked} tap={TAP.send}>Send</Btn></div>
      </Card> : <>
        <div style={{ fontSize: 20, fontWeight: 600, lineHeight: 1.3 }}>Assalamu alaikum, {U.name}</div>
        <Btn p={p} main tap={page === "home" ? TAP.open : undefined}><Icon d="M12 5V19M5 12H19" />Send a recitation</Btn>
        {page === "home" ? <div style={{ minHeight: 160, display: "grid", placeContent: "center", justifyItems: "center", gap: 10, padding: 24, borderRadius: 14, background: C.surface, textAlign: "center" }}><span style={{ width: 48, height: 48, borderRadius: 15, background: C.fill, display: "grid", placeItems: "center" }}><Icon d="M3.8 4H20.2V20H3.8ZM3.8 8.5H20.2M10 11 15.5 14.2 10 17.4Z" s={22} c={C.soft} /></span><b style={{ fontSize: 15, fontWeight: 600 }}>Nothing sent yet</b><span style={{ color: C.soft, fontSize: 12 }}>Send your first recitation and we will make the video.</span></div>
          : <>{there ? null : <Card><b style={{ fontWeight: 600 }}>{part < 1 ? `Sending ${Math.floor(part * 100)}%` : "Checking that all of it arrived"}</b><div style={{ height: 6, borderRadius: 3, background: C.fill }}><div style={{ height: 6, borderRadius: 3, width: `${part * 100}%`, background: C.accent }} /></div><span style={{ color: C.soft }}>Keep this page open. If the connection drops, it goes on by itself.</span><Btn p={p}>Stop</Btn></Card>}
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: 14, borderRadius: 14, background: C.surface }}><span style={{ flex: 1, display: "grid", gap: 3 }}><b style={{ fontWeight: 600 }}>{U.title}</b><small style={{ color: C.soft }}>{U.long}</small></span><span style={{ padding: "4px 10px", borderRadius: 8, background: C.fill, color: there ? C.soft : "#E6C47A", fontSize: 12, fontWeight: 600 }}>{there ? "Received" : "Sending"}</span></div></>}
      </>}
    </div>
  </div>;
};
