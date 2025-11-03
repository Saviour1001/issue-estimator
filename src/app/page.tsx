"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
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
  html_url: string;
}

interface IssueEstimation {
  issue_number: number;
  title: string;
  complexity: string;
  estimated_cost: number;
  category_tag: string;
  labels: string;
  url: string;
  affected_files?: string[];
  key_context?: string;
}

// Memoized Directory Tree Component for performance
const DirectoryTreeDisplay = React.memo(
  ({
    tree,
    fileIssueMap,
  }: {
    tree: string;
    fileIssueMap: Record<string, number[]>;
  }) => {
    // Pre-process tree lines and file matching once
    const processedLines = useMemo(() => {
      const lines = tree.split("\n");
      const fileMap = new Map<string, number[]>();
      Object.entries(fileIssueMap).forEach(([file, issues]) => {
        const normalized = file.replace(/^\.\//, "").replace(/^\//, "");
        fileMap.set(normalized, issues);
      });

      return lines.map((line, idx) => {
        if (!line.trim() || line.trim() === "Directory structure:") {
          return {
            key: idx,
            content: line.trim() === "Directory structure:" ? null : line,
            highlight: null,
          };
        }

        const fileMatch = line.match(/(?:├──|└──|│\s+)(.+?)(?:\s*$)/);
        if (fileMatch) {
          const fileName = fileMatch[1].trim();
          const normalizedFileName = fileName
            .replace(/^\.\//, "")
            .replace(/^\//, "");

          // Efficient matching - check exact match first, then suffixes
          let matchedIssues: number[] | undefined;
          for (const [file, issues] of fileMap.entries()) {
            if (
              normalizedFileName === file ||
              normalizedFileName.endsWith("/" + file) ||
              file === normalizedFileName.split("/").pop()
            ) {
              matchedIssues = issues;
              break;
            }
          }

          if (matchedIssues) {
            const issueCount = matchedIssues.length;
            const intensity = Math.min(issueCount / 5, 1);
            const bgColor =
              intensity > 0.5
                ? `rgba(239, 68, 68, ${0.3 + intensity * 0.3})`
                : `rgba(251, 146, 60, ${0.2 + intensity * 0.3})`;
            return {
              key: idx,
              content: line,
              highlight: { bgColor, issueCount, issues: matchedIssues },
            };
          }
        }
        return { key: idx, content: line, highlight: null };
      });
    }, [tree, fileIssueMap]);

    return (
      <div className="relative">
        <pre className="text-xs text-gray-300 font-mono overflow-x-auto max-h-96 overflow-y-auto bg-[#131316] p-4 rounded border border-[#2A2A2E] whitespace-pre leading-relaxed">
          {processedLines.map(({ key, content, highlight }) => {
            if (content === null) return null;
            if (highlight) {
              return (
                <span key={key} className="block">
                  <span
                    className="inline-block px-1 rounded cursor-pointer hover:bg-opacity-70 transition-all"
                    style={{ backgroundColor: highlight.bgColor }}
                    title={`${
                      highlight.issueCount
                    } issue(s): #${highlight.issues.join(", #")}`}
                  >
                    {content}
                  </span>
                </span>
              );
            }
            return (
              <span key={key} className="block">
                {content}
              </span>
            );
          })}
        </pre>
      </div>
    );
  }
);

DirectoryTreeDisplay.displayName = "DirectoryTreeDisplay";

export default function Home() {
  const [repoUrl, setRepoUrl] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const [githubToken, setGithubToken] = useState("");
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isPrefetching, setIsPrefetching] = useState(false);
  const [readme, setReadme] = useState("");
  const [issues, setIssues] = useState<GitHubIssue[]>([]);
  const [error, setError] = useState("");
  const [owner, setOwner] = useState("");
  const [repo, setRepo] = useState("");
  const [prefetchedData, setPrefetchedData] = useState<{
    readme: string;
    issues: GitHubIssue[];
  } | null>(null);
  const [estimations, setEstimations] = useState<IssueEstimation[]>([]);
  const [isEstimating, setIsEstimating] = useState(false);
  const [estimationProgress, setEstimationProgress] = useState("");
  const [issueSummaries, setIssueSummaries] = useState<Record<number, string>>(
    {}
  );
  const [estimatedTimeRemaining, setEstimatedTimeRemaining] = useState<
    number | null
  >(null);
  const [avgTimePerIssue, setAvgTimePerIssue] = useState<number | null>(null);
  const [processingStartTime, setProcessingStartTime] = useState<number | null>(
    null
  );
  const [progressPercentage, setProgressPercentage] = useState<number>(0);
  const [labeledIssuesCount, setLabeledIssuesCount] = useState<number>(0);
  const [unlabeledIssuesCount, setUnlabeledIssuesCount] = useState<number>(0);
  const [directoryTree, setDirectoryTree] = useState<string>("");
  const [isLoadingTree, setIsLoadingTree] = useState<boolean>(false);
  const [showDirectoryTree, setShowDirectoryTree] = useState<boolean>(true);
  const [sortBy, setSortBy] = useState<
    "cost" | "complexity" | "title" | "number"
  >("number");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [filterCategory, setFilterCategory] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [costMultiplier, setCostMultiplier] = useState<number>(1);
  const [showAnalytics, setShowAnalytics] = useState<boolean>(false);
  const [recentRepos, setRecentRepos] = useState<string[]>([]);

  // Load from localStorage on mount
  useEffect(() => {
    if (typeof window === "undefined") return;

    const savedRepos = localStorage.getItem("recentRepos");
    const savedToken = localStorage.getItem("githubToken");
    const savedPrefs = localStorage.getItem("preferences");

    if (savedRepos) {
      try {
        setRecentRepos(JSON.parse(savedRepos));
      } catch (e) {
        console.error("Failed to load recent repos:", e);
      }
    }

    if (savedToken) {
      setGithubToken(savedToken);
    }

    if (savedPrefs) {
      try {
        const prefs = JSON.parse(savedPrefs);
        setCostMultiplier(prefs.costMultiplier || 1);
      } catch (e) {
        console.error("Failed to load preferences:", e);
      }
    }
  }, []);

  // Load cached estimations from localStorage
  const loadCachedEstimations = useCallback(
    (repoKey: string): IssueEstimation[] => {
      if (typeof window === "undefined") return [];
      try {
        const cached = localStorage.getItem(`estimations_${repoKey}`);
        if (cached) {
          return JSON.parse(cached);
        }
      } catch (e) {
        console.error("Failed to load cached estimations:", e);
      }
      return [];
    },
    []
  );

  // Save estimations to localStorage
  const saveEstimationsToCache = useCallback(
    (repoKey: string, estimates: IssueEstimation[]) => {
      if (typeof window === "undefined") return;
      try {
        localStorage.setItem(
          `estimations_${repoKey}`,
          JSON.stringify(estimates)
        );
      } catch (e) {
        console.error("Failed to save estimations to cache:", e);
      }
    },
    []
  );

  // Save to localStorage when values change
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (recentRepos.length > 0) {
      localStorage.setItem("recentRepos", JSON.stringify(recentRepos));
    }
  }, [recentRepos]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (githubToken) {
      localStorage.setItem("githubToken", githubToken);
    }
  }, [githubToken]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    localStorage.setItem("preferences", JSON.stringify({ costMultiplier }));
  }, [costMultiplier]);

  const fetchRepoData = useCallback(async (url: string, token?: string) => {
    try {
      // Use server-side API route for secure token handling
      const response = await fetch("/api/github", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          repoUrl: url,
          userToken: token || undefined,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || "Failed to fetch repository data");
      }

      const data = await response.json();
      return {
        readme: data.readme,
        issues: data.issues,
      };
    } catch (err) {
      throw err;
    }
  }, []);

  // Simple redirect to Gitingest - no backend processing needed
  const openGitingest = useCallback((owner: string, repo: string) => {
    const gitingestUrl = `https://gitingest.com/${owner}/${repo}`;
    window.open(gitingestUrl, "_blank", "noopener,noreferrer");
  }, []);

  // Fetch directory tree from Gitingest
  const fetchDirectoryTree = useCallback(
    async (owner: string, repo: string) => {
      if (directoryTree) return; // Already fetched

      setIsLoadingTree(true);
      try {
        const response = await fetch("/api/gitingest", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ owner, repo, maxFileSize: 5120 }),
        });

        if (response.ok) {
          const data = await response.json();
          if (data.tree) setDirectoryTree(data.tree);
        }
      } catch (err) {
        console.error("Failed to fetch directory tree:", err);
      } finally {
        setIsLoadingTree(false);
      }
    },
    [directoryTree]
  );

  const estimateIssues = useCallback(async () => {
    try {
      setIsEstimating(true);
      setEstimationProgress(`Analyzing ${issues.length} issues...`);
      setEstimatedTimeRemaining(null);
      setAvgTimePerIssue(null);
      setProgressPercentage(0);
      setProcessingStartTime(Date.now());

      // Create cache key from repo URL
      const repoKey = `${owner}/${repo}`;

      // Load cached estimations
      const cachedEstimations = loadCachedEstimations(repoKey);
      const cachedIssueNumbers = new Set(
        cachedEstimations.map((e) => e.issue_number)
      );

      // Filter out issues that are already cached
      const issuesToEstimate = issues.filter(
        (issue) => !cachedIssueNumbers.has(issue.number)
      );
      const totalToEstimate = issuesToEstimate.length;

      // Start with cached estimates
      let allEstimates: IssueEstimation[] = [...cachedEstimations];
      const initialCachedCount = cachedEstimations.length;

      if (totalToEstimate > 0) {
        // Dynamic batch size based on number of issues
        // For large repos (500+), use larger batches for efficiency
        const batchSize =
          issues.length > 500 ? 30 : issues.length > 200 ? 25 : 20;
        let startIndex = 0;
        const estimationStartTime = Date.now();
        let cumulativeAvgTime = null;
        let consecutiveErrors = 0;
        const maxConsecutiveErrors = 3;

        // Process ALL issues - don't stop until we've attempted all
        while (startIndex < issuesToEstimate.length) {
          try {
            const batchStartTime = Date.now();
            const response = await fetch("/api/estimate-stream", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                issues: issuesToEstimate.map((issue) => ({
                  number: issue.number,
                  title: issue.title,
                  body: issue.body,
                  labels: issue.labels,
                  html_url: issue.html_url,
                })),
                readme: "",
                startIndex,
                batchSize,
                repoStructure: directoryTree, // Include repo structure for better file mapping
              }),
            });

            if (!response.ok) {
              throw new Error(`Estimation failed: ${response.statusText}`);
            }

            const data = await response.json();
            const batchEstimates = data.estimates.map((est: any) => ({
              ...est,
              estimated_cost: Math.round(est.estimated_cost * costMultiplier),
            }));

            allEstimates.push(...batchEstimates);
            consecutiveErrors = 0; // Reset error counter on success

            // Update average time per issue (use exponential moving average for better estimate)
            if (data.avgTimePerIssue) {
              if (cumulativeAvgTime === null) {
                cumulativeAvgTime = data.avgTimePerIssue;
              } else {
                // Exponential moving average: 70% old, 30% new
                cumulativeAvgTime =
                  cumulativeAvgTime * 0.7 + data.avgTimePerIssue * 0.3;
              }
              setAvgTimePerIssue(cumulativeAvgTime);
            }

            // Calculate progress
            const processed = allEstimates.length - initialCachedCount;
            const remaining = totalToEstimate - processed;

            // Update progress percentage
            const percentage = Math.min(
              100,
              Math.round((processed / totalToEstimate) * 100)
            );
            setProgressPercentage(percentage);

            // Update labeling progress
            const totalLabeled = allEstimates.length;
            const totalUnlabeled = issues.length - totalLabeled;
            setLabeledIssuesCount(totalLabeled);
            setUnlabeledIssuesCount(totalUnlabeled);

            // Calculate estimated time remaining
            if (cumulativeAvgTime && remaining > 0) {
              const estimatedMs = remaining * cumulativeAvgTime;
              setEstimatedTimeRemaining(estimatedMs);
            } else {
              setEstimatedTimeRemaining(null);
            }

            setEstimations([...allEstimates]);
            setEstimationProgress(
              `Processed ${processed}/${totalToEstimate} issues${
                remaining > 0 && cumulativeAvgTime
                  ? ` (~${Math.ceil(
                      (remaining * cumulativeAvgTime) / 1000
                    )}s remaining)`
                  : ""
              }...`
            );

            // Save to cache after each batch
            saveEstimationsToCache(repoKey, allEstimates);

            // Check if we should continue
            if (
              !data.hasMore ||
              startIndex + batchSize >= issuesToEstimate.length
            ) {
              // If we've processed all issues or API says no more, verify we have all
              if (allEstimates.length < issues.length) {
                // Missing some issues - continue processing
                startIndex = data.nextIndex || startIndex + batchSize;
              } else {
                break;
              }
            } else {
              startIndex = data.nextIndex;
            }
          } catch (batchError) {
            consecutiveErrors++;
            console.error(
              `Batch error (${consecutiveErrors}/${maxConsecutiveErrors}):`,
              batchError
            );

            if (consecutiveErrors >= maxConsecutiveErrors) {
              console.error("Too many consecutive errors, stopping estimation");
              setError(
                "Estimation stopped due to multiple errors. Some issues may be missing."
              );
              break;
            }

            // Continue to next batch even on error
            startIndex += batchSize;

            // Add fallback estimates for failed batch
            const failedBatch = issuesToEstimate.slice(
              startIndex - batchSize,
              startIndex
            );
            const fallbackEstimates = failedBatch.map((issue) => ({
              issue_number: issue.number,
              title: issue.title,
              complexity: "1-2d",
              estimated_cost: 250,
              category_tag: "Enhancement - 20/100",
              labels: issue.labels.map((l: any) => l.name).join(", ") || "None",
              url: issue.html_url,
              affected_files: [],
              key_context: "",
            }));

            allEstimates.push(...fallbackEstimates);
            setEstimations([...allEstimates]);
            saveEstimationsToCache(repoKey, allEstimates);
          }
        }

        // Final check: ensure we have estimates for ALL issues
        const finalEstimatesMap = new Map(
          allEstimates.map((e) => [e.issue_number, e])
        );
        const missingIssues = issues.filter(
          (issue) => !finalEstimatesMap.has(issue.number)
        );

        if (missingIssues.length > 0) {
          console.log(
            `Adding fallback estimates for ${missingIssues.length} missing issues`
          );
          const fallbackEstimates = missingIssues.map((issue) => ({
            issue_number: issue.number,
            title: issue.title,
            complexity: "1-2d",
            estimated_cost: 250,
            category_tag: "Enhancement - 20/100",
            labels: issue.labels.map((l: any) => l.name).join(", ") || "None",
            url: issue.html_url,
            affected_files: [],
            key_context: "",
          }));

          allEstimates.push(...fallbackEstimates);
          setEstimations([...allEstimates]);
          saveEstimationsToCache(repoKey, allEstimates);
        }
      } else {
        // All issues were cached
        setEstimations(allEstimates);
        setEstimationProgress("Loaded from cache");
        setProgressPercentage(100);
        setLabeledIssuesCount(allEstimates.length);
        setUnlabeledIssuesCount(issues.length - allEstimates.length);
      }

      setEstimationProgress("");
      setEstimatedTimeRemaining(null);
      setProgressPercentage(100);
    } catch (err) {
      console.error("Estimation error:", err);
      setError(
        "Failed to estimate issues. " +
          (err instanceof Error ? err.message : "")
      );
    } finally {
      setIsEstimating(false);
      setEstimationProgress("");
      setEstimatedTimeRemaining(null);
      setProcessingStartTime(null);
    }
  }, [
    issues,
    directoryTree,
    costMultiplier,
    owner,
    repo,
    loadCachedEstimations,
    saveEstimationsToCache,
  ]);

  const fetchIssueSummary = useCallback(
    async (issue: GitHubIssue) => {
      // Return early if already fetched
      if (issueSummaries[issue.number]) {
        return issueSummaries[issue.number];
      }

      try {
        // Ensure issue data is valid before sending
        if (!issue || !issue.number || !issue.title) {
          const fallback = `**What:** ${
            issue?.title || "Issue analysis"
          }\n**Why:** Address the requirements described in the issue\n**How:** Review issue details and implement the necessary changes`;
          setIssueSummaries((prev) => ({
            ...prev,
            [issue?.number || 0]: fallback,
          }));
          return fallback;
        }

        const response = await fetch("/api/summary", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            issue: {
              number: issue.number,
              title: issue.title,
              body: issue.body || "",
              labels: issue.labels || [],
            },
          }),
        });

        if (!response.ok) {
          throw new Error("Failed to generate summary");
        }

        const data = await response.json();
        setIssueSummaries((prev) => ({
          ...prev,
          [issue.number]: data.summary,
        }));
        return data.summary;
      } catch (err) {
        console.error("Summary error:", err);
        // Always return a properly formatted summary, even on error
        const fallback = `**What:** ${issue.title}\n**Why:** Address the requirements described in the issue\n**How:** Review issue details and implement the necessary changes`;
        setIssueSummaries((prev) => ({
          ...prev,
          [issue.number]: fallback,
        }));
        return fallback;
      }
    },
    [issueSummaries]
  );

  const downloadCSV = useCallback(() => {
    if (estimations.length === 0) return;

    // Create CSV content
    const headers = [
      "issue_number",
      "title",
      "complexity",
      "estimated_cost",
      "category_tag",
      "affected_files",
      "key_context",
      "labels",
      "url",
    ];
    const rows = estimations.map((est) => [
      est.issue_number,
      `"${est.title.replace(/"/g, '""')}"`, // Escape quotes
      est.complexity,
      est.estimated_cost,
      `"${est.category_tag}"`,
      `"${(est.affected_files || []).join(", ")}"`,
      `"${(est.key_context || "").replace(/"/g, '""')}"`,
      `"${est.labels}"`,
      est.url,
    ]);

    const csvContent = [
      headers.join(","),
      ...rows.map((row) => row.join(",")),
    ].join("\n");

    // Download
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${owner}-${repo}-estimations.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, [estimations, owner, repo]);

  // Prefetch data when URL is valid - start digest immediately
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

          // No need to prefetch - user will open Gitingest directly when needed

          // Prefetch README and issues
          const data = await fetchRepoData(repoUrl, githubToken);
          setPrefetchedData(data);

          setError("");
        } catch (err) {
          // Silent fail for prefetch
          setPrefetchedData(null);
        } finally {
          setIsPrefetching(false);
        }
      }, 300); // Reduced debounce to 300ms

      return () => clearTimeout(timeoutId);
    }
  }, [repoUrl, githubToken, isSubmitted, fetchRepoData]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    // Parse URL to get owner and repo
    try {
      const urlParts = new URL(repoUrl).pathname.split("/").filter(Boolean);
      const ownerName = urlParts[0];
      const repoName = urlParts[1];
      setOwner(ownerName);
      setRepo(repoName);

      // Start fetching directory tree immediately
      if (ownerName && repoName) {
        fetchDirectoryTree(ownerName, repoName);
      }
    } catch (err) {
      setError("Invalid GitHub URL");
      return;
    }

    // Save to recent repos
    if (repoUrl && typeof window !== "undefined") {
      try {
        const savedRepos = localStorage.getItem("recentRepos");
        const repos = savedRepos ? JSON.parse(savedRepos) : [];
        if (!repos.includes(repoUrl)) {
          const updated = [repoUrl, ...repos].slice(0, 10);
          localStorage.setItem("recentRepos", JSON.stringify(updated));
        }
      } catch (e) {
        // Silent fail
      }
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

  // Fetch directory tree when repo is loaded
  useEffect(() => {
    if (isSubmitted && owner && repo && !directoryTree) {
      fetchDirectoryTree(owner, repo);
    }
  }, [isSubmitted, owner, repo, directoryTree, fetchDirectoryTree]);

  // Build file-issue mapping - memoized for performance
  const fileIssueMap = useMemo(() => {
    const mapping: Record<string, number[]> = {};
    estimations.forEach((est) => {
      if (est.affected_files?.length) {
        est.affected_files.forEach((file) => {
          if (!mapping[file]) mapping[file] = [];
          mapping[file].push(est.issue_number);
        });
      }
    });
    return mapping;
  }, [estimations]);

  // Auto-trigger estimation and summary generation when issues are loaded
  useEffect(() => {
    if (
      isSubmitted &&
      issues.length > 0 &&
      estimations.length === 0 &&
      !isEstimating
    ) {
      // Try to load from cache first
      const repoKey = `${owner}/${repo}`;
      const cachedEstimations = loadCachedEstimations(repoKey);

      if (cachedEstimations.length > 0) {
        // Check if all issues are cached
        const cachedIssueNumbers = new Set(
          cachedEstimations.map((e) => e.issue_number)
        );
        const allCached = issues.every((issue) =>
          cachedIssueNumbers.has(issue.number)
        );

        if (allCached) {
          // All cached, load immediately
          setEstimations(cachedEstimations);
        } else {
          // Some missing, trigger estimation
          const timer = setTimeout(() => {
            estimateIssues();
          }, 500);
          return () => clearTimeout(timer);
        }
      } else {
        // No cache, trigger estimation
        const timer = setTimeout(() => {
          estimateIssues();
        }, 500);
        return () => clearTimeout(timer);
      }
    }
  }, [
    isSubmitted,
    issues,
    estimations.length,
    isEstimating,
    estimateIssues,
    owner,
    repo,
    loadCachedEstimations,
  ]);

  // Pre-generate summaries for all issues once estimations are complete - throttled
  useEffect(() => {
    if (!isSubmitted || issues.length === 0 || estimations.length === 0) return;

    const summaryKeys = Object.keys(issueSummaries);
    if (summaryKeys.length >= issues.length) return;

    // Batch summaries to avoid overwhelming the API
    const missingIssues = issues.filter(
      (issue) => !issueSummaries[issue.number]
    );
    const batchSize = 5;

    const processBatch = (startIdx: number) => {
      const batch = missingIssues.slice(startIdx, startIdx + batchSize);
      batch.forEach((issue) => fetchIssueSummary(issue));

      if (startIdx + batchSize < missingIssues.length) {
        setTimeout(() => processBatch(startIdx + batchSize), 1000);
      }
    };

    processBatch(0);
  }, [
    isSubmitted,
    issues.length,
    estimations.length,
    issueSummaries,
    fetchIssueSummary,
  ]);

  const handleGoBack = () => {
    setIsSubmitted(false);
    setReadme("");
    setIssues([]);
    setOwner("");
    setRepo("");
    setPrefetchedData(null);
    setEstimations([]);
    setEstimationProgress("");
    setIssueSummaries({});
    setDirectoryTree("");
  };

  const handleDownloadLLMDigest = () => {
    // Simply open Gitingest in a new tab
    openGitingest(owner, repo);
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
                  onChange={(e) => {
                    setRepoUrl(e.target.value);
                    // Show loading animation immediately when URL is entered
                    if (e.target.value.trim().length > 0) {
                      setIsPrefetching(true);
                    } else {
                      setIsPrefetching(false);
                    }
                  }}
                  className="w-full p-3 border border-[#2A2A2E] rounded-md mb-4 focus:outline-none focus:ring-2 focus:ring-white bg-[#131316] text-white placeholder:text-gray-500"
                  required
                />
                {(isPrefetching || isLoading) && (
                  <div className="absolute right-3 top-3">
                    <div className="animate-spin h-5 w-5 border-2 border-white border-t-transparent rounded-full"></div>
                  </div>
                )}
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
                <div className="relative group">
                  <span className="text-xs sm:text-sm text-gray-500 cursor-help">
                    (Requires GitHub token)
                  </span>
                  <div className="absolute left-0 bottom-full mb-2 w-64 p-3 bg-[#2A2A2E] border border-[#3A3A3E] rounded-md shadow-lg opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 z-50">
                    <div className="flex items-start gap-2">
                      <svg
                        className="w-5 h-5 text-blue-400 flex-shrink-0 mt-0.5"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                        />
                      </svg>
                      <div className="text-xs text-gray-300">
                        <div className="font-semibold text-white mb-1">
                          For Private Repositories:
                        </div>
                        <div className="mb-2">
                          Create a Personal Access Token with{" "}
                          <code className="px-1 py-0.5 bg-[#1A1A1E] rounded text-blue-400">
                            repo
                          </code>{" "}
                          scope (read access) to analyze private repositories.
                        </div>
                        <a
                          href="https://github.com/settings/tokens"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-400 hover:text-blue-300 underline"
                        >
                          Get token here →
                        </a>
                      </div>
                    </div>
                    <div className="absolute left-4 bottom-0 transform translate-y-full">
                      <div className="w-0 h-0 border-l-4 border-r-4 border-t-4 border-transparent border-t-[#3A3A3E]"></div>
                    </div>
                  </div>
                </div>
              </div>

              {isPrivate && (
                <>
                  <input
                    type="password"
                    placeholder="GitHub Personal Access Token"
                    value={githubToken}
                    onChange={(e) => setGithubToken(e.target.value)}
                    className="w-full p-3 border border-[#2A2A2E] rounded-md mb-2 focus:outline-none focus:ring-2 focus:ring-white bg-[#131316] text-white placeholder:text-gray-500"
                    required
                  />
                  <div className="mb-4 p-3 bg-[#2A2A2E] border border-[#3A3A3E] rounded-md">
                    <div className="flex items-start gap-2">
                      <svg
                        className="w-5 h-5 text-blue-400 flex-shrink-0 mt-0.5"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                        />
                      </svg>
                      <div className="text-xs text-gray-300">
                        <div className="font-semibold text-white mb-1">
                          For Private Repositories:
                        </div>
                        <div className="mb-2">
                          Create a Personal Access Token with{" "}
                          <code className="px-1 py-0.5 bg-[#1A1A1E] rounded text-blue-400">
                            repo
                          </code>{" "}
                          scope (read access) to analyze private repositories.
                        </div>
                        <a
                          href="https://github.com/settings/tokens"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-400 hover:text-blue-300 underline"
                        >
                          Get token here →
                        </a>
                      </div>
                    </div>
                  </div>
                </>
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
                      className="flex-1 bg-[#2A2A2E] hover:bg-[#3A3A3E] text-white py-2 px-4 rounded-md transition-colors text-center border border-[#3A3A3E] text-sm font-medium relative group"
                    >
                      🤖 Ask LLM About Repo
                      <div className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-3 py-2 bg-[#1A1A1E] text-xs text-gray-300 rounded-lg border border-[#3A3A3E] opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-50">
                        Ask an AI assistant questions about this repository
                        <div className="absolute top-full left-1/2 transform -translate-x-1/2 -mt-1 border-4 border-transparent border-t-[#3A3A3E]"></div>
                      </div>
                    </a>
                    <button
                      onClick={handleDownloadLLMDigest}
                      className="flex-1 bg-white hover:bg-gray-200 text-black py-2 px-4 rounded-md transition-colors text-center text-sm font-medium flex items-center justify-center gap-2 relative group"
                    >
                      <svg
                        className="w-4 h-4"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
                        />
                      </svg>
                      Open in Gitingest
                      <div className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-3 py-2 bg-[#1A1A1E] text-xs text-gray-300 rounded-lg border border-[#3A3A3E] opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-50">
                        Open repository in Gitingest for LLM-friendly codebase
                        analysis
                        <div className="absolute top-full left-1/2 transform -translate-x-1/2 -mt-1 border-4 border-transparent border-t-[#3A3A3E]"></div>
                      </div>
                    </button>
                  </div>

                  {/* Directory Structure */}
                  {showDirectoryTree && (
                    <div className="mt-4 p-4 bg-[#1A1A1E] rounded-lg border border-[#2A2A2E]">
                      <div className="flex items-center justify-between mb-3">
                        <h4 className="text-sm font-semibold text-white flex items-center gap-2">
                          <svg
                            className="w-4 h-4"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z"
                            />
                          </svg>
                          Directory Structure
                        </h4>
                        <div className="flex items-center gap-2">
                          {directoryTree && (
                            <button
                              onClick={async (e) => {
                                try {
                                  await navigator.clipboard.writeText(
                                    directoryTree
                                  );
                                  const btn = e.currentTarget;
                                  const originalText = btn.textContent;
                                  btn.textContent = "✓ Copied!";
                                  btn.classList.add("bg-green-600");
                                  setTimeout(() => {
                                    btn.textContent = originalText;
                                    btn.classList.remove("bg-green-600");
                                  }, 2000);
                                } catch (err) {
                                  console.error("Failed to copy:", err);
                                }
                              }}
                              className="text-xs px-2 py-1 bg-[#2A2A2E] hover:bg-[#3A3A3E] text-gray-300 rounded border border-[#3A3A3E] transition-colors"
                            >
                              Copy
                            </button>
                          )}
                          <button
                            onClick={() =>
                              setShowDirectoryTree(!showDirectoryTree)
                            }
                            className="text-xs px-2 py-1 bg-[#2A2A2E] hover:bg-[#3A3A3E] text-gray-300 rounded border border-[#3A3A3E] transition-colors"
                          >
                            Hide
                          </button>
                        </div>
                      </div>
                      {isLoadingTree ? (
                        <div className="space-y-2">
                          {[...Array(5)].map((_, i) => (
                            <div
                              key={i}
                              className="h-4 bg-[#2A2A2E] rounded animate-pulse"
                              style={{ width: `${60 + i * 10}%` }}
                            ></div>
                          ))}
                        </div>
                      ) : directoryTree ? (
                        <DirectoryTreeDisplay
                          tree={directoryTree}
                          fileIssueMap={fileIssueMap}
                        />
                      ) : (
                        <div className="text-xs text-gray-500 text-center py-4">
                          No directory structure available
                        </div>
                      )}
                    </div>
                  )}

                  {/* Estimation Buttons */}
                  <div className="flex flex-col sm:flex-row gap-2 mt-2">
                    {estimations.length === 0 ? (
                      <div className="flex-1">
                        <button
                          onClick={estimateIssues}
                          disabled={isEstimating || issues.length === 0}
                          className="w-full bg-white hover:bg-gray-200 text-black py-2 px-4 rounded-md transition-colors text-center text-sm font-medium disabled:bg-gray-600 disabled:cursor-not-allowed disabled:text-gray-400"
                        >
                          {isEstimating
                            ? estimationProgress || "Estimating..."
                            : "Estimate Issues with AI"}
                        </button>
                        {isEstimating && (
                          <div className="mt-3 space-y-2">
                            {/* Progress Bar */}
                            <div className="w-full bg-[#2A2A2E] rounded-full h-2.5 overflow-hidden">
                              <div
                                className="bg-gradient-to-r from-blue-500 to-cyan-500 h-full rounded-full transition-all duration-300 ease-out"
                                style={{ width: `${progressPercentage}%` }}
                              />
                            </div>
                            {/* Time Estimate & Labeling Progress */}
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="text-gray-400">
                                  {Math.round(progressPercentage)}% complete
                                </span>
                                {estimatedTimeRemaining && (
                                  <span className="text-gray-500 font-medium">
                                    Est.{" "}
                                    {Math.ceil(estimatedTimeRemaining / 1000)}s
                                    remaining
                                  </span>
                                )}
                                {processingStartTime &&
                                  !estimatedTimeRemaining && (
                                    <span className="text-gray-500">
                                      Processing...
                                    </span>
                                  )}
                              </div>
                              {/* Issue Labeling Progress */}
                              <div className="flex items-center justify-between text-xs text-gray-500">
                                <span>
                                  Labeled: {labeledIssuesCount}/{issues.length}
                                </span>
                                {unlabeledIssuesCount > 0 && (
                                  <span className="text-orange-400 font-medium">
                                    {unlabeledIssuesCount} remaining
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="flex-1 relative group">
                        <button
                          onClick={downloadCSV}
                          className="w-full bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-700 hover:to-emerald-700 text-white py-2 px-4 rounded-md transition-all text-center text-sm font-medium flex items-center justify-center gap-2"
                        >
                          Download issue summary (.csv)
                          <svg
                            className="w-4 h-4"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                            />
                          </svg>
                        </button>
                        <div className="absolute right-0 top-full mt-1 w-64 p-3 bg-[#2A2A2E] border border-[#3A3A3E] rounded-md shadow-lg opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 z-50">
                          <div className="text-xs text-gray-300">
                            Download a CSV file containing all issue estimates,
                            complexity ratings, categories, affected files, and
                            technical context for analysis and budgeting.
                          </div>
                          <div className="absolute right-4 bottom-0 transform translate-y-full">
                            <div className="w-0 h-0 border-l-4 border-r-4 border-t-4 border-transparent border-t-[#3A3A3E]"></div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Analytics Dashboard */}
                  {estimations.length > 0 &&
                    (() => {
                      const totalCost = estimations.reduce(
                        (sum, e) => sum + e.estimated_cost,
                        0
                      );
                      const avgCost = Math.round(
                        totalCost / estimations.length
                      );
                      const complexityCounts = estimations.reduce((acc, e) => {
                        acc[e.complexity] = (acc[e.complexity] || 0) + 1;
                        return acc;
                      }, {} as Record<string, number>);
                      const categoryCounts = estimations.reduce((acc, e) => {
                        const category = e.category_tag.split(" - ")[0];
                        acc[category] = (acc[category] || 0) + 1;
                        return acc;
                      }, {} as Record<string, number>);
                      const highPriority = estimations.filter(
                        (e) =>
                          e.complexity === "3-7d" || e.complexity === "1-3w"
                      ).length;
                      const quickWins = estimations.filter(
                        (e) =>
                          e.complexity === "1-3h" && e.estimated_cost <= 200
                      ).length;

                      return (
                        <div className="mt-4 p-4 bg-[#2A2A2E] rounded-lg border border-[#3A3A3E]">
                          <h4 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
                            <svg
                              className="w-4 h-4"
                              fill="none"
                              stroke="currentColor"
                              viewBox="0 0 24 24"
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
                              />
                            </svg>
                            Repository Analytics
                          </h4>

                          {/* Key Metrics */}
                          <div className="grid grid-cols-2 gap-3 mb-4">
                            <div className="bg-[#1A1A1E] p-2 rounded border border-[#3A3A3E]">
                              <div className="text-xs text-gray-400">
                                Total Cost
                              </div>
                              <div className="text-lg font-bold bg-gradient-to-r from-green-400 to-emerald-400 bg-clip-text text-transparent">
                                ${totalCost.toLocaleString()}
                              </div>
                            </div>
                            <div className="bg-[#1A1A1E] p-2 rounded border border-[#3A3A3E]">
                              <div className="text-xs text-gray-400">
                                Avg Cost
                              </div>
                              <div className="text-lg font-bold bg-gradient-to-r from-blue-400 to-cyan-400 bg-clip-text text-transparent">
                                ${avgCost}
                              </div>
                            </div>
                            <div className="bg-[#1A1A1E] p-2 rounded border border-[#3A3A3E]">
                              <div className="text-xs text-gray-400">
                                High Priority
                              </div>
                              <div className="text-lg font-bold bg-gradient-to-r from-orange-400 to-red-400 bg-clip-text text-transparent">
                                {highPriority}
                              </div>
                            </div>
                            <div className="bg-[#1A1A1E] p-2 rounded border border-[#3A3A3E]">
                              <div className="text-xs text-gray-400">
                                Quick Wins
                              </div>
                              <div className="text-lg font-bold bg-gradient-to-r from-purple-400 to-pink-400 bg-clip-text text-transparent">
                                {quickWins}
                              </div>
                            </div>
                          </div>

                          {/* Complexity Breakdown */}
                          <div className="mb-3">
                            <div className="text-xs text-gray-400 mb-2">
                              Complexity Distribution
                            </div>
                            <div className="space-y-1.5">
                              {Object.entries(complexityCounts).map(
                                ([complexity, count]) => (
                                  <div
                                    key={complexity}
                                    className="flex items-center justify-between text-xs"
                                  >
                                    <span className="text-gray-300">
                                      {complexity}
                                    </span>
                                    <div className="flex items-center gap-2">
                                      <div className="w-20 h-2 bg-[#1A1A1E] rounded-full overflow-hidden">
                                        <div
                                          className="h-full bg-blue-500 rounded-full"
                                          style={{
                                            width: `${
                                              (count / estimations.length) * 100
                                            }%`,
                                          }}
                                        />
                                      </div>
                                      <span className="text-gray-400 w-6 text-right">
                                        {count}
                                      </span>
                                    </div>
                                  </div>
                                )
                              )}
                            </div>
                          </div>

                          {/* Top Categories */}
                          <div>
                            <div className="text-xs text-gray-400 mb-2">
                              Top Categories
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {Object.entries(categoryCounts)
                                .filter(
                                  ([category]) => category !== "Configuration"
                                )
                                .sort(([, a], [, b]) => b - a)
                                .slice(0, 5)
                                .map(([category, count]) => (
                                  <button
                                    key={category}
                                    onClick={() =>
                                      setFilterCategory(
                                        filterCategory === category
                                          ? ""
                                          : category
                                      )
                                    }
                                    className={`px-2 py-1 text-xs rounded transition-all ${
                                      filterCategory === category
                                        ? "bg-gradient-to-r from-purple-600 to-blue-600 text-white ring-2 ring-purple-400"
                                        : "bg-[#1A1A1E] text-gray-300 border border-[#3A3A3E] hover:bg-[#2A2A2E]"
                                    }`}
                                  >
                                    {category} ({count})
                                  </button>
                                ))}
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                </motion.div>
              </div>

              <div className="w-full lg:w-1/2">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-base sm:text-xl font-bold text-white">
                    Issues ({issues.length})
                  </h2>
                  {estimations.length > 0 && (
                    <div className="flex items-center gap-2">
                      <select
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value as any)}
                        className="text-xs px-2 py-1 bg-[#2A2A2E] border border-[#3A3A3E] rounded text-gray-300 focus:outline-none focus:ring-1 focus:ring-white"
                      >
                        <option value="number">Issue #</option>
                        <option value="cost">Cost</option>
                        <option value="complexity">Complexity</option>
                        <option value="title">Title</option>
                      </select>
                      <button
                        onClick={() =>
                          setSortOrder(sortOrder === "asc" ? "desc" : "asc")
                        }
                        className="text-xs px-2 py-1 bg-[#2A2A2E] border border-[#3A3A3E] rounded text-gray-300 hover:bg-[#3A3A3E]"
                      >
                        {sortOrder === "asc" ? "↑" : "↓"}
                      </button>
                      <input
                        type="text"
                        placeholder="Search..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="text-xs px-2 py-1 bg-[#2A2A2E] border border-[#3A3A3E] rounded text-gray-300 placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-white w-32"
                      />
                    </div>
                  )}
                </div>
                <motion.div
                  initial={{ opacity: 0, x: 50 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.4, duration: 0.5 }}
                  className="flex flex-col overflow-y-auto gap-3 sm:gap-4 pb-4 max-h-[70vh]"
                  style={{ scrollbarWidth: "thin" }}
                >
                  {isLoading ? (
                    // Skeleton loaders for issues
                    <div className="space-y-4">
                      {[...Array(5)].map((_, i) => (
                        <div
                          key={i}
                          className="bg-[#1A1A1E] rounded-lg border border-[#2A2A2E] p-4 animate-pulse"
                        >
                          <div className="h-5 bg-[#2A2A2E] rounded w-3/4 mb-3"></div>
                          <div className="flex gap-2 mb-2">
                            <div className="h-6 bg-[#2A2A2E] rounded w-16"></div>
                            <div className="h-6 bg-[#2A2A2E] rounded w-20"></div>
                            <div className="h-6 bg-[#2A2A2E] rounded w-24"></div>
                          </div>
                          <div className="h-4 bg-[#2A2A2E] rounded w-full"></div>
                        </div>
                      ))}
                    </div>
                  ) : issues.length > 0 ? (
                    (() => {
                      // Memoized filtered and sorted issues for performance
                      const filteredAndSortedIssues = useMemo(() => {
                        // Create estimation lookup map for O(1) access
                        const estimationMap = new Map(
                          estimations.map((e) => [e.issue_number, e])
                        );

                        // Filter issues
                        let filtered = issues.filter((issue) => {
                          const estimation = estimationMap.get(issue.number);

                          if (filterCategory && estimation) {
                            const category =
                              estimation.category_tag.split(" - ")[0];
                            if (category !== filterCategory) return false;
                          }

                          if (searchQuery) {
                            const query = searchQuery.toLowerCase();
                            const matchesTitle = issue.title
                              .toLowerCase()
                              .includes(query);
                            const matchesNumber = issue.number
                              .toString()
                              .includes(query);
                            if (estimation) {
                              const matchesCost = estimation.estimated_cost
                                .toString()
                                .includes(query);
                              const matchesComplexity = estimation.complexity
                                .toLowerCase()
                                .includes(query);
                              const matchesCategory = estimation.category_tag
                                .toLowerCase()
                                .includes(query);
                              return (
                                matchesTitle ||
                                matchesNumber ||
                                matchesCost ||
                                matchesComplexity ||
                                matchesCategory
                              );
                            }
                            return matchesTitle || matchesNumber;
                          }
                          return true;
                        });

                        // Sort issues
                        const complexityOrder: Record<string, number> = {
                          "1-3h": 1,
                          "1-2d": 2,
                          "3-7d": 3,
                          "1-3w": 4,
                        };
                        return [...filtered].sort((a, b) => {
                          const estA = estimationMap.get(a.number);
                          const estB = estimationMap.get(b.number);

                          if (!estA && !estB) return 0;
                          if (!estA) return 1;
                          if (!estB) return -1;

                          let comparison = 0;
                          switch (sortBy) {
                            case "cost":
                              comparison =
                                estA.estimated_cost - estB.estimated_cost;
                              break;
                            case "complexity":
                              comparison =
                                (complexityOrder[estA.complexity] || 0) -
                                (complexityOrder[estB.complexity] || 0);
                              break;
                            case "title":
                              comparison = estA.title.localeCompare(estB.title);
                              break;
                            case "number":
                            default:
                              comparison =
                                estA.issue_number - estB.issue_number;
                              break;
                          }

                          return sortOrder === "asc" ? comparison : -comparison;
                        });
                      }, [
                        issues,
                        estimations,
                        filterCategory,
                        searchQuery,
                        sortBy,
                        sortOrder,
                      ]);

                      // Reuse estimation map for rendering
                      const estimationMap = useMemo(
                        () =>
                          new Map(estimations.map((e) => [e.issue_number, e])),
                        [estimations]
                      );

                      return filteredAndSortedIssues.map((issue) => {
                        const estimation = estimationMap.get(issue.number);
                        return (
                          <div key={issue.id} className="w-full">
                            <details className="bg-[#1A1A1E] rounded-lg border border-[#2A2A2E] p-3 sm:p-4 cursor-pointer group">
                              <summary className="font-semibold text-sm sm:text-lg text-white list-none">
                                <div className="flex flex-col gap-2">
                                  <div className="flex items-center justify-between">
                                    <span className="hover:text-gray-300 flex-1">
                                      {issue.title}{" "}
                                      <span className="text-gray-500">
                                        (#{issue.number})
                                      </span>
                                    </span>
                                    <svg
                                      className="w-5 h-5 text-gray-400 transition-transform group-open:rotate-180 flex-shrink-0 ml-2"
                                      fill="none"
                                      stroke="currentColor"
                                      viewBox="0 0 24 24"
                                    >
                                      <path
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        strokeWidth={2}
                                        d="M19 9l-7 7-7-7"
                                      />
                                    </svg>
                                  </div>
                                  {estimation && (
                                    <div className="flex flex-wrap gap-2 items-center text-xs sm:text-sm font-normal">
                                      <span className="px-2 py-1 bg-gradient-to-r from-blue-500 to-cyan-500 text-white rounded-md">
                                        {estimation.complexity}
                                      </span>
                                      <span className="px-2 py-1 bg-gradient-to-r from-green-500 to-emerald-500 text-white rounded-md">
                                        ${estimation.estimated_cost}
                                      </span>
                                      <button
                                        onClick={() => {
                                          const category =
                                            estimation.category_tag.split(
                                              " - "
                                            )[0];
                                          setFilterCategory(
                                            filterCategory === category
                                              ? ""
                                              : category
                                          );
                                        }}
                                        className={`px-2 py-1 rounded-md transition-colors ${
                                          filterCategory ===
                                          estimation.category_tag.split(
                                            " - "
                                          )[0]
                                            ? "bg-gradient-to-r from-purple-600 to-blue-600 text-white ring-2 ring-purple-400"
                                            : "bg-gradient-to-r from-purple-600/80 to-blue-600/80 hover:from-purple-600 hover:to-blue-600 text-white"
                                        }`}
                                      >
                                        {
                                          estimation.category_tag.split(
                                            " - "
                                          )[0]
                                        }
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </summary>
                              <div className="mt-3 text-sm sm:text-base text-gray-300">
                                {issueSummaries[issue.number] ? (
                                  <div className="prose-invert prose prose-sm max-w-none">
                                    <ReactMarkdown
                                      remarkPlugins={[remarkGfm]}
                                      rehypePlugins={[
                                        rehypeRaw,
                                        rehypeSanitize,
                                      ]}
                                    >
                                      {issueSummaries[issue.number]}
                                    </ReactMarkdown>
                                  </div>
                                ) : (
                                  <div className="flex items-center gap-2 text-gray-400 italic">
                                    <div className="animate-spin h-4 w-4 border-2 border-gray-400 border-t-transparent rounded-full"></div>
                                    Generating summary...
                                  </div>
                                )}
                              </div>
                              {estimation && (
                                <>
                                  {estimation.key_context && (
                                    <div className="mt-3 p-2 bg-[#2A2A2E] rounded border border-[#3A3A3E]">
                                      <div className="text-xs text-gray-400 mb-1">
                                        Technical Context:
                                      </div>
                                      <div className="text-sm text-gray-300">
                                        {estimation.key_context}
                                      </div>
                                    </div>
                                  )}
                                  {estimation.affected_files &&
                                    estimation.affected_files.length > 0 && (
                                      <div className="mt-2">
                                        <div className="text-xs text-gray-400 mb-1">
                                          Affected Files:
                                        </div>
                                        <div className="flex flex-wrap gap-1">
                                          {estimation.affected_files.map(
                                            (file, idx) => (
                                              <code
                                                key={idx}
                                                className="px-2 py-1 bg-[#2A2A2E] text-xs text-gray-300 rounded border border-[#3A3A3E] font-mono"
                                              >
                                                {file}
                                              </code>
                                            )
                                          )}
                                        </div>
                                      </div>
                                    )}
                                </>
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
                              <div className="mt-3 flex items-center justify-between">
                                <a
                                  href={issue.html_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-xs text-gray-500 hover:text-blue-400 underline"
                                >
                                  View on GitHub →
                                </a>
                                {estimation && (
                                  <button
                                    onClick={async (e) => {
                                      // Strip markdown and format nicely
                                      const stripMarkdown = (text: string) => {
                                        return text
                                          .replace(/\*\*(.*?)\*\*/g, "$1") // Bold
                                          .replace(/\*(.*?)\*/g, "$1") // Italic
                                          .replace(/`(.*?)`/g, "$1") // Code
                                          .replace(/#{1,6}\s?(.*)/g, "$1") // Headers
                                          .replace(
                                            /\[([^\]]+)\]\([^\)]+\)/g,
                                            "$1"
                                          ) // Links
                                          .replace(/^\s*[-*+]\s+/gm, "• ") // Lists
                                          .trim();
                                      };

                                      const cleanBody = issue.body
                                        ? stripMarkdown(issue.body).substring(
                                            0,
                                            800
                                          )
                                        : "No description provided.";

                                      const context = [
                                        `Issue #${issue.number}: ${issue.title}`,
                                        `\n\nProblem:\n${
                                          estimation.key_context ||
                                          cleanBody.substring(0, 200)
                                        }`,
                                        estimation.affected_files &&
                                        estimation.affected_files.length > 0
                                          ? `\n\nAffected Files:\n${estimation.affected_files
                                              .map((f) => `- ${f}`)
                                              .join("\n")}`
                                          : "",
                                        `\n\nComplexity: ${estimation.complexity}`,
                                        `Estimated Cost: $${estimation.estimated_cost}`,
                                        `\n\nGitHub: ${issue.html_url}`,
                                      ].join("");
                                      await navigator.clipboard.writeText(
                                        context
                                      );
                                      // Show feedback
                                      const btn = e.currentTarget;
                                      const originalText = btn.textContent;
                                      btn.textContent = "✓ Copied!";
                                      setTimeout(() => {
                                        btn.textContent = originalText;
                                      }, 2000);
                                    }}
                                    className="text-xs px-3 py-1 bg-[#2A2A2E] hover:bg-[#3A3A3E] text-gray-300 rounded border border-[#3A3A3E] transition-colors"
                                  >
                                    Copy Context
                                  </button>
                                )}
                              </div>
                            </details>
                          </div>
                        );
                      });
                    })()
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
