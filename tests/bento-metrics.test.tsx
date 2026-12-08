import React from "react";
import { afterEach, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { BentoMetrics } from "../src/components/BentoMetrics";

const stats = { count: 30, averageVariation: 0, dividendEligibleCount: 0 };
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

it("shows a placeholder without trend icon when no stock is quoted", () => {
  const { container, getByText } = render(
    <BentoMetrics stats={{ ...stats, averageVariation: null }} brvm30Url={url} compositionVersion="289-2026" />
  );
  expect(getByText("—")).toBeTruthy();
  expect(container.textContent).not.toContain("%");
  expect(container.querySelectorAll("svg.lucide-trending-up, svg.lucide-trending-down")).toHaveLength(0);
});
