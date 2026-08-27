import { httpRouter } from "convex/server";
import { auth } from "./auth";
import { httpAction } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";

import {
  UIMessage,
  convertToModelMessages,
  streamText,
  tool,
  stepCountIs,
} from "ai";

import { google } from "@ai-sdk/google";
import { z } from "zod";
import { internal } from "./_generated/api";

const http = httpRouter();

auth.addHttpRoutes(http);

http.route({
  path: "/api/chat",
  method: "POST",

  handler: httpAction(async (ctx, req) => {
    console.log("========== /api/chat HIT ==========");

    // --------------------------------------------------
    // 1. Authenticate user
    // --------------------------------------------------

    const userId = await getAuthUserId(ctx);

    console.log("Authenticated user:", userId);

    if (!userId) {
      console.log("Unauthorized request");

      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    // --------------------------------------------------
    // 2. Read request body
    // --------------------------------------------------

    const body = await req.json();

    console.log("Incoming chat body:", JSON.stringify(body, null, 2));

    const {
      messages,
    }: {
      messages: UIMessage[];
    } = body;

    const lastMessages = messages.slice(-10);

    console.log("Messages being sent to model:", lastMessages.length);

    // --------------------------------------------------
    // 3. Convert UI messages -> Model messages
    // --------------------------------------------------

    const modelMessages = await convertToModelMessages(lastMessages);

    console.log("Model messages created:", modelMessages.length);

    // --------------------------------------------------
    // 4. Stream Gemini
    // --------------------------------------------------

    const result = streamText({
      model: google("gemini-2.5-flash"),

      system: `
You are a helpful assistant that can search through the user's notes.

You have access to a tool called findRelevantNotes.

IMPORTANT:
- When the user's question requires information from their notes,
  you MUST use findRelevantNotes.
- After receiving the tool results, use those results to answer
  the user's question.
- Do not make up information that is not present in the notes.
- If the requested information is not available in the notes,
  respond with:
  "Sorry, I can't find that information in your notes".

You can use markdown formatting such as:
- links
- bullet points
- numbered lists
- bold text

Provide links to relevant notes using:

/notes?noteId=<note-id>

Keep your responses concise and to the point.
`,

      messages: modelMessages,

      // ------------------------------------------------
      // Tool
      // ------------------------------------------------

      tools: {
        findRelevantNotes: tool({
          description:
            "Search the user's notes using semantic vector search and return the notes that are most relevant to the user's question.",

          inputSchema: z.object({
            query: z.string().describe("The user's question or search query"),
          }),

          execute: async ({ query }) => {
            console.log("========== TOOL EXECUTION ==========");

            console.log("findRelevantNotes query:", query);

            console.log("findRelevantNotes userId:", userId);

            try {
              const relevantNotes = await ctx.runAction(
                internal.notesAction.findRelevantNotes,
                {
                  query,
                  userId,
                },
              );

              console.log("Relevant notes found:", relevantNotes.length);

              console.log("Relevant notes:", relevantNotes);

              return relevantNotes.map((note) => ({
                id: note._id,
                title: note.title,
                body: note.body,
                creationTime: note._creationTime,
              }));
            } catch (error) {
              console.error("findRelevantNotes failed:", error);

              throw error;
            }
          },
        }),
      },

      // ------------------------------------------------
      // IMPORTANT:
      // Allow Gemini to continue after tool execution.
      // ------------------------------------------------

      stopWhen: stepCountIs(5),

      // ------------------------------------------------
      // Error handling
      // ------------------------------------------------

      onError({ error }) {
        console.error("========== STREAM ERROR ==========");

        console.error(error);
      },

      // ------------------------------------------------
      // Debug each completed step
      // ------------------------------------------------

      onStepFinish(step) {
        console.log("========== STEP FINISHED ==========");

        console.log("Tool calls:", step.toolCalls);

        console.log("Tool results:", step.toolResults);

        console.log("Text:", step.text);
      },
    });

    // --------------------------------------------------
    // 5. Return UI message stream
    // --------------------------------------------------

    return result.toUIMessageStreamResponse({
      headers: new Headers({
        "Access-Control-Allow-Origin": "*",
        Vary: "Origin",
      }),
    });
  }),
});

// ======================================================
// CORS
// ======================================================

http.route({
  path: "/api/chat",
  method: "OPTIONS",

  handler: httpAction(async (_, request) => {
    const headers = request.headers;

    if (
      headers.get("Origin") !== null &&
      headers.get("Access-Control-Request-Method") !== null &&
      headers.get("Access-Control-Request-Headers") !== null
    ) {
      return new Response(null, {
        headers: new Headers({
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "POST",
          "Access-Control-Allow-Headers": "Content-Type, Digest, Authorization",
          "Access-Control-Max-Age": "86400",
        }),
      });
    }

    return new Response();
  }),
});

export default http;
