import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { checkRateLimit, isAdminAuthorized, isCronAuthorized } from "../lib/brvm/http";
import { CompositionUpdateBanner } from "../src/components/CompositionUpdateBanner";
import { AdminPage } from "../src/components/AdminPage";
import type { PendingComposition, StockData } from "../lib/brvm/types";

const ADMIN = "admin-token-0123456789";
const CRON = "cron-secret-9876543210";

/** Builds a request carrying an Authorization header. */
const withAuth = (value?: string) => ({ headers: value === undefined ? {} : { authorization: value } });

const candidate: PendingComposition = {
  id: "cand-1",
  url: "https://www.brvm.org/avis-300.pdf",
  avis: "300-2027",
  date: "2027-01-02",
  archivedPdfUrl: "https://www.brvm.org/avis-300.pdf",
  stocks: [{ symbol: "NEWC", name: "Nouvelle", country: "ci", sector: "Industriels" }],
};

const served: StockData[] = [
  {
    name: "Sonatel",
    symbol: "SNTS",
    country: "sn",
    sector: "Télécommunications",
    currentPrice: 3600,
    high: 3600,
    low: 3575,
    variation: 0.7,
    dividends: [],
    streak: 0,
    latestDividend: 0,
    lastUpdated: "",
    source: "scraped",
  },
];

beforeEach(() => {
  vi.stubEnv("ADMIN_TOKEN", ADMIN);
  vi.stubEnv("CRON_SECRET", CRON);
  for (const name of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_URL", "KV_REST_API_TOKEN"]) {
    vi.stubEnv(name, "");
  }
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Operator token (audit A-05)", () => {
  it("accepts only the ADMIN_TOKEN bearer", () => {
    expect(isAdminAuthorized(withAuth(`Bearer ${ADMIN}`))).toBe(true);
    expect(isAdminAuthorized(withAuth(`Bearer ${ADMIN}x`))).toBe(false);
    expect(isAdminAuthorized(withAuth("Bearer short"))).toBe(false);
    expect(isAdminAuthorized(withAuth(ADMIN))).toBe(false);
    expect(isAdminAuthorized(withAuth())).toBe(false);
    // Clean cut: the cron secret no longer confirms a composition.
    expect(isAdminAuthorized(withAuth(`Bearer ${CRON}`))).toBe(false);
  });

  it("refuses everything when ADMIN_TOKEN is not configured", () => {
    vi.stubEnv("ADMIN_TOKEN", "");
    expect(isAdminAuthorized(withAuth("Bearer "))).toBe(false);
    expect(isAdminAuthorized(withAuth("Bearer undefined"))).toBe(false);
  });

  it("keeps cron authorization on CRON_SECRET only", () => {
    expect(isCronAuthorized(withAuth(`Bearer ${CRON}`))).toBe(true);
    expect(isCronAuthorized(withAuth(`Bearer ${ADMIN}`))).toBe(false);
  });

  it("limits confirmation attempts to 5 per caller", async () => {
    const ip = `198.51.100.${Math.floor(Math.random() * 200)}`;
    for (let i = 0; i < 5; i++) {
      expect(await checkRateLimit("confirm", ip)).toBe(true);
    }
    expect(await checkRateLimit("confirm", ip)).toBe(false);
    expect(await checkRateLimit("confirm", "203.0.113.9")).toBe(true);
  });
});

describe("Composition confirmation UI (audit A-05)", () => {
  it("public banner shows the candidate without any token field", () => {
    const { container, getByText } = render(
      <CompositionUpdateBanner compositionUpdate={candidate} currentStocks={served} />
    );
    expect(getByText(/avis n°300-2027/)).toBeTruthy();
    expect(container.querySelector("input")).toBeNull();
    expect(container.querySelector("button")).toBeNull();
  });

  it("admin page sends the typed token and reloads after confirmation", async () => {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url === "/api/brvm30/confirm-composition") {
        return new Response(JSON.stringify({ success: true, message: "Composition 300-2027 activée." }), {
          status: 200,
        });
      }
      return new Response(
        JSON.stringify({
          success: true,
          stocks: served,
          lastSync: "",
          isSyncing: false,
          compositionVersion: "289-2026",
          compositionUpdate: candidate,
        }),
        { status: 200 }
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const { findByLabelText, getByRole, findByText } = render(<AdminPage />);
    const input = await findByLabelText("Jeton opérateur");
    fireEvent.change(input, { target: { value: ADMIN } });
    fireEvent.click(getByRole("button", { name: /Confirmer/ }));

    expect(await findByText("Composition 300-2027 activée.")).toBeTruthy();
    const confirmCall = fetchMock.mock.calls.find(([url]) => url === "/api/brvm30/confirm-composition");
    expect(confirmCall?.[1]?.headers).toMatchObject({ Authorization: `Bearer ${ADMIN}` });
    expect(JSON.parse(String(confirmCall?.[1]?.body))).toEqual({ id: "cand-1" });
    await waitFor(() =>
      expect(fetchMock.mock.calls.filter(([url]) => url === "/api/brvm30/stocks")).toHaveLength(2)
    );
  });
});
