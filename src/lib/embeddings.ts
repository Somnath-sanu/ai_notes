import { GoogleGenAI } from "@google/genai";

function generateChunks(input: string) {
  return input
    .split("\n\n")
    .map((chunk) => chunk.trim())
    .filter(Boolean);
}

export async function generateEmbeddings(
  value: string,
): Promise<Array<{ content: string; embedding: number[] }>> {
  const chunks = generateChunks(value);
  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
  });

  const { embeddings } = await ai.models.embedContent({
    model: "gemini-embedding-001",
    contents: chunks,
  });

  if (!embeddings) {
    throw new Error("Failed to generate embeddings");
  }

  return embeddings.map((embedding, index) => ({
    content: chunks[index],
    embedding: embedding.values as number[],
  }));
}

export async function generateEmbedding(value: string): Promise<number[]> {
  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
  });

  const { embeddings } = await ai.models.embedContent({
    model: "gemini-embedding-001",
    contents: [value],
  });

  if (!embeddings) {
    throw new Error("Failed to generate embedding");
  }

  return embeddings[0].values as number[];
}
