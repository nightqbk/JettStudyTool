using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.Data.Sqlite;

namespace JettStudyTool.Data;

/// <summary>
/// 负责打开 SQLite 连接、建表，以及把 data/characters.json 导入数据库。
/// 课本和生字平时都从数据库读取；characters.json 只在数据库里还没有课本数据时自动导入一次，
/// 之后再想按文件更新，需要在设置页里点“重新导入”。
/// </summary>
public sealed class AppDb(IWebHostEnvironment env)
{
    private const string SourceHashKey = "source_hash";
    private const string VerifiedKey = "textbook_verified";

    private static readonly string[] Schema =
    [
        """
        CREATE TABLE IF NOT EXISTS learners (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS chars (
            char TEXT PRIMARY KEY,
            sort_order INTEGER NOT NULL DEFAULT 0,
            pinyin_override TEXT NULL,
            sentences TEXT NOT NULL DEFAULT '[]',
            words TEXT NOT NULL DEFAULT '[]'
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS books (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            sort_order INTEGER NOT NULL
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS lessons (
            id TEXT PRIMARY KEY,
            book_id TEXT NOT NULL,
            unit_title TEXT NOT NULL,
            sort_order INTEGER NOT NULL,
            title TEXT NOT NULL
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS lesson_chars (
            lesson_id TEXT NOT NULL,
            char TEXT NOT NULL,
            level TEXT NOT NULL,
            sort_order INTEGER NOT NULL,
            PRIMARY KEY (lesson_id, char)
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS char_status (
            learner_id INTEGER NOT NULL,
            char TEXT NOT NULL,
            status TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            study_count INTEGER NOT NULL DEFAULT 0,
            can_write INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (learner_id, char)
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS wrong_book (
            learner_id INTEGER NOT NULL,
            char TEXT NOT NULL,
            wrong_count INTEGER NOT NULL DEFAULT 1,
            correct_streak INTEGER NOT NULL DEFAULT 0,
            last_wrong_at TEXT NOT NULL,
            PRIMARY KEY (learner_id, char)
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        )
        """,
        // 每次学习一条：什么时候开始看这张字卡，一共看了多久
        """
        CREATE TABLE IF NOT EXISTS study_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            learner_id INTEGER NOT NULL,
            char TEXT NOT NULL,
            studied_at TEXT NOT NULL,
            seconds INTEGER NOT NULL DEFAULT 0
        )
        """,
        // 同一次学习（同一个孩子、同一个字、同一个开始时间）只留一条，之后只补记时长
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_study_log_session ON study_log (learner_id, char, studied_at)",
        // 每次限时任务执行情况一条；session_key 用开始时间，重复上报只更新不新增
        """
        CREATE TABLE IF NOT EXISTS task_runs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            learner_id INTEGER NOT NULL,
            session_key TEXT NOT NULL,
            started_at TEXT NOT NULL,
            finished_at TEXT NOT NULL,
            target_seconds INTEGER NOT NULL DEFAULT 0,
            elapsed_seconds INTEGER NOT NULL DEFAULT 0,
            char_count INTEGER NOT NULL DEFAULT 0,
            studied_count INTEGER NOT NULL DEFAULT 0,
            counted_count INTEGER NOT NULL DEFAULT 0,
            completion INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'completed',
            detail TEXT NOT NULL DEFAULT '[]',
            UNIQUE (learner_id, session_key)
        )
        """,
    ];

    public string DataDir => Path.Combine(env.ContentRootPath, "data");

    public string SourcePath => Path.Combine(DataDir, "characters.json");

    private string DbPath => Path.Combine(DataDir, "app.db");

    public SqliteConnection Open()
    {
        var connectionString = new SqliteConnectionStringBuilder
        {
            DataSource = DbPath,
            Mode = SqliteOpenMode.ReadWriteCreate,
            Pooling = true,
        }.ToString();

        var connection = new SqliteConnection(connectionString);
        connection.Open();
        return connection;
    }

    /// <summary>生字表是否已经对照纸质课本核对过。</summary>
    public bool IsVerified
    {
        get
        {
            using var connection = Open();
            return ReadMeta(connection, VerifiedKey) == "true";
        }
    }

    /// <summary>characters.json 在上次导入之后有没有改动过。</summary>
    public bool SourceChanged
    {
        get
        {
            var hash = ComputeSourceHash();
            if (hash is null)
            {
                return false;
            }
            using var connection = Open();
            return ReadMeta(connection, SourceHashKey) != hash;
        }
    }

    public void Initialize()
    {
        Directory.CreateDirectory(DataDir);
        using var connection = Open();
        foreach (var statement in Schema)
        {
            using var command = connection.CreateCommand();
            command.CommandText = statement;
            command.ExecuteNonQuery();
        }

        // 旧版数据库缺的列在这里补上
        AddColumnIfMissing(connection, "chars", "words", "TEXT NOT NULL DEFAULT '[]'");
        AddColumnIfMissing(connection, "char_status", "study_count", "INTEGER NOT NULL DEFAULT 0");
        AddColumnIfMissing(connection, "char_status", "can_write", "INTEGER NOT NULL DEFAULT 0");

        // “学习中”这个状态已经不用了，改成“还没认识”
        using (var cleanup = connection.CreateCommand())
        {
            cleanup.CommandText = "UPDATE char_status SET status = 'new' WHERE status = 'learning'";
            cleanup.ExecuteNonQuery();
        }

        if (!LearnerExists(connection))
        {
            using var command = connection.CreateCommand();
            command.CommandText = "INSERT INTO learners (name, created_at) VALUES ($name, $now)";
            command.Parameters.AddWithValue("$name", "孩子");
            command.Parameters.AddWithValue("$now", DateTime.UtcNow.ToString("o"));
            command.ExecuteNonQuery();
        }

        // 还没有导入过生字表时，从 characters.json 导入一次；以后数据以数据库为准
        if (ReadMeta(connection, SourceHashKey) is null && File.Exists(SourcePath))
        {
            ImportTextbook(connection);
        }
    }

    private static void AddColumnIfMissing(SqliteConnection connection, string table, string column, string definition)
    {
        using var info = connection.CreateCommand();
        info.CommandText = $"SELECT count(*) FROM pragma_table_info('{table}') WHERE name = '{column}'";
        if ((long)info.ExecuteScalar()! == 0)
        {
            using var alter = connection.CreateCommand();
            alter.CommandText = $"ALTER TABLE {table} ADD COLUMN {column} {definition}";
            alter.ExecuteNonQuery();
        }
    }

    private static bool LearnerExists(SqliteConnection connection)
    {
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT 1 FROM learners LIMIT 1";
        return command.ExecuteScalar() is not null;
    }

    /// <summary>按 characters.json 重新导入课本和生字，返回导入后的统计。</summary>
    public TextbookStats ImportTextbook()
    {
        using var connection = Open();
        if (!File.Exists(SourcePath))
        {
            throw new FileNotFoundException("找不到 data/characters.json", SourcePath);
        }
        var stats = ImportTextbook(connection);
        return stats;
    }

    public TextbookStats ReadStats()
    {
        using var connection = Open();
        return ReadStats(connection);
    }

    /// <summary>
    /// 册、单元、课文和每课的生字以 characters.json 为准，按文件重建。
    /// 生字本身（拼音校正、例句）只在第一次出现时写入，家长在页面上改过的内容会保留。
    /// </summary>
    private TextbookStats ImportTextbook(SqliteConnection connection)
    {
        var hash = ComputeSourceHash();
        using var document = JsonDocument.Parse(File.ReadAllText(SourcePath));
        var root = document.RootElement;
        var verified = root.ValueKind == JsonValueKind.Object
            && root.TryGetProperty("verified", out var verifiedElement)
            && verifiedElement.ValueKind == JsonValueKind.True;

        using var transaction = connection.BeginTransaction();
        Execute(connection, transaction, "DELETE FROM lesson_chars");
        Execute(connection, transaction, "DELETE FROM lessons");
        Execute(connection, transaction, "DELETE FROM books");

        if (root.ValueKind == JsonValueKind.Object
            && root.TryGetProperty("books", out var booksElement)
            && booksElement.ValueKind == JsonValueKind.Array)
        {
            var pinyinMap = ReadStringMap(root, "pinyin");
            var sentenceMap = ReadStringArrayMap(root, "sentences");
            var wordMap = ReadStringArrayMap(root, "words");
            var bookOrder = 0;
            foreach (var book in booksElement.EnumerateArray())
            {
                if (book.ValueKind != JsonValueKind.Object || !book.TryGetProperty("units", out var units) || units.ValueKind != JsonValueKind.Array)
                {
                    continue;
                }

                var bookId = ReadString(book, "id") ?? $"book{bookOrder + 1}";
                var bookTitle = ReadString(book, "title") ?? bookId;
                Execute(connection, transaction, "INSERT INTO books (id, title, sort_order) VALUES ($id, $title, $order)",
                    ("$id", bookId), ("$title", bookTitle), ("$order", bookOrder++));

                var lessonOrder = 0;
                foreach (var unit in units.EnumerateArray())
                {
                    if (unit.ValueKind != JsonValueKind.Object || !unit.TryGetProperty("lessons", out var lessons) || lessons.ValueKind != JsonValueKind.Array)
                    {
                        continue;
                    }

                    var unitTitle = ReadString(unit, "title") ?? $"第{lessonOrder + 1}组";
                    foreach (var lesson in lessons.EnumerateArray())
                    {
                        if (lesson.ValueKind != JsonValueKind.Object)
                        {
                            continue;
                        }

                        lessonOrder++;
                        var lessonId = $"{bookId}-{lessonOrder}";
                        var lessonTitle = ReadString(lesson, "title") ?? $"第{lessonOrder}课";
                        Execute(connection, transaction,
                            "INSERT INTO lessons (id, book_id, unit_title, sort_order, title) VALUES ($id, $book, $unit, $order, $title)",
                            ("$id", lessonId), ("$book", bookId), ("$unit", unitTitle), ("$order", lessonOrder), ("$title", lessonTitle));

                        var charOrder = 0;
                        AddLessonChars(connection, transaction, lesson, lessonId, "recognize", ref charOrder, pinyinMap, sentenceMap, wordMap);
                        AddLessonChars(connection, transaction, lesson, lessonId, "write", ref charOrder, pinyinMap, sentenceMap, wordMap);
                    }
                }
            }
        }

        if (hash is not null)
        {
            WriteMeta(connection, transaction, SourceHashKey, hash);
        }
        WriteMeta(connection, transaction, VerifiedKey, verified ? "true" : "false");
        transaction.Commit();

        return ReadStats(connection);
    }

    private static TextbookStats ReadStats(SqliteConnection connection)
    {
        using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT (SELECT count(*) FROM books),
                (SELECT count(*) FROM lessons),
                (SELECT count(DISTINCT char) FROM lesson_chars),
                (SELECT count(DISTINCT char) FROM lesson_chars WHERE level = 'write')
            """;
        using var reader = command.ExecuteReader();
        reader.Read();
        return new TextbookStats(reader.GetInt32(0), reader.GetInt32(1), reader.GetInt32(2), reader.GetInt32(3));
    }

    /// <summary>
    /// 把一课里的生字加入该课。同一个字如果同时出现在“认读”和“会写”里，以“会写”为准。
    /// </summary>
    private static void AddLessonChars(
        SqliteConnection connection,
        SqliteTransaction transaction,
        JsonElement lesson,
        string lessonId,
        string level,
        ref int charOrder,
        Dictionary<string, string> pinyinMap,
        Dictionary<string, string[]> sentenceMap,
        Dictionary<string, string[]> wordMap)
    {
        if (!lesson.TryGetProperty(level, out var chars) || chars.ValueKind != JsonValueKind.Array)
        {
            return;
        }

        foreach (var item in chars.EnumerateArray())
        {
            var value = item.GetString();
            if (string.IsNullOrWhiteSpace(value))
            {
                continue;
            }

            var character = value.Trim();
            if (character.Length != 1)
            {
                continue;
            }

            pinyinMap.TryGetValue(character, out var pinyinOverride);
            var sentences = sentenceMap.TryGetValue(character, out var list) ? list : [];
            var words = wordMap.TryGetValue(character, out var wordList) ? wordList : [];
            Execute(connection, transaction,
                "INSERT OR IGNORE INTO chars (char, sort_order, pinyin_override, sentences, words) VALUES ($char, 0, $pinyin, $sentences, $words)",
                ("$char", character), ("$pinyin", (object?)pinyinOverride ?? DBNull.Value), ("$sentences", JsonSerializer.Serialize(sentences)),
                ("$words", JsonSerializer.Serialize(words)));
            // 这个字以前导入过、还没有词语时，用文件里的词语补上；家长填过的词语不覆盖
            if (words.Length > 0)
            {
                Execute(connection, transaction,
                    "UPDATE chars SET words = $words WHERE char = $char AND words = '[]'",
                    ("$char", character), ("$words", JsonSerializer.Serialize(words)));
            }
            // 这个字以前导入过、还没有例句时（例如下册刚补写的例句），用文件里的例句补上；
            // 家长填过的例句不覆盖。
            if (sentences.Length > 0)
            {
                Execute(connection, transaction,
                    "UPDATE chars SET sentences = $sentences WHERE char = $char AND sentences = '[]'",
                    ("$char", character), ("$sentences", JsonSerializer.Serialize(sentences)));
            }
            Execute(connection, transaction,
                "INSERT INTO lesson_chars (lesson_id, char, level, sort_order) VALUES ($lesson, $char, $level, $order)\n"
                + "ON CONFLICT (lesson_id, char) DO UPDATE SET level = $level",
                ("$lesson", lessonId), ("$char", character), ("$level", level), ("$order", charOrder++));
        }
    }

    /// <summary>characters.json 内容的指纹，文件不存在时为 null。</summary>
    private string? ComputeSourceHash()
    {
        if (!File.Exists(SourcePath))
        {
            return null;
        }
        using var stream = File.OpenRead(SourcePath);
        return Convert.ToHexString(SHA256.HashData(stream));
    }

    private static string? ReadMeta(SqliteConnection connection, string key)
    {
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT value FROM meta WHERE key = $key";
        command.Parameters.AddWithValue("$key", key);
        return command.ExecuteScalar() as string;
    }

    private static void WriteMeta(SqliteConnection connection, SqliteTransaction transaction, string key, string value)
    {
        Execute(connection, transaction,
            "INSERT INTO meta (key, value) VALUES ($key, $value)\nON CONFLICT (key) DO UPDATE SET value = excluded.value",
            ("$key", key), ("$value", value));
    }

    private static void Execute(SqliteConnection connection, SqliteTransaction transaction, string sql, params (string Name, object Value)[] parameters)
    {
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = sql;
        foreach (var (name, value) in parameters)
        {
            command.Parameters.AddWithValue(name, value);
        }
        command.ExecuteNonQuery();
    }

    private static string? ReadString(JsonElement element, string property)
    {
        return element.TryGetProperty(property, out var value) && value.ValueKind == JsonValueKind.String
            ? value.GetString()
            : null;
    }

    private static Dictionary<string, string> ReadStringMap(JsonElement root, string property)
    {
        var result = new Dictionary<string, string>();
        if (root.TryGetProperty(property, out var element) && element.ValueKind == JsonValueKind.Object)
        {
            foreach (var entry in element.EnumerateObject())
            {
                if (entry.Value.ValueKind == JsonValueKind.String && entry.Value.GetString() is { } text)
                {
                    result[entry.Name] = text;
                }
            }
        }
        return result;
    }

    private static Dictionary<string, string[]> ReadStringArrayMap(JsonElement element, string property)
    {
        var result = new Dictionary<string, string[]>();
        if (element.TryGetProperty(property, out var map) && map.ValueKind == JsonValueKind.Object)
        {
            foreach (var entry in map.EnumerateObject())
            {
                if (entry.Value.ValueKind != JsonValueKind.Array)
                {
                    continue;
                }
                var list = new List<string>();
                foreach (var sentence in entry.Value.EnumerateArray())
                {
                    if (sentence.GetString() is { } text && !string.IsNullOrWhiteSpace(text))
                    {
                        list.Add(text.Trim());
                    }
                }
                result[entry.Name] = [.. list];
            }
        }
        return result;
    }
}

public sealed record TextbookStats(int BookCount, int LessonCount, int CharCount, int WriteCount);
