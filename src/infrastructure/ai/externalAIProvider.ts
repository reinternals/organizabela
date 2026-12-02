import { z } from 'zod';

import type { AIProvider, PlanningContext, ProviderStatus, SuggestionDraft } from '@/domain/providers';

/**
 * IA externa via proxy no backend (ex.: Supabase Edge Function `assistant`), que guarda a chave
 * do provedor. O app nunca contém a chave (spec §3.3 e §9).
 *
 * Contrato do proxy: POST { context: PlanningContext } -> { suggestions: SuggestionDraft[] }.
 * As respostas são tratadas como não confiáveis: validadas aqui (formato) e depois pelo
 * validador determinístico do domínio (conteúdo).
 */
const changeSchema = z.object({
  taskId: z.string().min(1),
  kind: z.enum(['reschedule', 'update_estimate']),
  from: z.object({
    plannedDate: z.string().nullable(),
    start: z.string().nullable(),
    end: z.string().nullable(),
    estimatedMinutes: z.number().nullable(),
  }),
  to: z.object({
    plannedDate: z.string().nullable(),
    start: z.string().nullable(),
    end: z.string().nullable(),
    estimatedMinutes: z.number().nullable(),
  }),
});

const draftSchema = z.object({
  type: z.enum([
    'reschedule_overdue',
    'resolve_conflict',
    'reduce_overload',
    'adjust_estimate',
    'schedule_unplanned',
    'weekly_redistribution',
    'goal_without_progress',
  ]),
  title: z.string().min(1).max(200),
  explanation: z.string().min(1).max(1000),
  reason: z.string().min(1).max(1000),
  impact: z.string().min(1).max(500),
  affectedTaskIds: z.array(z.string()).max(20),
  proposedChanges: z.array(changeSchema).max(20),
});

const responseSchema = z.object({ suggestions: z.array(draftSchema).max(10) });

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export class ExternalAIProvider implements AIProvider {
  readonly id = 'external' as const;

  constructor(
    private readonly proxyUrl: string,
    private readonly fetcher: FetchLike = fetch as unknown as FetchLike,
    private readonly headers: Record<string, string> = {},
  ) {}

  status(): ProviderStatus {
    return { state: 'available' };
  }

  async suggest(context: PlanningContext): Promise<SuggestionDraft[]> {
    const response = await this.fetcher(this.proxyUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...this.headers },
      body: JSON.stringify({ context }),
    });
    if (!response.ok) throw new Error(`IA externa respondeu ${response.status}`);
    const parsed = responseSchema.safeParse(await response.json());
    if (!parsed.success) throw new Error('Resposta da IA externa em formato inesperado');
    return parsed.data.suggestions.map((s) => ({
      ...s,
      source: 'external_ai' as const,
      fingerprint: `ai:${s.type}:${[...s.affectedTaskIds].sort().join(',')}`,
    }));
  }
}
