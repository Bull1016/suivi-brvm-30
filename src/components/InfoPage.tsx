import React from "react";
import { ArrowLeft } from "lucide-react";
import { ThemeToggle } from "./ThemeToggle";

/** One section of an information page. */
export type InfoTopic = { title: string; points: React.ReactNode[] };

/** Static page made of titled lists: method, community rules, privacy. */
export const InfoPage: React.FC<{ title: string; intro: string; topics: InfoTopic[]; back?: { href: string; label: string } }> = ({
  title,
  intro,
  topics,
  back = { href: "/", label: "Retour au tableau" },
}) => {
  React.useEffect(() => {
    document.title = `${title} | Suivi BRVM 30`;
  }, [title]);
  return (
    <div className="min-h-screen bg-paper text-ink font-sans antialiased pb-12">
      <main className="max-w-3xl mx-auto px-4 sm:px-6 pt-6 space-y-5">
        <div className="flex items-center justify-between gap-2 font-mono text-xs">
          <a href={back.href} className="inline-flex min-h-[44px] items-center gap-1 underline hover:no-underline">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            {back.label}
          </a>
          <ThemeToggle />
        </div>
        <h1 className="text-2xl font-black uppercase">{title}</h1>
        <p>{intro}</p>
        {topics.map((topic) => (
          <section key={topic.title} className="bg-white border-2 border-ink shadow-[3px_3px_0px_var(--color-ink)] p-4 sm:p-5 space-y-2">
            <h2 className="text-sm font-black uppercase tracking-wider">{topic.title}</h2>
            <ul className="list-disc pl-5 space-y-2 text-sm leading-relaxed">
              {topic.points.map((point, index) => (
                <li key={index}>{point}</li>
              ))}
            </ul>
          </section>
        ))}
      </main>
    </div>
  );
};
