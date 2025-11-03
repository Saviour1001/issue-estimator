# Issue Estimator

AI-powered GitHub issue analysis tool that estimates complexity, cost, and provides technical insights.

## Quick Start

```bash
npm install
npm run dev
```

Set `OPENROUTER_API_KEY` in `.env.local` and open [http://localhost:3000](http://localhost:3000).

## Features

- AI-powered issue complexity estimation
- Cost analysis and CSV export
- Repository structure visualization
- Issue-to-file mapping
- Local caching for faster re-analysis

## Environment Variables

- `OPENROUTER_API_KEY` (required) - Get from [openrouter.ai](https://openrouter.ai/)
- `GITHUB_AUTH_TOKEN` (optional) - For private repos and higher rate limits

## Build

```bash
npm run build
npm start
```

## License

MIT
