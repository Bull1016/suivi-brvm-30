import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CommentItem, PostDetail, PostSummary, StockData } from "../lib/brvm/types";
import { CommunityFeed } from "../src/components/community/CommunityFeed";
import MarkdownText from "../src/components/community/MarkdownText";
import { PostPage } from "../src/components/community/PostPage";
import { NavigationTabs } from "../src/components/NavigationTabs";
import { useAccount } from "../src/hooks/useAccount";
import { plainExcerpt, subjectPrice } from "../src/utils/community";
import { postUrl, resolveRoute } from "../src/utils/route";

const AUTHOR = { handle: "Baobab-Prudent-4821", avatarSeed: "0a1b" };
const base = { subject: null, author: AUTHOR, isMine: false, createdAt: "2026-12-28T10:00:00.000Z", editedAt: null, commentCount: 0 };
const summary = (id: string, more: Partial<PostSummary> = {}): PostSummary => ({ ...base, id, title: `Titre ${id}`, excerpt: "", ...more });
const reply = (id: string, more: Partial<CommentItem> = {}): CommentItem => ({
  id, depth: 0, body: `Réponse ${id}`, author: AUTHOR, isMine: false, createdAt: base.createdAt, editedAt: null, ...more,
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
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Community addresses", () => {
  it("resolves the feed and a post", () => {
    expect(resolveRoute("/communaute/")).toEqual({ page: "community" });
    expect(resolveRoute(postUrl("42"))).toEqual({ page: "post", id: "42" });
  });

  it("shows the tab only when the community is open", () => {
    const { rerender } = render(<NavigationTabs activeTab="STOCKS" onTabChange={vi.fn()} />);
    expect(screen.queryByRole("tab", { name: /Communauté/ })).toBeNull();
    const onTabChange = vi.fn();
    rerender(<NavigationTabs activeTab="STOCKS" onTabChange={onTabChange} hasCommunity />);
    fireEvent.keyDown(screen.getByRole("tab", { name: /Cotations/ }), { key: "ArrowLeft" });
    expect(onTabChange).toHaveBeenLastCalledWith("COMMUNITY");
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
    expect(within(await screen.findByRole("list")).queryAllByRole("button")).toEqual([]);
    await act(async () => undefined);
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
