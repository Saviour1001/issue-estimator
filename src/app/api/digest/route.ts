import { NextRequest, NextResponse } from "next/server";
import { Octokit } from "@octokit/rest";

export async function POST(request: NextRequest) {
  const startTime = Date.now();
  try {
    const { owner, repo, userToken } = await request.json();

    if (!owner || !repo) {
      return NextResponse.json(
        { error: "Owner and repo required" },
        { status: 400 }
      );
    }

    // Use priority: user token > environment token > no auth
    const githubToken = userToken || process.env.GITHUB_AUTH_TOKEN || undefined;

    const octokit = new Octokit({
      auth: githubToken,
    });

    // Get repository data
    const { data: repoData } = await octokit.rest.repos.get({
      owner,
      repo,
    });

    // Get the latest commit SHA from the default branch
    const { data: branchData } = await octokit.rest.repos.getBranch({
      owner,
      repo,
      branch: repoData.default_branch,
    });

    const commitSha = branchData.commit.sha;

    // Get full tree using the commit SHA
    const treeStartTime = Date.now();
    const { data: treeData } = await octokit.rest.git.getTree({
      owner,
      repo,
      tree_sha: commitSha,
      recursive: "1",
    });
    const treeFetchTime = Date.now() - treeStartTime;

    // Build directory structure
    let digest = "Directory structure:\n";
    digest += `└── ${owner}-${repo}/\n`;

    const sortedFiles = treeData.tree
      .filter((item) => item.path)
      .sort((a, b) => (a.path! < b.path! ? -1 : 1));

    // Build hierarchical tree structure
    const buildDirectoryTree = () => {
      const tree: any = {};

      sortedFiles.forEach((item) => {
        const parts = item.path!.split("/");
        let current = tree;

        // Build the tree structure
        for (let i = 0; i < parts.length; i++) {
          const part = parts[i];
          const isLast = i === parts.length - 1;

          if (!current[part]) {
            current[part] = isLast && item.type === "blob" ? null : {};
          }

          if (!isLast) {
            current = current[part];
          }
        }
      });

      return tree;
    };

    const directoryTree = buildDirectoryTree();

    // Recursively print tree with proper formatting
    const printTree = (
      node: any,
      prefix: string = "    ",
      isLast: boolean = true
    ) => {
      const entries = Object.entries(node);
      entries.forEach(([name, value], index) => {
        const isLastEntry = index === entries.length - 1;
        const connector = isLastEntry ? "└── " : "├── ";
        const isDirectory = value !== null && typeof value === "object";

        digest += `${prefix}${connector}${name}${isDirectory ? "/" : ""}\n`;

        if (isDirectory && value) {
          const newPrefix = prefix + (isLastEntry ? "    " : "│   ");
          printTree(value, newPrefix, isLastEntry);
        }
      });
    };

    printTree(directoryTree);
    digest += "\n";

    // Fetch file contents (only blob files)
    const blobFiles = sortedFiles.filter((item) => item.type === "blob");
    const totalFiles = blobFiles.length;
    let processedFiles = 0;

    for (const item of blobFiles) {
      processedFiles++;

      // Skip very large files
      if (item.size && item.size > 1000000) {
        digest += `================================================\n`;
        digest += `FILE: ${item.path}\n`;
        digest += `================================================\n`;
        digest += `[File too large: ${Math.round(item.size / 1024)}KB]\n\n\n\n`;
        continue;
      }

      try {
        const { data: fileData } = await octokit.rest.repos.getContent({
          owner,
          repo,
          path: item.path!,
        });

        if ("content" in fileData && fileData.content) {
          const content = Buffer.from(fileData.content, "base64").toString(
            "utf-8"
          );
          digest += `================================================\n`;
          digest += `FILE: ${item.path}\n`;
          digest += `================================================\n`;
          digest += `${content}\n\n\n\n`;
        }
      } catch (err) {
        console.error(`Failed to fetch ${item.path}:`, err);
        // Continue on error
      }
    }

    const shortSha = commitSha.substring(0, 16); // Use 16 chars for better uniqueness
    const filename = `${owner}-${repo}-${shortSha}.txt`;
    const totalTime = Date.now() - startTime;

    return NextResponse.json({
      content: digest,
      filename,
      totalFiles,
      processingTime: totalTime,
      treeFetchTime,
    });
  } catch (error: any) {
    console.error("Digest error:", error);
    return NextResponse.json(
      {
        error: error.message || "Failed to create digest",
        details: error.response?.data?.message || error.message,
      },
      { status: error.status || 500 }
    );
  }
}
