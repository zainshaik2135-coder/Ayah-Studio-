import React from "react";
import { C, body, head } from "../theme";
import { EMAIL, EMAIL_T, PASS_LEN, PASS_T, p, typed } from "../timeline";
import { Logo } from "../Logo";
import { Box } from "./Shell";

const field = (on: boolean): React.CSSProperties => ({ border: `1px solid ${on ? "#111" : "#9A9A9A"}`, boxShadow: on ? "0 0 0 1px #111" : "none", borderRadius: 6, background: "#fff", fontSize: 14, color: "#111", display: "flex", alignItems: "center", paddingLeft: 13 });
const Caret: React.FC<{ on: boolean }> = ({ on }) => <span style={{ width: 1.5, height: 17, background: "#111", marginLeft: 1, opacity: on ? 1 : 0 }} />;

export const Login: React.FC<{ t: number }> = ({ t }) => {
  const e = typed(t, EMAIL_T, EMAIL.length), w = typed(t, PASS_T, PASS_LEN);
  const k = p(t, 3.85, 4.5);
  const onE = t > 4.75 && t < 6.1, onP = t >= 6.1 && t < 7.1;
  const press = p(t, 7.05, 7.12) - p(t, 7.14, 7.3);
  return (
    <div style={{ position: "absolute", inset: 0, fontFamily: body, translate: `0px ${(1 - k) * 90}px`, opacity: 1 }}>
      <Box x={456} y={88} w={424} h={576} style={{ background: "#fff", border: "1px solid #E4E2DD", borderRadius: 10, boxShadow: "0 24px 50px -18px rgba(60,45,20,.22)" }} />
      <Box x={456} y={211} w={424} style={{ textAlign: "center", fontFamily: head, fontWeight: 700, fontSize: 25, lineHeight: "28px", letterSpacing: "-.02em", color: "#111" }}>Welcome to Al-Noor Attendance<br />Manager</Box>
      <Box x={456} y={275} w={424} style={{ textAlign: "center", fontSize: 14, color: "#666" }}>Sign in to continue</Box>
      <Box x={481} y={317} w={374} h={36} style={{ border: "1px solid #C9C9C9", borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, fontSize: 14, fontWeight: 500, color: "#222" }}>
        <svg width="16" height="16" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.2C12.4 13.7 17.7 9.5 24 9.5z" /><path fill="#4285F4" d="M47 24.6c0-1.6-.2-3.1-.4-4.6H24v9h12.9c-.6 3-2.2 5.5-4.8 7.2l7.7 6C44.4 38 47 32 47 24.6z" /><path fill="#FBBC05" d="M10.5 28.6a14.5 14.5 0 010-9.2l-7.9-6.2a24 24 0 000 21.6l7.9-6.2z" /><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.2 1.5-4.9 2.3-8.2 2.3-6.3 0-11.6-4.2-13.5-9.9l-7.9 6.2C6.5 42.6 14.6 48 24 48z" /></svg>
        Continue with Google
      </Box>
      <Box x={481} y={377} w={374} h={1} style={{ background: "#DDD" }} />
      <Box x={650} y={368} w={36} style={{ background: "#fff", textAlign: "center", fontSize: 12.5, color: "#777" }}>or</Box>
      <Box x={481} y={403} style={{ fontSize: 14, color: "#222" }}>Email</Box>
      <Box x={481} y={429} w={374} h={36} style={field(onE)}>{e ? EMAIL.slice(0, e) : onE ? "" : <span style={{ color: "#999" }}>you@example.com</span>}<Caret on={onE} /></Box>
      <Box x={481} y={481} style={{ fontSize: 14, color: "#222" }}>Password</Box>
      <Box x={655} y={481} w={200} style={{ fontSize: 14, color: "#666", textAlign: "right" }}>Forgot password?</Box>
      <Box x={481} y={507} w={374} h={36} style={{ ...field(onP), letterSpacing: 2 }}>{w ? "•".repeat(w) : onP ? "" : <span style={{ color: "#999" }}>••••••••</span>}<Caret on={onP} /></Box>
      <Box x={481} y={559} w={374} h={36} style={{ background: "#0E0E0E", color: "#fff", borderRadius: 6, display: "grid", placeItems: "center", fontSize: 14, fontWeight: 600, scale: String(1 - press * 0.03) }}>Sign in</Box>
      <Box x={456} y={620} w={424} style={{ textAlign: "center", fontSize: 14, color: "#666" }}>New here? <span style={{ color: "#4157C9", textDecoration: "underline" }}>Create an account</span></Box>
      <Box x={617} y={113} w={102} h={81} style={{ background: C.cream, borderRadius: 6 }}><Logo w={102} /></Box>
    </div>
  );
};
