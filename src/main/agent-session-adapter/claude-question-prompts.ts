import type { PermissionResult } from '@anthropic-ai/claude-agent-sdk'
import type {
  AgentJournalPromptOption,
  AgentJournalQuestion,
  AgentJournalQuestionItem
} from '../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionQuestionAnswer } from '../../shared/agent-session/requests/prompts/agent-session-question-answer'
import { askOptionPreview } from '../../shared/native-chat/input/questions/native-chat-ask-option-preview'
import { PROMPT_PENDING, promptText } from './claude-approval-prompts'

// AskUserQuestion as upstream v1.4.304's Claude chat writes and answers it, which its copied UI reads.

type ClaudeQuestion = Record<string, unknown>

function record(value: unknown): value is ClaudeQuestion {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function claudeQuestions(input: Record<string, unknown>): ClaudeQuestion[] {
  return Array.isArray(input.questions) ? input.questions.filter(record) : []
}

/** The key Claude reads an answer under: its question text, as Claude's own card sends it. */
function providerQuestionId(question: ClaudeQuestion, index: number): string {
  return promptText(question.question) ?? promptText(question.header) ?? `question-${index + 1}`
}

function encodeOptionId(questionId: string, answer: string): string {
  return `${encodeURIComponent(questionId)}:${encodeURIComponent(answer)}`
}

function questionOptions(question: ClaudeQuestion, address: string): AgentJournalPromptOption[] {
  const options = Array.isArray(question.options) ? question.options : []
  // Claude draws previews only on single-select questions.
  const singleSelect = question.multiSelect !== true
  return options.flatMap((value, index) => {
    const option = record(value) ? value : null
    const label = promptText(option?.label)
    const description = promptText(option?.description)
    const preview = singleSelect ? askOptionPreview(option) : null
    return label
      ? [
          {
            id: encodeOptionId(address, `choice-${index + 1}`),
            label,
            ...(description ? { description } : {}),
            ...(preview ? { preview } : {})
          }
        ]
      : []
  })
}

/** The question row for an AskUserQuestion ask, or null when it asks nothing readable. */
export function claudeQuestionBody(
  input: Record<string, unknown>
): AgentJournalQuestionItem | null {
  const questions = claudeQuestions(input).flatMap((question, index): AgentJournalQuestion[] => {
    const address = `q${index + 1}`
    const text = promptText(question.question) ?? promptText(question.header)
    const header = promptText(question.header)
    return text
      ? [
          {
            id: address,
            question: text,
            ...(header ? { header } : {}),
            options: questionOptions(question, address),
            multiSelect: question.multiSelect === true,
            freeTextQuestionId: address,
            // Claude takes answers that leave a question out, as its own question card sends.
            skippable: true
          }
        ]
      : []
  })
  const first = questions[0]
  if (!first) {
    return null
  }
  const legacyCompatible = questions.length === 1 && !first.multiSelect
  return {
    kind: 'question',
    question: first.question,
    options: legacyCompatible ? first.options : [],
    ...(legacyCompatible ? { freeTextQuestionId: first.freeTextQuestionId } : {}),
    questions,
    resolution: { ...PROMPT_PENDING }
  }
}

function selectedLabel(question: ClaudeQuestion, address: string, optionId: string): string | null {
  const separator = optionId.indexOf(':')
  let prefix: string
  let answer: string
  try {
    prefix = decodeURIComponent(optionId.slice(0, separator))
    answer = decodeURIComponent(optionId.slice(separator + 1))
  } catch {
    return null
  }
  if (separator <= 0 || prefix !== address) {
    return null
  }
  const choice = /^choice-([1-9]\d*)$/.exec(answer)
  const options = Array.isArray(question.options) ? question.options : []
  const option = choice ? options[Number(choice[1]) - 1] : undefined
  return record(option) ? promptText(option.label) : answer
}

/** The SDK reply carrying the person's answers, or null when they do not fit the questions. */
export function claudeQuestionReply(
  ask: { input: Record<string, unknown>; toolUseID: string },
  answers: readonly AgentSessionQuestionAnswer[]
): PermissionResult | null {
  const replies: Record<string, string | string[]> = {}
  const questions = claudeQuestions(ask.input)
  for (const [index, question] of questions.entries()) {
    const address = `q${index + 1}`
    const answer = answers.find((entry) => entry.questionId === address)
    const selected = (answer?.optionIds ?? []).map((id) => selectedLabel(question, address, id))
    if (selected.some((label) => label === null)) {
      return null
    }
    const labels = selected as string[]
    const other = answer?.other?.trim()
    if (labels.length === 0 && !other) {
      // Claude's own question card leaves a skipped question out of `answers`.
      continue
    }
    if (question.multiSelect === true) {
      replies[providerQuestionId(question, index)] = [...labels, ...(other ? [other] : [])]
    } else if (labels.length > 1) {
      return null
    } else {
      replies[providerQuestionId(question, index)] = other || labels[0]!
    }
  }
  if (Object.keys(replies).length === 0) {
    return null
  }
  return {
    behavior: 'allow',
    updatedInput: { ...ask.input, answers: replies },
    toolUseID: ask.toolUseID
  }
}
