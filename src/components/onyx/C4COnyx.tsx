// The homepage's opening four sections, from the Onyx Office design file C4C-Site.dc.html (owner's design): the template
// set as JSX over the design's own engine (c4cOnyxEngine.ts, unchanged). Copy and links are the live site's; the
// Bitcoin card carries the current wording. Element nesting matters to the engine (it measures the hero layer, the
// root, [data-avoid] text, [data-root-target] photos, [data-root-stop] and the [data-garden] checklist), so keep it.
import type { CSSProperties } from "react";
import { Link, NavLink } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { C4COnyxEngine } from "./c4cOnyxEngine";
import table from "@/assets/photos/table.webp";
import letter from "@/assets/photos/letter.webp";
import ledger from "@/assets/photos/ledger.webp";
import soil from "@/assets/photos/soil.webp";
import crate from "@/assets/photos/crate.webp";
import door from "@/assets/photos/door.webp";
import "./onyx-c4c.css";

export type OnyxTheme = "Photo" | "Paper" | "Ink";
export const ONYX_THEMES: OnyxTheme[] = ["Photo", "Paper", "Ink"];

const SERIF = "'Instrument Serif', Georgia, serif";
const MONO = "'IBM Plex Mono', ui-monospace, monospace";
const navLink = (fg: string): CSSProperties => ({ fontSize: 13, fontWeight: 400, letterSpacing: "0.22em", textTransform: "uppercase", color: fg, textDecoration: "none" });
const folio = (c: string): CSSProperties => ({ fontFamily: MONO, fontSize: 11, letterSpacing: "0.12em", textTransform: "uppercase", color: c });

/** Sign in, or the account's home once signed in (as the site header does). Sign out lives on the account pages, so the
 *  header keeps the design's three links a side. */
const Account = ({ fg }: { fg: string }) => {
  const { user, loading } = useAuth();
  if (loading) return null;
  const label = !user ? "Sign in" : user.home === "/admin" ? "Review desk" : user.home ? "Dashboard" : "Account";
  return <NavLink to={!user ? "/auth" : user.home ?? "/auth"} style={navLink(fg)}>{label}</NavLink>;
};

const WAYS = [
  { img: ledger, alt: "An open ledger, a fountain pen and tied envelopes on linen", ratio: "1 / 1", pad: 40, title: "USDC", body: "Waits in a public contract under the charity’s wallet. The charity receives 97.5% when it claims, or 98% with a million C4C locked." },
  { img: soil, alt: "An elder hands a seedling in soil to a child in a community garden", ratio: "928 / 1152", pad: 104, title: "Bitcoin, two ways", body: "The charity chooses: kept as Bitcoin in its own two-key vault, or converted to dollars on arrival. A vault takes Bitcoin from any wallet, exchange or Cash App; a conversion is sent from your own wallet. 2.5% supports the platform either way." },
  { img: crate, alt: "A young man carries a crate of vegetables through a food bank", ratio: "874 / 1098", pad: 0, title: "C4C", body: "Our community token goes straight to the charity’s wallet, with no fee taken at all." },
];
const CHECKS = ["Your payout wallet, proven by signature", "Business verification with Sumsub", "US charities: listed by the IRS as tax-exempt", "Approved by our reviewer"];

type Props = { theme: OnyxTheme; onTheme: (t: OnyxTheme) => void };

export default class C4COnyx extends C4COnyxEngine {
  declare props: Props;

  render() {
    const v = this.renderVals();
    const { theme, onTheme } = this.props;
    const fg = v.fg as string, sFg = v.sFg as string, sMuted = v.sMuted as string, sRule = v.sRule as string;
    const p17 = (c: string, m: string): CSSProperties => ({ margin: m, fontSize: 17, lineHeight: 1.6, color: c });
    return (
      <div className="ox-root" style={{ position: "relative", minHeight: "100cqh", background: v.bg, fontFamily: "'Instrument Sans', system-ui, sans-serif", color: fg, overflowX: "hidden" }}>
        {v.isPhoto && (
          <div aria-hidden="true" style={{ position: "absolute", top: 0, left: 0, right: 0, height: v.photoH, zIndex: 0, overflow: "hidden" }}>
            <img src={table} alt="" fetchPriority="high" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", objectPosition: "50% 58%" }} />
            <div style={{ position: "absolute", inset: 0, background: "rgba(20, 14, 8, 0.14)" }} />
            <div style={{ position: "absolute", inset: 0, background: "linear-gradient(90deg, rgba(20, 14, 8, 0.42) 0%, rgba(20, 14, 8, 0.08) 52%, rgba(20, 14, 8, 0.22) 100%)" }} />
            <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(20, 14, 8, 0.18) 0%, rgba(20, 14, 8, 0) 22%, rgba(20, 14, 8, 0) 62%, rgba(20, 14, 8, 0.32) 100%)" }} />
          </div>
        )}
        <header style={{ position: "relative", zIndex: 2 }}>
          <div style={{ maxWidth: 1440, margin: "0 auto", padding: "0 6.6%" }}>
            <nav aria-label="Main" className="ox-nav" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 24, flexWrap: "wrap", padding: "28px 0", borderBottom: `1px solid ${v.rule}` }}>
              <div className="ox-side" style={{ flex: "1 1 0", minWidth: 240, display: "flex", alignItems: "center", gap: 48, flexWrap: "wrap" }}>
                <NavLink to="/donate" style={navLink(fg)}>Give</NavLink>
                <NavLink to="/govern" style={navLink(fg)}>Grants</NavLink>
                <NavLink to="/lock" style={navLink(fg)}>Lock C4C</NavLink>
              </div>
              <Link to="/" className="ox-logo" aria-label="Crypto 4 A Cause, home" style={{ display: "inline-flex", alignItems: "center", fontFamily: SERIF, fontSize: 40, lineHeight: 1, letterSpacing: "-0.01em", color: fg, textDecoration: "none" }}>
                <span aria-hidden="true" style={{ position: "relative", display: "inline-block", flex: "none", height: 34, width: v.logoW, marginRight: v.logoGap, opacity: v.logoO, transition: "width 0.9s cubic-bezier(0.2, 0.7, 0.2, 1), margin-right 0.9s cubic-bezier(0.2, 0.7, 0.2, 1), opacity 0.8s ease 0.15s" }}>
                  <svg viewBox="-34 -1 68 102" style={{ position: "absolute", left: 0, top: 0, width: 23, height: 34, overflow: "visible" }} fill="currentColor"><path d={v.logoInkD} /></svg>
                  <svg className={v.logoGlow} viewBox="-34 -1 68 102" style={{ position: "absolute", left: 0, top: 0, width: 23, height: 34, overflow: "visible", color: v.logoMintCol, transition: "color 1.3s ease" }} fill="currentColor"><path d={v.logoMintD} /></svg>
                </span>
                Crypto 4 A Cause
              </Link>
              <div className="ox-side" style={{ flex: "1 1 0", minWidth: 240, display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 48, flexWrap: "wrap" }}>
                <NavLink to="/apply" style={navLink(fg)}>For charities</NavLink>
                <NavLink to="/founders" style={navLink(fg)}>Founders</NavLink>
                <Account fg={fg} />
              </div>
            </nav>
          </div>
        </header>
        <main style={{ position: "relative", zIndex: 1 }}>
          <section className="ox-hero" style={{ position: "relative", minHeight: "clamp(680px, calc(100cqh - 97px), 860px)", boxSizing: "border-box", maxWidth: 1440, margin: "0 auto", padding: "48px 6.6% 112px", display: "flex", flexDirection: "column", justifyContent: "center" }}>
            <div aria-hidden="true" style={{ position: "absolute", top: 0, bottom: 0, left: "calc(50% - 50cqw)", width: "100cqw", pointerEvents: "none", zIndex: 0 }}>
              <canvas ref={v.canvasRef} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block", transformOrigin: v.swayOrigin }} />
            </div>
            <div ref={v.anchorRef} className="ox-anchor" aria-hidden="true" style={{ position: "absolute", zIndex: 0, top: 56, right: "5%", width: "min(40cqw, clamp(420px, calc((100cqh - 323px) * 0.8), 520px))", aspectRatio: "480 / 600" }} />
            <div style={{ position: "relative", zIndex: 1, maxWidth: 760, display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 32 }}>
              <h1 style={{ margin: 0, fontFamily: SERIF, fontWeight: 400, fontSize: "clamp(64px, 8.9cqw, 128px)", lineHeight: 0.92, letterSpacing: "-0.02em", color: fg }}>Give to causes<br />you can check<br />for yourself.</h1>
              <p style={{ margin: 0, maxWidth: 420, fontFamily: SERIF, fontStyle: "italic", fontSize: 18, lineHeight: 1.45, color: v.muted }}>Supper at a community kitchen. On this platform, every gift waits under the charity’s own wallet until the charity claims it.</p>
              <Link to="/donate" style={{ marginTop: 8, fontSize: 17, fontWeight: 500, color: fg, textDecoration: "underline", textUnderlineOffset: 7, textDecorationThickness: 1, textDecorationColor: v.ctaLine }}>Choose a charity →</Link>
            </div>
            <button type="button" className="rp" onClick={v.replay} aria-label="Replay the flower" title="Replay" style={{ position: "absolute", zIndex: 2, left: "calc(6.6% - 10px)", bottom: 18, width: 32, height: 32, margin: 0, padding: 0, border: 0, background: "none", color: fg, opacity: 0.26, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="0.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9.7 3.3A4.3 4.3 0 1 0 10.3 6.6" /><path d="M10.1 1.2V3.6H7.7" /></svg>
            </button>
            <div role="group" aria-label="Page style" className="ox-themes" style={{ ...folio(fg), position: "absolute", zIndex: 2, left: "calc(6.6% + 30px)", bottom: 20, display: "flex", gap: 18 }}>
              {ONYX_THEMES.map((t) => (
                <button key={t} type="button" aria-pressed={theme === t} onClick={() => onTheme(t)}>{t}</button>
              ))}
            </div>
          </section>
          <div style={{ position: "relative", background: v.sBg, color: sFg }}>
            <canvas ref={v.rootsRef} aria-hidden="true" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block", pointerEvents: "none", zIndex: 0 }} />
            <canvas ref={v.rootsAccRef} aria-hidden="true" style={{ position: "absolute", left: 0, top: 0, width: "100%", height: 0, display: "block", pointerEvents: "none", zIndex: 0 }} />
            <section style={{ position: "relative", zIndex: 1, maxWidth: 1440, margin: "0 auto", boxSizing: "border-box", padding: "0 6.6%" }}>
              <div className="ox-essay" style={{ padding: "120px 0 136px", display: "grid", gridTemplateColumns: "repeat(12, minmax(0, 1fr))", columnGap: 24, alignItems: "start" }}>
                <div data-avoid="" style={{ gridColumn: "1 / span 4", display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
                  <div style={folio(sMuted)}>On giving directly</div>
                  <div style={{ marginTop: 32, fontFamily: SERIF, fontWeight: 400, fontSize: "clamp(104px, 10.4cqw, 150px)", lineHeight: 0.82, letterSpacing: "-0.035em", color: sFg }}>97.5<span style={{ fontSize: "0.43em", fontStyle: "italic", verticalAlign: "top", marginLeft: 4 }}>%</span></div>
                  <p style={{ margin: "28px 0 0", maxWidth: 320, fontFamily: SERIF, fontStyle: "italic", fontSize: 19, lineHeight: 1.4, color: sMuted }}>of every USDC and Bitcoin gift reaches the charity. Gifts in C4C arrive whole.</p>
                </div>
                <div data-avoid="" style={{ gridColumn: "5 / span 4", paddingTop: 43, display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
                  <p style={{ margin: 0, fontFamily: SERIF, fontWeight: 400, fontSize: "clamp(24px, 2.2cqw, 30px)", lineHeight: 1.24, letterSpacing: "-0.005em", color: sFg }}><span style={{ fontStyle: "italic" }}>A</span> gift should travel the way a letter does: from your hand to theirs, sealed, with nothing taken out on the way that you didn’t agree to.</p>
                  <p style={p17(sMuted, "32px 0 0")}>Every charity here proves its wallet and its paperwork before it can receive anything. US charities are checked against the IRS list of tax-exempt organizations. Your gift then waits under the charity’s wallet until the charity claims it, and the 2.5% that runs the platform is taken only at that moment.</p>
                  <p style={p17(sFg, "20px 0 0")}>We never hold the money. Neither does anyone else.</p>
                </div>
                <figure data-avoid="" style={{ gridColumn: "9 / span 3", margin: 0, paddingTop: 43 }}>
                  <img src={letter} alt="A woman reading a handwritten letter by a window" loading="lazy" style={{ display: "block", width: "100%", aspectRatio: "874 / 1098", height: "auto", objectFit: "cover" }} />
                  <figcaption style={{ marginTop: 12, fontFamily: SERIF, fontStyle: "italic", fontSize: 16, lineHeight: 1.4, color: sMuted }}>A letter, read twice.</figcaption>
                </figure>
              </div>
            </section>
            <section style={{ position: "relative", zIndex: 1, maxWidth: 1440, margin: "0 auto", boxSizing: "border-box", padding: "0 6.6%" }}>
              <div className="ox-ways-pad" style={{ borderTop: `1px solid ${sRule}`, padding: "120px 0 136px", position: "relative" }}>
                <div data-avoid="" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", maxWidth: 680, position: "relative" }}>
                  <h2 style={{ margin: 0, fontFamily: SERIF, fontWeight: 400, fontSize: "clamp(52px, 5cqw, 72px)", lineHeight: 0.98, letterSpacing: "-0.015em", color: sFg }}>Three ways to give</h2>
                </div>
                <div className="ox-ways" style={{ marginTop: 136, display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", columnGap: 24, alignItems: "start" }}>
                  {WAYS.map((w) => (
                    <div key={w.title} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", paddingTop: w.pad }}>
                      <img data-root-target="" src={w.img} alt={w.alt} loading="lazy" style={{ display: "block", width: "88%", aspectRatio: w.ratio, height: "auto", objectFit: "cover" }} />
                      <div data-avoid="" style={{ marginTop: 32, display: "flex", flexDirection: "column", alignItems: "flex-start", paddingRight: "12%" }}>
                        <h3 style={{ margin: 0, fontFamily: SERIF, fontWeight: 400, fontSize: 30, lineHeight: 1.1, color: sFg }}>{w.title}</h3>
                        <p style={{ margin: "16px 0 0", fontSize: 16, lineHeight: 1.6, color: sMuted }}>{w.body}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>
            <section id="how-it-works" data-root-stop="" className="ox-charities" style={{ position: "relative", zIndex: 1, display: "grid", gridTemplateColumns: "minmax(0, 46fr) minmax(0, 54fr)", alignItems: "stretch" }}>
              <canvas ref={v.fieldRef} aria-hidden="true" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block", pointerEvents: "none", zIndex: 0 }} />
              <figure style={{ position: "relative", zIndex: 1, margin: 0, display: "flex", flexDirection: "column", minWidth: 0, background: v.sBg }}>
                <img src={door} alt="The green door of a neighborhood clinic in morning light" loading="lazy" style={{ display: "block", width: "100%", flex: "1 1 auto", minHeight: 640, height: 0, objectFit: "cover", objectPosition: "50% 50%" }} />
                <figcaption style={{ padding: "12px 24px 0 6.6cqw", fontFamily: SERIF, fontStyle: "italic", fontSize: 16, lineHeight: 1.4, color: sMuted }}>A clinic door, early morning.</figcaption>
              </figure>
              <div data-garden-col="" className="ox-garden" style={{ position: "relative", zIndex: 1, boxSizing: "border-box", padding: "120px 6.6cqw 136px 72px", display: "flex", flexDirection: "column", alignItems: "flex-start", minWidth: 0 }}>
                <div style={folio(sMuted)}>For charities</div>
                <h2 style={{ margin: "24px 0 0", fontFamily: SERIF, fontWeight: 400, fontSize: "clamp(52px, 5.3cqw, 76px)", lineHeight: 0.98, letterSpacing: "-0.015em", color: sFg }}>Only your wallet<br />can claim it.</h2>
                <p data-garden-p="" style={{ ...p17(sMuted, "40px 0 0"), maxWidth: 470 }}>Listing is free. Donations wait for you in a public contract, and you claim them when you’re ready. You sign; we pay the network fee. Bitcoin can stay Bitcoin, in a vault only your key and ours can open together.</p>
                <ul data-garden="" style={{ listStyle: "none", margin: "40px 0 0", padding: 0, width: "100%", borderTop: `1px solid ${sRule}` }}>
                  {CHECKS.map((c) => (
                    <li key={c} style={{ padding: "16px 0", borderBottom: `1px solid ${sRule}`, fontFamily: SERIF, fontWeight: 400, fontSize: 21, lineHeight: 1.3, color: sFg }}><span>{c}</span></li>
                  ))}
                </ul>
                <Link to="/apply" style={{ marginTop: 36, fontSize: 17, fontWeight: 500, color: sFg, textDecoration: "underline", textUnderlineOffset: 6, textDecorationThickness: 1, textDecorationColor: v.sLine }}>Apply to be listed →</Link>
              </div>
            </section>
          </div>
        </main>
      </div>
    );
  }
}
