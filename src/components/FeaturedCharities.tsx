import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { smallCaps } from "@/components/site/SiteHeader";
import { ArrowLink } from "@/components/site/editorial";
import { Section, SectionHead } from "@/components/home/ui";
import VerifiedBy from "@/components/VerifiedBy";

const LABELS: Record<string, string> = {
  education: "Education", health: "Health", environment: "Environment", humanitarian: "Humanitarian",
  animals: "Animals", arts_culture: "Arts & Culture", community: "Community", religious: "Religious", other: "Other",
};

/** The live directory on the homepage, set as a ruled index: approved charities only, newest first. */
const FeaturedCharities = () => {
  const { data, isLoading } = useQuery({ queryKey: ["featured-charities"], queryFn: () => api.charities(6) });
  const list = Array.isArray(data) ? data : [];
  return (
    <Section id="charities">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <SectionHead eyebrow="The charities" title="Charities you can give to today." />
        {list.length > 0 && <ArrowLink to="/donate">See every charity</ArrowLink>}
      </div>
      {isLoading ? (
        <p className="m-0 font-editorial text-[22px] italic text-ed-muted">Loading the charities…</p>
      ) : list.length === 0 ? (
        <div className="flex flex-wrap items-end justify-between gap-6 border-y border-ed-line py-8">
          <div className="flex max-w-[620px] flex-col gap-2">
            <p className="m-0 font-editorial text-[30px]">The first charities are in review.</p>
            <p className="m-0 text-[16px] leading-[1.65] text-ed-muted">
              Charities appear here the moment they’re approved. If you run one, the application takes about twenty minutes,
              plus business verification.
            </p>
          </div>
          <ArrowLink to="/apply">List your charity</ArrowLink>
        </div>
      ) : (
        <ol className="m-0 list-none p-0">
          {list.map((c, i) => (
            <li key={c.id} className="grid gap-x-8 gap-y-2 border-t border-ed-line py-7 last:border-b md:grid-cols-[60px_minmax(0,4fr)_minmax(0,5fr)_auto] md:items-baseline">
              <span className="font-editorial text-[22px] italic text-ed-brand">{String(i + 1).padStart(2, "0")}</span>
              <div>
                <p className={`m-0 ${smallCaps} text-ed-muted`}>{LABELS[c.category] ?? c.category}</p>
                <h3 className="m-0 mt-1 font-editorial text-[34px] leading-[1.05]">{c.organization_name}</h3>
              </div>
              <div>
                <p className="m-0 line-clamp-3 max-w-[520px] text-[16px] leading-[1.65] text-[#3A352F]">{c.mission_statement}</p>
                <VerifiedBy charity={c} />
              </div>
              <Link to={`/donate?charity=${encodeURIComponent(c.id)}`} className="text-[16px] font-medium text-ed-brand underline decoration-1 underline-offset-[5px]">Give →</Link>
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
};

export default FeaturedCharities;
