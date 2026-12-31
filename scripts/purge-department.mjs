// Run with node --env-file=.env scripts/purge-department.mjs --target=local --code=CSE
// Add --execute to back up and permanently delete. --rollback-test only exercises
// the transaction against TEST_DATABASE_URL and always rolls it back.
import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { departmentPurgePreview, purgeDepartment } from '../backend/src/services/departmentPurgeService.js';

const arg=name=>process.argv.find(x=>x.startsWith('--'+name+'='))?.split('=').slice(1).join('=');
const target=arg('target'), code=arg('code'), execute=process.argv.includes('--execute');
const rollback=process.argv.includes('--rollback-test');
if (!['local','render','test'].includes(target) || !code || (rollback && target!=='test'))
  throw Error('Specify --target=local|render|test and --code=DEPT. Rollback tests require target=test.');
const url=process.env[{local:'DATABASE_URL',render:'RENDER_DATABASE_URL',test:'TEST_DATABASE_URL'}[target]];
if (!url) throw Error('Database URL is missing.');
const parsed=new URL(url);
if (target!=='render' && !['localhost','127.0.0.1','::1'].includes(parsed.hostname)) throw Error('Expected a local database.');
const client=new pg.Client({connectionString:url,...(target==='render' ? {ssl:{rejectUnauthorized:false}} : {})});
await client.connect();
try {
  const row=(await client.query('SELECT id FROM departments WHERE code=$1',[code])).rows[0];
  if (!row) { console.log('Department does not exist.'); }
  else {
    console.log(JSON.stringify(await departmentPurgePreview(client,row.id)));
    if (execute) {
      const dir=path.resolve('tmp','department-backups');fs.mkdirSync(dir,{recursive:true});
      const file=path.join(dir,`${target}-${code}-${Date.now()}.dump`);
      const env={...process.env,PGHOST:parsed.hostname,PGPORT:parsed.port||'5432',
        PGUSER:decodeURIComponent(parsed.username),PGPASSWORD:decodeURIComponent(parsed.password),
        PGDATABASE:decodeURIComponent(parsed.pathname.slice(1)),PGCONNECT_TIMEOUT:'15',
        ...(target==='render'?{PGSSLMODE:'require'}:{})};
      const dump=spawnSync('pg_dump',['--no-password','--format=custom','--no-owner','--no-acl','--file',file],{env,encoding:'utf8',timeout:180000});
      if (dump.status!==0) throw Error('Backup failed. No deletion performed. '+(dump.error?.message || dump.stderr));
      const check=spawnSync('pg_restore',['--list',file],{encoding:'utf8'});
      if (check.status!==0 || !fs.statSync(file).size) throw Error('Backup verification failed. No deletion performed.');
      console.log('Verified backup:',file);
    }
    if (execute || rollback) {
      await client.query('BEGIN');
      try {
        await purgeDepartment(client,row.id,code);
        await client.query(rollback?'ROLLBACK':'COMMIT');
        console.log(rollback?'Rollback test passed.':'Department deleted.');
      } catch(e) {await client.query('ROLLBACK');throw e;}
    }
  }
} finally {await client.end();}
