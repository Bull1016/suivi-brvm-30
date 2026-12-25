import React from "react";
import type { StockNoticesResponse } from "@/lib/brvm/types";
import { useApiResource } from "../../hooks/useApiResource";
import { Section } from "./StockSections";

/** Section "Annonces": passages about the stock in the bulletins (BOC) already analyzed. */
export const NoticesSection: React.FC<{ symbol: string }> = ({ symbol }) => {
  const { data, error, isLoading } = useApiResource<StockNoticesResponse>(
    `/api/brvm30/fundamentals/${encodeURIComponent(symbol)}?view=notices`,
    "Bulletins indisponibles pour le moment."
  );
  return (
    <Section id="annonces" title="Annonces dans les bulletins officiels">
      {isLoading && <p role="status">Lecture des bulletins analysés…</p>}
      {error && <p role="status">{error}</p>}
      {data && (
        <>
          {data.notices.length > 0 ? (
            <ul className="space-y-3">
              {data.notices.map((notice) => (
                <li key={notice.dateCode}>
                  <a href={notice.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center font-bold underline hover:no-underline">
                    Bulletin du {notice.date} (PDF)
                  </a>
                  <ul className="list-disc pl-5 space-y-1">
                    {notice.passages.map((passage) => (
                      <li key={passage}>{passage}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          ) : (
            <p>{data.analyzed > 0 ? "Aucune annonce sur ce titre dans les bulletins analysés." : "Aucun bulletin récent n'a encore été analysé."}</p>
          )}
          <p className="text-ink/80">
            {data.analyzed} bulletin{data.analyzed > 1 ? "s" : ""} analysé{data.analyzed > 1 ? "s" : ""} sur les {data.listed} derniers (onglet BOC). Les
            passages viennent d'une analyse par IA : le PDF fait foi.
          </p>
        </>
      )}
    </Section>
  );
};
