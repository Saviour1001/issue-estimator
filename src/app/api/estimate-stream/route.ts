import { NextRequest, NextResponse } from "next/server";

interface Issue {
  number: number;
  title: string;
  body: string | null;
  labels: Array<{ name: string }>;
  html_url: string;
}

interface EstimationResult {
  issue_number: number;
  title: string;
  complexity: string;
  estimated_cost: number;
  category_tag: string;
  labels: string;
  url: string;
  affected_files?: string[];
  key_context?: string;
  status: "completed" | "failed";
}

export async function POST(request: NextRequest) {
  const startTime = Date.now();
  try {
    const { issues, readme, startIndex = 0, batchSize = 20, repoStructure } = await request.json();

    if (!Array.isArray(issues) || issues.length === 0) {
      return NextResponse.json(
        { error: "No issues provided" },
        { status: 400 }
      );
    }

    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: "OpenRouter API key not configured" },
        { status: 500 }
      );
    }

    // Process issues in batches for streaming with parallel processing
    const batch = issues.slice(startIndex, startIndex + batchSize);
    
    // Process all issues in parallel for better performance
    const results = await Promise.allSettled(
      batch.map((issue: Issue, index: number) =>
        estimateIssue(issue, readme, apiKey, startIndex + index)
      )
    );

    const processingTime = Date.now() - startTime;
    const avgTimePerIssue = processingTime / batch.length;

    const estimates: EstimationResult[] = results.map((result, index) => {
      if (result.status === "fulfilled") {
        // Ensure category_tag always exists
        const estimate = result.value;
        if (!estimate.category_tag || estimate.category_tag === "") {
          estimate.category_tag = "Enhancement - 20/100";
        }
        return { ...estimate, status: "completed" as const };
      } else {
        const issue = batch[index];
        return {
          issue_number: issue.number,
          title: issue.title,
          complexity: "1-2d",
          estimated_cost: 250,
          category_tag: "Enhancement - 20/100",
          labels: issue.labels.map((l) => l.name).join(", ") || "None",
          url: issue.html_url,
          affected_files: [],
          key_context: "",
          status: "failed" as const,
        };
      }
    });

    // Ensure we return accurate hasMore flag
    const actualProcessed = startIndex + batch.length;
    const hasMore = actualProcessed < issues.length;

    return NextResponse.json({
      estimates,
      hasMore,
      nextIndex: actualProcessed,
      totalProcessed: actualProcessed,
      totalIssues: issues.length,
      processingTime,
      avgTimePerIssue,
    });
  } catch (error) {
    console.error("Estimation error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Estimation failed" },
      { status: 500 }
    );
  }
}

async function estimateIssue(
  issue: Issue,
  readme: string,
  apiKey: string,
  index: number
): Promise<Omit<EstimationResult, "status">> {
  // Use better models for technical analysis - balance speed and quality
  const models = [
    "anthropic/claude-3.5-sonnet", // Best for technical analysis
    "google/gemini-2.0-flash-exp", // Fast and capable
    "openai/gpt-4o-mini", // Good balance
  ];
  const selectedModel = models[index % models.length];

  const maxRetries = 1;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const contextSnippet = readme ? readme.substring(0, 500) : "";
      const issueBody = issue.body || "No description.";
      const labels = issue.labels.map((l) => l.name).join(", ");
      const structureSnippet = repoStructure ? repoStructure.substring(0, 2000) : "";

      // Professional technical analysis prompt with repo structure
      const prompt = `Analyze this GitHub issue and provide a technical assessment.

Issue #${issue.number}: ${issue.title}
Description: ${issueBody.substring(0, 1000)}
Labels: ${labels || "None"}
${contextSnippet ? `Repository Context:\n${contextSnippet}` : ""}
${structureSnippet ? `\nRepository Structure:\n${structureSnippet}\n` : ""}

Complexity Assessment (choose one based on estimated time):
- "1-3h": 1-3 hours, straightforward implementation ($50-200)
- "1-2d": 1-2 days, moderate complexity ($200-500)
- "3-7d": 3-7 days, significant technical challenges ($500-1500)
- "1-3w": 1-3 weeks, major feature or architectural change ($1500+)

Category Tags (choose ONE that best describes the work type, use exact text):
- Expert-level - 100/100 (requires deep technical expertise, complex algorithms/system design)
- Architecture - 90/100 (system architecture, design patterns, major refactoring)
- Critical Fix - 80/100 (urgent production issue, security vulnerability)
- Documentation - 70/100 (technical documentation, API docs, code comments)
- Refactoring - 60/100 (code cleanup, improving structure without changing behavior)
- Backend - 50/100 (server-side logic, API development, database work)
- Frontend - 40/100 (UI components, user interface, client-side logic)
- Bug Fix - 30/100 (debugging, fixing existing functionality)
- Enhancement - 20/100 (small feature additions, improvements)
- Configuration - 10/100 (settings, config files, simple changes)
- Documentation/Config - 0/100 (documentation updates, config changes)

Analyze the issue body for:
1. File paths mentioned (e.g., "src/utils/helper.py", "components/Button.tsx")
2. Code sections referenced (e.g., "line 42", "function X", "class Y")
3. Dependencies or modules involved
4. Technical requirements and constraints

Use the repository structure provided above to identify which files are likely affected. Match file paths from the structure to files mentioned or implied in the issue.

Respond with JSON only:
{
  "complexity": "1-3h|1-2d|3-7d|1-3w",
  "estimated_cost": <number>,
  "category_tag": "<exact tag text from list>",
  "affected_files": ["file1.py", "file2.tsx"] or [],
  "key_context": "<brief technical summary of what needs to be done, max 50 words>"
}`;

      const controller = new AbortController();
      // Increased timeout for better reliability with large batches
      const timeout = setTimeout(() => controller.abort(), 30000);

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
            model: selectedModel,
            messages: [{ role: "user", content: prompt }],
            temperature: 0.2,
            max_tokens: 300,
          }),
          signal: controller.signal,
        }
      );

      clearTimeout(timeout);

      if (!response.ok) {
        throw new Error(`API error: ${response.statusText}`);
      }

      const data = await response.json();
      const content = data.choices[0]?.message?.content;

      if (!content) {
        throw new Error("No response");
      }

      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error("Invalid JSON");
      }

      const estimation = JSON.parse(jsonMatch[0]);

      // Ensure category_tag is always present and valid
      let categoryTag = estimation.category_tag || "Enhancement - 20/100";
      // Validate category tag format
      if (!categoryTag.includes(" - ") || !categoryTag.match(/\d+\/100$/)) {
        categoryTag = "Enhancement - 20/100";
      }

      return {
        issue_number: issue.number,
        title: issue.title,
        complexity: estimation.complexity || "1-2d",
        estimated_cost: estimation.estimated_cost || 250,
        category_tag: categoryTag,
        labels: labels || "None",
        url: issue.html_url,
        affected_files: estimation.affected_files || [],
        key_context: estimation.key_context || "",
      };
    } catch (error) {
      console.error(
        `Issue #${issue.number} attempt ${attempt + 1}:`,
        (error as Error).message
      );

      if (attempt >= maxRetries) {
        throw error;
      }
    }
  }

  // Fallback - ensure category_tag is always present
  const labels = issue.labels.map((l) => l.name).join(", ") || "None";
  return {
    issue_number: issue.number,
    title: issue.title,
    complexity: "1-2d",
    estimated_cost: 250,
    category_tag: "Enhancement - 20/100",
    labels: labels,
    url: issue.html_url,
    affected_files: [],
    key_context: "",
  };
}

