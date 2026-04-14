import Database from 'better-sqlite3'
import { getAllCacheEntries } from './db'

export interface KeywordModel {
  weights: Record<string, Record<string, number>>  // category -> word -> weight
  trainingSize: number
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[\s|,\-_/]+/)
    .filter(w => w.length > 2)
}

export function buildKeywordModel(db: Database.Database): KeywordModel {
  const rows = getAllCacheEntries(db)

  if (rows.length < 50) {
    return { weights: {}, trainingSize: rows.length }
  }

  const counts: Record<string, Record<string, number>> = {}  // category -> word -> total count
  const categoryTotals: Record<string, number> = {}

  for (const { normalized_title, category, seen_count } of rows) {
    const words = tokenize(normalized_title)
    counts[category] ??= {}
    categoryTotals[category] = (categoryTotals[category] ?? 0) + seen_count

    for (const word of words) {
      counts[category][word] = (counts[category][word] ?? 0) + seen_count
    }
  }

  // Normalize to per-category word weights (relative frequency within category)
  const weights: Record<string, Record<string, number>> = {}
  for (const [category, wordCounts] of Object.entries(counts)) {
    weights[category] = {}
    const total = categoryTotals[category]
    for (const [word, count] of Object.entries(wordCounts)) {
      weights[category][word] = count / total
    }
  }

  return { weights, trainingSize: rows.length }
}

export function classifyLocally(
  title: string,
  calendarName: string,
  model: KeywordModel
): { category: string; confidence: number } | null {
  if (model.trainingSize < 50 || Object.keys(model.weights).length === 0) return null

  const words = tokenize(`${calendarName} ${title}`)
  const scores: Record<string, number> = {}

  for (const [category, wordWeights] of Object.entries(model.weights)) {
    scores[category] = words.reduce((sum, w) => sum + (wordWeights[w] ?? 0), 0)
  }

  const entries = Object.entries(scores).sort((a, b) => b[1] - a[1])
  if (entries.length === 0 || entries[0][1] === 0) return null

  const total = entries.reduce((sum, [, s]) => sum + s, 0)
  const confidence = entries[0][1] / total

  return confidence >= 0.65 ? { category: entries[0][0], confidence } : null
}
