// Answer an open gate or decision, like `ofr answer`, or reply to the
// foreman when it is your turn, like `ofr say`.

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { QuestionView } from "../api/types";
import { useAnswerer, useClient } from "../connection";
import { ErrorText } from "./bits";
import { Markdown } from "./Markdown";

/** The quoted answers a gate's `outputs` names, such as `'approved'`, offered as buttons. */
export function suggestedAnswers(outputs: string | undefined): string[] {
  if (!outputs) return [];
  const found = [...outputs.matchAll(/'([^'\n]{1,60})'|"([^"\n]{1,60})"/g)].map((m) => m[1] ?? m[2]);
  return [...new Set(found)];
}

export function QuestionCard({ question, task }: { question: QuestionView; task: string }) {
  const client = useClient();
  const by = useAnswerer();
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const answer = useMutation({
    mutationFn: (a: string) => client.answer(task, question, { answer: a, by }),
    onSuccess: () => {
      setText("");
      return qc.invalidateQueries({ queryKey: ["tasks"] });
    },
  });
  const what = question.gate ? `Gate ${question.gate} at ${question.stage}` : `Decision at ${question.stage}`;
  const suggestions = suggestedAnswers(question.outputs);

  return (
    <div className="question">
      <div className="question-head">{what}</div>
      <Markdown className="prompt" text={question.prompt} />
      {question.note && (
        <div className="note">
          <span className="label">Agent's note</span>
          <Markdown text={question.note} />
        </div>
      )}
      {question.outputs && (
        <p className="note">
          <span className="label">Expected answers</span> {question.outputs}
        </p>
      )}
      {question.answer !== undefined ? (
        <p className="answered">
          Answered <strong>{question.answer}</strong>
          {question.answeredBy && <> by {question.answeredBy}</>}
        </p>
      ) : (
        <form
          className="answer-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) answer.mutate(text.trim());
          }}
        >
          {suggestions.map((s) => (
            <button type="button" key={s} disabled={answer.isPending} onClick={() => answer.mutate(s)}>
              {s}
            </button>
          ))}
          <input
            aria-label="Answer"
            placeholder={suggestions.length ? "or write an answer" : "Your answer"}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button type="submit" disabled={answer.isPending || !text.trim()}>
            Answer
          </button>
        </form>
      )}
      <ErrorText error={answer.error} />
    </div>
  );
}

/** The foreman's "your turn": its message and a box to reply. */
export function ReplyCard({ question, task }: { question: QuestionView; task: string }) {
  const client = useClient();
  const by = useAnswerer();
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const send = useMutation({
    mutationFn: (t: string) => client.sendMessage(task, { text: t, by }),
    onSuccess: () => {
      setText("");
      return qc.invalidateQueries({ queryKey: ["tasks"] });
    },
  });
  return (
    <div className="reply-card">
      <div className="bubble-agent">
        <span className="avatar" aria-hidden="true">
          F
        </span>
        <Markdown className="text" text={question.prompt || "Your turn."} />
      </div>
      <form
        className="answer-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) send.mutate(text.trim());
        }}
      >
        <input
          aria-label="Reply to the foreman"
          placeholder="Reply to the foreman…"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" disabled={send.isPending || !text.trim()}>
          Send
        </button>
      </form>
      <ErrorText error={send.error} />
    </div>
  );
}
