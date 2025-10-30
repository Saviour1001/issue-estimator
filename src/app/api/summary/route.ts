import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  try {
    const { issue } = await request.json();

    if (!issue) {
      return NextResponse.json({ error: "No issue provided" }, { status: 400 });
    }

    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: "OpenRouter API key not configured" },
        { status: 500 }
      );
    }

    const issueBody = issue.body || "No description provided.";
    const labels = issue.labels?.map((l: any) => l.name).join(", ") || "None";

    const prompt = `Analyze this GitHub issue and provide a technical summary:

Issue: ${issue.title}
Description: ${issueBody.substring(0, 1000)}
Labels: ${labels}

Provide a concise technical summary in this format:

**What:** [Clear description of what needs to be done, max 15 words]
**Why:** [Context or reason for this issue, max 15 words]  
**How:** [Technical approach or solution outline, max 20 words]

Be precise, technical, and actionable. Focus on implementation details.`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    const response = await fetch(
      "https://openrouter.ai/api/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://github.com/issue-estimator",
          "X-Title": "Issue Estimator",
        },
        body: JSON.stringify({
          model: "anthropic/claude-3.5-sonnet",
          messages: [{ role: "user", content: prompt }],
          temperature: 0.2,
          max_tokens: 200,
        }),
        signal: controller.signal,
      }
    );

    clearTimeout(timeout);

    if (!response.ok) {
      throw new Error(`API error: ${response.statusText}`);
    }

    const data = await response.json();
    const summary =
      data.choices[0]?.message?.content ||
      "• Unable to generate summary\n• Please check the issue details\n• Try again later";

    return NextResponse.json({ summary });
  } catch (error) {
    console.error("Summary error:", error);
    return NextResponse.json(
      {
        summary:
          "• Unable to generate summary\n• Please check the issue details\n• Try again later",
      },
      { status: 200 } // Return 200 with fallback
    );
  }
}
