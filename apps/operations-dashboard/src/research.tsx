import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Layers,
  Plus,
  ArrowRight,
  Users,
  MessagesSquare,
  ChartColumn,
  CheckCircle2,
  RefreshCw,
} from "lucide-react";
import "./research.css";

type Person = { id: string; years: number; role: string };
type Member = {
  id: string;
  stage: "enrolled" | "follow" | "review" | "credited";
  answer?: string;
  probe?: string;
  follow?: string;
  theme?: string;
  credit?: { usd: number; reference: string; at: string };
};
type Study = {
  _id: string;
  title: string;
  role: string;
  years: number;
  matches: number;
  limit: number;
  reward: number;
  screen: string;
  question: string;
  members: Member[];
  candidates: Person[];
};
const defaults = {
  title: "Developer dashboard experience",
  role: "Engineering",
  years: 5,
  limit: 3,
  reward: 25,
  screen: "Have you used a monitoring dashboard in the last month?",
  question:
    "Think about your last incident. How did the dashboard help or slow you down?",
};
async function request(path = "", body?: unknown) {
  const res = await fetch(
    "/research-api/studies" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  const data = await res.json();
  if (!res.ok) throw Error(data.error);
  return data;
}
function Studio() {
  const [list, setList] = useState<Study[]>([]),
    [study, setStudy] = useState<Study>(),
    [draft, setDraft] = useState(true);
  const [tab, setTab] = useState(0),
    [who, setWho] = useState(""),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(false);
  const [text, setText] = useState(""),
    [candidate, setCandidate] = useState("");
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setNote("");
    try {
      await fn();
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function open(id: string, reset = true) {
    const next: Study = await request("/" + id);
    setStudy(next);
    setDraft(false);
    setCandidate(next.candidates[0]?.id ?? "");
    if (reset) {
      setWho(next.members[0]?.id ?? "");
      setTab(0);
      setText("");
    }
  }
  useEffect(() => {
    void run(async () => {
      const items = await request();
      setList(items);
      if (items.length) await open(items[0]._id);
    });
  }, []);
  const s = study,
    member = s?.members.find((m) => m.id === who);
  const complete = s?.members.filter((m) => m.theme) ?? [],
    paid = complete.filter((m) => m.credit);
  const themes = [...new Set(complete.map((m) => m.theme))];
  const full = s && s.members.length >= s.limit;
  function race() {
    if (!s) return;
    void run(async () => {
      const pair = s.candidates.slice(0, 2);
      const results = await Promise.allSettled(
        pair.map((p) =>
          request("/" + s._id + "/enroll", { id: p.id, eligible: true }),
        ),
      );
      await open(s._id, false);
      const winner = results.findIndex((r) => r.status === "fulfilled");
      if (winner < 0 || results[1 - winner].status !== "rejected")
        throw Error("Study changed. Check the refreshed roster.");
      const loser = results[1 - winner];
      if (
        loser.status === "rejected" &&
        !loser.reason.message.includes("Study full")
      )
        throw loser.reason;
      setWho(pair[winner].id);
      setText("");
      setNote(
        pair[winner].id +
          " won the last seat. " +
          pair[1 - winner].id +
          " received a study full response.",
      );
    });
  }
  function act(action: string, eligible?: boolean) {
    if (!s) return;
    void run(async () => {
      const id = action === "enroll" ? candidate : who;
      const result = await request("/" + s._id + "/" + action, {
        id,
        eligible,
        answer: text,
      });
      await open(s._id, false);
      setText("");
      setWho(id);
      setTab(action === "approve" || result.member.theme ? 2 : 1);
      if (result.replayed) setNote("Already recorded. No duplicate created.");
    });
  }
  return (
    <div className="studio">
      <aside>
        <div className="logo">
          <Layers /> OpsBridge
        </div>
        <p>RESEARCH STUDIO</p>
        <button
          className="new"
          disabled={busy}
          onClick={() => {
            setDraft(true);
            setNote("");
          }}
        >
          <Plus size={17} />
          New study
        </button>
        <p>STUDIES · {list.length}</p>
        {list.map((item) => (
          <button
            className={!draft && item._id === s?._id ? "chosen" : ""}
            key={item._id}
            disabled={busy}
            onClick={() => run(() => open(item._id))}
          >
            {item.title}
            <small>
              {item.role} · {item.limit} seats
            </small>
          </button>
        ))}
        <footer>
          {location.protocol === "https:" ? "Hosted demo · Managed research database" : "Local sandbox"}
          <br />
          Synthetic panel · Simulated USD
        </footer>
      </aside>
      <main>
        <div className="top">
          <span>Operations &nbsp; / &nbsp; Research studio</span>
          <span className="badge">● &nbsp; 10,000 synthetic profiles</span>
        </div>
        {note && <div role="alert">{note}</div>}
        {draft || !s ? (
          <>
            <h1>New study</h1>
            <p>Choose an audience and design a short moderated interview.</p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                void run(async () => {
                  const next = await request("", {
                    ...Object.fromEntries(form),
                    years: Number(form.get("years")),
                    limit: Number(form.get("limit")),
                    reward: Number(form.get("reward")),
                  });
                  setList([next, ...list]);
                  await open(next._id);
                });
              }}
            >
              <article>
                <h2>Study details</h2>
                <label>
                  Study name
                  <input
                    name="title"
                    required
                    minLength={3}
                    maxLength={90}
                    defaultValue={defaults.title}
                  />
                </label>
                <div className="grid">
                  <label>
                    Profession
                    <select name="role">
                      {["Engineering", "Design", "Product"].map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Minimum years
                    <input
                      type="number"
                      name="years"
                      required
                      min={0}
                      max={15}
                      defaultValue={5}
                    />
                  </label>
                  <label>
                    Seats
                    <input
                      type="number"
                      name="limit"
                      required
                      min={1}
                      max={100}
                      defaultValue={3}
                    />
                  </label>
                  <label>
                    Reward ($)
                    <input
                      type="number"
                      name="reward"
                      required
                      min={1}
                      max={500}
                      defaultValue={25}
                    />
                  </label>
                </div>
                <h2>Interview guide</h2>
                <label>
                  Screener · Yes qualifies
                  <input
                    required
                    name="screen"
                    minLength={5}
                    maxLength={200}
                    defaultValue={defaults.screen}
                  />
                </label>
                <label>
                  Opening question
                  <textarea
                    required
                    name="question"
                    minLength={5}
                    maxLength={300}
                    defaultValue={defaults.question}
                  />
                </label>
                <div className="row">
                  <small>One adaptive follow-up per interview</small>
                  <button disabled={busy}>
                    Create study <ArrowRight size={16} />
                  </button>
                </div>
              </article>
            </form>
          </>
        ) : (
          <>
            <div className="row">
              <h1>{s.title}</h1>
              <button
                className="soft"
                aria-label="Refresh"
                disabled={busy}
                onClick={() => run(() => open(s._id, false))}
              >
                <RefreshCw size={16} />
              </button>
            </div>
            <p>
              {s.role} · {s.years}+ years of experience · ${s.reward} per
              approved interview
            </p>
            <div className="stats grid">
              <div>
                Matched<strong>{s.matches.toLocaleString()}</strong>
              </div>
              <div>
                Enrolled
                <strong>
                  {s.members.length} / {s.limit}
                </strong>
                <progress max={s.limit} value={s.members.length} />
              </div>
              <div>
                Completed<strong>{complete.length}</strong>
              </div>
              <div>
                Credited<strong>${paid.length * s.reward}</strong>
              </div>
            </div>
            <nav>
              {["Recruit", "Interviews", "Insights & rewards"].map(
                (name, i) => (
                  <button
                    key={name}
                    disabled={busy}
                    className={i === tab ? "active" : ""}
                    onClick={() => {
                      setTab(i);
                      setNote("");
                    }}
                  >
                    {
                      [
                        <Users key="people" size={17} />,
                        <MessagesSquare key="chat" size={17} />,
                        <ChartColumn key="chart" size={17} />,
                      ][i]
                    }
                    {name}
                  </button>
                ),
              )}
            </nav>
            {tab === 0 && (
              <article>
                <h2>{full ? "Study full" : "Screen a participant"}</h2>
                {full ? (
                  <p>
                    All seats have been reserved. Open Interviews to continue.
                  </p>
                ) : (
                  <>
                    <label>
                      Top matches · opted in
                      <select
                        value={candidate}
                        onChange={(e) => {
                          setCandidate(e.target.value);
                          setNote("");
                        }}
                      >
                        {s.candidates.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.id} · {p.role} · {p.years} years
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="prompt">
                      <small>PARTICIPANT VIEW · {candidate}</small>
                      <h3>{s.screen}</h3>
                      <div className="actions">
                        <button
                          disabled={busy}
                          onClick={() => act("enroll", true)}
                        >
                          Yes, join study
                        </button>
                        <button
                          className="soft"
                          disabled={busy}
                          onClick={() => act("enroll", false)}
                        >
                          No
                        </button>
                      </div>
                    </div>
                    {s.limit - s.members.length === 1 &&
                      s.candidates.length >= 2 && (
                        <>
                          <p>
                            Send two simultaneous Yes responses from{" "}
                            {s.candidates[0].id} and {s.candidates[1].id}.
                          </p>
                          <button disabled={busy} onClick={race}>
                            Race for the last seat
                          </button>
                        </>
                      )}
                  </>
                )}
              </article>
            )}
            {tab === 1 && (
              <article>
                <h2>Participant interview</h2>
                {s.members.length ? (
                  <label>
                    Reserved seats
                    <select
                      value={who}
                      onChange={(e) => {
                        setWho(e.target.value);
                        setText("");
                      }}
                    >
                      <option disabled value="">
                        Select participant
                      </option>
                      {s.members.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.id} · {m.stage}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <p>Recruit a participant to start.</p>
                )}
                {member && (
                  <>
                    <div className="prompt">
                      <small>MODERATOR</small>
                      <h3>{s.question}</h3>
                      {member.answer && (
                        <>
                          <blockquote>{member.answer}</blockquote>
                          <small>ADAPTIVE FOLLOW-UP</small>
                          <h3>{member.probe}</h3>
                        </>
                      )}
                      {member.follow && (
                        <blockquote>{member.follow}</blockquote>
                      )}
                    </div>
                    {member.follow ? (
                      <p>
                        <CheckCircle2 size={16} /> Completed ·{" "}
                        {member.credit ? "Reward credited" : "Awaiting review"}
                      </p>
                    ) : (
                      <>
                        <label>
                          Response
                          <textarea
                            value={text}
                            placeholder="Enter synthetic feedback…"
                            maxLength={1000}
                            onChange={(e) => setText(e.target.value)}
                          />
                        </label>
                        <div className="row">
                          <button
                            className="soft"
                            onClick={() =>
                              setText(
                                member.answer
                                  ? "The charts took ten seconds to load during incident triage."
                                  : "The dashboard was slow to load when I checked a new alert.",
                              )
                            }
                          >
                            Use sample response
                          </button>
                          <button
                            disabled={busy || text.trim().length < 10}
                            onClick={() =>
                              act(member.answer ? "follow" : "answer")
                            }
                          >
                            {member.answer ? "Submit interview" : "Send answer"}
                          </button>
                        </div>
                      </>
                    )}
                  </>
                )}
              </article>
            )}
            {tab === 2 && (
              <>
                <article>
                  <h2>Response themes</h2>
                  <p>
                    Local text classifier · one suggested theme per interview
                  </p>
                  {themes.map((t) => (
                    <div key={t} className="theme">
                      {t}
                      <progress
                        value={complete.filter((m) => m.theme === t).length}
                        max={complete.length}
                      />
                      {complete.filter((m) => m.theme === t).length}
                    </div>
                  ))}
                  {!complete.length && (
                    <p>
                      Complete an interview to see themes and review responses.
                    </p>
                  )}
                </article>
                {complete.map((m) => (
                  <article key={m.id}>
                    <div className="row">
                      <h2>{m.id}</h2>
                      <span className="badge">{m.theme}</span>
                    </div>
                    <small>{s.question}</small>
                    <blockquote>{m.answer}</blockquote>
                    <small>{m.probe}</small>
                    <blockquote>{m.follow}</blockquote>
                    {m.credit ? (
                      <div className="prompt">
                        <b>Credited ${m.credit.usd} · Simulated</b>
                        <small>
                          {m.credit.reference} ·{" "}
                          {new Date(m.credit.at).toLocaleString()}
                        </small>
                      </div>
                    ) : (
                      <button
                        disabled={busy}
                        onClick={() => {
                          void run(async () => {
                            await request("/" + s._id + "/approve", {
                              id: m.id,
                            });
                            await open(s._id, false);
                          });
                        }}
                      >
                        Approve ${s.reward} reward
                      </button>
                    )}
                  </article>
                ))}
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<Studio />);
