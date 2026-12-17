import { describe, expect, it } from 'vitest';
import {
  inputMessageSchema,
  joinMessageSchema,
  startMessageSchema,
  profileMessageSchema,
  matchMessageSchema,
} from '../src/index';

const profile = { v: 1, nickname: ' Ada ', skin: 0 };
const ticket = 'x'.repeat(43);

describe('match and join', () => {
  it('trims names and normalizes the code', () => {
    expect(matchMessageSchema.parse({ ...profile, mode: 'join', roomCode: 'ab2z' })).toMatchObject({
      nickname: 'Ada',
      roomCode: 'AB2Z',
    });
    expect(
      matchMessageSchema.parse({
        ...profile,
        mode: 'resume',
        roomCode: 'CCCC',
        resumeToken: ticket,
      }),
    ).toBeTruthy();
    expect(joinMessageSchema.parse({ v: 1, ticket })).toBeTruthy();
  });
  it('rejects empty, oversized and deceptive names, illegal skins and extra keys', () => {
    for (const invalid of [
      { nickname: '  ' },
      { nickname: 'x'.repeat(40) },
      { nickname: 'A\u202e2' },
      { skin: 3 },
      { admin: true },
      { v: 2 },
    ]) {
      expect(profileMessageSchema.safeParse({ ...profile, ...invalid }).success).toBe(false);
    }
  });
  it('distinguishes matchmaking, resuming and socket authentication', () => {
    for (const invalid of [
      { roomCode: 'toolong' },
      { roomCode: '<a1>' },
      { mode: 'join' },
      { mode: 'resume', roomCode: 'AAAA' },
      { mode: 'create', resumeToken: ticket },
      { mode: 'join', roomCode: 'ABCD', admin: true },
    ]) {
      expect(matchMessageSchema.safeParse({ ...profile, mode: 'join', ...invalid }).success).toBe(
        false,
      );
    }
    expect(joinMessageSchema.safeParse({ ...profile, ticket }).success).toBe(false);
    expect(joinMessageSchema.safeParse({ v: 1, ticket: 'guess' }).success).toBe(false);
    expect(startMessageSchema.safeParse({ v: 1, bots: 8 }).success).toBe(false);
    expect(startMessageSchema.safeParse({ v: 1, bots: 0, seed: 5 }).success).toBe(false);
  });
});

describe('inputMessageSchema', () => {
  const valid = { v: 1, matchId: 'test', seq: 1, moveX: 0.5, moveY: -1, actions: [] };
  const dash = { id: 1, kind: 'dash' };
  it('accepts movement and multiple action requests', () => {
    expect(inputMessageSchema.parse(valid)).toEqual(valid);
    expect(
      inputMessageSchema.parse({ ...valid, actions: [dash, { id: 2, kind: 'pulse' }] }).actions,
    ).toHaveLength(2);
  });
  it('rejects invalid vectors, numbers and injected authority', () => {
    for (const invalid of [
      { moveX: 50 },
      { moveY: -1.01 },
      { moveX: NaN },
      { moveY: Infinity },
      { seq: '1' },
      { seq: 0 },
      { speed: 9000 },
      { sprint: true },
      { x: 1 },
    ]) {
      expect(inputMessageSchema.safeParse({ ...valid, ...invalid }).success).toBe(false);
    }
  });
  it('rejects invalid, excessive or out-of-order actions', () => {
    for (const actions of [
      [dash, dash],
      [{ ...dash, id: 2 }, dash],
      [{ ...dash, kind: 'teleport' }],
      [{ ...dash, speed: 2 }],
      Array.from({ length: 9 }, (_, i) => ({ ...dash, id: i + 1 })),
    ]) {
      expect(inputMessageSchema.safeParse({ ...valid, actions }).success).toBe(false);
    }
  });
});
