import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CommentItem, PostDetail, PostSummary, StockData } from "../lib/brvm/types";
import { CommunityFeed } from "../src/components/community/CommunityFeed";
import MarkdownText from "../src/components/community/MarkdownText";
import { HomeDiscussions } from "../src/components/community/PostPreview";
import { PostPage } from "../src/components/community/PostPage";
import { AdminModeration } from "../src/components/admin/AdminModeration";
import { PrivacyPage } from "../src/components/PrivacyPage";
import { NavigationTabs } from "../src/components/NavigationTabs";
import { useAccount } from "../src/hooks/useAccount";
import { plainExcerpt, subjectPrice } from "../src/utils/community";
import { communityUrl, parseCommunityView, postUrl, resolveRoute, withCommunitySubject } from "../src/utils/route";

const AUTHOR = { handle: "Baobab-Prudent-4821", avatarSeed: "0a1b" };
const base = { subject: null, author: AUTHOR, isMine: false, createdAt: "2026-12-28T10:00:00.000Z", editedAt: null, commentCount: 0, score: 0, myVote: 0 as const };
const summary = (id: string, more: Partial<PostSummary> = {}): PostSummary => ({ ...base, id, title: `Titre ${id}`, excerpt: "", ...more });
const reply = (id: string, more: Partial<CommentItem> = {}): CommentItem => ({
  id, depth: 0, body: `Réponse ${id}`, author: AUTHOR, isMine: false, createdAt: base.createdAt, editedAt: null, score: 0, myVote: 0, ...more,
});
const STOCKS = [{ symbol: "SNTS", name: "Sonatel" }] as StockData[];

const fetchMock = vi.fn<typeof fetch>();
const showStatus = vi.fn();
let me: { success: true; isOpen: boolean; methods: object; profile: object | null };
let replies: Record<string, { status?: number; body: unknown }>;

const posted = (path: string) =>
  fetchMock.mock.calls.filter(([url, init]) => url === path && init?.method === "POST").map(([, init]) => JSON.parse(String(init?.body)));
const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: RegExp | string) => fireEvent.click(screen.getByRole("button", { name }));
const setPost = (post: Partial<PostDetail>, comments: CommentItem[] = []) => {
  replies["GET /api/community/posts/7"] = { body: { success: true, post: { ...base, id: "7", title: "Titre 7", body: "Texte **gras**", ...post }, comments } };
};

/** Feed with its own account, as the home page mounts it. */
const Feed = () => <CommunityFeed account={useAccount()} stocks={STOCKS} showStatus={showStatus} />;

beforeEach(() => {
  me = { success: true, isOpen: true, methods: { google: true, email: true }, profile: { ...AUTHOR, canChangeHandle: true } };
  replies = { "GET /api/community/posts": { body: { success: true, posts: [summary("1")], nextCursor: null } } };
  fetchMock.mockReset().mockImplementation(async (url, init) => {
    if (url === "/api/community/me") return Response.json(me);
    const found = replies[`${init?.method ?? "GET"} ${String(url)}`] ?? { body: { success: true } };
    return Response.json(found.body, { status: found.status ?? 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }));
  showStatus.mockReset();
  window.history.replaceState(null, "", "/communaute");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Community addresses", () => {
  it("resolves the feed and a post", () => {
    expect(resolveRoute("/communaute/")).toEqual({ page: "community" });
    expect(resolveRoute("/communaute/regles/")).toEqual({ page: "rules" });
    expect(resolveRoute("/confidentialite")).toEqual({ page: "privacy" });
    expect(resolveRoute(postUrl("42"))).toEqual({ page: "post", id: "42" });
    const url = communityUrl({ subject: "SNTS", isWriting: true });
    expect(url).toBe("/communaute?titre=SNTS&publier=1");
    expect(parseCommunityView(url.split("?")[1])).toEqual({ subject: "SNTS", isWriting: true });
    expect(parseCommunityView("?titre=<b>")).toEqual({ subject: "", isWriting: false });
    expect(withCommunitySubject("?q=banque&titre=SNTS&publier=1", "")).toBe("?q=banque");
  });

  it("shows the tab, between the dividends and the bulletins, only when the community is open", () => {
    const { rerender } = render(<NavigationTabs activeTab="STOCKS" onTabChange={vi.fn()} />);
    expect(screen.queryByRole("tab", { name: /Communauté/ })).toBeNull();
    const onTabChange = vi.fn();
    rerender(<NavigationTabs activeTab="STOCKS" onTabChange={onTabChange} hasCommunity />);
    fireEvent.keyDown(screen.getByRole("tab", { name: /Dividendes/ }), { key: "ArrowRight" });
    expect(onTabChange).toHaveBeenLastCalledWith("COMMUNITY");
    expect(screen.getAllByRole("tab").map((tab) => tab.id)).toEqual(["stocks-tab", "dividends-tab", "community-tab", "bulletins-tab"]);
  });
});

describe("CommunityFeed", () => {
  it("lists the posts, loads the next page and filters by stock", async () => {
    replies["GET /api/community/posts"] = {
      body: { success: true, posts: [summary("9", { commentCount: 2, subject: { code: "SNTS", price: 25000, priceDate: "2026-12-24" } })], nextCursor: "9" },
    };
    replies["GET /api/community/posts?cursor=9"] = { body: { success: true, posts: [summary("8", { author: null })], nextCursor: null } };
    replies["GET /api/community/posts?subject=SNTS"] = { body: { success: true, posts: [], nextCursor: null } };
    render(<Feed />);
    expect((await screen.findByRole("link", { name: "Titre 9" })).getAttribute("href")).toBe("/communaute/9");
    expect(screen.getByText(/2 réponses/)).toBeTruthy();
    expect(screen.getByText(/au 24\/12\/2026/)).toBeTruthy();
    click("Afficher la suite");
    expect(await screen.findByRole("link", { name: "Titre 8" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Titre 9" })).toBeTruthy();
    expect(screen.getByText("Compte supprimé")).toBeTruthy();
    type("Afficher", "SNTS");
    expect(await screen.findByText("Aucune publication sur cette valeur.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Titre 9" })).toBeNull();
  });

  it("keeps the text when publishing fails, then shows the new post", async () => {
    render(<Feed />);
    fireEvent.click(await screen.findByRole("button", { name: "Publier" }));
    type("Titre", "Mon analyse");
    type(/Texte/, "Détails");
    type(/concerné/, "SNTS");
    const submit = () => fireEvent.submit(screen.getByLabelText("Titre").closest("form")!);
    replies["POST /api/community/posts"] = { status: 429, body: { success: false, message: "Vous publiez trop vite." } };
    submit();
    expect((await screen.findByRole("alert")).textContent).toBe("Vous publiez trop vite.");
    expect(screen.getByLabelText<HTMLInputElement>("Titre").value).toBe("Mon analyse");

    delete replies["POST /api/community/posts"];
    replies["GET /api/community/posts"] = { body: { success: true, posts: [summary("2", { title: "Mon analyse" })], nextCursor: null } };
    submit();
    expect(await screen.findByRole("link", { name: "Mon analyse" })).toBeTruthy();
    expect(screen.queryByLabelText("Titre")).toBeNull();
    expect(posted("/api/community/posts").at(-1)).toEqual({ title: "Mon analyse", body: "Détails", subject: "SNTS" });
  });

  it("asks a visitor to sign in, and reports a failed read", async () => {
    me.profile = null;
    replies["GET /api/community/posts"] = { status: 503, body: { success: false, message: "Indisponible." } };
    render(<Feed />);
    expect(await screen.findByRole("button", { name: "Se connecter pour publier" })).toBeTruthy();
    expect((await screen.findByRole("alert")).textContent).toBe("Indisponible.");
    replies["GET /api/community/posts"] = { body: { success: true, posts: [], nextCursor: null } };
    click("Réessayer");
    expect(await screen.findByText("Aucune publication pour le moment.")).toBeTruthy();
  });
});

describe("Votes", () => {
  const pressed = (name: string) => screen.getByRole("button", { name }).getAttribute("aria-pressed");
  const score = () => screen.getByRole("group", { name: "Votes" }).textContent;

  it("votes, takes the vote back, and undoes it when the server refuses", async () => {
    replies["GET /api/community/posts"] = { body: { success: true, posts: [summary("1", { score: 4 })], nextCursor: null } };
    replies["POST /api/community/posts/1/vote"] = { body: { success: true, score: 6, myVote: 1 } };
    render(<Feed />);
    await screen.findByRole("button", { name: "Publier" });
    click("Voter pour");
    expect(score()).toBe("Score : 5");
    await waitFor(() => expect(score()).toBe("Score : 6"));
    expect(pressed("Voter pour")).toBe("true");

    replies["POST /api/community/posts/1/vote"] = { status: 429, body: { success: false, message: "Vous allez trop vite." } };
    click("Voter pour");
    await waitFor(() => expect(showStatus).toHaveBeenCalledWith("Vous allez trop vite.", "error"));
    expect(score()).toBe("Score : 6");
    expect(posted("/api/community/posts/1/vote")).toEqual([{ value: 1 }, { value: 0 }]);
  });

  it("offers no vote on one's own post, and none without an account", async () => {
    replies["GET /api/community/posts"] = { body: { success: true, posts: [summary("1", { isMine: true, score: -2 })], nextCursor: null } };
    const { unmount } = render(<Feed />);
    expect(await screen.findByText("Score : −2")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Voter pour" })).toBeNull();
    unmount();
    me.profile = null;
    replies["GET /api/community/posts"] = { body: { success: true, posts: [summary("1")], nextCursor: null } };
    render(<Feed />);
    fireEvent.click(await screen.findByRole("button", { name: "Voter pour" }));
    expect(posted("/api/community/posts/1/vote")).toEqual([]);
  });

  it("sorts by popularity", async () => {
    replies["GET /api/community/posts?sort=popular"] = { body: { success: true, posts: [summary("5")], nextCursor: null } };
    render(<Feed />);
    await screen.findByRole("link", { name: "Titre 1" });
    click("Populaire");
    expect(await screen.findByRole("link", { name: "Titre 5" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Titre 1" })).toBeNull();
  });
});

describe("Community outside its tab", () => {
  it("shows three popular posts on the home page, with both links", async () => {
    replies["GET /api/community/posts?sort=popular&limit=3"] = { body: { success: true, posts: [summary("5", { score: 2 })], nextCursor: "5" } };
    render(<HomeDiscussions />);
    expect((await screen.findByRole("link", { name: "Titre 5" })).getAttribute("href")).toBe("/communaute/5");
    expect(screen.getByRole("link", { name: "Poser une question" }).getAttribute("href")).toBe("/communaute?publier=1");
    expect(screen.getByRole("link", { name: "Tout voir" }).getAttribute("href")).toBe("/communaute");
  });

  it("opens the form on the stock named by the address, once", async () => {
    window.history.replaceState(null, "", "/communaute?titre=SNTS&publier=1");
    replies["GET /api/community/posts?subject=SNTS"] = { body: { success: true, posts: [], nextCursor: null } };
    render(<Feed />);
    expect((await screen.findByLabelText<HTMLSelectElement>(/concerné/)).value).toBe("SNTS");
    expect(screen.getByLabelText<HTMLSelectElement>("Afficher").value).toBe("SNTS");
    expect(window.location.search).toBe("?titre=SNTS");
  });
});

describe("PostPage", () => {
  it("shows the replies and answers one of them", async () => {
    setPost({ commentCount: 1 }, [reply("3", { body: null, author: null }), reply("4", { depth: 1 })]);
    render(<PostPage id="7" />);
    expect((await screen.findByText("gras")).tagName).toBe("STRONG");
    expect(screen.getByText("Commentaire supprimé")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Modifier" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: /^Répondre à/ }));
    const field = screen.getByRole("textbox", { name: `Répondre à ${AUTHOR.handle}` });
    fireEvent.change(field, { target: { value: "Merci" } });
    fireEvent.submit(field.closest("form")!);
    await waitFor(() => expect(screen.queryByRole("textbox", { name: `Répondre à ${AUTHOR.handle}` })).toBeNull());
    expect(posted("/api/community/posts/7/comments")).toEqual([{ body: "Merci", parentId: "4" }]);
  });

  it("lets the author edit and delete, after a confirmation", async () => {
    setPost({ isMine: true, author: AUTHOR });
    render(<PostPage id="7" />);
    fireEvent.click(await screen.findByRole("button", { name: "Modifier" }));
    type("Titre", "Titre corrigé");
    setPost({ isMine: true, title: "Titre corrigé" });
    fireEvent.submit(screen.getByLabelText("Titre").closest("form")!);
    expect(await screen.findByRole("heading", { name: "Titre corrigé" })).toBeTruthy();
    expect(posted("/api/community/posts/7")).toEqual([{ title: "Titre corrigé", body: "Texte **gras**" }]);

    click("Supprimer");
    expect(posted("/api/community/posts/7/delete")).toEqual([]);
    replies["GET /api/community/posts/7"] = { status: 404, body: { success: false, message: "Publication introuvable." } };
    click("Supprimer définitivement");
    expect(await screen.findByRole("heading", { name: "Publication introuvable" })).toBeTruthy();
    expect(posted("/api/community/posts/7/delete")).toHaveLength(1);
  });

  it("offers a visitor to sign in, without any action on the messages", async () => {
    me.profile = null;
    setPost({}, [reply("3")]);
    render(<PostPage id="7" />);
    fireEvent.click(await screen.findByRole("button", { name: "Se connecter pour répondre" }));
    expect(screen.getByRole("dialog", { name: "Se connecter" })).toBeTruthy();
    const list = within(await screen.findByRole("list"));
    expect(list.queryAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Voter pour", "Voter contre", `Signaler le message de ${AUTHOR.handle}`]);
    await act(async () => undefined);
  });
});

describe("Moderation", () => {
  it("reports a message with a reason, and keeps the form when it fails", async () => {
    setPost({});
    render(<PostPage id="7" />);
    fireEvent.click(await screen.findByRole("button", { name: `Signaler le message de ${AUTHOR.handle}` }));
    fireEvent.change(await screen.findByLabelText("Motif du signalement"), { target: { value: "misinformation" } });
    type(/Précisions/, "Chiffre inventé");
    replies["POST /api/community/posts/7/report"] = { status: 429, body: { success: false, message: "Vous allez trop vite." } };
    click("Envoyer le signalement");
    expect(await screen.findByText("Vous allez trop vite.")).toBeTruthy();
    delete replies["POST /api/community/posts/7/report"];
    click("Envoyer le signalement");
    expect(await screen.findByText("Signalé")).toBeTruthy();
    expect(posted("/api/community/posts/7/report").at(-1)).toEqual({ reason: "misinformation", details: "Chiffre inventé" });
  });

  it("lets the operator hide a message and ban its author", async () => {
    const item = {
      target: "comment", id: "4", postId: "7", title: null, text: "<b>Gagnez</b> vite", createdAt: base.createdAt, isHidden: false,
      author: { handle: AUTHOR.handle, isBanned: false, isGone: false }, reports: [{ reason: "spam", details: "Arnaque" }],
    };
    const url = "/api/community/moderation";
    const empty = { success: true, reported: [], reportedTotal: 0, hidden: [], banned: [] };
    replies[`GET ${url}`] = { body: { ...empty, reported: [item], reportedTotal: 1 } };
    replies[`POST ${url}`] = { body: { ...empty, reported: [item], reportedTotal: 1 } };
    render(<AdminModeration token="secret" />);
    click("Charger les signalements");
    expect(await screen.findByText("<b>Gagnez</b> vite")).toBeTruthy();
    expect(screen.getByText("Publicité ou arnaque : Arnaque")).toBeTruthy();
    expect((fetchMock.mock.calls[0][1]?.headers as Record<string, string>).Authorization).toBe("Bearer secret");
    click("Bloquer le membre");
    fireEvent.click(screen.getByLabelText("Masquer aussi tous ses messages"));
    click("Confirmer le blocage");
    expect(await screen.findByText("Décision enregistrée.")).toBeTruthy();
    replies[`POST ${url}`] = { body: empty };
    click("Masquer");
    expect(await screen.findByText("Aucun signalement en attente.")).toBeTruthy();
    expect(posted(url)).toEqual([
      { action: "ban", handle: AUTHOR.handle, hideAll: true },
      { action: "hide", target: "comment", id: "4" },
    ]);
  });
});

describe("Privacy page", () => {
  it("gives an address to write to", () => {
    render(<PrivacyPage />);
    const link = within(screen.getByRole("heading", { name: "Contact" }).parentElement!).getByRole("link");
    expect(link.getAttribute("href")).toBe(`mailto:${link.textContent}`);
  });
});

describe("Member text", () => {
  it("renders neither HTML, images nor unsafe links", () => {
    const { container } = render(
      <MarkdownText text={'# Titre\n\n<img src=x onerror=alert(1)> [clic](javascript:alert(1)) [site](https://a.example) ![photo](https://pixel.example/a.png)'} />
    );
    expect(container.querySelector("img, h1, script")).toBeNull();
    const links = [...container.querySelectorAll("a")];
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["https://a.example", "https://pixel.example/a.png"]);
    for (const link of links) expect(link.rel).toContain("nofollow");
  });

  it("gives plain excerpts and dated prices", () => {
    expect(plainExcerpt("## Bilan\n- **fort** [lien](https://a.example)\n> cité")).toBe("Bilan fort lien cité");
    expect(subjectPrice({ code: "BRVMC", price: 330.5, priceDate: "2026-12-23" })).toBe("330,50 points au 23/12/2026");
    expect(subjectPrice({ code: "SNTS", price: null, priceDate: null })).toBeNull();
  });
});
