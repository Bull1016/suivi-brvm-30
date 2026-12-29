import React from "react";
import { ArrowLeft } from "lucide-react";
import { useAccount } from "../../hooks/useAccount";
import { usePost } from "../../hooks/useCommunity";
import { useStatusMessage } from "../../hooks/useStatusMessage";
import { COMMUNITY_PATH, RULES_PATH } from "../../utils/route";
import { AccountMenu } from "../account/AccountMenu";
import { FormError, LINK_BUTTON, PRIMARY_BUTTON, SECONDARY_BUTTON } from "../account/controls";
import { StatusBanner } from "../StatusBanner";
import { ThemeToggle } from "../ThemeToggle";
import { Byline, SubjectBadge } from "./Byline";
import { COMMENT_MAX, CommentThread } from "./CommentThread";
import { DeleteButton } from "./DeleteButton";
import { ReportButton } from "./ReportButton";
import { TextForm } from "./TextForm";
import { VoteControl } from "./VoteControl";

const MarkdownText = React.lazy(() => import("./MarkdownText"));

const CARD = "bg-white border-2 border-ink shadow-[3px_3px_0px_var(--color-ink)] p-4 sm:p-5";

/** Page of one post, at /communaute/<id>: its text, its replies and the form to answer. */
export const PostPage: React.FC<{ id: string }> = ({ id }) => {
  const { statusMsg, showStatus } = useStatusMessage();
  const account = useAccount();
  const profile = account.status?.profile ?? null;
  const { data, error, isMissing, ...actions } = usePost(id, profile?.handle ?? null);
  const [isEditing, setIsEditing] = React.useState(false);
  const post = data?.post;
  const canReport = account.status?.isOpen === true;
  const isDeleted = post?.body === null;

  React.useEffect(() => {
    document.title = `${post?.title ?? "Publication"} | Communauté BRVM 30`;
  }, [post?.title]);

  return (
    <div className="min-h-screen bg-paper text-ink font-sans antialiased pb-12">
      <StatusBanner statusMsg={statusMsg} />
      <main className="max-w-3xl mx-auto px-4 sm:px-6 pt-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <a href={COMMUNITY_PATH} className="inline-flex min-h-[44px] items-center gap-1 font-mono text-xs underline hover:no-underline">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Retour à la communauté
          </a>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <AccountMenu account={account} showStatus={showStatus} />
          </div>
        </div>

        {isMissing && (
          <div className={CARD}>
            <h1 className="text-lg font-black">Publication introuvable</h1>
            <p className="text-sm">Elle n'existe pas ou a été supprimée.</p>
          </div>
        )}
        {!data && !error && !isMissing && <p role="status" className="font-mono text-xs">Chargement de la publication…</p>}
        {error && (
          <div className="space-y-2">
            <FormError message={error} />
            <button type="button" className={`${SECONDARY_BUTTON} sm:w-auto`} onClick={actions.reload}>
              Réessayer
            </button>
          </div>
        )}

        {data && post && (
          <React.Suspense fallback={<p role="status" className="font-mono text-xs">Chargement de la publication…</p>}>
            <article className={`${CARD} space-y-3`}>
              {!isDeleted && <Byline author={post.author} createdAt={post.createdAt} editedAt={post.editedAt} isMine={post.isMine} />}
              <h1 className="text-xl font-black break-words">{post.title}</h1>
              {post.subject && <SubjectBadge subject={post.subject} />}
              {isEditing ? (
                <TextForm
                  label="Texte (facultatif)"
                  submitLabel="Enregistrer"
                  maxLength={10_000}
                  title={post.title}
                  body={post.body ?? ""}
                  autoFocus
                  onCancel={() => setIsEditing(false)}
                  onSubmit={async (fields) => {
                    const failure = await actions.editPost(fields);
                    if (!failure) setIsEditing(false);
                    return failure;
                  }}
                />
              ) : (
                post.body && <MarkdownText text={post.body} />
              )}
              {!isDeleted && !isEditing && (
                <div className="flex flex-wrap items-center gap-x-4">
                  <VoteControl
                    target="posts"
                    id={post.id}
                    score={post.score}
                    myVote={post.myVote}
                    isLocked={post.isMine}
                    isMember={profile !== null}
                    onSignIn={account.openDialog}
                    showStatus={showStatus}
                  />
                  {!post.isMine && canReport && (
                    <ReportButton target="posts" id={post.id} author={post.author?.handle ?? null} isMember={profile !== null} onSignIn={account.openDialog} showStatus={showStatus} />
                  )}
                  {post.isMine && (
                    <>
                      <button type="button" className={LINK_BUTTON} onClick={() => setIsEditing(true)}>
                        Modifier
                      </button>
                      <DeleteButton question="Supprimer cette publication ? Les réponses resteront." onDelete={actions.deletePost} />
                    </>
                  )}
                </div>
              )}
            </article>

            <p className="text-xs text-ink/70">
              Les messages n'engagent que leurs auteurs et ne constituent pas un conseil en investissement.{" "}
              <a href={RULES_PATH} className="underline hover:no-underline">
                Règles de la communauté
              </a>
            </p>

            <section aria-labelledby="replies-title" className={`${CARD} space-y-4`}>
              <h2 id="replies-title" className="text-sm font-black uppercase tracking-wider">
                Réponses ({post.commentCount})
              </h2>
              {!isDeleted &&
                (profile ? (
                  <TextForm label="Votre réponse" submitLabel="Répondre" maxLength={COMMENT_MAX} onSubmit={(fields) => actions.comment(fields.body)} />
                ) : (
                  account.status?.isOpen && (
                    <button type="button" className={`${PRIMARY_BUTTON} sm:w-auto`} onClick={account.openDialog}>
                      Se connecter pour répondre
                    </button>
                  )
                ))}
              {data.comments.length > 0 ? (
                <CommentThread
                  comments={data.comments}
                  canReply={profile !== null && !isDeleted}
                  canVote={!isDeleted}
                  canReport={canReport}
                  isMember={profile !== null}
                  onSignIn={account.openDialog}
                  showStatus={showStatus}
                  onReply={actions.comment}
                  onEdit={actions.editComment}
                  onDelete={actions.deleteComment}
                />
              ) : (
                <p className="text-sm text-ink/70">Aucune réponse pour le moment.</p>
              )}
            </section>
          </React.Suspense>
        )}
      </main>
    </div>
  );
};
