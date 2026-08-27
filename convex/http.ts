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
    const userId = await getAuthUserId(ctx);

    console.log("Authenticated user:", userId);

    if (!userId) {
      console.log("Unauthorized request");

      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }


    const body = await req.json();

    console.log("Incoming chat body:", JSON.stringify(body, null, 2));

    const {
      messages,
    }: {
      messages: UIMessage[];
    } = body;

    const lastMessages = messages.slice(-10);



    const modelMessages = await convertToModelMessages(lastMessages);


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
      tools: {
        findRelevantNotes: tool({
          description:
            "Search the user's notes using semantic vector search and return the notes that are most relevant to the user's question.",

          inputSchema: z.object({
            query: z.string().describe("The user's question or search query"),
          }),

          execute: async ({ query }) => {
            try {
              const relevantNotes = await ctx.runAction(
                internal.notesAction.findRelevantNotes,
                {
                  query,
                  userId,
                },
              );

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

      stopWhen: stepCountIs(5),
    });

    return result.toUIMessageStreamResponse({
      headers: new Headers({
        "Access-Control-Allow-Origin": "*",
        Vary: "Origin",
      }),
    });
  }),
});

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
