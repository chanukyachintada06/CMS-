import type { ChatbotKbEntry } from '@/types/portfolio';

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'am', 'be', 'been', 'being',
  'do', 'does', 'did', 'can', 'could', 'would', 'should', 'will', 'shall',
  'have', 'has', 'had', 'what', 'which', 'who', 'whom', 'where', 'when',
  'why', 'how', 'i', 'me', 'my', 'mine', 'you', 'your', 'yours', 'we', 'our',
  'ours', 'they', 'their', 'theirs', 'it', 'its', 'this', 'that', 'these',
  'those', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from', 'about',
  'into', 'or', 'and', 'as', 'if', 'not', 'no', 'yes', 'please', 'tell',
  'know', 'more', 'any', 'some', 'there', 'here', 'also', 'just', 'get',
]);

export function normalizeChatbotText(raw?: string | null): string {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s+#.-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeChatbotQuery(raw?: string | null): string[] {
  const norm = normalizeChatbotText(raw).replace(/[.,]/g, ' ');
  const parts = norm
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w));
  return Array.from(new Set(parts));
}

export function extractKeywordsFromQuestion(raw?: string | null): string[] {
  return tokenizeChatbotQuery(raw).slice(0, 8);
}

export interface ChatbotMatchResult {
  entry: ChatbotKbEntry;
  score: number;
  matchedKeywords: string[];
}

export function matchChatbotQuestion(
  query: string,
  entries: ChatbotKbEntry[]
): ChatbotMatchResult | null {
  const normQuery = normalizeChatbotText(query);
  if (!normQuery || normQuery.length < 2) return null;

  const queryTokens = tokenizeChatbotQuery(query);
  const rawTokens = Array.from(
    new Set(
      normQuery
        .split(/\s+/)
        .map((w) => w.trim())
        .filter((w) => w.length > 1)
    )
  );
  const activeTokens = queryTokens.length > 0 ? queryTokens : rawTokens;
  if (activeTokens.length === 0) return null;

  let best: ChatbotMatchResult | null = null;

  for (const entry of entries) {
    if (!entry.is_active) continue;

    let score = 0;
    const matchedKeywords: string[] = [];
    const normQuestion = normalizeChatbotText(entry.question);

    if (normQuestion && normQuery === normQuestion) {
      score += 120;
    } else if (
      normQuestion &&
      normQuery.length >= 6 &&
      (normQuestion.includes(normQuery) || normQuery.includes(normQuestion))
    ) {
      score += 48;
    }

    for (const rawKw of entry.keywords || []) {
      const kw = normalizeChatbotText(rawKw);
      if (!kw) continue;

      if (kw.includes(' ')) {
        if (normQuery.includes(kw)) {
          score += 34;
          matchedKeywords.push(rawKw);
        }
        continue;
      }

      if (activeTokens.includes(kw) || rawTokens.includes(kw)) {
        score += 24;
        matchedKeywords.push(rawKw);
      } else if (
        kw.length >= 4 &&
        activeTokens.some(
          (tok) =>
            tok.length >= 4 && (tok.startsWith(kw.slice(0, 4)) || kw.startsWith(tok.slice(0, 4)))
        )
      ) {
        score += 12;
        matchedKeywords.push(rawKw);
      }
    }

    const questionTokens = tokenizeChatbotQuery(entry.question);
    if (questionTokens.length > 0) {
      let qMatches = 0;
      for (const qt of questionTokens) {
        if (
          activeTokens.includes(qt) ||
          (qt.length >= 4 && activeTokens.some((at) => at.length >= 4 && (at.startsWith(qt) || qt.startsWith(at))))
        ) {
          qMatches += 1;
        }
      }
      if (qMatches > 0) {
        const qCoverage = qMatches / Math.max(questionTokens.length, activeTokens.length);
        score += Math.round(qCoverage * 38) + Math.min(qMatches * 6, 18);
      }
    }

    const normCat = normalizeChatbotText(entry.category);
    if (normCat && activeTokens.includes(normCat)) {
      score += 12;
    }

    const answerTokens = tokenizeChatbotQuery(entry.answer);
    if (answerTokens.length > 0) {
      let aMatches = 0;
      for (const at of activeTokens) {
        if (answerTokens.includes(at)) aMatches += 1;
      }
      if (aMatches > 0) {
        score += Math.min(aMatches * 6, 18);
      }
    }

    if (!best || score > best.score) {
      best = {
        entry,
        score,
        matchedKeywords: Array.from(new Set(matchedKeywords)),
      };
    }
  }

  if (!best || best.score < 20) {
    return null;
  }

  return best;
}
