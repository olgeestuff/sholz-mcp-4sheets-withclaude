# Sheets MCP Server

Lets an AI assistant (Claude, ChatGPT, etc.) read and search a Google Sheet
through 3 tools: `list_tabs`, `read_range`, `search_rows`.

## 1. Deploy to Render

1. Create a free account at render.com if you don't have one.
2. Push this folder to a GitHub repo (Render deploys from GitHub).
   - If you don't use GitHub yet: create a new repo on github.com, then in
     this folder run:
     ```
     git init
     git add .
     git commit -m "Sheets MCP server"
     git branch -M main
     git remote add origin <your-repo-url>
     git push -u origin main
     ```
3. In Render: New > Web Service > connect your GitHub repo.
4. Settings:
   - **Environment**: Node
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Instance Type**: Free (fine for testing)
5. Under **Environment Variables**, add the 4 variables from `.env.example`:
   - `SPREADSHEET_ID`
   - `GOOGLE_SERVICE_ACCOUNT_KEY` (paste the whole JSON key on one line)
   - `MCP_ACCESS_TOKEN` (make up any password string)
   - `PORT` is set automatically by Render, you can skip it.
6. Click **Deploy**. Wait for the build to finish and note your URL, e.g.
   `https://your-service.onrender.com`.

Note: Render's free tier sleeps after inactivity and takes ~30-60 seconds
to wake up on the next request. Fine for testing/demos; upgrade to a paid
instance ($7/mo) before putting this in front of paying clients.

## 2. Test it's alive

```
curl https://your-service.onrender.com/health
```
Should return `{"status":"ok"}`.

## 3. Connect it to an AI assistant

The server exposes one endpoint: `POST /mcp` at
`https://your-service.onrender.com/mcp`, and requires the header
`Authorization: Bearer <your MCP_ACCESS_TOKEN>`.

Where you paste that URL depends on the client (e.g. Claude.ai's custom
connector settings, or an MCP-compatible client's config). We'll cover the
exact steps for whichever client your clients will use once the server is
live — ping me at that point.

## 4. Local testing (optional, needs Node.js installed on your machine)

```
npm install
cp .env.example .env   # then fill in your real values
npm start
```

## Files

- `server.js` — the actual MCP server and its 3 tools
- `package.json` — dependencies
- `.env.example` — which environment variables to set (copy the names into Render)
