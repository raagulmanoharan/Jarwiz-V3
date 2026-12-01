import { z } from 'zod';

export const specialists = ['builder', 'research', 'design'] as const;
export type Specialist = typeof specialists[number];
export const teamNames = { manager: 'Jarwiz', writing: 'Writing', builder: 'Builder', research: 'Research', design: 'Design' } as const;

export const teamEventSchema = z.object({
  actor: z.enum(['manager', 'writing', ...specialists]),
  kind: z.enum(['planning', 'assigned', 'working', 'completed', 'failed', 'reviewing', 'decision']),
  detail: z.string().trim().min(1).max(240).optional(),
  at: z.iso.datetime(),
});
export type TeamEvent = z.infer<typeof teamEventSchema>;
export const teamActivitySchema = z.array(teamEventSchema).max(16);

export interface ActiveTeamRun {
  promptId: string;
  events: TeamEvent[];
}

export interface TeamRun extends ActiveTeamRun {
  request: string;
  at: string;
  status: 'running' | 'completed' | 'failed';
}
