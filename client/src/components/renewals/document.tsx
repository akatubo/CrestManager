import type { RenewalDocument } from "@shared/renewal";

export const DocumentView = ({ document }: { document: RenewalDocument }) => (
  <article className="space-y-4 text-sm leading-relaxed">
    <h2 className="text-lg font-bold">{document.title}</h2>
    {document.sections.map((section) => <section key={section.heading}><h3 className="font-semibold">{section.heading}</h3>{section.lines.map((line, i) => <p key={i} className="break-words">{line}</p>)}</section>)}
  </article>
);
