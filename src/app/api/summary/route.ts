import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  let requestBody: { issue?: { title?: string; body?: string; labels?: Array<{ name: string }> } } | null = null;
  try {
    try {
      requestBody = await request.json();
    } catch (jsonError) {
      // Handle malformed JSON
      // Invalid JSON - return error response
      return NextResponse.json(
        { error: "Invalid JSON in request body" },
        { status: 400 }
      );
    }
    
    if (!requestBody || !requestBody.issue) {
      return NextResponse.json({ error: "No issue provided" }, { status: 400 });
    }
    
    const { issue } = requestBody;

    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: "OpenRouter API key not configured" },
        { status: 500 }
      );
    }

    const issueBody = issue.body || "No description provided.";
    const labels = issue.labels?.map((l: any) => l.name).join(", ") || "None";

    const prompt = `You are a technical analyst. Analyze this GitHub issue and provide a concise summary.

Issue Title: ${issue.title}
Description: ${issueBody.substring(0, 1500)}
Labels: ${labels}

Provide your response in EXACTLY this format (no additional text, no explanations):

**What:** [What needs to be done - max 15 words]
**Why:** [Why this is needed - max 15 words]
**How:** [How to approach it - max 20 words]

CRITICAL REQUIREMENTS:
- Return ONLY the three lines above
- No introductory text
- No disclaimers
- No explanations
- Start directly with **What:**
- Each line must start with **What:**, **Why:**, or **How:**
- Keep each answer concise and within word limits`;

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
              messages: [
                { 
                  role: "system", 
                  content: "You are a technical analyst. Always respond with exactly three lines: **What:**, **Why:**, and **How:**. Be concise and accurate." 
                },
                { role: "user", content: prompt }
              ],
              temperature: 0.1, // Lower temperature for more consistent format
              max_tokens: 250, // Slightly more tokens for reliability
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

        // Extract only What/Why/How sections with multiple regex patterns
        let whatMatch = summary.match(/\*\*What:\*\*\s*(.+?)(?:\n|$)/i);
        let whyMatch = summary.match(/\*\*Why:\*\*\s*(.+?)(?:\n|$)/i);
        let howMatch = summary.match(/\*\*How:\*\*\s*(.+?)(?:\n|$)/i);

        // Try alternative patterns if first attempt fails
        if (!whatMatch) {
          whatMatch = summary.match(/What:\s*(.+?)(?:\n|$)/i);
        }
        if (!whyMatch) {
          whyMatch = summary.match(/Why:\s*(.+?)(?:\n|$)/i);
        }
        if (!howMatch) {
          howMatch = summary.match(/How:\s*(.+?)(?:\n|$)/i);
        }

        // Try extracting from lines
        if (!whatMatch || !whyMatch || !howMatch) {
          const lines = summary.split('\n').map((line: string) => line.trim()).filter((line: string) => line.length > 0);
          for (const line of lines) {
            if (!whatMatch && /what:/i.test(line)) {
              whatMatch = line.match(/what:\s*(.+)/i);
            }
            if (!whyMatch && /why:/i.test(line)) {
              whyMatch = line.match(/why:\s*(.+)/i);
            }
            if (!howMatch && /how:/i.test(line)) {
              howMatch = line.match(/how:\s*(.+)/i);
            }
          }
        }

        // Build final summary if we have all three parts
        if (whatMatch && whyMatch && howMatch) {
          summary = `**What:** ${whatMatch[1].trim()}\n**Why:** ${whyMatch[1].trim()}\n**How:** ${howMatch[1].trim()}`;
        } else {
          // If we're missing parts, generate fallback based on what we have
          const parts: string[] = [];
          if (whatMatch) parts.push(`**What:** ${whatMatch[1].trim()}`);
          if (whyMatch) parts.push(`**Why:** ${whyMatch[1].trim()}`);
          if (howMatch) parts.push(`**How:** ${howMatch[1].trim()}`);
          
          if (parts.length > 0) {
            // Fill missing parts with fallback
            if (!whatMatch) parts.unshift(`**What:** ${issue.title}`);
            if (!whyMatch) parts.splice(1, 0, `**Why:** Address issue requirements`);
            if (!howMatch) parts.push(`**How:** Implement solution based on issue description`);
            summary = parts.join('\n');
          } else {
            // Complete fallback if nothing extracted
            summary = `**What:** ${issue.title}\n**Why:** Address issue requirements\n**How:** Implement solution based on issue description`;
          }
        }

        return NextResponse.json({ summary });
      } catch (error) {
        lastError = error as Error;
        // Try next model
        // Try next model
        continue;
      }
    }

    // All models failed, but generate a meaningful fallback summary
    const fallbackSummary = `**What:** ${issue.title}\n**Why:** Address the requirements described in the issue\n**How:** Review issue details and implement the necessary changes`;
    
    return NextResponse.json({
      summary: fallbackSummary,
    });
  } catch (error) {
    // Error handled - return fallback summary
    // Always return a valid summary format, even on error
    const fallbackSummary = `**What:** ${requestBody?.issue?.title || "Issue analysis"}\n**Why:** Address the requirements described in the issue\n**How:** Review issue details and implement the necessary changes`;
    
    return NextResponse.json(
      {
        summary: fallbackSummary,
      },
      { status: 200 } // Return 200 with fallback
    );
  }
}
