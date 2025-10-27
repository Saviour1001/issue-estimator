"use client";

import React, { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Octokit } from "@octokit/rest";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";

interface GitHubIssue {
  id: number;
  number: number;
  title: string;
  body: string | null;
  labels: Array<{ name: string }>;
  pull_request?: unknown;
}

export default function Home() {
  const [repoUrl, setRepoUrl] = useState("");
  const [includeContext, setIncludeContext] = useState(false);
  const [isPrivate, setIsPrivate] = useState(false);
  const [githubToken, setGithubToken] = useState("");
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isPrefetching, setIsPrefetching] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [readme, setReadme] = useState("");
  const [issues, setIssues] = useState<GitHubIssue[]>([]);
  const [error, setError] = useState("");
  const [owner, setOwner] = useState("");
  const [repo, setRepo] = useState("");
  const [downloadProgress, setDownloadProgress] = useState("");
  const [prefetchedData, setPrefetchedData] = useState<{
    readme: string;
    issues: GitHubIssue[];
  } | null>(null);
  const [digestData, setDigestData] = useState<{
    content: string;
    filename: string;
    isReady: boolean;
  } | null>(null);
  const [digestProgress, setDigestProgress] = useState("");

  const fetchRepoData = useCallback(
    async (url: string, token?: string) => {
      try {
        const urlParts = new URL(url).pathname.split("/").filter(Boolean);
        const owner = urlParts[0];
        const repo = urlParts[1];

        if (!owner || !repo) {
          throw new Error("Invalid GitHub URL format");
        }

        const octokit = new Octokit({
          auth: token || undefined,
        });

        // Fetch README
        const { data: readmeData } = await octokit.rest.repos.getReadme({
          owner,
          repo,
        });
        const readmeContent = atob(readmeData.content);

        // Fetch open issues
        const { data: issuesData } = await octokit.rest.issues.listForRepo({
          owner,
          repo,
          state: "open",
          sort: "created",
          direction: "desc",
          per_page: 100,
        });
        const filteredIssues = issuesData.filter(
          (issue) => !issue.pull_request
        ) as GitHubIssue[];

        return { readme: readmeContent, issues: filteredIssues };
      } catch (err) {
        throw err;
      }
    },
    [isPrivate]
  );

  const buildDigest = useCallback(
    async (owner: string, repo: string, token?: string) => {
      try {
        const octokit = new Octokit({
          auth: token || undefined,
        });

        // Get repository data
        const { data: repoData } = await octokit.rest.repos.get({
          owner,
          repo,
        });

        // Get full tree
        const { data: treeData } = await octokit.rest.git.getTree({
          owner,
          repo,
          tree_sha: repoData.default_branch,
          recursive: "1",
        });

        // Build directory structure
        let digest = "Directory structure:\n";
        digest += `└── ${repo}/\n`;

        const sortedFiles = treeData.tree
          .filter((item) => item.type === "blob" && item.path)
          .sort((a, b) => (a.path! < b.path! ? -1 : 1));

        // Build tree visualization with proper indentation
        const tree = new Map<string, any[]>();
        sortedFiles.forEach((item) => {
          const parts = item.path!.split("/");
          const parent = parts.slice(0, -1).join("/");
          if (!tree.has(parent)) tree.set(parent, []);
          tree.get(parent)!.push({
            name: parts[parts.length - 1],
            path: item.path,
            ...item,
          });
        });

        // Recursively build tree
        const buildTree = (prefix: string, depth: number) => {
          const children = tree.get(prefix) || [];
          children.forEach((child) => {
            const indent = "    ".repeat(depth);
            if (child.type === "blob") {
              digest += `${indent}├── ${child.name}\n`;
            } else {
              digest += `${indent}├── ${child.name}/\n`;
              buildTree(child.path, depth + 1);
            }
          });
        };

        buildTree("", 1);
        digest += "\n\n";

        // Fetch file contents
        const totalFiles = sortedFiles.length;
        let processedFiles = 0;

        for (const item of sortedFiles) {
          processedFiles++;

          if (processedFiles % 10 === 0) {
            setDigestProgress(
              `Processing ${processedFiles}/${totalFiles} files...`
            );
          }

          // Skip binary files and very large files
          if (item.size && item.size > 1000000) {
            digest += `================================================\n`;
            digest += `FILE: ${item.path}\n`;
            digest += `================================================\n`;
            digest += `[File too large: ${Math.round(
              item.size / 1024
            )}KB]\n\n\n\n`;
            continue;
          }

          try {
            const { data: fileData } = await octokit.rest.repos.getContent({
              owner,
              repo,
              path: item.path!,
            });

            if ("content" in fileData && fileData.content) {
              const content = atob(fileData.content);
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

        const shortSha = repoData.default_branch.substring(0, 8);
        return {
          content: digest,
          filename: `${owner}-${repo}-${shortSha}.txt`,
          isReady: true,
        };
      } catch (err) {
        console.error("Error building digest:", err);
        throw err;
      }
    },
    []
  );

  // Prefetch data when URL is valid
  useEffect(() => {
    const isValidUrl = (url: string) => {
      try {
        const urlObj = new URL(url);
        return (
          urlObj.hostname === "github.com" &&
          urlObj.pathname.split("/").filter(Boolean).length >= 2
        );
      } catch {
        return false;
      }
    };

    if (isValidUrl(repoUrl) && !isSubmitted) {
      setIsPrefetching(true);
      const timeoutId = setTimeout(async () => {
        try {
          // Parse URL to get owner and repo
          const urlParts = new URL(repoUrl).pathname.split("/").filter(Boolean);
          const ownerName = urlParts[0];
          const repoName = urlParts[1];

          // Prefetch README and issues
          const data = await fetchRepoData(repoUrl, githubToken);
          setPrefetchedData(data);

          // Start building digest in background
          setDigestProgress("Starting digest...");
          buildDigest(ownerName, repoName, githubToken)
            .then((digest) => {
              setDigestData(digest);
              setDigestProgress("");
            })
            .catch((err) => {
              console.error("Digest prefetch failed:", err);
              setDigestProgress("");
            });

          setError("");
        } catch (err) {
          // Silent fail for prefetch
          setPrefetchedData(null);
          setDigestData(null);
          setDigestProgress("");
        } finally {
          setIsPrefetching(false);
        }
      }, 500); // Debounce 500ms

      return () => clearTimeout(timeoutId);
    } else {
      // Reset digest when URL changes to invalid
      setDigestData(null);
      setDigestProgress("");
    }
  }, [repoUrl, githubToken, isSubmitted, fetchRepoData, buildDigest]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    // Parse URL to get owner and repo
    try {
      const urlParts = new URL(repoUrl).pathname.split("/").filter(Boolean);
      setOwner(urlParts[0]);
      setRepo(urlParts[1]);
    } catch (err) {
      setError("Invalid GitHub URL");
      return;
    }

    // Use prefetched data if available
    if (prefetchedData) {
      setReadme(prefetchedData.readme);
      setIssues(prefetchedData.issues);
      setIsSubmitted(true);
      return;
    }

    setIsLoading(true);
    try {
      const data = await fetchRepoData(repoUrl, githubToken);
      setReadme(data.readme);
      setIssues(data.issues);
      setIsSubmitted(true);
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : "Failed to fetch data";
      setError(errorMessage);
      console.error("Error fetching data:", err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoBack = () => {
    setIsSubmitted(false);
    setReadme("");
    setIssues([]);
    setOwner("");
    setRepo("");
    setPrefetchedData(null);
    setDownloadProgress("");
    setDigestData(null);
    setDigestProgress("");
  };

  const handleDownloadLLMDigest = async () => {
    try {
      // If digest is already ready, download immediately
      if (digestData && digestData.isReady) {
        const blob = new Blob([digestData.content], { type: "text/plain" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = digestData.filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        return;
      }

      // If digest is still processing, show progress
      if (digestProgress && !digestData?.isReady) {
        setDownloadProgress(digestProgress);
        // Wait for digest to complete
        const checkInterval = setInterval(() => {
          if (digestData && digestData.isReady) {
            clearInterval(checkInterval);
            const blob = new Blob([digestData.content], { type: "text/plain" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = digestData.filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            setDownloadProgress("");
          }
        }, 500);
        return;
      }

      // Otherwise, build digest from scratch
      setIsDownloading(true);
      setDownloadProgress("Fetching repository tree...");

      const digest = await buildDigest(owner, repo, githubToken);

      // Create and download file
      setDownloadProgress("Creating file...");
      const blob = new Blob([digest.content], { type: "text/plain" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = digest.filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setDownloadProgress("");
    } catch (err) {
      console.error("Error creating digest:", err);
      setError(
        "Failed to create LLM digest. " +
          (err instanceof Error ? err.message : "")
      );
    } finally {
      setIsDownloading(false);
      setDownloadProgress("");
    }
  };

  return (
    <div className="min-h-screen bg-[#131316] flex flex-col items-center justify-start p-2 sm:p-4 overflow-hidden">
      <AnimatePresence>
        {!isSubmitted ? (
          <motion.div
            key="form"
            initial={{ opacity: 1, scale: 1 }}
            exit={{ scale: 0.8, opacity: 0, transition: { duration: 0.3 } }}
            className="w-full max-w-2xl z-10"
          >
            <div className="text-center mb-4 sm:mb-8">
              <h1 className="text-2xl sm:text-4xl font-bold text-white">
                Issue Estimator
              </h1>
              <p className="text-sm sm:text-lg text-gray-400 mt-2 px-2">
                Turn any GitHub repository into an estimated task cost CSV for
                its issues. Analyze complexity using AI and download insights.
              </p>
            </div>

            <form
              onSubmit={handleSubmit}
              className="bg-[#1A1A1E] rounded-lg border border-[#2A2A2E] p-4 sm:p-6 w-full max-w-2xl"
            >
              <div className="relative">
                <input
                  type="text"
                  placeholder="https://github.com/org/project"
                  value={repoUrl}
                  onChange={(e) => setRepoUrl(e.target.value)}
                  className="w-full p-3 border border-[#2A2A2E] rounded-md mb-4 focus:outline-none focus:ring-2 focus:ring-white bg-[#131316] text-white placeholder:text-gray-500"
                  required
                />
                {isPrefetching && (
                  <div className="absolute right-3 top-3">
                    <div className="animate-spin h-5 w-5 border-2 border-white border-t-transparent rounded-full"></div>
                  </div>
                )}
              </div>

              <div className="flex items-start mb-4">
                <input
                  type="checkbox"
                  id="include-context"
                  checked={includeContext}
                  onChange={(e) => setIncludeContext(e.target.checked)}
                  className="mr-2 mt-1 accent-white"
                />
                <label
                  htmlFor="include-context"
                  className="text-gray-300 text-sm sm:text-base"
                >
                  Include codebase context for better estimates (scans key
                  files)
                </label>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center mb-4 gap-2">
                <div className="flex items-center">
                  <label
                    htmlFor="private-repo"
                    className="text-gray-300 mr-2 text-sm sm:text-base"
                  >
                    Private Repository
                  </label>
                  <input
                    type="checkbox"
                    id="private-repo"
                    checked={isPrivate}
                    onChange={(e) => setIsPrivate(e.target.checked)}
                    className="toggle-checkbox accent-white"
                  />
                </div>
                <span className="text-xs sm:text-sm text-gray-500">
                  (Requires GitHub token)
                </span>
              </div>

              {isPrivate && (
                <input
                  type="password"
                  placeholder="GitHub Personal Access Token"
                  value={githubToken}
                  onChange={(e) => setGithubToken(e.target.value)}
                  className="w-full p-3 border border-[#2A2A2E] rounded-md mb-4 focus:outline-none focus:ring-2 focus:ring-white bg-[#131316] text-white placeholder:text-gray-500"
                  required
                />
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="w-full bg-white text-black py-3 rounded-md hover:bg-gray-200 transition disabled:bg-gray-600 disabled:cursor-not-allowed font-medium"
              >
                {isLoading
                  ? "Fetching data..."
                  : prefetchedData
                  ? "View Issues"
                  : "Estimate Issues"}
              </button>
            </form>

            {error && (
              <p className="text-sm text-red-400 mt-4 text-center bg-red-900/20 border border-red-800 p-3 rounded-md">
                {error}
              </p>
            )}

            <p className="text-xs sm:text-sm text-gray-500 mt-4 text-center px-2">
              Fast, AI-powered estimates. Only public repos supported without
              token.
            </p>
          </motion.div>
        ) : (
          <div className="w-full flex flex-col gap-4 mt-4 sm:mt-8">
            {/* Back Button */}
            <motion.button
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              onClick={handleGoBack}
              className="flex items-center gap-2 text-gray-400 hover:text-white transition-colors self-start"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-5 w-5"
                viewBox="0 0 20 20"
                fill="currentColor"
              >
                <path
                  fillRule="evenodd"
                  d="M9.707 16.707a1 1 0 01-1.414 0l-6-6a1 1 0 010-1.414l6-6a1 1 0 011.414 1.414L5.414 9H17a1 1 0 110 2H5.414l4.293 4.293a1 1 0 010 1.414z"
                  clipRule="evenodd"
                />
              </svg>
              Back to Home
            </motion.button>

            <div className="w-full flex flex-col lg:flex-row gap-4">
              <div className="w-full lg:w-1/2 flex flex-col gap-4">
                {/* Repository Header */}
                <motion.div
                  initial={{ x: "50%", y: "50vh" }}
                  animate={{ x: 0, y: 0 }}
                  transition={{ duration: 0.5, ease: "easeOut" }}
                  className="bg-[#1A1A1E] rounded-lg border border-[#2A2A2E] p-3 sm:p-4"
                >
                  <h2 className="text-base sm:text-lg font-semibold text-gray-400 mb-2">
                    Repository
                  </h2>
                  <a
                    href={repoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm sm:text-base text-white hover:text-blue-400 transition-colors break-all underline"
                  >
                    {repoUrl}
                  </a>

                  {/* Action Buttons */}
                  <div className="flex flex-col sm:flex-row gap-2 mt-4">
                    <a
                      href={`https://deepwiki.com/${owner}/${repo}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 bg-[#2A2A2E] hover:bg-[#3A3A3E] text-white py-2 px-4 rounded-md transition-colors text-center border border-[#3A3A3E] text-sm font-medium"
                    >
                      View on DeepWiki
                    </a>
                    <button
                      onClick={handleDownloadLLMDigest}
                      disabled={isDownloading}
                      className="flex-1 bg-white hover:bg-gray-200 text-black py-2 px-4 rounded-md transition-colors text-center text-sm font-medium disabled:bg-gray-600 disabled:cursor-not-allowed disabled:text-gray-400"
                    >
                      {isDownloading
                        ? downloadProgress || "Downloading..."
                        : digestData?.isReady
                        ? "Download Full Codebase ✓"
                        : digestProgress
                        ? `Preparing... (${digestProgress})`
                        : "Download Full Codebase"}
                    </button>
                  </div>

                  {!githubToken && (
                    <div className="mt-3 text-xs text-gray-500 bg-[#2A2A2E] border border-[#3A3A3E] p-2 rounded">
                      💡 Add a GitHub token on home page to avoid rate limits.
                      <a
                        href="https://github.com/settings/tokens/new"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-400 hover:text-blue-300 underline ml-1"
                      >
                        Get token here
                      </a>
                    </div>
                  )}
                </motion.div>
                <motion.div
                  initial={{ opacity: 0, y: 50 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.3, duration: 0.5 }}
                  className="bg-[#1A1A1E] rounded-lg border border-[#2A2A2E] p-3 sm:p-4 overflow-auto max-h-[50vh] lg:max-h-[70vh]"
                >
                  <h3 className="text-base sm:text-lg font-semibold mb-2 text-white">
                    README
                  </h3>
                  <div className="prose prose-invert max-w-none">
                    {readme ? (
                      <ReactMarkdown
                        remarkPlugins={[remarkGfm]}
                        rehypePlugins={[rehypeRaw, rehypeSanitize]}
                      >
                        {readme}
                      </ReactMarkdown>
                    ) : (
                      <p className="text-gray-500 italic">No README found</p>
                    )}
                  </div>
                </motion.div>
              </div>

              <div className="w-full lg:w-1/2">
                <h2 className="text-base sm:text-xl font-bold mb-4 text-white">
                  Issues ({issues.length})
                </h2>
                <motion.div
                  initial={{ opacity: 0, x: 50 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.4, duration: 0.5 }}
                  className="flex flex-col overflow-y-auto gap-3 sm:gap-4 pb-4 max-h-[70vh]"
                  style={{ scrollbarWidth: "thin" }}
                >
                  {issues.length > 0 ? (
                    issues.map((issue) => (
                      <div key={issue.id} className="w-full">
                        <details className="bg-[#1A1A1E] rounded-lg border border-[#2A2A2E] p-3 sm:p-4 cursor-pointer">
                          <summary className="font-semibold text-sm sm:text-lg text-white list-none">
                            <span className="hover:text-gray-300">
                              {issue.title}{" "}
                              <span className="text-gray-500">
                                (#{issue.number})
                              </span>
                            </span>
                          </summary>
                          {issue.body && (
                            <div className="mt-2 prose prose-invert max-w-none text-sm sm:text-base">
                              <ReactMarkdown
                                remarkPlugins={[remarkGfm]}
                                rehypePlugins={[rehypeRaw, rehypeSanitize]}
                              >
                                {issue.body}
                              </ReactMarkdown>
                            </div>
                          )}
                          {issue.labels.length > 0 && (
                            <div className="mt-2 flex gap-2 flex-wrap">
                              {issue.labels.map((label, idx) => (
                                <span
                                  key={idx}
                                  className="px-2 py-1 bg-[#2A2A2E] text-gray-300 rounded-md text-xs sm:text-sm font-medium border border-[#3A3A3E]"
                                >
                                  {label.name}
                                </span>
                              ))}
                            </div>
                          )}
                        </details>
                      </div>
                    ))
                  ) : (
                    <div className="bg-[#1A1A1E] rounded-lg border border-[#2A2A2E] p-4 text-center text-gray-400">
                      No open issues found
                    </div>
                  )}
                </motion.div>
              </div>
            </div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
