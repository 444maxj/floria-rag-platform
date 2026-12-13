import json, os, sqlite3, time, uuid
from contextlib import contextmanager
from pathlib import Path

DB = os.getenv("RAG_DB_PATH", "data/app.db")

SCHEMA = """
CREATE TABLE IF NOT EXISTS chats(
  id TEXT PRIMARY KEY, title TEXT, created_at REAL, updated_at REAL);
CREATE TABLE IF NOT EXISTS documents(
  id TEXT PRIMARY KEY, chat_id TEXT REFERENCES chats(id) ON DELETE CASCADE,
  name TEXT, pages INTEGER, created_at REAL);
CREATE TABLE IF NOT EXISTS messages(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id TEXT REFERENCES chats(id) ON DELETE CASCADE,
  role TEXT, content TEXT, sources TEXT, created_at REAL);
"""

@contextmanager
def conn():
    c = sqlite3.connect(DB)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA foreign_keys=ON")
    try:
        yield c
        c.commit()
    finally:
        c.close()

def init():
    Path(DB).parent.mkdir(parents=True, exist_ok=True)
    with conn() as c:
        c.executescript(SCHEMA)

def _rows(sql, args=()):
    with conn() as c:
        return [dict(r) for r in c.execute(sql, args).fetchall()]

def _exec(sql, args=()):
    with conn() as c:
        c.execute(sql, args)

def create_chat(title="Nouvelle conversation"):
    cid, now = uuid.uuid4().hex, time.time()
    _exec("INSERT INTO chats VALUES(?,?,?,?)", (cid, title, now, now))
    return {"id": cid, "title": title, "updated_at": now, "doc_count": 0}

def list_chats():
    return _rows("""SELECT c.id, c.title, c.updated_at,
        (SELECT COUNT(*) FROM documents d WHERE d.chat_id = c.id) AS doc_count
        FROM chats c ORDER BY c.updated_at DESC""")

def list_docs(cid):
    return _rows(
        "SELECT id, name, pages FROM documents WHERE chat_id=? ORDER BY created_at, rowid",
        (cid,)
    )

def get_chat(cid):
    rows = _rows("SELECT id, title, updated_at FROM chats WHERE id=?", (cid,))
    if not rows:
        return None
    msgs = _rows(
        "SELECT role, content, sources FROM messages WHERE chat_id=? ORDER BY id",
        (cid,)
    )
    for m in msgs:
        m["sources"] = json.loads(m["sources"]) if m["sources"] else None
    return {**rows[0], "documents": list_docs(cid), "messages": msgs}

def rename_chat(cid, title):
    _exec("UPDATE chats SET title=? WHERE id=?", (title, cid))

def delete_chat(cid):
    _exec("DELETE FROM chats WHERE id=?", (cid,))

def add_doc(cid, did, name, pages):
    _exec(
        "INSERT INTO documents VALUES(?,?,?,?,?)",
        (did, cid, name, pages, time.time())
    )
    _exec("UPDATE chats SET updated_at=? WHERE id=?", (time.time(), cid))
    return {"id": did, "name": name, "pages": pages}

def delete_doc(did):
    _exec("DELETE FROM documents WHERE id=?", (did,))

def add_message(cid, role, content, sources=None):
    s = json.dumps(sources, ensure_ascii=False) if sources is not None else None
    _exec(
        "INSERT INTO messages(chat_id,role,content,sources,created_at) VALUES(?,?,?,?,?)",
        (cid, role, content, s, time.time())
    )
    _exec("UPDATE chats SET updated_at=? WHERE id=?", (time.time(), cid))

def auto_rename(cid, question: str):
    title = question[:60].strip()
    rename_chat(cid, title)
    return title
