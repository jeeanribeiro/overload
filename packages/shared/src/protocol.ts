import { z } from 'zod';
import { MAX_NICKNAME_LENGTH, ROOM_CODE_LENGTH, MAX_PLAYERS_PER_ROOM } from './constants';

const v = z.literal(1);
const serial = z
  .int()
  .positive()
  .max(2 ** 31 - 1);
const secret = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const roomCodeSchema = z
  .string()
  .length(ROOM_CODE_LENGTH)
  .regex(/^[A-Za-z0-9]+$/)
  .toUpperCase();

export const profileMessageSchema = z.strictObject({
  v,
  nickname: z
    .string()
    .trim()
    .min(1)
    .max(MAX_NICKNAME_LENGTH)
    .regex(/^[^\p{Cc}\p{Cf}]+$/u),
  skin: z.int().min(0).max(2),
});

export const matchMessageSchema = profileMessageSchema
  .extend({
    mode: z.enum(['play', 'create', 'join', 'resume']),
    roomCode: roomCodeSchema.optional(),
    resumeToken: secret.optional(),
    accessToken: z
      .string()
      .min(1)
      .max(8192)
      .regex(/^[\w.-]+$/)
      .optional(),
  })
  .refine(
    (msg) =>
      (msg.mode === 'join' || msg.mode === 'resume') === !!msg.roomCode &&
      (msg.mode === 'resume') === !!msg.resumeToken,
  );

export const joinMessageSchema = z.strictObject({ v, ticket: secret });
export const startMessageSchema = z.strictObject({
  v,
  bots: z
    .int()
    .min(0)
    .max(MAX_PLAYERS_PER_ROOM - 1),
});

// A dropped packet can be retried with a fresh seq and the same action IDs.
export const inputMessageSchema = z.strictObject({
  v,
  matchId: z.string().min(1).max(64),
  seq: serial,
  moveX: z.number().min(-1).max(1),
  moveY: z.number().min(-1).max(1),
  actions: z
    .array(z.strictObject({ id: serial, kind: z.enum(['dash', 'shield', 'pulse']) }))
    .max(8)
    .refine((actions) => actions.every(({ id }, index) => id > (actions[index - 1]?.id ?? 0))),
});

export type ProfileMessage = z.infer<typeof profileMessageSchema>;
export type StartMessage = z.infer<typeof startMessageSchema>;
export type MatchMessage = z.infer<typeof matchMessageSchema>;
export type JoinMessage = z.infer<typeof joinMessageSchema>;
export type InputMessage = z.infer<typeof inputMessageSchema>;
