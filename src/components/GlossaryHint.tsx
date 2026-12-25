import React from "react";
import { CircleHelp } from "lucide-react";
import { GLOSSARY } from "../constants/glossary";

/**
 * Help button next to a financial term: a click or tap shows its definition in the text flow
 * (nothing floats, so it stays readable on a phone or in a scrolling table). Renders nothing
 * for a term without a definition.
 */
export const GlossaryHint: React.FC<{ id: string }> = ({ id }) => {
  const [isOpen, setIsOpen] = React.useState(false);
  const definitionId = React.useId();
  if (!Object.hasOwn(GLOSSARY, id)) return null;
  const { term, definition } = GLOSSARY[id];
  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        onKeyDown={(event) => event.key === "Escape" && setIsOpen(false)}
        aria-expanded={isOpen}
        aria-controls={definitionId}
        aria-label={`Définition : ${term}`}
        className="-my-3 inline-flex h-11 w-11 items-center justify-center align-middle text-ink/60 hover:text-ink cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
      >
        <CircleHelp className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      <span id={definitionId} role="status" className={isOpen ? "block max-w-prose py-1 font-normal normal-case tracking-normal text-ink/80" : "sr-only"}>
        {isOpen ? definition : ""}
      </span>
    </>
  );
};
