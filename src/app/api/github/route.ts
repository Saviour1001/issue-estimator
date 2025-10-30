import { NextRequest, NextResponse } from "next/server";
import { Octokit } from "@octokit/rest";

export async function POST(request: NextRequest) {
  try {
    const { repoUrl, userToken } = await request.json();

    if (!repoUrl) {
      return NextResponse.json(
        { error: "Repository URL required" },
        { status: 400 }
      );
    }

    // Parse URL
    const urlParts = new URL(repoUrl).pathname.split("/").filter(Boolean);
    const owner = urlParts[0];
    const repo = urlParts[1];

    if (!owner || !repo) {
      return NextResponse.json(
        { error: "Invalid GitHub URL" },
        { status: 400 }
      );
    }

    // Use priority: user token > environment token > no auth
    const githubToken = userToken || process.env.GITHUB_AUTH_TOKEN || undefined;

    const octokit = new Octokit({
      auth: githubToken,
    });

    // Fetch README
    const { data: readmeData } = await octokit.rest.repos.getReadme({
      owner,
      repo,
    });
    const readmeContent = atob(readmeData.content);

    // Fetch open issues with pagination support
    let allIssues: any[] = [];
    let page = 1;
    const perPage = 100;
    let hasMore = true;

    while (hasMore) {
      const { data: issuesData, headers } = await octokit.rest.issues.listForRepo({
        owner,
        repo,
        state: "open",
        sort: "created",
        direction: "desc",
        per_page: perPage,
        page,
      });

      const filteredIssues = issuesData.filter(
        (issue: any) => !issue.pull_request
      );
      allIssues = allIssues.concat(filteredIssues);

      // Check if there are more pages
      const linkHeader = headers.link;
      if (linkHeader && linkHeader.includes('rel="next"')) {
        page++;
      } else {
        hasMore = false;
      }

      // Safety limit: max 1000 issues
      if (allIssues.length >= 1000) {
        hasMore = false;
      }
    }

    return NextResponse.json({
      readme: readmeContent,
      issues: allIssues,
      owner,
      repo,
      totalIssues: allIssues.length,
    });
  } catch (error: any) {
    console.error("GitHub API error:", error);
    return NextResponse.json(
      {
        error: error.message || "Failed to fetch repository data",
        details: error.response?.data?.message || error.message,
      },
      { status: error.status || 500 }
    );
  }
}
