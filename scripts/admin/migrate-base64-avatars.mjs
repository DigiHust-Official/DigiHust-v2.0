// PERF-001: One-off admin script to migrate legacy data:image/* avatars in public.users
// into the Supabase Storage `avatars` bucket (moved out of runtime AppContext sync).
//
// Default mode is --dry-run (reads only). Pass --apply to upload and update rows.
// Never prints secrets, keys, URLs, or personal data.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const PROD_REF = 'ptvchzbzokyumeizsuge';
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
    if (process.env[k] === undefined) process.env[k] = v;
  }
}

const MIME_EXT = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

async function main() {
  const args = new Set(process.argv.slice(2));
  const apply = args.has('--apply');
  const allowProd = args.has('--production');

  loadEnvFile(path.join(REPO_ROOT, '.env'));

  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    console.error('Missing Supabase URL or service role key in environment.');
    process.exit(1);
  }
  if (url.includes(PROD_REF) && !allowProd) {
    console.error('Refusing to run against production without explicit --production flag.');
    process.exit(1);
  }

  const adminClient = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const legacyRows = [];
  const pageSize = 200;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await adminClient
      .from('users')
      .select('id, auth_user_id, avatar_url')
      .like('avatar_url', 'data:image/%')
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    const batch = data || [];
    legacyRows.push(...batch);
    if (batch.length < pageSize) break;
  }

  console.log(`Found ${legacyRows.length} user(s) with base64 data:image/ avatar URLs (mode=${apply ? 'apply' : 'dry-run'}).`);
  if (!apply || legacyRows.length === 0) return;

  let migrated = 0;
  let skipped = 0;

  for (const row of legacyRows) {
    const match = String(row.avatar_url || '').match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (!match) {
      skipped++;
      continue;
    }
    const mime = match[1].toLowerCase();
    const ext = MIME_EXT[mime];
    if (!ext) {
      console.warn(`Skipping ${row.id}: unsupported image mime ${mime}`);
      skipped++;
      continue;
    }
    const bytes = Buffer.from(match[2], 'base64');
    if (bytes.length > 5 * 1024 * 1024) {
      console.warn(`Skipping ${row.id}: exceeds 5 MB avatar limit`);
      skipped++;
      continue;
    }

    const folder = row.auth_user_id || 'legacy';
    const safeId = String(row.id).replace(/[^a-zA-Z0-9_-]/g, '_');
    const storagePath = `${folder}/${safeId}.${ext}`;

    const { error: upErr } = await adminClient.storage
      .from('avatars')
      .upload(storagePath, bytes, { upsert: true, contentType: mime });
    if (upErr) {
      console.warn(`Upload failed for ${row.id}: ${upErr.message}`);
      skipped++;
      continue;
    }

    const { data: pub } = adminClient.storage.from('avatars').getPublicUrl(storagePath);
    const { error: updErr } = await adminClient
      .from('users')
      .update({ avatar_url: `${pub.publicUrl}?t=${Date.now()}`, updated_at: new Date().toISOString() })
      .eq('id', row.id);
    if (updErr) {
      console.warn(`DB update failed for ${row.id}: ${updErr.message}`);
      skipped++;
      continue;
    }
    migrated++;
  }

  console.log(`Done: migrated=${migrated}, skipped=${skipped}`);
}

main().catch((err) => {
  console.error('Migration failed:', err?.message || err);
  process.exit(1);
});
