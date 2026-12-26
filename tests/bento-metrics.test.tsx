import React from "react";
import { afterEach, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { BentoMetrics } from "../src/components/BentoMetrics";

const stats = { count: 30, dividendEligibleCount: 0 };
const url = "https://www.brvm.org/avis.pdf";

afterEach(cleanup);

it("shows the composition version returned by the API", () => {
  const { getByText, getByRole } = render(
    <BentoMetrics stats={stats} brvm30Url={url} compositionVersion="289-2026" />
  );
  expect(getByText("Composition officielle (Avis 289-2026)")).toBeTruthy();
  expect(getByRole("link").getAttribute("title")).toBe("Voir l'Avis BRVM n°289-2026");
});

it("falls back to a generic label when the version is missing", () => {
  const { getByText, getByRole } = render(<BentoMetrics stats={stats} brvm30Url={url} />);
  expect(getByText("Composition officielle")).toBeTruthy();
  expect(getByRole("link").getAttribute("title")).toBe("echec de recuperation de la version");
});

it("shows the indices of the last session with their date", () => {
  const date = "2026-12-24";
  const { container, getByText } = render(
    <BentoMetrics
      stats={stats}
      indices={[
        { code: "BRVMC", value: 475.96, variation: -0.69, date },
        { code: "BRVM30", value: 231.14, variation: -0.77, date },
      ]}
    />
  );
  expect(getByText("231,14")).toBeTruthy();
  expect(getByText("Séance du 24/12/2026")).toBeTruthy();
  expect(getByText("Variation sur un jour, depuis la clôture précédente")).toBeTruthy();
  expect(container.textContent).toContain("Composite475,96 -0.69%");
  // An index that could not be read is unknown, not 0.
  expect(container.textContent).toContain("Prestige—");
  expect(container.querySelectorAll("svg.lucide-trending-down")).toHaveLength(1);
});

it("shows a placeholder without any value before the first synchronization", () => {
  const { container, getByText } = render(<BentoMetrics stats={stats} brvm30Url={url} compositionVersion="289-2026" />);
  expect(getByText("—")).toBeTruthy();
  expect(container.textContent).not.toContain("%");
  expect(container.querySelectorAll("svg.lucide-trending-up, svg.lucide-trending-down")).toHaveLength(0);
});
