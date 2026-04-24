import { NextRequest, NextResponse } from "next/server";
import { getOpenAICompatibleClient, getOpenAITextModel } from "@/lib/openai-client";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      action,
      requirement,
      keywords,
      colorTone,
      enhancedRequirement,
      optimizedQuery,
      refImagesCount = 0,
      apiKey: userApiKey,
    } = body as {
      action: "complete" | "optimize" | "prompts";
      requirement?: string;
      keywords?: string;
      colorTone?: string;
      enhancedRequirement?: string;
      optimizedQuery?: string;
      refImagesCount?: number;
      apiKey?: string;
    };

    const textModel = getOpenAITextModel();

    // Classify action uses the same OpenAI-compatible client as keyword analysis.
    if (action === "classify" as string) {
      const { prompt: classifyPrompt, apiKey: openaiApiKey, images: classifyImages } = body as {
        prompt?: string; apiKey?: string; images?: string[];
      };
      const client = getOpenAICompatibleClient(openaiApiKey);
      if (!classifyPrompt) return NextResponse.json({ error: "缺少参数" }, { status: 400 });
      if (!client) {
        return NextResponse.json(
          { error: "未配置 Learnings API Key。请点击右上角登录后填写。" },
          { status: 400 },
        );
      }

      const completion = await client.chat.completions.create({
        model: getOpenAITextModel(),
        temperature: 0.3,
        messages: [
          {
            role: "user",
            content: [
              ...(classifyImages ?? []).map((imgUrl) => ({
                type: "image_url" as const,
                image_url: { url: imgUrl },
              })),
              {
                type: "text" as const,
                text: classifyPrompt,
              },
            ],
          },
        ],
      });
      const text = completion.choices[0]?.message?.content?.trim() || "";
      return NextResponse.json({ text });
    }

    const openai = getOpenAICompatibleClient(userApiKey);
    if (!openai) {
      return NextResponse.json(
        { error: "未配置 Learnings API Key。请点击右上角登录后填写。" },
        { status: 400 }
      );
    }

    const base = [
      requirement ? `需求描述：${requirement}` : "",
      keywords ? `关键词：${keywords}` : "",
      colorTone ? `颜色/色调：${colorTone}` : "",
      refImagesCount ? `参考图数量：${refImagesCount} 张` : "",
    ]
      .filter(Boolean)
      .join("\n");

    if (action === "complete") {
      const res = await openai.chat.completions.create({
        model: textModel,
        messages: [
          {
            role: "system",
            content: `你是一位专业的概念设计/原画需求分析师。根据用户简短的需求描述、关键词和色调，扩写为一段完整、清晰、可供后续 AI 绘图与视频生成使用的需求说明。保留并强化风格、构图、光影、氛围等可视觉化的信息。用中文输出，不要加标题或多余解释，只输出完善后的需求正文。`,
          },
          {
            role: "user",
            content: base || "请根据「赛博朋克、机械、霓虹」扩展一段设计需求说明。",
          },
        ],
        temperature: 0.6,
      });
      const text = res.choices[0]?.message?.content?.trim() || "";
      return NextResponse.json({ enhancedRequirement: text });
    }

    if (action === "optimize") {
      const input = base || (enhancedRequirement ?? requirement) || "设计参考";
      const res = await openai.chat.completions.create({
        model: textModel,
        messages: [
          {
            role: "system",
            content: `你是一位设计参考检索专家。根据用户的需求与关键词，输出一段优化后的「搜索/查询语句」，便于在 Pinterest、ArtStation、花瓣等平台或内部素材库中精准找到参考图。可包含中英文关键词、风格标签、构图与色调描述。只输出优化后的查询语句，不要解释。`,
          },
          { role: "user", content: input },
        ],
        temperature: 0.5,
      });
      const text = res.choices[0]?.message?.content?.trim() || "";
      return NextResponse.json({ optimizedQuery: text });
    }

    if (action === "prompts") {
      const context = [
        base,
        enhancedRequirement ? `完善需求：${enhancedRequirement}` : "",
        optimizedQuery ? `优化查询：${optimizedQuery}` : "",
      ]
        .filter(Boolean)
        .join("\n");

      const res = await openai.chat.completions.create({
        model: textModel,
        messages: [
          {
            role: "system",
            content: `你是一位擅长 AI 绘图与视频生成的提示词专家。根据用户的设计需求、关键词和色调，生成三类提示词（只输出内容，不要加「文生图」「图生图」等标题）：

1) 文生图提示词：适合 Midjourney、Stable Diffusion、DALL·E 等，英文为主，包含 subject, style, lighting, color palette, composition，可带质量类后缀（如 8k, detailed）。

2) 图生图提示词：在文生图基础上强调「在参考图风格/构图基础上」的修改与延续，适合以参考图为条件的图生图模型，中英混合或英文均可。

3) 视频生成提示词：适合 Runway、Pika、可灵等，描述画面内容、镜头运动、节奏与氛围，便于生成短视频或动态分镜。中文或英文均可。

请按以下 JSON 格式严格输出，不要 markdown 代码块包裹，不要多余说明：
{"text2img":"...","img2img":"...","video":"..."}
`,
          },
          { role: "user", content: context || "赛博朋克角色，机械义肢，霓虹都市。" },
        ],
        temperature: 0.6,
      });

      const raw = res.choices[0]?.message?.content?.trim() || "";
      let parsed: { text2img?: string; img2img?: string; video?: string };
      try {
        const cleaned = raw.replace(/^```\w*\n?|\n?```$/g, "").trim();
        parsed = JSON.parse(cleaned);
      } catch {
        parsed = {
          text2img: raw,
          img2img: raw,
          video: raw,
        };
      }
      return NextResponse.json({
        prompts: {
          text2img: parsed.text2img ?? "",
          img2img: parsed.img2img ?? "",
          video: parsed.video ?? "",
        },
      });
    }

    return NextResponse.json({ error: "未知操作" }, { status: 400 });
  } catch (e) {
    const message = e instanceof Error ? e.message : "服务器错误";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
