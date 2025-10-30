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

    const prompt = `Analyze this GitHub issue and provide ONLY a technical summary in this exact format:

Issue: ${issue.title}
Description: ${issueBody.substring(0, 1000)}
Labels: ${labels}

Return ONLY these three lines, nothing else:

**What:** [Clear description of what needs to be done, max 15 words]
**Why:** [Context or reason for this issue, max 15 words]  
**How:** [Technical approach or solution outline, max 20 words]

CRITICAL: Return ONLY the three lines above. Do not add explanations, disclaimers, or any other text.`;

    // Retry logic with multiple models
    const models = [
      "anthropic/claude-3.5-sonnet",
      "google/gemini-2.0-flash-exp",
      "openai/gpt-4o-mini",
    ];

    let lastError: Error | null = null;

    for (const model of models) {
      try {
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
              model,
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
        
        // Handle different response formats
        let content = null;
        if (data.choices && data.choices.length > 0 && data.choices[0]?.message?.content) {
          content = data.choices[0].message.content;
        } else if (data.content) {
          content = data.content;
        } else if (data.message?.content) {
          content = data.message.content;
        }

        if (!content) {
          throw new Error("No content in response");
        }

        // Clean up the summary - remove any extra LLM commentary
        let summary = content.trim();
        
        // Remove common LLM disclaimers
        const disclaimers = [
          /that i can only provide this much without the code context/gi,
          /without access to the codebase/gi,
          /I can only provide/gi,
          /without seeing the code/gi,
          /Note:.*/gi,
          /Please note.*/gi,
          /I should note.*/gi,
        ];
        
        disclaimers.forEach(pattern => {
          summary = summary.replace(pattern, '');
        });

        // Extract only What/Why/How sections
        const whatMatch = summary.match(/\*\*What:\*\*\s*(.+?)(?:\n|$)/i);
        const whyMatch = summary.match(/\*\*Why:\*\*\s*(.+?)(?:\n|$)/i);
        const howMatch = summary.match(/\*\*How:\*\*\s*(.+?)(?:\n|$)/i);

        if (whatMatch && whyMatch && howMatch) {
          summary = `**What:** ${whatMatch[1].trim()}\n**Why:** ${whyMatch[1].trim()}\n**How:** ${howMatch[1].trim()}`;
        } else {
          // Fallback: try to extract just the three lines
          const lines = summary.split('\n').filter(line => 
            line.trim().startsWith('**What:') || 
            line.trim().startsWith('**Why:') || 
            line.trim().startsWith('**How:')
          );
          if (lines.length >= 3) {
            summary = lines.slice(0, 3).join('\n');
          }
        }

        return NextResponse.json({ summary });
      } catch (error) {
        lastError = error as Error;
        console.error(`Summary generation failed with ${model}:`, error);
        // Try next model
        continue;
      }
    }

    // All models failed, return fallback
    return NextResponse.json({
      summary: "• Unable to generate summary\n• Please check the issue details\n• Try again later",
    });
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
