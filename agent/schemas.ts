import { z } from 'zod'

export const ProposedChangeSchema = z.object({
  event_id: z.string(),
  action: z.enum(['move', 'consolidate', 'protect', 'flag']),
  rationale: z.string(),
  new_time: z.string().optional(),
})

export const WeekPlanSchema = z.object({
  proposed_changes: z.array(ProposedChangeSchema),
  theme_assignments: z.record(z.string(), z.string()),
  deep_work_blocks: z.array(z.object({
    day: z.string(),
    start: z.string(),
    duration_minutes: z.number(),
  })),
  confidence: z.number().min(0).max(1),
  summary: z.string(),
})

export const CategoryResponseSchema = z.object({
  results: z.array(z.object({
    normalized_title: z.string(),
    category: z.string(),
    confidence: z.number(),
  }))
})

export type WeekPlan = z.infer<typeof WeekPlanSchema>
export type ProposedChange = z.infer<typeof ProposedChangeSchema>
export type CategoryResponse = z.infer<typeof CategoryResponseSchema>
