// "See it as the charity sees it": the review desk renders the charity's own dashboard and wallet page for one
// application, read-only. The server lets admins read those pages (GET only); every action stays with the charity's
// own sign-in and wallet, and in this mode every control on the page is switched off as well.
import { createContext, useContext } from "react";
import { Link } from "react-router-dom";

const ViewAs = createContext<string | null>(null);
export const ViewAsProvider = ViewAs.Provider;
/** The application being viewed as its charity, or null on the charity's own pages. */
export const useViewAs = () => useContext(ViewAs);

/** The strip across the top while viewing as a charity. */
export const ViewAsBanner = ({ id, name }: { id: string; name: string }) => (
  <div className="sticky top-0 z-50 flex flex-wrap items-center justify-between gap-3 bg-ed-ink px-6 py-3 text-[14px] text-ed-bg md:px-[6.6%]">
    <span><span className="font-editorial text-[18px] italic">Viewing as {name}.</span> Read-only: buttons are off, and nothing you do here reaches the charity.</span>
    <Link to={`/admin/applications/${id}`} className="text-ed-bg underline underline-offset-4">← Back to its file</Link>
  </div>
);

/** Switches off every button, input and wallet control inside (links still work, so you can move around). */
export const ReadOnly = ({ on, children }: { on: boolean; children: React.ReactNode }) =>
  on ? <fieldset disabled className="contents">{children}</fieldset> : <>{children}</>;
