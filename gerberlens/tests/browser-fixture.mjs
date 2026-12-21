import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { basename, extname, resolve } from 'node:path';
import { panel, api, issue, files, ctx, seedLibrary, tasks, seedLinkedIssue } from './forge-fixture.mjs';

// Only the browser test imports this host. It serves the built assets and calls the
// real resolvers with the same local Jira/KVS doubles as the Node workflow tests.
await seedLibrary();
seedLinkedIssue();
let native;
if (process.argv[2]) {
  const bytes = await readFile(process.argv[2]);
  native = { id: '42', filename: basename(process.argv[2]), size: bytes.length };
  files.set(native.id, bytes);
  issue.fields.attachment.push(native);
}
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (path === '/invoke') {
      let body = '';
      for await (const chunk of req) body += chunk;
      if (Buffer.byteLength(body) > 500000) throw Error('Forge request payload exceeded');
      const { functionKey, payload, hub, issueContext, modalBoardKey } = JSON.parse(body);
      if(functionKey==='test-external-status') {
        const task=tasks.find(item=>item.key===payload.issueKey);
        if(!task)throw Error('Fixture task is missing');
        task.fields.status={name:'In Progress',statusCategory:{key:'indeterminate'}};
        res.setHeader('Content-Type','application/json');
        res.end(JSON.stringify({data:true}));
        return;
      }
      const result =
        functionKey === 'test-agent-pin'
          ? await api.pin(payload, ctx)
          : await panel(functionKey, payload, hub, issueContext, modalBoardKey);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(result));
      return;
    }
    const file = path === '/' ? 'index.html' : path.slice(1);
    if (!/^[\w./-]+$/.test(file) || file.includes('..')) throw Error('Invalid asset path');
    const bytes = await readFile(resolve('static/frontend/dist', file));
    res.setHeader('Content-Type', mime[extname(file)] || 'application/octet-stream');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'",
    );
    res.end(bytes);
  } catch (error) {
    res.statusCode = 400;
    res.end(error.message);
  }
}).listen(0, '127.0.0.1', function () {
  console.log(this.address().port);
});
