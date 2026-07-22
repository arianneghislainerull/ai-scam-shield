// llm-client.ts - Unified LLM client (supports Gemini, OpenAI, and Groq)


// This module provides a single interface for generating text using multiple LLM providers with automatic fallback.
import Groq from 'groq-sdk';
import OpenAI from "openai";
import { GoogleGenAI } from "@google/genai";
import { logger } from "@trigger.dev/sdk";

const LLM_PROVIDER = process.env.LLM_PROVIDER || "gemini"; // Default to Gemini

// Lazy initialization - only create clients when needed
let groqClient: Groq | null = null;
let openaiClient: OpenAI | null = null;
let geminiClient: GoogleGenAI | null = null;

function getGroqClient(): Groq {
  if (!groqClient) {
    if (!process.env.GROQ_API_KEY) {
      throw new Error("GROQ_API_KEY environment variable is required");
    }
    groqClient = new Groq({
      apiKey: process.env.GROQ_API_KEY
    });
  }
  return groqClient;
}

function getOpenAIClient(): OpenAI {
  if (!openaiClient) {
    if (!process.env.OPENAI_API_KEY) {
      throw new Error("OPENAI_API_KEY environment variable is required");
    }
    openaiClient = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY
    });
  }
  return openaiClient;
}

function getGeminiClient(): GoogleGenAI {
  if (!geminiClient) {
    if (!process.env.GEMINI_API_KEY) {
      throw new Error("GEMINI_API_KEY environment variable is required");
    }
    geminiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY
    });
  }
  return geminiClient;
}

interface GenerateTextOptions {
  prompt: string;
  temperature?: number;
  maxTokens?: number;
}

/**
 * Generate text using configured LLM provider with automatic fallback
 */
export async function generateText(options: GenerateTextOptions): Promise<string> {
  const { prompt, temperature = 0.3, maxTokens = 200 } = options;

  logger.info(`🎯 LLM_PROVIDER is set to: ${LLM_PROVIDER}`);

  // Try Gemini first
  if (LLM_PROVIDER === "gemini" && process.env.GEMINI_API_KEY) {
    logger.info("🔵 Attempting PRIMARY: Gemini");
    try {
      const result = await generateWithGemini(prompt, temperature, maxTokens);
      logger.info("✅ SUCCESS: Gemini generated response");
      return result;
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      logger.error("❌ Gemini FAILED, falling back to next provider", { error: errorMsg });
    }
  }

  // Fallback to Groq (free and unlimited)
  if (process.env.GROQ_API_KEY) {
    logger.info("🟡 FALLBACK 1: Attempting Groq");
    try {
      const result = await generateWithGroq(prompt, temperature, maxTokens);
      logger.info("✅ SUCCESS: Groq generated response");
      return result;
    } catch (error) {
      logger.error("❌ Groq FAILED, falling back to OpenAI", { error });
    }
  }

  // Fallback to OpenAI
  if (process.env.OPENAI_API_KEY) {
    logger.info("🟠 FALLBACK 2: Attempting OpenAI");
    try {
      const result = await generateWithOpenAI(prompt, temperature, maxTokens);
      logger.info("✅ SUCCESS: OpenAI generated response");
      return result;
    } catch (error) {
      logger.error("❌ OpenAI FAILED", { error });
      throw new Error("All LLM providers failed. Please check API keys.");
    }
  }

  throw new Error("No LLM API keys configured. Set GEMINI_API_KEY, OPENAI_API_KEY, or GROQ_API_KEY");
}

/**
 * Generate text using Gemini
 */
async function generateWithGemini(
  prompt: string,
  temperature: number,
  maxTokens: number
): Promise<string> {
  logger.info("🤖 Using Gemini for text generation");
  const gemini = getGeminiClient();

  const response = await gemini.models.generateContent({
    model: "gemini-3.1-flash-lite",
    contents: prompt,
    config: {
      temperature: temperature,
      maxOutputTokens: maxTokens,
      // Fraud warnings are short, deterministic explanations. Disable
      // extended reasoning so the output budget is reserved for the answer.
      thinkingConfig: {
        thinkingBudget: 0,
      },
    }
  });

  return response.text || "";
}

/**
 * Generate text using OpenAI
 */
async function generateWithOpenAI(
  prompt: string,
  temperature: number,
  maxTokens: number
): Promise<string> {
  logger.info("🤖 Using OpenAI for text generation");
  const openai = getOpenAIClient();
  const response = await openai.chat.completions.create({
    model: "gpt-4o-mini", // Fast and cheap (~$0.15 per 1M tokens)
    messages: [{
      role: "user",
      content: prompt
    }],
    temperature,
    max_tokens: maxTokens
  });

  return response.choices[0].message.content || "";
}

/**
 * Generate text using Groq (FREE)
 */
async function generateWithGroq(
  prompt: string,
  temperature: number,
  maxTokens: number
): Promise<string> {
  logger.info("🤖 Using Groq for text generation");
  const groq = getGroqClient();
  const response = await groq.chat.completions.create({
    model: "llama-3.1-70b-versatile",
    messages: [{
      role: "user",
      content: prompt
    }],
    temperature,
    max_tokens: maxTokens
  });

  return response.choices[0].message.content || "";
}

/**
 * Extract text from image using OCR
 * Supports OpenAI Vision (best quality) or Tesseract (free)
 */
export async function extractTextFromImage(
  imageData: string, // Base64 or URL
  provider: "openai" | "tesseract" = "openai"
): Promise<string> {

  if (provider === "openai" && process.env.OPENAI_API_KEY) {
    logger.info("📷 Using OpenAI Vision for OCR");

    try {
      const openai = getOpenAIClient();
      const response = await openai.chat.completions.create({
        model: "gpt-4o-mini", // Vision capable, cheap
        messages: [{
          role: "user",
          content: [
            {
              type: "image_url",
              image_url: {
                url: imageData
              }
            },
            {
              type: "text",
              text: "Extract all text from this image. Return ONLY the text content, no explanations or descriptions. If this is a text message or SMS, preserve the exact wording."
            }
          ]
        }],
        max_tokens: 500
      });

      const extractedText = response.choices[0].message.content || "";
      logger.info("✓ OpenAI Vision OCR complete", {
        length: extractedText.length
      });

      return extractedText;

    } catch (error) {
      logger.error("OpenAI Vision OCR failed", { error });
      throw error;
    }

  } else {
    // Tesseract fallback (handled in api-server.ts)
    throw new Error("Tesseract OCR should be handled in api-server.ts");
  }
}

/**
 * Get current LLM provider info
 */
export function getLLMInfo() {
  return {
    provider: LLM_PROVIDER,
    hasGemini: !!process.env.GEMINI_API_KEY,
    hasOpenAI: !!process.env.OPENAI_API_KEY,
    hasGroq: !!process.env.GROQ_API_KEY
  };
}
