export interface ContentSection {
  id: string;
  title: string;
  paragraphs: string[];
}

export function ContentPage({ title, description, sections, updated }: {
  title: string;
  description: string;
  sections: ContentSection[];
  updated?: string;
}) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:py-14">
      <header className="border-b border-neutral-200 pb-8">
        <h1 className="text-4xl font-bold tracking-tight">{title}</h1>
        <p className="mt-4 text-lg leading-8 text-neutral-600">{description}</p>
        {updated ? <p className="mt-3 text-sm text-neutral-600">{updated}</p> : null}
      </header>
      <div className="mt-2 space-y-8">
        {sections.map((section) => (
          <section key={section.id} id={section.id} className="scroll-mt-24 border-b border-neutral-200 py-8 first:pt-8">
            <h2 className="text-xl font-semibold tracking-tight">{section.title}</h2>
            <div className="mt-3 space-y-3">
              {section.paragraphs.map((paragraph) => (
                <p key={paragraph} className="leading-7 text-neutral-700">{paragraph}</p>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
