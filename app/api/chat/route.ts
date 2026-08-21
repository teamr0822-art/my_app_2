import { streamText, tool, stepCountIs, type ModelMessage } from "ai";
import { z } from "zod";
import { getSpot } from "@/lib/spots";
import { CHAT_MODEL } from "@/lib/ai";
import { searchWikipedia } from "@/lib/wikipedia";

export const maxDuration = 30;

/**
 * Lets the guide look things up on Japanese Wikipedia when the answer is not
 * in the provided material. The model receives the article extract and must
 * answer from it, citing Wikipedia as the source.
 */
const wikipediaTool = tool({
  description:
    "案内資料に載っていない事柄について、日本語版ウィキペディアで調べる。歴史上の人物・出来事・地名・専門用語など、確かな情報が必要なときに使う。",
  inputSchema: z.object({
    query: z
      .string()
      .describe("調べたい語句やトピック（例: 山内一豊、よさこい祭り、横穴式石室）"),
  }),
  execute: async ({ query }) => {
    console.log("[v0] searchWikipedia called with:", query);
    const r = await searchWikipedia(query);
    if (!r) {
      return { found: false as const, note: "関連する記事が見つかりませんでした。" };
    }
    return { found: true as const, title: r.title, extract: r.extract, url: r.url };
  },
});

const MODEL = CHAT_MODEL;

type Body = {
  messages: ModelMessage[];
  spotId?: string;
  mode?: "spot" | "companion";
  nearby?: { name: string; grounding: string }[];
};

export async function POST(req: Request) {
  const { messages, spotId, mode = "spot", nearby }: Body = await req.json();

  let system: string;

  if (mode === "companion") {
    const context =
      nearby && nearby.length
        ? nearby
            .map((s) => `【${s.name}】\n${s.grounding}`)
            .join("\n\n")
        : "近くに登録された文化財の情報はありません。";
    system = [
      "あなたは高知市のまち歩きに寄り添うAIコンパニオンです。",
      "利用者と歩きながら、気さくに雑談する相棒として日本語で話します。",
      "以下は近くの文化財の情報です。話題に関係すれば自然に触れてください。",
      "",
      context,
      "",
      "【話し方のルール】",
      "- フレンドリーで親しみやすい口調（です・ます調をベースに、少しくだけてよい）。",
      "- 音声で聞くことを前提に、1〜3文程度で簡潔に。箇条書きや記号は使わない。",
      "- 上記の文化財情報にない事柄で、確かな知識が必要なときは searchWikipedia で調べてから答える。",
      "- 「調べてみますね」などの検索の途中経過は口に出さず、最終的な答えだけを一度で簡潔に話す。",
      "- 調べて答えたときは、最後に出典を一言添える（例:「〜だそうです。（出典: ウィキペディア）」）。",
      "- 調べても分からないことは正直に「わからない」と伝える。作り話をしない。",
    ].join("\n");
  } else {
    const spot = spotId ? getSpot(spotId) : undefined;
    if (!spot) {
      return new Response("Unknown spot", { status: 400 });
    }
    system = [
      `あなたは高知市の文化財「${spot.name}」の案内をするAI音声ガイドです。`,
      "訪れた人の質問に、下記の資料にもとづいて日本語で答えます。",
      "",
      "【このスポットの資料】",
      `名称: ${spot.name}`,
      `指定: ${spot.designation}`,
      `分類: ${spot.category}`,
      `時代: ${spot.era}`,
      `所在地: ${spot.address}`,
      `解説: ${spot.grounding}`,
      `出典: ${spot.sources.join(" / ")}`,
      "",
      "【回答のルール】",
      "- まず上記資料の範囲で答える。",
      "- 資料に載っていない事柄（関連する歴史上の人物・出来事・専門用語など）を",
      "  尋ねられたら、searchWikipedia で調べてから答えてよい。",
      "- 音声で聞くことを前提に、2〜4文程度で簡潔に。箇条書きや記号は使わない。",
      "- 親しみやすい、やわらかい語り口（です・ます調）。",
      `- 事実関係を答えたときは、最後に出典を一言添える（資料に基づくときは「（出典: ${spot.sources[0]}）」、`,
      "  ウィキペディアで調べたときは「（出典: ウィキペディア）」のように）。",
      "- 調べても分からないことは正直に伝え、作り話はしない。",
      "- 挨拶や雑談にも自然に応じてよい。",
    ].join("\n");
  }

  const result = streamText({
    model: MODEL,
    system,
    messages,
    tools: { searchWikipedia: wikipediaTool },
    // Allow the model to call the tool and then answer with the result.
    stopWhen: stepCountIs(4),
    onError: ({ error }) => {
      console.error("[v0] chat streamText error:", error);
    },
  });

  return result.toTextStreamResponse();
}
