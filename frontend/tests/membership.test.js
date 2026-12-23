import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

test.each([false, true])('username signup and RLS (upgrade: %s)', async upgrade => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role authenticated;
      create role anon;
      create schema auth;
      grant usage on schema auth to authenticated;
      create table auth.users(id uuid primary key default gen_random_uuid(),
        email text, raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql as
        $$select current_setting('test.uid')::uuid$$;
    `);
    const migrate = name => db.exec(readFileSync('../supabase/migrations/' + name, 'utf8'));
    if (upgrade) {
      await migrate('202612220001_membership.sql');
      await db.exec(`
        insert into invites(email) values ('old@example.org');
        insert into auth.users(email,raw_user_meta_data)
        select email,jsonb_build_object('invite_code',code) from invites;
      `);
    }
    await migrate('202612220002_usernames.sql');
    if (upgrade) {
      expect((await db.query('select username from profiles')).rows[0].username).toMatch(/^user_/);
    }
    const signup = (email, username) => db.query(
      'insert into auth.users(email,raw_user_meta_data) values ($1,$2) returning id',
      [email, JSON.stringify({ username })]);
    const id = (await signup('user@example.org', 'Listener')).rows[0].id;
    for (const name of [undefined, 'x', 'two words', 'listener']) {
      await expect(signup('invalid@example.org', name)).rejects.toThrow();
    }
    const other = (await signup('other@example.org', 'other')).rows[0].id;
    await migrate('202612220003_library.sql');
    await migrate('202612220003_library.sql');
    await migrate('202612220004_recommendations.sql');
    await migrate('202612220005_queue_position.sql');
    await migrate('202612220005_queue_position.sql');
    expect((await db.query('select * from auth.users')).rows).toHaveLength(upgrade ? 3 : 2);
    await db.query("select set_config('test.uid',$1,false)", [id]);
    await db.exec('set role anon');
    await expect(db.query('select * from profiles')).rejects.toThrow();
    await db.exec('set role authenticated');
    await expect(db.query('update profiles set id = gen_random_uuid()')).rejects.toThrow();
    await expect(db.query('delete from profiles')).rejects.toThrow();
    await expect(db.query('insert into profiles default values')).rejects.toThrow();
    expect((await db.query('select id, username from profiles')).rows).toEqual([{ id, username: 'Listener' }]);
    expect((await db.query("update profiles set username='Name' returning id")).rows)
      .toEqual([{ id }]);
    const tables = ['favorites', 'playlists', 'listens', 'playback_queue', 'track_notes'];
    await db.exec(`
      update profiles set interests = array['rock'], avatar='G';
      insert into playlists(name) values ('Mix');
      update playlists set name='Songs', tracks=array['abcdefghijk','12345678901'];
      insert into playback_queue(tracks,current_id) select tracks,tracks[2] from playlists;
      insert into favorites(video_id) values ('abcdefghijk');
      insert into listens(video_id) values ('abcdefghijk');
      insert into track_notes(video_id, artist) values ('abcdefghijk','Artist');
    `);
    await expect(db.exec("insert into favorites(video_id) values ('abcdefghijk')")).rejects.toThrow();
    await expect(db.exec("update playlists set tracks=array['abcdefghijk','abcdefghijk']")).rejects.toThrow();
    const signals = async () => (await db.query('select gasa_signals() as data')).rows[0].data;
    expect(await signals()).toMatchObject({ likes: ['abcdefghijk'], interests: ['rock'] });
    await db.query("select set_config('test.uid',$1,false)", [other]);
    expect(await signals()).toMatchObject({ likes: [], saved: [], notes: [], history: [] });
    for (const table of tables) {
      expect((await db.query('select * from ' + table)).rows).toHaveLength(0);
      expect((await db.query('delete from ' + table + ' returning *')).rows).toHaveLength(0);
    }
    await expect(db.query("insert into playlists(user_id,name) values ($1,'Other')",[id])).rejects.toThrow();
    await db.query("select set_config('test.uid',$1,false)", [id]);
    expect((await db.query('select tracks,current_id from playback_queue')).rows[0])
      .toEqual({ tracks: ['abcdefghijk','12345678901'], current_id: '12345678901' });
    await db.exec("update playback_queue set tracks=array_append(tracks,current_id), current_position=2");
    await expect(db.exec('update playback_queue set current_position=0')).rejects.toThrow();
    await expect(db.exec("update playback_queue set tracks=array_append(tracks,'bad')")).rejects.toThrow();
    expect((await db.query('select current_position from playback_queue')).rows[0].current_position).toBe(2);
    for (const table of tables) {
      expect((await db.query('delete from ' + table + ' returning *')).rows).toHaveLength(1);
    }
  } finally {
    await db.close();
  }
}, 30000);
