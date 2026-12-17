import type { PodiumEntry, Ranking } from '@overload/shared';

export interface Outcome {
  matchId: string;
  seed: number;
  public: boolean;
  results: (PodiumEntry & { userId: string | null })[];
}

export interface Records {
  finish: (outcome: Outcome) => Promise<void>;
  ranking: () => Promise<Ranking>;
  presence?: (sessionId: string, userId: string, code: string | null) => Promise<void>;
  close?: () => Promise<void>;
}

export class SessionRecords implements Records {
  private readonly matches = new Set<string>();
  private readonly scores = new Map<string, Ranking['entries'][number]>();

  finish(outcome: Outcome): Promise<void> {
    if (this.matches.has(outcome.matchId)) return Promise.resolve();
    if (this.matches.size >= 4096) this.matches.delete(this.matches.values().next().value ?? '');
    this.matches.add(outcome.matchId);
    for (const row of outcome.results) {
      if (row.bot) continue;
      const id = row.userId ?? row.id;
      const prior = this.scores.get(id);
      if (!prior && this.scores.size >= 2048)
        this.scores.delete(this.scores.keys().next().value ?? '');
      this.scores.set(id, {
        nickname: row.nickname,
        wins: (prior?.wins ?? 0) + Number(row.place === 1 && !row.abandoned),
        matches: (prior?.matches ?? 0) + 1,
      });
    }
    return Promise.resolve();
  }

  ranking(): Promise<Ranking> {
    const entries = [...this.scores.values()].sort(
      (a, b) => b.wins - a.wins || b.matches - a.matches || a.nickname.localeCompare(b.nickname),
    );
    return Promise.resolve({ persistent: false, entries: entries.slice(0, 50) });
  }
}

// Serialize writes outside the fixed-step loop. Presence has its own queue so
// an outage or a busy lobby cannot keep a finished match from being recorded.
class WriteQueue {
  private tail = Promise.resolve();
  private depth = 0;
  constructor(
    private readonly name: string,
    private readonly attempts: number,
  ) {}

  push(work: () => Promise<void>) {
    if (this.depth >= 512) {
      console.error(`Skipping ${this.name}: write queue full.`);
      return;
    }
    this.depth++;
    this.tail = this.tail.then(async () => {
      try {
        for (let attempt = 1; ; attempt++) {
          try {
            await work();
            return;
          } catch {
            if (attempt >= this.attempts) {
              console.error(`Could not save ${this.name} after ${attempt} attempt(s).`);
              return;
            }
            await new Promise((resolve) => setTimeout(resolve, attempt * 200));
          }
        }
      } finally {
        this.depth--;
      }
    });
  }

  flush() {
    return this.tail;
  }
}

export class RecordWriter {
  private readonly results = new WriteQueue('match result', 3);
  private readonly memberships = new WriteQueue('lobby membership', 1);

  constructor(private readonly records: Records) {}

  ranking() {
    return this.records.ranking();
  }

  finish(outcome: Outcome) {
    this.results.push(() => this.records.finish(outcome));
  }

  presence(sessionId: string, userId: string | null, code: string | null) {
    const update = this.records.presence;
    if (userId && update) this.memberships.push(() => update(sessionId, userId, code));
  }
  async close() {
    await Promise.all([this.results.flush(), this.memberships.flush()]);
    await this.records.close?.();
  }
}
