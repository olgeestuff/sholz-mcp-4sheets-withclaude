import express from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { google } from 'googleapis';
import dotenv from 'dotenv';

dotenv.config();

const PORT = process.env.PORT || 3000;
const DEFAULT_SPREADSHEET_ID = process.env.SPREADSHEET_ID || '';

// A shared secret the caller must send so random people on the internet
// can't hit your sheet. Set this in Render's environment variables.
const ACCESS_TOKEN = process.env.MCP_ACCESS_TOKEN || '';

// ---------- Google Sheets auth ----------
// Two ways to supply credentials — use whichever is easier on your host:
//   1. GOOGLE_APPLICATION_CREDENTIALS = path to a mounted key file
//      (this is what Render's "Secret Files" feature gives you — no
//      editing or minifying the JSON needed, just paste the file as-is).
//   2. GOOGLE_SERVICE_ACCOUNT_KEY = the JSON key as a single-line string
//      (fallback, e.g. for hosts without a secret-file feature).
function getSheetsClient() {
  const scopes = ['https://www.googleapis.com/auth/spreadsheets.readonly'];
  let auth;

  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    auth = new google.auth.GoogleAuth({
      keyFile: process.env.GOOGLE_APPLICATION_CREDENTIALS,
      scopes,
    });
  } else if (process.env.GOOGLE_SERVICE_ACCOUNT_KEY) {
    const credentials = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_KEY);
    auth = new google.auth.GoogleAuth({ credentials, scopes });
  } else {
    throw new Error(
      'No credentials found. Set either GOOGLE_APPLICATION_CREDENTIALS (path to a key file) or GOOGLE_SERVICE_ACCOUNT_KEY (the JSON as a string).'
    );
  }

  return google.sheets({ version: 'v4', auth });
}

function resolveSpreadsheetId(spreadsheetId) {
  const id = spreadsheetId || DEFAULT_SPREADSHEET_ID;
  if (!id) {
    throw new Error(
      'No spreadsheetId was given and SPREADSHEET_ID is not set as a default. Provide one or the other.'
    );
  }
  return id;
}

// ---------- MCP server with 3 tools ----------
function createServer() {
  const server = new McpServer({ name: 'sheets-mcp-server', version: '1.0.0' });

  server.registerTool(
    'list_tabs',
    {
      title: 'List sheet tabs',
      description: 'List every tab in the spreadsheet, with its row/column counts.',
      inputSchema: {
        spreadsheetId: z
          .string()
          .optional()
          .describe('Google Sheet ID. Omit to use the server default.'),
      },
    },
    async ({ spreadsheetId }) => {
      const sheets = getSheetsClient();
      const id = resolveSpreadsheetId(spreadsheetId);
      const res = await sheets.spreadsheets.get({ spreadsheetId: id });
      const tabs = res.data.sheets.map((s) => ({
        title: s.properties.title,
        rows: s.properties.gridProperties?.rowCount,
        cols: s.properties.gridProperties?.columnCount,
      }));
      return { content: [{ type: 'text', text: JSON.stringify(tabs, null, 2) }] };
    }
  );

  server.registerTool(
    'read_range',
    {
      title: 'Read a range of cells',
      description: 'Read the values from a tab and cell range, e.g. tab "Sales", range "A1:F50".',
      inputSchema: {
        spreadsheetId: z.string().optional().describe('Google Sheet ID. Omit to use the server default.'),
        tab: z.string().describe('Tab name, e.g. "Sales"'),
        range: z.string().default('A1:Z200').describe('A1 notation range, e.g. "A1:F50"'),
      },
    },
    async ({ spreadsheetId, tab, range }) => {
      const sheets = getSheetsClient();
      const id = resolveSpreadsheetId(spreadsheetId);
      const res = await sheets.spreadsheets.values.get({
        spreadsheetId: id,
        range: `${tab}!${range}`,
      });
      return { content: [{ type: 'text', text: JSON.stringify(res.data.values || [], null, 2) }] };
    }
  );

  server.registerTool(
    'search_rows',
    {
      title: 'Search rows for a keyword',
      description:
        'Search every cell in a tab for a keyword (case-insensitive) and return the matching rows, with the header row for context.',
      inputSchema: {
        spreadsheetId: z.string().optional(),
        tab: z.string().describe('Tab name'),
        keyword: z.string().describe('Text to search for'),
        range: z.string().default('A1:Z1000'),
      },
    },
    async ({ spreadsheetId, tab, keyword, range }) => {
      const sheets = getSheetsClient();
      const id = resolveSpreadsheetId(spreadsheetId);
      const res = await sheets.spreadsheets.values.get({
        spreadsheetId: id,
        range: `${tab}!${range}`,
      });
      const rows = res.data.values || [];
      const header = rows[0] || [];
      const needle = keyword.toLowerCase();
      const matches = rows
        .map((row, i) => ({ row, rowNumber: i + 1 }))
        .filter(({ row }) => row.some((cell) => String(cell).toLowerCase().includes(needle)));
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ header, matches }, null, 2),
          },
        ],
      };
    }
  );

  return server;
}

// ---------- HTTP wiring (stateless — one transport per request) ----------
const app = express();
app.use(express.json());

app.post('/mcp', async (req, res) => {
  // Simple shared-secret check so this isn't wide open on the internet.
  if (ACCESS_TOKEN) {
    const provided = req.headers['authorization']?.replace('Bearer ', '');
    if (provided !== ACCESS_TOKEN) {
      return res.status(401).json({ error: 'unauthorized' });
    }
  }
  try {
    const server = createServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
      transport.close();
      server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'internal_error', message: err.message });
    }
  }
});

app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.listen(PORT, () => {
  console.log(`Sheets MCP server listening on port ${PORT}`);
});
