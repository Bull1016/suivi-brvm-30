import React from "react";
import type { CommentItem } from "@/lib/brvm/types";
import type { ActionError } from "../../hooks/useAccount";
import type { ShowStatus } from "../../hooks/useStatusMessage";
import { LINK_BUTTON } from "../account/controls";
import { Byline } from "./Byline";
import { DeleteButton } from "./DeleteButton";
import { ReportButton } from "./ReportButton";
import { TextForm } from "./TextForm";
import { VoteControl } from "./VoteControl";

/** Characters accepted in a comment. */
export const COMMENT_MAX = 5_000;

/** Replies deeper than this are no longer shifted: the text would not fit on a phone. */
const MAX_INDENT = 4;

const MarkdownText = React.lazy(() => import("./MarkdownText"));

interface ThreadProps {
  comments: CommentItem[];
  /** Whether the reader can reply; the author's own actions follow `isMine`. */
  canReply: boolean;
  /** Whether the post is still open to votes. */
  canVote: boolean;
  /** Whether messages can be reported: the community is open. */
  canReport: boolean;
  isMember: boolean;
  onSignIn: () => void;
  showStatus: ShowStatus;
  onReply: (body: string, parentId: string) => Promise<ActionError>;
  onEdit: (id: string, body: string) => Promise<ActionError>;
  onDelete: (id: string) => Promise<ActionError>;
}

/** One comment with its actions. */
const Comment: React.FC<{ comment: CommentItem } & Omit<ThreadProps, "comments">> = ({ comment, canReply, canVote, canReport, isMember, onSignIn, showStatus, onReply, onEdit, onDelete }) => {
  const [mode, setMode] = React.useState<"read" | "reply" | "edit">("read");
  const close = () => setMode("read");
  const { id, body, author } = comment;
  if (body === null) return <p className="text-xs italic text-ink/70">Commentaire supprimé</p>;

  /** Closes the form once the text is sent. */
  const closing = (action: Promise<ActionError>) =>
    action.then((error) => {
      if (!error) close();
      return error;
    });

  return (
    <div className="space-y-2">
      <Byline author={author} createdAt={comment.createdAt} editedAt={comment.editedAt} isMine={comment.isMine} />
      {mode === "edit" ? (
        <TextForm label="Modifier le commentaire" submitLabel="Enregistrer" maxLength={COMMENT_MAX} body={body} autoFocus onSubmit={(f) => closing(onEdit(id, f.body))} onCancel={close} />
      ) : (
        <MarkdownText text={body} />
      )}
      {mode === "read" && (
        <div className="flex flex-wrap items-center gap-x-4">
          <VoteControl
            target="comments"
            id={id}
            score={comment.score}
            myVote={comment.myVote}
            isLocked={comment.isMine || !canVote}
            isMember={isMember}
            onSignIn={onSignIn}
            showStatus={showStatus}
          />
          {canReply && (
            <button type="button" className={LINK_BUTTON} aria-label={`Répondre à ${author?.handle ?? "ce commentaire"}`} onClick={() => setMode("reply")}>
              Répondre
            </button>
          )}
          {!comment.isMine && canReport && <ReportButton target="comments" id={id} author={author?.handle ?? null} isMember={isMember} onSignIn={onSignIn} showStatus={showStatus} />}
          {comment.isMine && (
            <>
              <button type="button" className={LINK_BUTTON} onClick={() => setMode("edit")}>
                Modifier
              </button>
              <DeleteButton question="Supprimer ce commentaire ?" onDelete={() => onDelete(id)} />
            </>
          )}
        </div>
      )}
      {mode === "reply" && (
        <TextForm label={`Répondre à ${author?.handle ?? "ce commentaire"}`} submitLabel="Répondre" maxLength={COMMENT_MAX} autoFocus onSubmit={(f) => closing(onReply(f.body, id))} onCancel={close} />
      )}
    </div>
  );
};

/** Comments of a post in reading order, shifted under the one they answer. */
export const CommentThread: React.FC<ThreadProps> = ({ comments, ...actions }) => (
  <ul className="space-y-4">
    {comments.map((comment) => (
      <li
        key={comment.id}
        style={{ marginLeft: `${Math.min(comment.depth, MAX_INDENT) * 0.875}rem` }}
        className={comment.depth > 0 ? "border-l-2 border-ink/30 pl-3" : "border-t border-ink/20 pt-4"}
      >
        <Comment comment={comment} {...actions} />
      </li>
    ))}
  </ul>
);
