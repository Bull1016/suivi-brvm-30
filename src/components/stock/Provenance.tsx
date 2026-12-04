import React from "react";
import { PROVENANCE_LABELS, type Provenance } from "../../utils/fundamentalsFormat";

const STYLES: Record<Provenance, string> = {
  sika: "border-sky-700 text-sky-900 bg-sky-50",
  manual: "border-emerald-700 text-emerald-900 bg-emerald-50",
  computed: "border-purple-700 text-purple-900 bg-purple-50",
  adjusted: "border-amber-700 text-amber-900 bg-amber-50",
};

/** Small tag telling where a value comes from (Sika, manual entry, computation, adjusted). */
export const ProvenanceTag: React.FC<{ source: Provenance | null | undefined }> = ({ source }) =>
  source ? (
    <span className={`ml-1 inline-block border px-1 text-[10px] font-bold uppercase leading-4 ${STYLES[source]}`}>
      {PROVENANCE_LABELS[source]}
    </span>
  ) : null;

/** Legend of the provenance tags. */
export const ProvenanceLegend: React.FC = () => (
  <p className="text-ink/80">
    Provenance : <ProvenanceTag source="sika" /> page Sika Finance · <ProvenanceTag source="manual" /> saisie d'un opérateur
    depuis un document officiel · <ProvenanceTag source="computed" /> calculé · <ProvenanceTag source="adjusted" /> montant par
    action ramené à la base actuelle des titres (fractionnement, attribution gratuite).
  </p>
);
