import { NextRequest, NextResponse } from "next/server";

interface GitingestResponse {
  repo_url: string;
  short_repo_url: string;
  summary: string;
  digest_url: string;
  tree: string;
  content: string;
  default_max_file_size: number;
  pattern_type: string;
  pattern: string;
}

interface GitingestErrorResponse {
  error: string;
}

export async function POST(request: NextRequest) {
  const startTime = Date.now();
  try {
    const { owner, repo, userToken, maxFileSize = 5120 } = await request.json();

    if (!owner || !repo) {
      return NextResponse.json(
        { error: "Owner and repo required" },
        { status: 400 }
      );
    }

    // Call Gitingest API
    // GET /api/{user}/{repository} endpoint
    const gitingestUrl = `https://gitingest.com/api/${owner}/${repo}?max_file_size=${maxFileSize}&pattern_type=exclude&pattern=`;
    
    // Add token if provided (for private repos)
    const urlWithToken = userToken 
      ? `${gitingestUrl}&token=${encodeURIComponent(userToken)}`
      : gitingestUrl;

    const response = await fetch(urlWithToken, {
      method: "GET",
      headers: {
        "Accept": "application/json",
      },
    });

    if (!response.ok) {
      // Try to parse error response
      let errorMessage = `Gitingest API error: ${response.statusText}`;
      try {
        const errorData: GitingestErrorResponse = await response.json();
        errorMessage = errorData.error || errorMessage;
      } catch {
        // If error response is not JSON, use status text
      }

      return NextResponse.json(
        { error: errorMessage },
        { status: response.status }
      );
    }

    const data: GitingestResponse = await response.json();

    // Extract token estimate from summary if available
    const tokenMatch = data.summary.match(/Estimated tokens:\s*([\d.]+[KM]?)/i);
    const estimatedTokens = tokenMatch ? tokenMatch[1] : null;

    const processingTime = Date.now() - startTime;

    return NextResponse.json({
      tree: data.tree,
      summary: data.summary,
      content: data.content,
      digestUrl: data.digest_url,
      estimatedTokens,
      repoUrl: data.repo_url,
      shortRepoUrl: data.short_repo_url,
      processingTime,
      // For compatibility with existing digest format
      filename: `${owner}-${repo}-gitingest.txt`,
    });
  } catch (error: any) {
    console.error("Gitingest API error:", error);
    return NextResponse.json(
      {
        error: error.message || "Failed to fetch from Gitingest",
      },
      { status: 500 }
    );
  }
}

