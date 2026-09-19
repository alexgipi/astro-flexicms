import pg from 'pg';
import crypto from 'node:crypto';
const pool = new pg.Pool({ connectionString: 'postgres://postgres:Play69!!@127.0.0.1:5432/flexicms' });

const cols = await pool.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'posts' ORDER BY ordinal_position`);
console.log('POSTS columns:', cols.rows.map((r) => r.column_name).join(', '));

const users = await pool.query(`SELECT id FROM users LIMIT 1`);
const authorId = users.rows[0]?.id ?? null;
console.log('Author ID:', authorId);

const existing = await pool.query(`SELECT COUNT(*) AS count FROM posts`);
console.log('Existing posts:', existing.rows[0].count);

const posts = [];
for (let i = 1; i <= 15; i++) {
  posts.push({
    title: `Post de prueba #${i}`,
    slug: `post-de-prueba-${i}`,
    body: `Contenido del post de prueba número ${i}. Este post se creó para verificar la paginación.`,
    published: i % 3 !== 0,
    rating: (i % 5) + 1,
    author: authorId,
  });
}

let created = 0;
for (const post of posts) {
  try {
    const id = crypto.randomUUID();
    await pool.query(
      `INSERT INTO "posts" ("id","title","slug","body","published","rating","author") VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [id, post.title, post.slug, post.body, post.published, post.rating, post.author],
    );
    created++;
  } catch (e) {
    console.error(`Error creando "${post.title}":`, e.message);
  }
}

const total = await pool.query(`SELECT COUNT(*) AS count FROM posts`);
console.log(`Creados: ${created} posts. Total en DB: ${total.rows[0].count}`);
await pool.end();
