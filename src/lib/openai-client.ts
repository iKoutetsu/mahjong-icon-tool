import OpenAI from "openai";

const DEFAULT_GEMINI_MODEL = "gemini-2.5-pro";
const DEFAULT_TEXT_MODEL = "gpt-4o-mini";

export function getOpenAICompatibleClient(apiKey?: string) {
  const key = apiKey?.trim() || process.env.OPENAI_API_KEY?.trim();
  if (!key) return null;

  const baseURL = process.env.OPENAI_BASE_URL?.trim();
  return new OpenAI({
    apiKey: key,
    ...(baseURL ? { baseURL } : {}),
  });
}

export function getGeminiModel() {
  return process.env.OPENAI_GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

export function getOpenAITextModel() {
  return process.env.OPENAI_TEXT_MODEL?.trim() || DEFAULT_TEXT_MODEL;
}
