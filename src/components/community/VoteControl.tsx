import React from "react";
import { ArrowBigDown, ArrowBigUp } from "lucide-react";
import type { VoteValue } from "@/lib/brvm/types";
import { castVote, type VoteTarget } from "../../hooks/useCommunity";
import type { ShowStatus } from "../../hooks/useStatusMessage";

interface VoteControlProps {
  target: VoteTarget;
  id: string;
  score: number;
  myVote: VoteValue;
  /** Message of the reader, or no longer open to votes: the score is shown alone. */
  isLocked: boolean;
  isMember: boolean;
  onSignIn: () => void;
  showStatus: ShowStatus;
}

const BUTTON =
  "h-11 w-11 inline-flex items-center justify-center cursor-pointer hover:bg-ink/5 focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:cursor-wait";

/** Votes for and against a post or a comment. Pressing the same button again removes the vote. */
export const VoteControl: React.FC<VoteControlProps> = ({ target, id, score, myVote, isLocked, isMember, onSignIn, showStatus }) => {
  const [shown, setShown] = React.useState({ score, myVote });
  const [isBusy, setIsBusy] = React.useState(false);
  // The page may be read again, for instance after signing in.
  React.useEffect(() => setShown({ score, myVote }), [score, myVote]);

  if (isLocked) return <ScoreText score={shown.score} />;

  const press = async (value: 1 | -1) => {
    if (!isMember) return onSignIn();
    const next: VoteValue = shown.myVote === value ? 0 : value;
    const before = shown;
    // Shown at once, then replaced by the answer of the server.
    setShown({ score: before.score - before.myVote + next, myVote: next });
    setIsBusy(true);
    const { error, result } = await castVote(target, id, next);
    setIsBusy(false);
    setShown(result ?? before);
    if (error) showStatus(error, "error");
  };

  return (
    <div role="group" aria-label="Votes" className="inline-flex items-center border border-ink/30">
      <button type="button" className={BUTTON} disabled={isBusy} aria-pressed={shown.myVote === 1} aria-label="Voter pour" onClick={() => press(1)}>
        <ArrowBigUp className={`w-5 h-5 ${shown.myVote === 1 ? "fill-current text-emerald-700" : ""}`} aria-hidden="true" />
      </button>
      <span className="min-w-6 text-center text-xs font-bold tabular-nums" aria-live="polite">
        <span className="sr-only">Score : </span>
        {formatScore(shown.score)}
      </span>
      <button type="button" className={BUTTON} disabled={isBusy} aria-pressed={shown.myVote === -1} aria-label="Voter contre" onClick={() => press(-1)}>
        <ArrowBigDown className={`w-5 h-5 ${shown.myVote === -1 ? "fill-current text-rose-700" : ""}`} aria-hidden="true" />
      </button>
    </div>
  );
};

/** Writes a score with a true minus sign. */
const formatScore = (score: number) => (score < 0 ? `−${-score}` : String(score));

/** Score alone, where voting is not offered. */
export const ScoreText: React.FC<{ score: number }> = ({ score }) => <span className="text-xs text-ink/70 tabular-nums">Score : {formatScore(score)}</span>;
