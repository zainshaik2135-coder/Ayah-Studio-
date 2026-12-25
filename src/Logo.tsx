import React from "react";
import { AbsoluteFill, Easing } from "remotion";
import { CUTOUT, LOGO_H, LOGO_W, NAME_N, NAME_STROKES, ORANGE } from "./logo-paths";
import { C, body, head, logoFont } from "./theme";
import { inOut, mix, p } from "./timeline";

/** The academy logo as vector shapes, sharp at any size. */
export const Logo: React.FC<{ w: number; style?: React.CSSProperties }> = ({ w, style }) => (
  <svg width={w} height={(w * LOGO_H) / LOGO_W} viewBox={`0 0 ${LOGO_W} ${LOGO_H}`} style={{ display: "block", ...style }}>
    <path d={ORANGE} fill="#FF9400" /><path d={CUTOUT} fill={C.cream} />
    <path d={NAME_STROKES} fill="none" stroke="#46742C" strokeWidth="17" /><path d={NAME_N} fill="#46742C" />
    <text x="67" y="765" textLength="894" lengthAdjust="spacing" fontFamily={logoFont} fontWeight="600" fontSize="67" fill="#46742C">QURAN ACADEMY Pvt.Ltd.</text>
  </svg>
);

/** Logo reveal, like a sunrise: sun, then mosque, then name. */
export const Mark: React.FC<{ t: number; at: number; w: number }> = ({ t, at, w }) => {
  const h = (w * LOGO_H) / LOGO_W, sun = p(t, at, at + 0.85), mosque = p(t, at + 0.45, at + 1.25, inOut), name = p(t, at + 0.95, at + 1.7, inOut);
  return (
    <div style={{ position: "relative", width: w, height: h }}>
      <div style={{ position: "absolute", inset: `0 0 ${h * 0.386}px 0`, overflow: "hidden" }}>
        <div style={{ position: "absolute", left: w * (261.5 / 1024), top: h * (93 / 808) + (1 - sun) * h * 0.55, width: w * (484 / 1024), height: w * (484 / 1024), borderRadius: "50%", background: "#FF9400", opacity: mosque < 1 ? 1 : 0 }} />
      </div>
      {/* Cream behind the revealed part, so the mosque reads as cut out of the sun. */}
      <div style={{ position: "absolute", inset: 0, background: C.cream, clipPath: `inset(${mix(73, 1.5, mosque)}% 2% 27% 2%)` }}><Logo w={w} /></div>
      <div style={{ position: "absolute", inset: 0, clipPath: `inset(73% ${mix(100, 0, name)}% 0 0)` }}><Logo w={w} /></div>
    </div>
  );
};

/** Eight-point star lattice in thin lines. */
export const Lattice: React.FC<{ x: number; y: number; color?: string; h?: number }> = ({ x, y, color = "#F3E3CB", h = 1500 }) => {
  const id = `lattice-${color.replace(/\W/g, "")}`;
  return (
    <svg width={2400} height={h} style={{ position: "absolute", left: -240 - x, top: -210 - y }}>
      <defs><pattern id={id} width="180" height="180" patternUnits="userSpaceOnUse"><g fill="none" stroke={color} strokeWidth="2.2">
        <rect x="50" y="50" width="80" height="80" /><rect x="50" y="50" width="80" height="80" transform="rotate(45 90 90)" />
        <path d="M90 0v33.4M90 146.6V180M0 90h33.4M146.6 90H180" /><path d="M0 0l50 50M180 0l-50 50M0 180l50-50M180 180l-50-50" />
      </g></pattern></defs>
      <rect width="2400" height={h} fill={`url(#${id})`} />
    </svg>
  );
};

/** Logo slide: the logo alone, centred. */
export const LogoSlide: React.FC<{ t: number; at: number }> = ({ t, at }) => (
  <AbsoluteFill style={{ background: C.cream, alignItems: "center", justifyContent: "center" }}>
    <div style={{ scale: String(1 + 0.03 * p(t, at, at + 3, (x) => x)) }}><Mark t={t} at={at} w={560} /></div>
  </AbsoluteFill>
);

/** Title slide: wipes up over what is on screen; leaves the same way when `end` is given. */
export const TitleSlide: React.FC<{ t: number; at: number; end?: number; tagline?: string }> = ({ t, at, end, tagline }) => {
  const k = p(t, at, at + 0.55, inOut), q = end ? p(t, end, end + 0.55, inOut) : 0;
  if (k <= 0 || q >= 1) return null;
  const line = p(t, at + 0.45, at + 1.05, inOut);
  return (
    <AbsoluteFill style={{ background: C.green, clipPath: `inset(${(1 - k) * 100}% 0 ${q * 100}% 0)` }}>
      <Lattice x={0} y={(t - at) * 14} color="rgba(255,255,255,0.07)" />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", translate: `0px ${(1 - k) * 160 - q * 160}px` }}>
        <div style={{ display: "flex", gap: 34, overflow: "hidden", padding: "0 20px", fontFamily: head, fontWeight: 700, fontSize: 148, lineHeight: "190px", letterSpacing: "-.035em", color: "#fff" }}>
          {["Teachers", "Portal"].map((w, i) => <span key={w} style={{ display: "inline-block", translate: `0px ${(1 - p(t, at + 0.22 + i * 0.09, at + 0.95 + i * 0.09, Easing.bezier(0.16, 1, 0.3, 1))) * 200}px` }}>{w}</span>)}
        </div>
        <div style={{ width: 150 * line, height: 8, borderRadius: 8, background: C.orange, marginTop: 14 }} />
        {tagline && <div style={{ overflow: "hidden", marginTop: 40 }}><div style={{ fontFamily: body, fontWeight: 500, fontSize: 48, lineHeight: "68px", color: "#F2F5EC", translate: `0px ${(1 - p(t, at + 0.75, at + 1.45)) * 75}px` }}>{tagline}</div></div>}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
