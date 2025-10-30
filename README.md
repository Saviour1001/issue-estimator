# ⚡ Issue Estimator

Ultra-fast AI-powered tool that analyzes GitHub issues and generates cost estimates. Get complexity ratings, costs, fun tags, and AI summaries in seconds!

![Next.js](https://img.shields.io/badge/Next.js-16.0-black?style=flat-square&logo=next.js)
![TypeScript](https://img.shields.io/badge/TypeScript-5.0-blue?style=flat-square&logo=typescript)
![OpenRouter](https://img.shields.io/badge/OpenRouter-AI-purple?style=flat-square)

## 🚀 Quick Start

```bash
bun install
cp .env.example .env
# Add OPENROUTER_API_KEY to .env
bun dev
```

Visit [http://localhost:3000](http://localhost:3000)

## 🔑 Required: OpenRouter API Key

Get your key at [OpenRouter](https://openrouter.ai/keys) and add to `.env`:

```bash
OPENROUTER_API_KEY=sk-or-v1-...
```

## 📖 How to Use

1. Enter GitHub repo URL (e.g., `https://github.com/vercel/next.js`)
2. Click "View Issues" - AI automatically estimates all issues
3. Click any issue dropdown to see AI-generated 3-line summary
4. Download CSV with estimates or full codebase digest

## 🎯 CSV Output

```csv
issue_number,title,complexity,estimated_cost,fun_tag,labels,url
541,"Bug fix",Simple,150,"🐛 Bug hunt - 30/100","bug",https://github.com/...
540,"New feature",Medium,350,"☕ Weekend hackathon vibes - 20/100","feature",https://github.com/...
```

## 🏷️ Fun Tag System (Higher Score = More Difficult)

- 🧠 Needs a 10x dev - 100/100 (hardest)
- 🏗️ Architecture decision - 90/100
- 🔥 Hot potato issue - 80/100
- 📚 Documentation party - 70/100
- 🔧 Refactoring - 60/100
- ⚙️ Backend work - 50/100
- 🎨 Frontend work - 40/100
- 🐛 Bug hunt - 30/100
- ☕ Weekend hackathon vibes - 20/100
- ⚡ Quick win - 10/100
- 🚀 Can be vibe coded - 0/100 (easiest)

## ✨ Features

- **Auto-Estimation**: AI analyzes issues immediately after loading
- **Smart Summaries**: Click any issue to see AI-generated 3-line summary
- **Fast Processing**: 10-15 seconds for 13 issues (was 2-3 minutes)
- **Tag Legend**: Intuitive score-based system (0-100, higher = more difficult)
- **CSV Export**: Download all estimations with scores
- **Codebase Download**: Get entire repo in LLM-friendly format

## ⚡ Performance

- **Speed**: 10-15 seconds for 13 issues (was 2-3 minutes)
- **Multi-Model**: Load balanced across 3 AI models
- **Full Parallel**: All issues processed simultaneously
- **Cost**: ~$0.00005 per issue (~0.5¢ for 100 issues)
- **On-Demand Summaries**: AI summaries load only when issue is expanded

## 🚢 Deploy

### Vercel (Recommended)

1. Push to GitHub
2. Import to [Vercel](https://vercel.com)
3. Add `OPENROUTER_API_KEY` env var
4. Deploy!

## 💡 Optional: GitHub Token

Add token for higher rate limits (5000/hr vs 60/hr):

- Get token: [GitHub Settings](https://github.com/settings/tokens/new)
- Select: `public_repo` scope
- Add in app or as `GITHUB_AUTH_TOKEN` in `.env`

## 🏗️ Tech Stack

- Next.js 16 + TypeScript
- OpenRouter (Gemini Flash Lite, Gemini Flash 8B, Claude Haiku)
- Tailwind CSS v4
- Framer Motion

## 📄 License

MIT
