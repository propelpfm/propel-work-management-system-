import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

type Json = Record<string, unknown>;

// ---------- minimal ZIP writer (STORE method, no compression) ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(d: Date): [number, number] {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = (((d.getFullYear() - 1980) & 0x7f) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return [time, date];
}

interface ZipEntry { name: string; crc: number; size: number; offset: number; dosT: number; dosD: number; }

class ZipStream {
  entries: ZipEntry[] = [];
  offset = 0;
  private enc = new TextEncoder();
  constructor(private push: (chunk: Uint8Array) => void) {}

  private emit(u8: Uint8Array) { this.push(u8); this.offset += u8.length; }

  addFile(name: string, data: Uint8Array) {
    const nameBytes = this.enc.encode(name);
    const crc = crc32(data);
    const [dosT, dosD] = dosDateTime(new Date());
    const entry: ZipEntry = { name, crc, size: data.length, offset: this.offset, dosT, dosD };
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0, true);
    h.setUint16(8, 0, true); h.setUint16(10, dosT, true); h.setUint16(12, dosD, true);
    h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
    h.setUint16(26, nameBytes.length, true); h.setUint16(28, 0, true);
    this.emit(new Uint8Array(h.buffer));
    this.emit(nameBytes);
    this.emit(data);
    this.entries.push(entry);
  }

  finish() {
    const cdOffset = this.offset;
    for (const e of this.entries) {
      const nameBytes = this.enc.encode(e.name);
      const h = new DataView(new ArrayBuffer(46));
      h.setUint32(0, 0x02014b50, true); h.setUint16(4, 20, true); h.setUint16(6, 20, true);
      h.setUint16(8, 0, true); h.setUint16(10, 0, true); h.setUint16(12, e.dosT, true); h.setUint16(14, e.dosD, true);
      h.setUint32(16, e.crc, true); h.setUint32(20, e.size, true); h.setUint32(24, e.size, true);
      h.setUint16(28, nameBytes.length, true); h.setUint32(42, e.offset, true);
      this.emit(new Uint8Array(h.buffer));
      this.emit(nameBytes);
    }
    const cdSize = this.offset - cdOffset;
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true);
    e.setUint16(8, this.entries.length, true); e.setUint16(10, this.entries.length, true);
    e.setUint32(12, cdSize, true); e.setUint32(16, cdOffset, true);
    this.emit(new Uint8Array(e.buffer));
  }
}

// ---------- CSV ----------
function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function toCsv(rows: Json[]): string {
  if (!rows.length) return '';
  const cols = [...new Set(rows.flatMap(r => Object.keys(r)))];
  const lines = [cols.join(',')];
  for (const r of rows) lines.push(cols.map(c => csvCell(r[c])).join(','));
  return lines.join('\r\n') + '\r\n';
}

// ---------- helpers ----------
async function allRows(admin: ReturnType<typeof createClient>, table: string): Promise<Json[]> {
  const out: Json[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.from(table).select('*').range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...(data as Json[] ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function listFiles(admin: ReturnType<typeof createClient>, bucket: string, prefix = ''): Promise<{ name: string; path: string; size: number; updated_at: string }[]> {
  const out: { name: string; path: string; size: number; updated_at: string }[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await admin.storage.from(bucket).list(prefix || undefined, {
      limit: 1000, offset, sortBy: { column: 'name', order: 'asc' },
    });
    if (error) throw new Error(`${bucket}: ${error.message}`);
    if (!data || !data.length) break;
    for (const o of data) {
      if (!o.id) out.push(...await listFiles(admin, bucket, prefix ? `${prefix}/${o.name}` : o.name));
      else out.push({ name: o.name, path: prefix ? `${prefix}/${o.name}` : o.name, size: o.metadata?.size ?? 0, updated_at: o.updated_at ?? '' });
    }
    if (data.length < 1000) break;
  }
  return out;
}

// Map a storage path to the record it belongs to, where the app records it in a table.
async function buildRecordMap(admin: ReturnType<typeof createClient>): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const add = (path: unknown, hint: string) => { if (typeof path === 'string' && path) map.set(path, hint); };

  for (const r of await allRows(admin, 'asset_documents').catch(() => [] as Json[])) {
    add(r.storage_path, `asset_documents → asset ${r.asset_id} · "${r.name}"`);
  }
  for (const r of await allRows(admin, 'tenant_documents').catch(() => [] as Json[])) {
    add(r.storage_path, `tenant_documents → tenant ${r.tenant_id}, site ${r.site_id} · "${r.name}"`);
  }
  for (const r of await allRows(admin, 'finance_admin_requests').catch(() => [] as Json[])) {
    add(r.attachment_path, `finance_admin_requests → ${r.id} · ${r.subject ?? ''}`);
  }
  for (const r of await allRows(admin, 'fin_journal_entries').catch(() => [] as Json[])) {
    for (const a of (Array.isArray(r.attachments) ? r.attachments : []) as { path?: string }[]) {
      add(a?.path, `fin_journal_entries → ${r.no ?? r.id}`);
    }
  }
  // Request-side uploads are stored as signed URLs inside request columns — extract the object path.
  for (const r of await allRows(admin, 'maintenance_requests').catch(() => [] as Json[])) {
    const urls: string[] = [];
    if (typeof r.fault_photo_url === 'string') urls.push(r.fault_photo_url);
    if (typeof r.invoice_url === 'string') urls.push(r.invoice_url);
    if (typeof r.job_completion_url === 'string') urls.push(r.job_completion_url);
    for (const a of (Array.isArray(r.attachments) ? r.attachments : []) as { url?: string }[]) {
      if (a?.url) urls.push(a.url);
    }
    for (const u of urls) {
      const m = u.match(/request-files\/([^?#]+)/);
      if (m) add(m[1], `maintenance_requests → ${r.request_number ?? r.id}`);
    }
  }
  return map;
}

function guessHint(bucket: string, path: string): string {
  const seg = path.split('/');
  if (bucket === 'request-files') {
    const category = seg[0];
    if (category === 'vendor-docs') return `vendor ${seg[1] ?? '?'}`;
    if (category === 'ppm') return `ppm schedule ${seg[1] ?? '?'}`;
    if (category === 'incidents') return `incident photo · uploaded by user ${seg[1] ?? '?'}`;
    if (category === 'support') return `support ticket · uploaded by user ${seg[1] ?? '?'}`;
    if (['invoices', 'attachments', 'job-completions', 'receipts'].includes(category)) return `maintenance request ${seg[1] ?? '?'}`;
    return `category ${category}`;
  }
  if (bucket === 'asset-documents') return `asset ${seg[0] ?? '?'}`;
  if (bucket === 'tenant-documents') return `site ${seg[0] ?? '?'} · tenant ${seg[1] ?? '?'}`;
  if (bucket === 'journal-evidence') return `uploaded by user ${seg[0] ?? '?'}`;
  if (bucket === 'finance-admin-invoices') return `submitted by user ${seg[0] ?? '?'}`;
  return '';
}

const enc = new TextEncoder();
const txt = (s: string) => enc.encode(s);

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST' && request.method !== 'GET') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }

  const authorization = request.headers.get('Authorization');
  if (!authorization) return new Response(JSON.stringify({ error: 'Authentication required' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anonKey || !serviceKey) return new Response(JSON.stringify({ error: 'Server configuration is incomplete' }), { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

  const callerClient = createClient(url, anonKey, { global: { headers: { Authorization: authorization } } });
  const { data: { user }, error: authError } = await callerClient.auth.getUser();
  if (authError || !user) return new Response(JSON.stringify({ error: 'Invalid session' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

  const admin = createClient(url, serviceKey);
  const { data: actor } = await admin.from('profiles').select('id, role, active').eq('auth_user_id', user.id).maybeSingle();
  if (!actor?.active || (actor.role !== 'admin' && actor.role !== 'ict_admin')) {
    return new Response(JSON.stringify({ error: 'Administrator or ICT administrator access required' }), { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }

  const reqUrl = new URL(request.url);
  let body: Json = {};
  if (request.method === 'POST') { try { body = await request.json() as Json; } catch { /* empty body */ } }
  const mode = String(reqUrl.searchParams.get('mode') ?? body.mode ?? 'manifest');
  const bucketFilter = String(reqUrl.searchParams.get('bucket') ?? body.bucket ?? '');
  const stamp = new Date().toISOString().slice(0, 10);

  // ---- manifest: what the export will contain ----
  if (mode === 'manifest') {
    const { data: tables } = await admin.rpc('export_table_names');
    const tableStats: { name: string; rows: number }[] = [];
    for (const t of (tables ?? []) as string[]) {
      const { count } = await admin.from(t).select('*', { count: 'exact', head: true });
      tableStats.push({ name: t, rows: count ?? 0 });
    }
    const { data: buckets } = await admin.storage.listBuckets();
    const bucketStats: { name: string; objects: number; bytes: number }[] = [];
    for (const b of buckets ?? []) {
      const files = await listFiles(admin, b.name).catch(() => []);
      bucketStats.push({ name: b.name, objects: files.length, bytes: files.reduce((s, f) => s + f.size, 0) });
    }
    return new Response(JSON.stringify({ generated_at: new Date().toISOString(), tables: tableStats, buckets: bucketStats }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  // ---- database export: one CSV per table inside a ZIP ----
  if (mode === 'database') {
    const { data: tables } = await admin.rpc('export_table_names');
    const tableNames = (tables ?? []) as string[];
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          const zip = new ZipStream(c => controller.enqueue(c));
          zip.addFile('README.txt', txt(
            `Propel Works Management System — database export\nGenerated: ${new Date().toISOString()}\nRequested by: ${actor.id} (${actor.role})\n\n` +
            `One CSV file per database table under database/. Each CSV opens directly in Excel.\n` +
            `Empty tables appear as empty files. JSON columns are embedded as JSON text.\n` +
            `This export contains all Client Data rows in every public table.\n`));
          const manifest: string[] = ['table,rows_exported'];
          for (const t of tableNames) {
            const rows = await allRows(admin, t);
            zip.addFile(`database/${t}.csv`, txt(toCsv(rows)));
            manifest.push(`${t},${rows.length}`);
          }
          zip.addFile('export-manifest.csv', txt(manifest.join('\r\n') + '\r\n'));
          zip.finish();
          controller.close();
        } catch (e) { controller.error(e); }
      },
    });
    return new Response(stream, {
      headers: { ...corsHeaders, 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="propel-database-export-${stamp}.zip"` },
    });
  }

  // ---- files export: every storage object, folders preserved, plus record manifest ----
  if (mode === 'files') {
    const { data: buckets } = await admin.storage.listBuckets();
    const bucketNames = bucketFilter ? [bucketFilter] : (buckets ?? []).map(b => b.name);
    const recordMap = await buildRecordMap(admin);
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          const zip = new ZipStream(c => controller.enqueue(c));
          zip.addFile('README.txt', txt(
            `Propel Works Management System — stored files export\nGenerated: ${new Date().toISOString()}\nRequested by: ${actor.id} (${actor.role})\n\n` +
            `Every file in file storage is included under files/<bucket>/<path>, keeping the same folder\n` +
            `structure the platform uses internally. files-manifest.csv maps each file to the record it\n` +
            `belongs to (request, vendor, asset, tenant, journal or user upload).\n`));
          const manifest: string[] = ['bucket,path,file_name,bytes,last_modified,belongs_to'];
          for (const b of bucketNames) {
            const files = await listFiles(admin, b);
            for (const f of files) {
              const { data, error } = await admin.storage.from(b).download(f.path);
              if (error || !data) { manifest.push(`${csvCell(b)},${csvCell(f.path)},${csvCell(f.name)},${f.size},${csvCell(f.updated_at)},DOWNLOAD FAILED`); continue; }
              const bytes = new Uint8Array(await data.arrayBuffer());
              zip.addFile(`files/${b}/${f.path}`, bytes);
              const hint = recordMap.get(f.path) ?? guessHint(b, f.path);
              manifest.push(`${csvCell(b)},${csvCell(f.path)},${csvCell(f.name)},${f.size},${csvCell(f.updated_at)},${csvCell(hint)}`);
            }
          }
          zip.addFile('files-manifest.csv', txt(manifest.join('\r\n') + '\r\n'));
          zip.finish();
          controller.close();
        } catch (e) { controller.error(e); }
      },
    });
    return new Response(stream, {
      headers: { ...corsHeaders, 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="propel-files-export-${stamp}.zip"` },
    });
  }

  return new Response(JSON.stringify({ error: 'Unknown mode — use manifest, database or files' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
});
