import { Fragment, type ReactNode } from "react";
import { Link, NavLink, useParams } from "react-router-dom";
import terms from "../../docs/legal/terms.md?raw";
import donations from "../../docs/legal/donation-and-fee-disclosure.md?raw";
import c4c from "../../docs/legal/c4c-token-disclosure.md?raw";
import charities from "../../docs/legal/charity-listing-agreement.md?raw";
import privacy from "../../docs/legal/privacy.md?raw";
import SitePage from "@/components/site/SitePage";
import { wrap } from "@/components/site/editorial";
import NotFound from "./NotFound";

/** The legal documents, rendered from docs/legal so there is one copy of the text. */
const DOCS = [
  { slug: "terms", label: "Terms of Use", md: terms },
  { slug: "donations", label: "How your donation works", md: donations },
  { slug: "c4c", label: "C4C, the lock and Founder Passes", md: c4c },
  { slug: "charities", label: "Charity Listing Agreement", md: charities },
  { slug: "privacy", label: "Privacy", md: privacy },
];

const fill = (md: string) =>
  md.replace(/\[OPERATOR\]/g, "Crypto 4 A Cause Foundation").replace(/\[DATE\]/g, "December 3, 2026").replace(/ \(draft\)/g, "");

/** Inline markdown: **bold**, `code`, [text](url). */
function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)]+)\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1]) out.push(<strong key={m.index}>{m[1]}</strong>);
    else if (m[2]) out.push(<code key={m.index} className="break-all font-mono text-[0.85em]">{m[2]}</code>);
    else if (m[3]) out.push(<a key={m.index} href={m[4]}>{m[3]}</a>);
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Block markdown for these documents: headings, paragraphs, bullet and numbered lists. */
function render(md: string): ReactNode[] {
  const blocks: ReactNode[] = [];
  const lines = fill(md).split("\n");
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    if (h) {
      const level = h[1].length;
      const cls = level === 1 ? "m-0 font-editorial text-[52px] font-normal leading-[0.98] tracking-[-0.02em] md:text-[72px]" : "mb-0 mt-8 border-t border-ed-line pt-6 font-editorial text-[30px] font-normal leading-tight";
      blocks.push(level === 1 ? <h1 key={i} className={cls}>{inline(h[2])}</h1> : <h2 key={i} className={cls}>{inline(h[2])}</h2>);
      i++;
      continue;
    }
    const listRe = /^(\s*)(-|\d+\.)\s+(.*)$/;
    if (listRe.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items: string[] = [];
      while (i < lines.length && lines[i].trim()) {
        const lm = listRe.exec(lines[i]);
        if (lm) items.push(lm[3]);
        else items[items.length - 1] += " " + lines[i].trim();
        i++;
      }
      const List = ordered ? "ol" : "ul";
      blocks.push(
        <List key={i} className={`m-0 flex flex-col gap-2 pl-6 text-[17px] leading-[1.7] text-[#3A352F] marker:text-ed-brand ${ordered ? "list-decimal" : "list-disc"}`}>
          {items.map((it, k) => <li key={k}>{inline(it)}</li>)}
        </List>,
      );
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^#{1,3}\s/.test(lines[i]) && !listRe.test(lines[i])) para.push(lines[i++].trim());
    const text = para.join(" ");
    blocks.push(
      /^_.*_$/.test(text)
        ? <p key={i} className="m-0 text-[13px] text-ed-muted">{inline(text.slice(1, -1))}</p>
        : <p key={i} className="m-0 text-[17px] leading-[1.7] text-[#3A352F]">{inline(text)}</p>,
    );
  }
  return blocks;
}

const Legal = () => {
  const { doc = "terms" } = useParams();
  const current = DOCS.find((d) => d.slug === doc);
  if (!current) return <NotFound />;
  return (
    <SitePage>
      <div className={`${wrap} grid gap-12 pb-24 pt-14 md:grid-cols-12 md:gap-8 md:pt-20`}>
        <nav aria-label="Legal documents" className="flex flex-col self-start border-t border-ed-ink md:sticky md:top-8 md:col-span-3">
          <p className="m-0 py-4 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">The fine print</p>
          {DOCS.map((d) => (
            <NavLink
              key={d.slug}
              to={`/legal/${d.slug}`}
              className={({ isActive }) => `border-t border-ed-line py-3 font-editorial text-[21px] no-underline ${isActive ? "italic text-ed-brand" : "text-ed-ink hover:text-ed-brand"}`}
            >
              {d.label}
            </NavLink>
          ))}
        </nav>
        <article className="flex min-w-0 max-w-[760px] flex-col gap-5 md:col-span-8 md:col-start-5">
          <p className="m-0 border-l-2 border-ed-brand pl-4 font-editorial text-[18px] italic text-ed-muted">
            Draft under legal review. Details in brackets are being finalized. <Link to="/">Back to home</Link>
          </p>
          {render(current.md).map((b, k) => <Fragment key={k}>{b}</Fragment>)}
        </article>
      </div>
    </SitePage>
  );
};

export default Legal;
