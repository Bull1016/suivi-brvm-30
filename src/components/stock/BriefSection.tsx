import React from "react";
import type { FundamentalsResponse, RatioPosition } from "@/lib/brvm/types";
import { buildBrief } from "../../utils/brief";
import { Section } from "./StockSections";

/** Section "En bref": the main figures of the stock in two or three sentences, written by rules. */
export const BriefSection: React.FC<{ data: FundamentalsResponse; positions?: Record<string, RatioPosition> }> = ({ data, positions }) => {
  const sentences = buildBrief(data, positions);
  if (sentences.length === 0) return null;
  return (
    <Section id="en-bref" title="En bref">
      <div className="space-y-1.5 text-sm font-sans leading-relaxed">
        {sentences.map((sentence) => (
          <p key={sentence}>{sentence}</p>
        ))}
      </div>
      <p className="text-ink/70">Résumé calculé à partir des chiffres de cette page, sans IA ni avis sur le titre.</p>
    </Section>
  );
};
