import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountMenu as Menu } from "../src/components/account/AccountMenu";
import { useAccount } from "../src/hooks/useAccount";
import { avatarPattern, AVATAR_SIZE } from "../src/utils/avatar";

/** Menu with its own account, as a page mounts it. */
const AccountMenu = (props: { showStatus: typeof showStatus }) => <Menu account={useAccount()} {...props} />;

const PROFILE = { handle: "Baobab-Prudent-4821", avatarSeed: "0a1b2c3d4e5f6071", canChangeHandle: true };
const fetchMock = vi.fn<typeof fetch>();
const showStatus = vi.fn();
let me: unknown;
let replies: Record<string, { status?: number; body: unknown }>;

/** Bodies posted to a route. */
const posted = (path: string) => fetchMock.mock.calls.filter(([url]) => url === path).map(([, init]) => JSON.parse(String(init?.body)));
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: RegExp | string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  me = { success: true, methods: { google: true, email: true }, profile: null };
  replies = {};
  fetchMock.mockReset().mockImplementation(async (url) => {
    if (url === "/api/community/me") return Response.json(me);
    const reply = replies[String(url)] ?? { body: { success: true } };
    return Response.json(reply.body, { status: reply.status ?? 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  showStatus.mockReset();
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AccountMenu", () => {
  it("stays hidden while no way to sign in is configured, or when the service fails", async () => {
    for (const status of [{ success: true, methods: { google: false, email: false }, profile: null }, { success: false }]) {
      me = status;
      fetchMock.mockClear();
      const { container, unmount } = render(<AccountMenu showStatus={showStatus} />);
      await waitFor(() => expect(fetchMock).toHaveBeenCalled());
      await act(async () => undefined);
      expect(container.innerHTML).toBe("");
      unmount();
    }
  });

  it("signs in with a code, then shows the anonymous profile", async () => {
    render(<AccountMenu showStatus={showStatus} />);
    fireEvent.click(await screen.findByRole("button", { name: "Se connecter" }));
    expect(screen.getByRole("dialog", { name: "Se connecter" })).toBeTruthy();
    type(/Adresse e-mail/, "awa@test.invalid");
    click("Recevoir un code");
    await screen.findByLabelText(/Code à 6 chiffres/);

    type(/Code à 6 chiffres/, "12 34 56 78");
    replies["/api/auth/email-sign-in"] = { status: 400, body: { success: false, message: "Code incorrect." } };
    const submit = () => fireEvent.submit(screen.getByLabelText(/Code à 6 chiffres/).closest("form")!);
    submit();
    expect((await screen.findByRole("alert")).textContent).toBe("Code incorrect.");
    expect(posted("/api/auth/email-sign-in")).toEqual([{ email: "awa@test.invalid", code: "123456" }]);

    delete replies["/api/auth/email-sign-in"];
    me = { ...(me as object), profile: PROFILE };
    submit();
    expect(await screen.findByRole("dialog", { name: "Mon compte" })).toBeTruthy();
    expect(screen.getByText(PROFILE.handle)).toBeTruthy();
    expect(screen.getByLabelText(`Mon compte : ${PROFILE.handle}`)).toBeTruthy();
  });

  it("asks to come back to the current page after Google, and shows a failure", async () => {
    window.history.replaceState(null, "", "/?q=sonatel");
    replies["/api/auth/google"] = { status: 502, body: { success: false, message: "Google indisponible." } };
    render(<AccountMenu showStatus={showStatus} />);
    fireEvent.click(await screen.findByRole("button", { name: "Se connecter" }));
    click("Continuer avec Google");
    expect((await screen.findByRole("alert")).textContent).toBe("Google indisponible.");
    expect(posted("/api/auth/google")).toEqual([{ returnTo: "/?q=sonatel" }]);
  });

  it("reports the return from Google once and cleans the URL", async () => {
    window.history.replaceState(null, "", "/?q=sonatel&connexion=echec&error=access_denied");
    render(<AccountMenu showStatus={showStatus} />);
    await waitFor(() => expect(showStatus).toHaveBeenCalledWith(expect.stringMatching(/n'a pas abouti/), "error"));
    expect(window.location.search).toBe("?q=sonatel");
    await screen.findByRole("button", { name: "Se connecter" });
  });

  it("changes the handle, then no longer offers it", async () => {
    me = { ...(me as object), profile: PROFILE };
    replies["/api/community/handle"] = { body: { success: true, profile: { ...PROFILE, handle: "Epargnant-1", canChangeHandle: false } } };
    render(<AccountMenu showStatus={showStatus} />);
    fireEvent.click(await screen.findByRole("button", { name: /Mon compte/ }));
    click("Changer de pseudo");
    type(/Nouveau pseudo/, "Epargnant-1");
    fireEvent.submit(screen.getByLabelText(/Nouveau pseudo/).closest("form")!);
    expect(await screen.findByText("Epargnant-1")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Changer de pseudo" })).toBeNull();
  });

  it("deletes the account only once the exact handle is typed", async () => {
    me = { ...(me as object), profile: PROFILE };
    render(<AccountMenu showStatus={showStatus} />);
    fireEvent.click(await screen.findByRole("button", { name: /Mon compte/ }));
    click("Supprimer mon compte");
    const confirm = screen.getByRole<HTMLButtonElement>("button", { name: "Supprimer mon compte" });
    type(/pour confirmer/, "baobab");
    expect(confirm.disabled).toBe(true);
    type(/pour confirmer/, PROFILE.handle);
    fireEvent.click(confirm);
    expect(await screen.findByRole("button", { name: "Se connecter" })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(posted("/api/community/delete-account")).toEqual([{ handle: PROFILE.handle }]);
  });
});

describe("avatarPattern", () => {
  it("is stable, symmetrical, never empty, and differs between seeds", () => {
    const seeds = Array.from({ length: 50 }, (_, i) => `seed-${i}`);
    for (const seed of seeds) {
      const { cells } = avatarPattern(seed);
      expect(avatarPattern(seed)).toEqual(avatarPattern(seed));
      expect(cells.length).toBeGreaterThan(0);
      for (const { x, y } of cells) expect(cells).toContainEqual({ x: AVATAR_SIZE - 1 - x, y });
    }
    expect(new Set(seeds.map((s) => JSON.stringify(avatarPattern(s)))).size).toBeGreaterThan(45);
  });
});
