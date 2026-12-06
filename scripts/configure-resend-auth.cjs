const { spawnSync } = require('node:child_process');

const allowedPaths = new Set([
  'auth.site_url', 'auth.additional_redirect_urls',
  ...['enabled', 'host', 'port', 'user', 'pass', 'admin_email', 'sender_name'].map(name => `auth.email.smtp.${name}`),
]);
const args = ['--remote=zibibvbhzzkfqrzzhhgt', '--workdir', '.devin/deploy/resend-auth', '--output-format', 'json'];

function run(operation, extra = []) {
  const result = spawnSync('npx', ['supabase', 'config', operation, ...args, ...extra], {
    encoding: 'utf8', maxBuffer: 1024 * 1024,
  });
  if (result.status !== 0) {
    let code = 'unknown';
    try { code = JSON.parse(result.stdout).error?.code ?? code; } catch {}
    throw new Error(`Supabase configuration ${operation} failed (${code}); raw output withheld to protect credentials.`);
  }
  return result.stdout;
}

try {
  if (!process.env.RESEND_API_KEY) throw new Error('RESEND_API_KEY must be loaded securely into the environment.');
  const diff = JSON.parse(run('diff'));
  const changes = (diff.changes ?? []).filter(change => change.declared);
  const unexpected = changes.filter(change => !allowedPaths.has(change.path.join('.')));
  if (unexpected.length) throw new Error('Unexpected configuration changes; refusing to apply.');
  console.log(JSON.stringify({ declaredChanges: changes.map(change => change.path.join('.')), credentialValues: 'withheld' }));
  if (process.argv.includes('--apply')) {
    run('push', ['--yes']);
    const after = JSON.parse(run('diff'));
    const remaining = (after.changes ?? []).filter(change => change.declared);
    if (remaining.length) throw new Error('Configuration still differs after applying; review required.');
    console.log('Verified SMTP sender and production redirects match the intended configuration. Password values remain masked by Supabase.');
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
