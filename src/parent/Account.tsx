import React from "react";
import { ChevronLeft, Clock, LogOut, Mail, RefreshCw } from "lucide-react";
import { Logo } from "../Logo";
import { C, body, head } from "../theme";
import { inOut, p } from "../timeline";
import { Box } from "../ui/Shell";
import { CODE, PARENT, typedN } from "./engine";
import { StatusBar, press, rise } from "./Ui";

const fld = (on: boolean): React.CSSProperties => ({ border: `1px solid ${on ? "#111" : "#9A9A9A"}`, boxShadow: on ? "0 0 0 1px #111" : "none", borderRadius: 7, background: "#fff", fontSize: 14, color: "#111", display: "flex", alignItems: "center", paddingLeft: 13 });
const Caret = () => <span style={{ width: 1.5, height: 17, background: "#111", marginLeft: 1 }} />;
const Ph: React.FC<{ children: string }> = ({ children }) => <span style={{ color: "#999" }}>{children}</span>;
const Field: React.FC<{ y: number; label: string; text: string; ph: string; on: boolean; dots?: boolean; right?: string }> = ({ y, label, text, ph, on, dots, right }) => (<>
  <Box x={41} y={y} w={308} style={{ fontSize: 14.5, color: "#111", display: "flex", justifyContent: "space-between" }}>{label}{right && <span style={{ color: "#5D5D5D", fontSize: 13.5 }}>{right}</span>}</Box>
  <Box x={41} y={y + 26} w={308} h={36} style={{ ...fld(on), letterSpacing: dots && text ? 2 : 0 }}>{text ? (dots ? "•".repeat(text.length) : text) : on ? "" : <Ph>{ph}</Ph>}{on && <Caret />}</Box>
</>);
const Btn: React.FC<{ y: number; k: number; children: string }> = ({ y, k, children }) => <Box x={41} y={y} w={308} h={36} style={{ background: "#0F0E0E", color: "#fff", borderRadius: 7, display: "grid", placeItems: "center", fontSize: 14, fontWeight: 600, scale: String(1 - k * 0.035) }}>{children}</Box>;
const Paper: React.FC<{ y: number; h: number; children: React.ReactNode }> = ({ y, h, children }) => (
  <Box x={0} y={0} w={390} h={844} style={{ background: "#F8F6F4", fontFamily: body }}><StatusBar />
    <Box x={16} y={y} w={358} h={h} style={{ background: "#FCFCFC", border: "1px solid #E4E2DD", borderRadius: 11, boxShadow: "0 22px 44px -20px rgba(60,45,20,.25)" }} />{children}</Box>
);
const T: React.FC<{ y: number; s?: number; children: React.ReactNode }> = ({ y, s = 24, children }) => <Box x={30} y={y} w={330} style={{ textAlign: "center", fontFamily: head, fontWeight: 700, fontSize: s, lineHeight: 1.2, letterSpacing: "-.025em", color: "#111" }}>{children}</Box>;
const PW = "••••••••••";

export const Create: React.FC<{ t: number; email?: string }> = ({ t, email = PARENT.email }) => (
  <Paper y={204} h={440}>
    <Box x={41} y={222} style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 14, color: "#5D5D5D" }}><ChevronLeft size={16} />Back to sign in</Box>
    <T y={264}>Create your account</T>
    <Field y={319} label="Email" ph="you@example.com" text={email.slice(0, typedN(t, 0.85, 1.6, email.length))} on={t > 0.7 && t < 1.75} />
    <Field y={397} label="Password" ph="" dots text={PW.slice(0, typedN(t, 1.85, 2.55, 10))} on={t >= 1.75 && t < 2.75} />
    <Box x={41} y={467} style={{ fontSize: 12, color: "#5D5D5D" }}>Use at least 8 characters.</Box>
    <Field y={507} label="Confirm password" ph="Re-enter password" dots text={PW.slice(0, typedN(t, 2.85, 3.55, 10))} on={t >= 2.75 && t < 3.95} />
    <Btn y={585} k={press(t, 3.95)}>Create account</Btn>
  </Paper>
);

/** The code page only opens during a real sign-up, so this one is drawn in the style of its neighbours. */
export const Verify: React.FC<{ t: number; email?: string }> = ({ t, email = PARENT.email }) => {
  const n = typedN(t, 1.45, 2.3, 6), b = p(t, 0.45, 0.85) - p(t, 2.2, 2.5, inOut);
  return (
    <Paper y={196} h={434}>
      <Box x={167} y={222} w={56} h={56} style={{ borderRadius: 56, background: C.tint, display: "grid", placeItems: "center" }}><Mail size={26} color={C.green} /></Box>
      <T y={294}>Verify your email</T>
      <Box x={41} y={332} w={308} style={{ textAlign: "center", fontSize: 14, lineHeight: "21px", color: "#5D5D5D" }}>Enter the 6-digit code we sent to<br /><b style={{ color: "#111", fontWeight: 600 }}>{email}</b></Box>
      {CODE.split("").map((c, i) => <Box key={i} x={41 + i * 52.4} y={404} w={46} h={54} style={{ ...fld(i === n && t > 1.3), justifyContent: "center", paddingLeft: 0, fontSize: 23, fontWeight: 600, scale: String(i < n ? 1 : 0.97) }}>{i < n ? c : i === n && t > 1.3 ? <Caret /> : ""}</Box>)}
      <Box x={41} y={478} w={308} style={{ textAlign: "center", fontSize: 13, color: "#5D5D5D" }}>Check your spam folder if you can't find it</Box>
      <Btn y={525} k={press(t, 2.55)}>Verify email</Btn>
      <Box x={41} y={580} w={308} style={{ textAlign: "center", fontSize: 13.5, color: "#4157C9", textDecoration: "underline" }}>Resend code</Box>
      <Box x={12} y={-90 + b * 142} w={366} h={70} style={{ background: "#fff", borderRadius: 20, boxShadow: "0 14px 34px -8px rgba(0,0,0,.3)", display: "flex", alignItems: "center", gap: 12, padding: "0 14px", zIndex: 41, opacity: b > 0.02 ? 1 : 0 }}>
        <div style={{ width: 42, height: 42, borderRadius: 11, background: C.cream, display: "grid", placeItems: "center" }}><Logo w={36} /></div>
        <div><div style={{ fontWeight: 600, fontSize: 14, color: "#111" }}>Al-Noor Attendance Manager</div><div style={{ fontSize: 13.5, color: "#444", marginTop: 3 }}>Your verification code is <b>{CODE}</b></div></div>
      </Box>
    </Paper>
  );
};

export const Approval: React.FC<{ t: number; email?: string }> = ({ t, email = PARENT.email }) => (
  <Box x={0} y={0} w={390} h={844} style={{ background: "linear-gradient(150deg,#ECFDF3,#FFFFFF 34%,#FFFFFF 66%,#EAFBF4)", fontFamily: body }}><StatusBar />
    <Box x={151} y={84} w={88} h={70} style={{ background: C.cream }}><Logo w={88} /></Box>
    <T y={176} s={22}>ALNOOR QURAN ACADEMY</T>
    <Box x={18} y={222} w={354} h={458} style={{ background: "#fff", border: `1px solid ${C.line}`, borderRadius: 18, boxShadow: "0 18px 38px -20px rgba(15,23,42,.28)", textAlign: "center" }}>
      <div style={{ width: 66, height: 66, borderRadius: 66, background: "#FEF3C7", margin: "32px auto 18px", display: "grid", placeItems: "center" }}><Clock size={32} color="#F59E0B" style={{ rotate: `${Math.sin(t * 5) * 6}deg` }} /></div>
      <div style={{ fontFamily: head, fontWeight: 700, fontSize: 20, color: C.ink }}>Awaiting Approval</div>
      <div style={{ fontSize: 14, lineHeight: "22px", color: C.mute, margin: "12px 22px 18px" }}>Your account <b style={{ color: "#1F2937", fontWeight: 600 }}>{email}</b> is pending review. An admin will approve your account and assign you the appropriate role shortly.</div>
      <div style={{ margin: "0 18px", background: "#FFFBEB", border: "1px solid #FDE68A", borderRadius: 12, padding: "15px 13px 17px", textAlign: "left", color: "#B45309", fontSize: 12.6, lineHeight: "25px", whiteSpace: "nowrap" }}>
        <div style={{ fontWeight: 700, fontSize: 12.5, letterSpacing: 0.6 }}>WHAT HAPPENS NEXT?</div>
        {["Admin reviews your account", "You are assigned a role (Teacher or Parent)", "Then press Check Again to enter your portal"].map((l, i) => <div key={l} style={{ ...rise(t, 3.35 + i * 0.3, 8, 0.35) }}>•&nbsp; {l}</div>)}
      </div>
    </Box>
    <Box x={18} y={698} w={188} h={42} style={{ background: C.emerald, color: "#fff", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, fontWeight: 600, fontSize: 14.5, scale: String(1 - press(t, 5.55) * 0.05) }}><RefreshCw size={17} style={{ rotate: `${p(t, 5.55, 6.2, inOut) * 360}deg` }} />Check Again</Box>
    <Box x={216} y={698} w={156} h={42} style={{ border: "1px solid #D9DEE4", background: "#fff", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, fontWeight: 500, fontSize: 14.5, color: "#6B7280" }}><LogOut size={16} />Sign Out</Box>
  </Box>
);

export const SignIn: React.FC<{ t: number }> = ({ t }) => (
  <Paper y={135} h={572}>
    <Box x={150} y={160} w={90} h={71} style={{ background: C.cream }}><Logo w={90} /></Box>
    <T y={256}>Welcome to Al-Noor<br />Attendance Manager</T>
    <Box x={41} y={323} w={308} style={{ textAlign: "center", fontSize: 14, color: "#5D5D5D" }}>Sign in to continue</Box>
    <Box x={41} y={364} w={308} h={36} style={{ border: "1px solid #C9C9C9", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", gap: 9, fontSize: 14, fontWeight: 500, color: "#222" }}><svg width="16" height="16" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.500 0 6.600 1.200 9.100 3.600l6.800-6.800C35.800 2.400 30.300 0 24 0 14.600 0 6.500 5.400 2.600 13.200l7.900 6.200C12.400 13.700 17.700 9.500 24 9.500z" /><path fill="#4285F4" d="M47 24.600c0-1.600-.2-3.100-.4-4.600H24v9h12.900c-.6 3-2.200 5.500-4.800 7.200l7.700 6C44.400 38 47 32 47 24.600z" /><path fill="#FBBC05" d="M10.500 28.600a14.500 14.500 0 010-9.200l-7.900-6.200a24 24 0 000 21.600l7.900-6.200z" /><path fill="#34A853" d="M24 48c6.500 0 11.900-2.100 15.900-5.800l-7.700-6c-2.200 1.500-4.900 2.300-8.200 2.300-6.300 0-11.600-4.200-13.500-9.900l-7.900 6.200C6.500 42.600 14.600 48 24 48z" /></svg>Continue with Google</Box>
    <Box x={41} y={427} w={308} h={1} style={{ background: "#DDD" }} /><Box x={177} y={418} w={36} style={{ background: "#FCFCFC", textAlign: "center", fontSize: 13, color: "#777" }}>or</Box>
    <Field y={459} label="Email" ph="you@example.com" text={PARENT.email.slice(0, typedN(t, 0.7, 1.3, PARENT.email.length))} on={t > 0.6 && t < 1.45} />
    <Field y={537} label="Password" right="Forgot password?" ph="••••••••" dots text={PW.slice(0, typedN(t, 1.55, 2.1, 10))} on={t >= 1.45 && t < 2.35} />
    <Btn y={615} k={press(t, 2.35)}>Sign in</Btn>
    <Box x={41} y={669} w={308} style={{ textAlign: "center", fontSize: 14, color: "#5D5D5D" }}>New here? <span style={{ color: "#4157C9", textDecoration: "underline" }}>Create an account</span></Box>
  </Paper>
);
