import { Pool } from 'pg';
import type { Ranking } from '@overload/shared';
import type { Records, Outcome } from './records';

export class PostgresRecords implements Records {
  private readonly pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({
      connectionString,
      max: 4,
      connectionTimeoutMillis: 3000,
      query_timeout: 5000,
      statement_timeout: 4000,
    });
    this.pool.on('error', () => console.error('PostgreSQL connection lost.'));
  }

  async finish(outcome: Outcome) {
    await this.pool.query(
      'select overload.finish_match($1::uuid,$2::integer,$3::boolean,$4::jsonb)',
      [outcome.matchId, outcome.seed, outcome.public, JSON.stringify(outcome.results)],
    );
  }

  async ranking(): Promise<Ranking> {
    const { rows } = await this.pool.query<Ranking['entries'][number]>(
      'select nickname, wins, matches from public.leaderboard order by wins desc, matches desc, id limit 50',
    );
    return { persistent: true, entries: rows };
  }

  readonly presence = async (sessionId: string, userId: string, code: string | null) => {
    await this.pool.query('select overload.set_membership($1::uuid,$2::uuid,$3::text)', [
      sessionId,
      userId,
      code,
    ]);
  };

  async close() {
    await this.pool.end();
  }
}
