import type { ChatHistoryItem, Llama, LlamaChatSession, LlamaContext, LlamaModel } from 'node-llama-cpp';
import type { Engine } from './classify.ts';
import { EngineTimeout } from './classify.ts';
import type { Prompted } from './prompt.ts';
import { EXAMPLES, SYSTEM_PROMPT } from './prompt.ts';

/** Phần đầu cố định của mọi lượt hỏi. llama.cpp giữ lại phần này nên mỗi dòng chỉ tốn thời gian đọc phần mới. */
const HISTORY: ChatHistoryItem[] = [
  { type: 'system', text: SYSTEM_PROMPT },
  ...EXAMPLES.flatMap(({ user, assistant }): ChatHistoryItem[] => [
    { type: 'user', text: user },
    { type: 'model', response: [assistant] },
  ]),
];

const CONTEXT_TOKENS = 6144;
const MAX_ANSWER_TOKENS = 80;

export interface LlamaEngine extends Engine {
  /** Phần cứng đang dùng: 'metal', 'cuda', 'vulkan' hoặc 'cpu'. */
  readonly device: string;
  dispose(): Promise<void>;
}

/** Nạp model và đọc sẵn phần lời nhắc cố định, để dòng đầu tiên của buổi họp không phải chờ. */
export async function loadEngine(modelPath: string, options: { gpu?: 'auto' | false; llama?: Llama } = {}): Promise<LlamaEngine> {
  const { getLlama, LlamaChatSession: Session, LlamaLogLevel } = await import('node-llama-cpp');
  const llama =
    options.llama ??
    (await getLlama({ gpu: options.gpu ?? 'auto', build: 'never', logLevel: LlamaLogLevel.error, progressLogs: false }));
  const model: LlamaModel = await llama.loadModel({ modelPath });
  const context: LlamaContext = await model.createContext({ contextSize: Math.min(CONTEXT_TOKENS, model.trainContextSize) });
  const sequence = context.getSequence();
  const session: LlamaChatSession = new Session({ contextSequence: sequence, chatWrapper: await quietWrapper(model) });

  const ask = async ({ user, schema }: Pick<Prompted, 'user' | 'schema'>, timeoutMs: number): Promise<unknown> => {
    const signal = AbortSignal.timeout(timeoutMs);
    session.setChatHistory(structuredClone(HISTORY));
    const grammar = await llama.createGrammarForJsonSchema(schema as never);
    const answer = session.prompt(user, {
      grammar,
      signal,
      temperature: 0,
      maxTokens: MAX_ANSWER_TOKENS,
      budgets: { thoughtTokens: 0 },
    });
    return JSON.parse(
      await answer.catch((error: unknown) => {
        throw signal.aborted ? new EngineTimeout(`Quá ${timeoutMs} ms`) : error;
      }),
    );
  };

  session.setChatHistory(structuredClone(HISTORY));
  await session.preloadPrompt('Topic:\n');
  // Vài kiến trúc (Qwen3.5, Gemma 4) không lùi lại được nếu không đánh dấu, và sẽ phải đọc lại cả phần đầu.
  if (sequence.needsCheckpoints) await sequence.takeCheckpoint();

  // Model chỉ xử lý được một câu hỏi một lúc.
  let queue: Promise<unknown> = Promise.resolve();
  return {
    device: llama.gpu || 'cpu',
    ask(prompt, timeoutMs) {
      const turn = queue.then(() => ask(prompt, timeoutMs));
      queue = turn.catch(() => undefined);
      return turn;
    },
    async dispose() {
      await queue;
      await context.dispose();
      await model.dispose();
      if (!options.llama) await llama.dispose();
    },
  };
}

/** Tắt phần "suy nghĩ" của model: việc xếp dòng cần nhanh, và kết quả đã bị ép theo khuôn. */
async function quietWrapper(model: LlamaModel) {
  const { Gemma4ChatWrapper, QwenChatWrapper, resolveChatWrapper } = await import('node-llama-cpp');
  const wrapper = resolveChatWrapper(model);
  if (wrapper instanceof QwenChatWrapper) return new QwenChatWrapper({ variation: wrapper.variation, thoughts: 'discourage' });
  if (wrapper instanceof Gemma4ChatWrapper) return new Gemma4ChatWrapper({ reasoning: false });
  return wrapper;
}
